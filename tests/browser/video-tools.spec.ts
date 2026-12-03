import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { expect, test, type Download, type Page } from "./support/test"
import JSZip from "jszip"

import { makeVideo, probe, serveMediabunny, type VideoSpec } from "./support/media"

// Videos are made in the page by Mediabunny (see support/media.ts); results are read back the same way, so the
// checks are on real files: container, codecs, duration, size, frames. tiny.avi is the one binary fixture, for
// the ffmpeg path.

declare global {
  interface Window {
    __workers: Record<string, number>
    /** How each worker was started, so a test can start another the same way. */
    __workerStarts: Record<string, { url: string; options?: WorkerOptions }>
  }
}

const errors = new WeakMap<Page, string[]>()

test.beforeEach(async ({ page, context }) => {
  const list: string[] = []
  errors.set(page, list)
  page.on("pageerror", (error) => list.push(error.message))
  await serveMediabunny(context)
  await page.addInitScript(() => {
    window.__workers = {}
    window.__workerStarts = {}
    const NativeWorker = window.Worker
    window.Worker = class extends NativeWorker {
      private label: string
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options)
        this.label = options?.name ?? "unnamed"
        window.__workerStarts[this.label] = { url: String(url), options }
        window.__workers[this.label] = (window.__workers[this.label] ?? 0) + 1
      }
      terminate() {
        if (this.label) { window.__workers[this.label]--; this.label = "" }
        return super.terminate()
      }
    }
  })
})

test.afterEach(async ({ page }) => expect(errors.get(page)).toEqual([]))

async function open(page: Page, path: string) {
  await page.goto(path)
  // Tool pages load as their own chunk; wait until React is listening before handing it files.
  await page.waitForFunction(() => {
    const input = document.querySelector('input[aria-label="Choose videos"]')
    return Boolean(input && Object.keys(input).some((key) => key.startsWith("__reactProps")))
  })
}

const MIME = { mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime", mkv: "video/x-matroska" } as const

async function add(page: Page, files: { name: string; buffer: Buffer; mimeType?: string }[]) {
  await page.locator('input[aria-label="Choose videos"]').setInputFiles(files.map((file) => ({ mimeType: "application/octet-stream", ...file })))
  await expect(page.locator("li[data-video-status]")).toHaveCount(files.length)
}

async function video(page: Page, name: string, spec: VideoSpec) {
  return { name, buffer: await makeVideo(page, spec), mimeType: MIME[spec.container] }
}

/** Range inputs can't be typed into; set the value the way a drag would, through React's listener. */
async function slide(page: Page, label: string, value: number) {
  await page.getByLabel(label).evaluate((input: HTMLInputElement, next) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, String(next))
    input.dispatchEvent(new Event("input", { bubbles: true }))
  }, value)
}

const row = (page: Page, name: string) => page.locator(`li[data-video-name="${name}"]`)
const workers = (page: Page) => page.evaluate(() => window.__workers["hellyeah-media"] ?? 0)

async function downloadFrom(page: Page, click: () => Promise<void>) {
  const [download] = await Promise.all([page.waitForEvent("download"), click()])
  return { name: download.suggestedFilename(), bytes: await bytesOf(download) }
}

async function bytesOf(download: Download) {
  return new Uint8Array(await readFile((await download.path())!))
}

const text = (bytes: Uint8Array, from: number, length: number) => Buffer.from(bytes.subarray(from, from + length)).toString("latin1")

/** Frame count, size and loop flag, walking the GIF's blocks. */
function readGif(bytes: Uint8Array) {
  let offset = 13
  if (bytes[10] & 0x80) offset += 3 * (1 << ((bytes[10] & 7) + 1))
  let frames = 0
  let loops = false
  const delays: number[] = []
  while (offset < bytes.length && bytes[offset] !== 0x3b) {
    if (bytes[offset] === 0x21) {
      const label = bytes[offset + 1]
      if (label === 0xff && text(bytes, offset + 3, 8) === "NETSCAPE") loops = true
      if (label === 0xf9) delays.push(bytes[offset + 4] | (bytes[offset + 5] << 8))
      offset += 2
      while (bytes[offset]) offset += bytes[offset] + 1
      offset++
    } else if (bytes[offset] === 0x2c) {
      frames++
      const packed = bytes[offset + 9]
      offset += 10
      if (packed & 0x80) offset += 3 * (1 << ((packed & 7) + 1))
      offset++
      while (bytes[offset]) offset += bytes[offset] + 1
      offset++
    } else break
  }
  return { header: text(bytes, 0, 6), width: bytes[6] | (bytes[7] << 8), height: bytes[8] | (bytes[9] << 8), frames, loops, delays }
}

async function imageSize(page: Page, bytes: Uint8Array) {
  return page.evaluate(async (base64) => {
    const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))]))
    return { width: bitmap.width, height: bitmap.height }
  }, Buffer.from(bytes).toString("base64"))
}

test("convert: MOV becomes MP4 with the H.264 stream copied, WebM is VP9/Opus, and a batch downloads as a ZIP", async ({ page }) => {
  await open(page, "/tools/convert-video")
  const mov = await video(page, "clip.mov", { container: "mov", video: "avc", audio: "opus", width: 640, height: 360, seconds: 2, fps: 30 })
  const mkv = await video(page, "other.mkv", { container: "mkv", video: "vp9", audio: "opus", width: 320, height: 240, seconds: 1, fps: 24 })
  await add(page, [mov, mkv])
  await expect(row(page, "clip.mov")).toContainText("640×360 · H.264")
  await expect(page.getByTestId("engine-note")).toContainText("Hardware (WebCodecs)")
  await page.getByRole("button", { name: "Convert 2 videos" }).click()
  await expect(page.locator('li[data-video-status="done"]')).toHaveCount(2, { timeout: 60_000 })
  await expect(row(page, "clip.mov").locator("[data-path]")).toHaveAttribute("data-path", "webcodecs")

  const mp4 = await downloadFrom(page, () => page.getByRole("button", { name: "Download clip.mp4" }).click())
  expect(mp4.name).toBe("clip.mp4")
  const info = await probe(page, mp4.bytes)
  expect(info.container).toBe("MP4")
  expect(info.video).toMatchObject({ codec: "avc", width: 640, height: 360 })
  expect(info.audio).toMatchObject({ codec: "aac", channels: 2 })
  expect(info.duration).toBeGreaterThan(1.9)
  expect(info.duration).toBeLessThan(2.2)
  // The video stream was copied, not re-encoded: the file stays about as big as the 6 Mb/s source.
  expect(mp4.bytes.length).toBeGreaterThan(mov.buffer.length * 0.8)

  const zip = await downloadFrom(page, () => page.getByRole("button", { name: "Download all 2 (ZIP)" }).click())
  expect(zip.name).toBe("converted-videos.zip")
  expect(Object.keys((await JSZip.loadAsync(zip.bytes)).files).sort()).toEqual(["clip.mp4", "other.mp4"])

  // WebM clears the results and makes VP9 + Opus.
  await page.getByRole("button", { name: "WebM (VP9)" }).click()
  await expect(page.locator('li[data-video-status="ready"]')).toHaveCount(2)
  await page.getByRole("button", { name: "Convert 2 videos" }).click()
  await expect(page.locator('li[data-video-status="done"]')).toHaveCount(2, { timeout: 60_000 })
  const webm = await downloadFrom(page, () => page.getByRole("button", { name: "Download clip.webm" }).click())
  const webmInfo = await probe(page, webm.bytes)
  expect(webmInfo.container).toBe("WebM")
  expect(webmInfo.video).toMatchObject({ codec: "vp9", width: 640, height: 360 })
  expect(webmInfo.audio?.codec).toBe("opus")
  expect(await workers(page)).toBe(0)
})

test("convert: an AVI goes through ffmpeg, which is labelled as the compatibility engine", async ({ page }) => {
  test.setTimeout(180_000)
  await open(page, "/tools/convert-video")
  await add(page, [{ name: "tiny.avi", buffer: await readFile(join(__dirname, "../fixtures/video/tiny.avi")), mimeType: "video/x-msvideo" }])
  await expect(row(page, "tiny.avi")).toContainText("320×240 · MPEG-4", { timeout: 90_000 })
  await page.getByRole("button", { name: "Convert 1 video" }).click()
  await expect(row(page, "tiny.avi")).toHaveAttribute("data-video-status", "done", { timeout: 90_000 })
  await expect(row(page, "tiny.avi")).toContainText("Compatibility (ffmpeg)")
  const mp4 = await downloadFrom(page, () => page.getByRole("button", { name: "Download tiny.mp4" }).click())
  const info = await probe(page, mp4.bytes)
  expect(info.video).toMatchObject({ codec: "avc", width: 320, height: 240 })
  expect(info.audio?.codec).toBe("aac")
  expect(info.duration).toBeGreaterThan(1.8)
})

test("compress: smaller files at the chosen resolution, without audio when asked, and to a target size", async ({ page }) => {
  await open(page, "/tools/compress-video")
  const source = await video(page, "talk.mp4", { container: "mp4", video: "avc", audio: "opus", width: 1280, height: 720, seconds: 3, fps: 30, bitrate: 8_000_000 })
  await add(page, [source])
  await expect(row(page, "talk.mp4")).toHaveAttribute("data-video-status", "ready")

  // The hint describes the preset that is chosen.
  const settings = page.getByRole("complementary", { name: "Compression settings" })
  await expect(settings).toContainText("Balanced looks close to the original")
  await page.getByRole("button", { name: "Smaller", exact: true }).click()
  await expect(settings).toContainText("Smaller gives the smallest file")
  await expect(settings).not.toContainText("Balanced looks close")
  await page.getByRole("button", { name: "High quality", exact: true }).click()
  await expect(settings).toContainText("High quality keeps fine detail")
  await page.getByRole("button", { name: "Balanced", exact: true }).click()

  await page.getByRole("button", { name: "480p" }).click()
  await page.getByRole("switch", { name: /Remove audio/ }).click()
  await page.getByRole("button", { name: "Compress 1 video" }).click()
  await expect(row(page, "talk.mp4")).toHaveAttribute("data-video-status", "done", { timeout: 60_000 })
  await expect(row(page, "talk.mp4")).toContainText(/→ .* \(−\d+%\)/)
  await expect(page.getByTestId("compress-total")).toContainText("for 1 video")
  const small = await downloadFrom(page, () => page.getByRole("button", { name: "Download talk-compressed.mp4" }).click())
  expect(small.name).toBe("talk-compressed.mp4")
  expect(small.bytes.length).toBeLessThan(source.buffer.length * 0.5)
  const info = await probe(page, small.bytes)
  expect(info.video).toMatchObject({ codec: "avc", width: 854, height: 480 })
  expect(info.audio).toBeNull()
  expect(info.duration).toBeGreaterThan(2.9)

  // A target size: the bitrate comes from the length, so the file lands near it, with the audio back.
  await page.getByRole("switch", { name: /Remove audio/ }).click()
  await page.getByRole("button", { name: "Keep" }).click()
  await page.getByRole("button", { name: "File size" }).click()
  await page.getByLabel("Target size").fill("1")
  await page.getByRole("button", { name: "Compress 1 video" }).click()
  await expect(row(page, "talk.mp4")).toHaveAttribute("data-video-status", "done", { timeout: 60_000 })
  const sized = await downloadFrom(page, () => page.getByRole("button", { name: "Download talk-compressed.mp4" }).click())
  expect(sized.bytes.length).toBeLessThan(1024 * 1024 * 1.15)
  expect(sized.bytes.length).toBeGreaterThan(1024 * 1024 * 0.4)
  const sizedInfo = await probe(page, sized.bytes)
  expect(sizedInfo.video).toMatchObject({ width: 1280, height: 720 })
  expect(sizedInfo.audio?.codec).toBe("aac")

  // A target bigger than the file is explained, not attempted.
  await page.getByLabel("Target size").fill("50")
  await page.getByRole("button", { name: "Compress 1 video" }).click()
  await expect(row(page, "talk.mp4")).toContainText("under the 50 MB target")
})

test("video to GIF: the chosen part, frame rate, width and loop, with an estimate and a preview", async ({ page }) => {
  await open(page, "/tools/video-to-gif")
  await add(page, [await video(page, "wave.webm", { container: "webm", video: "vp9", audio: null, width: 640, height: 360, seconds: 3, fps: 30 })])
  await expect(row(page, "wave.webm")).toHaveAttribute("data-video-status", "ready")
  await page.getByLabel("Start (seconds)").fill("0.5")
  await page.getByLabel("End (seconds)").fill("2.5")
  await slide(page, "Frames per second", 10)
  await page.getByRole("button", { name: "320px" }).click()
  await expect(page.getByTestId("gif-estimate")).toContainText("20 frames at 320×180, about")
  await page.getByRole("button", { name: "Make GIF from 1 video" }).click()
  await expect(row(page, "wave.webm")).toHaveAttribute("data-video-status", "done", { timeout: 60_000 })
  await expect(page.getByRole("img", { name: /GIF made from the video/ })).toBeVisible()
  const gif = await downloadFrom(page, () => page.getByRole("button", { name: "Download wave.gif" }).click())
  const parsed = readGif(gif.bytes)
  expect(parsed).toMatchObject({ header: "GIF89a", width: 320, height: 180, frames: 20, loops: true })
  expect(parsed.delays.every((delay) => delay === 10)).toBe(true)

  // Play once: no loop extension.
  await page.getByRole("switch", { name: /Loop forever/ }).click()
  await page.getByRole("button", { name: "Make GIF from 1 video" }).click()
  await expect(row(page, "wave.webm")).toHaveAttribute("data-video-status", "done", { timeout: 60_000 })
  const once = await downloadFrom(page, () => page.getByRole("button", { name: "Download wave.gif" }).click())
  expect(readGif(once.bytes).loops).toBe(false)
})

test("extract audio: M4A (AAC), WAV and MP3 (through ffmpeg), with a start and end", async ({ page }) => {
  test.setTimeout(180_000)
  await open(page, "/tools/extract-audio")
  await add(page, [await video(page, "song.webm", { container: "webm", video: "vp9", audio: "opus", width: 320, height: 240, seconds: 3, fps: 24 })])
  await expect(row(page, "song.webm")).toHaveAttribute("data-video-status", "ready")
  await page.getByLabel("Start (seconds)").fill("1")
  await page.getByLabel("End (seconds)").fill("2")

  await page.getByRole("button", { name: "Extract audio from 1 video" }).click()
  await expect(row(page, "song.webm")).toHaveAttribute("data-video-status", "done", { timeout: 60_000 })
  await expect(page.getByRole("region", { name: /Videos to take the sound from/ }).locator("audio")).toBeVisible()
  const m4a = await downloadFrom(page, () => page.getByRole("button", { name: "Download song.m4a" }).click())
  const info = await probe(page, m4a.bytes)
  expect(info.video).toBeNull()
  expect(info.audio?.codec).toBe("aac")
  expect(info.duration).toBeGreaterThan(0.9)
  expect(info.duration).toBeLessThan(1.2)

  await page.getByRole("button", { name: "WAV" }).click()
  await page.getByRole("button", { name: "Extract audio from 1 video" }).click()
  await expect(row(page, "song.webm")).toHaveAttribute("data-video-status", "done", { timeout: 60_000 })
  const wav = await downloadFrom(page, () => page.getByRole("button", { name: "Download song.wav" }).click())
  expect(text(wav.bytes, 0, 4) + text(wav.bytes, 8, 4)).toBe("RIFFWAVE")
  // 1 s of 48 kHz stereo 16-bit is 192 000 bytes of samples.
  expect(wav.bytes.length).toBeGreaterThan(180_000)
  expect(wav.bytes.length).toBeLessThan(220_000)

  await page.getByRole("button", { name: "MP3" }).click()
  await expect(page.getByTestId("engine-note")).toContainText("Compatibility (ffmpeg)")
  await page.getByRole("button", { name: "Extract audio from 1 video" }).click()
  await expect(row(page, "song.webm")).toHaveAttribute("data-video-status", "done", { timeout: 120_000 })
  await expect(row(page, "song.webm").locator("[data-path]")).toHaveAttribute("data-path", "ffmpeg")
  const mp3 = await downloadFrom(page, () => page.getByRole("button", { name: "Download song.mp3" }).click())
  const mp3Info = await probe(page, mp3.bytes)
  expect(mp3Info.audio?.codec).toBe("mp3")
  expect(mp3Info.duration).toBeGreaterThan(0.9)
  expect(mp3Info.duration).toBeLessThan(1.2)
})

test("extract frames: evenly spaced PNGs as a ZIP, and one JPG at the scrubber's time", async ({ page }) => {
  await open(page, "/tools/extract-frames")
  await add(page, [await video(page, "scene.mp4", { container: "mp4", video: "avc", audio: null, width: 640, height: 360, seconds: 2, fps: 30 })])
  await expect(row(page, "scene.mp4")).toHaveAttribute("data-video-status", "ready")
  await page.getByRole("button", { name: "N frames" }).click()
  await page.getByLabel("Number of frames").fill("4")
  await expect(page.getByTestId("frame-count")).toContainText("4 frames")
  await page.getByRole("button", { name: "Extract frames from 1 video" }).click()
  await expect(row(page, "scene.mp4")).toHaveAttribute("data-video-status", "done", { timeout: 60_000 })
  await expect(page.getByRole("list", { name: "Extracted frames" }).locator("li")).toHaveCount(4)
  const zip = await downloadFrom(page, () => page.getByRole("button", { name: "Download all 4 (ZIP)" }).click())
  const archive = await JSZip.loadAsync(zip.bytes)
  const names = Object.keys(archive.files).sort()
  expect(names).toEqual(["scene-00m00.250s.png", "scene-00m00.750s.png", "scene-00m01.250s.png", "scene-00m01.750s.png"])
  const first = await archive.file(names[0])!.async("uint8array")
  expect(text(first, 1, 3)).toBe("PNG")
  expect(await imageSize(page, first)).toEqual({ width: 640, height: 360 })

  await page.getByRole("button", { name: "One frame" }).click()
  await page.getByRole("button", { name: "JPG" }).click()
  await slide(page, "Frame at", 1.5)
  await page.getByRole("button", { name: "Extract frames from 1 video" }).click()
  await expect(row(page, "scene.mp4")).toHaveAttribute("data-video-status", "done", { timeout: 60_000 })
  const single = await downloadFrom(page, () => page.getByRole("button", { name: "Download scene-00m01.500s.jpg" }).click())
  expect(single.bytes[0]).toBe(0xff)
  expect(single.bytes[1]).toBe(0xd8)
  expect(await imageSize(page, single.bytes)).toEqual({ width: 640, height: 360 })
})

test("damaged and non-video files get a clear message and the rest of the batch still runs", async ({ page }) => {
  await open(page, "/tools/convert-video")
  const good = await video(page, "good.webm", { container: "webm", video: "vp9", audio: null, width: 320, height: 240, seconds: 1, fps: 24 })
  const full = await makeVideo(page, { container: "mp4", video: "avc", audio: null, width: 320, height: 240, seconds: 2, fps: 24 })
  await add(page, [
    good,
    // An MP4 cut off before its index: the container is recognised but the file is broken.
    { name: "cut.mp4", buffer: full.subarray(0, Math.floor(full.length / 3)), mimeType: "video/mp4" },
    { name: "notes.mp4", buffer: Buffer.from("these are not the frames you are looking for ".repeat(40)), mimeType: "video/mp4" },
  ])
  await expect(row(page, "cut.mp4")).toHaveAttribute("data-video-status", "failed")
  await expect(row(page, "cut.mp4")).toContainText("may be damaged")
  await expect(row(page, "notes.mp4")).toContainText("isn’t a video or audio file")
  await page.getByRole("button", { name: "Convert 1 video" }).click()
  await expect(row(page, "good.webm")).toHaveAttribute("data-video-status", "done", { timeout: 60_000 })
  // Neither broken file needed the 31 MB ffmpeg download to be judged.
  expect(await page.evaluate(() => performance.getEntriesByType("resource").some((entry) => entry.name.includes("/ffmpeg/")))).toBe(false)
})

test("cancel stops the job at once and frees the worker; settings and files survive leaving the page", async ({ page }) => {
  await open(page, "/tools/compress-video")
  const long = await video(page, "long.webm", { container: "webm", video: "vp9", audio: "opus", width: 1280, height: 720, seconds: 8, fps: 30 })
  await add(page, [long])
  await expect(row(page, "long.webm")).toHaveAttribute("data-video-status", "ready")
  await page.getByRole("button", { name: "High quality" }).click()
  await page.getByRole("button", { name: "Compress 1 video" }).click()
  await expect(row(page, "long.webm")).toHaveAttribute("data-video-status", "working")
  await expect.poll(() => workers(page)).toBe(1)
  await page.getByRole("button", { name: "Cancel" }).click()
  await expect(row(page, "long.webm")).toHaveAttribute("data-video-status", "ready")
  await expect(page.getByRole("status").filter({ hasText: "Stopped." })).toBeVisible()
  await expect.poll(() => workers(page)).toBe(0)

  // Leaving mid-job stops the worker too.
  await page.getByRole("button", { name: "Compress 1 video" }).click()
  await expect(row(page, "long.webm")).toHaveAttribute("data-video-status", "working")
  await expect.poll(() => workers(page)).toBe(1)
  await page.getByRole("navigation", { name: "Studios" }).getByRole("link", { name: "Home", exact: true }).click()
  await expect(page).toHaveURL(/\/dashboard$/)
  await expect.poll(() => workers(page)).toBe(0)

  // Coming back: the file and the chosen preset are still there, ready to run again.
  await page.goBack()
  await expect(row(page, "long.webm")).toHaveAttribute("data-video-status", "ready")
  await expect(page.getByRole("button", { name: "High quality" })).toHaveAttribute("aria-pressed", "true")
})

test("the engine's audio API: decode a range to PCM, then encode it as WAV, M4A, WebM and MP3", async ({ page }) => {
  test.setTimeout(120_000)
  // The Audio Studio will call these through MediaEngine; here they're driven through the worker's own protocol.
  await open(page, "/tools/extract-audio")
  const source = await makeVideo(page, { container: "webm", video: "vp9", audio: "opus", width: 320, height: 240, seconds: 3, fps: 24 })
  await add(page, [{ name: "tone.webm", buffer: source, mimeType: "video/webm" }])
  await expect(row(page, "tone.webm")).toHaveAttribute("data-video-status", "ready")
  const results = await page.evaluate(async (base64) => {
    const file = new File([Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))], "tone.webm", { type: "video/webm" })
    const start = window.__workerStarts["hellyeah-media"]
    const worker = new Worker(start.url, start.options)
    const call = (job: object, file: File | null) => new Promise<{ type: string; result?: Record<string, unknown>; message?: string }>((resolve) => {
      const id = crypto.randomUUID()
      worker.onmessage = (event) => { if (event.data.id === id && event.data.type !== "progress") resolve(event.data) }
      worker.postMessage({ id, file, job })
    })
    const decoded = await call({ kind: "decode-audio", range: { start: 1, end: 2 } }, file)
    const pcm = decoded.result!.pcm as { sampleRate: number; channels: Float32Array[] }
    // The tone is a 0.3-amplitude sine: its peak and RMS say the samples are real, not silence.
    const samples = pcm.channels[0]
    const peak = samples.reduce((max, value) => Math.max(max, Math.abs(value)), 0)
    const rms = Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length)
    const encoded: Record<string, { type: string; size: number; path: string; head: number[] }> = {}
    for (const container of ["wav", "m4a", "weba", "mp3"]) {
      const reply = await call({ kind: "encode-audio", pcm, container, bitrate: 128_000 }, null)
      const blob = reply.result!.blob as Blob
      encoded[container] = { type: blob.type, size: blob.size, path: reply.result!.path as string, head: [...new Uint8Array(await blob.slice(0, 12).arrayBuffer())] }
    }
    worker.terminate()
    return { path: decoded.result!.path, sampleRate: pcm.sampleRate, channels: pcm.channels.length, frames: samples.length, peak, rms, encoded }
  }, source.toString("base64"))
  expect(results).toMatchObject({ path: "webcodecs", sampleRate: 48_000, channels: 2 })
  expect(results.frames).toBeGreaterThan(47_000)
  expect(results.frames).toBeLessThanOrEqual(48_000)
  expect(results.peak).toBeGreaterThan(0.25)
  expect(results.rms).toBeGreaterThan(0.18)
  const { wav, m4a, weba, mp3 } = results.encoded
  expect(Buffer.from(wav.head.slice(0, 4)).toString("latin1") + Buffer.from(wav.head.slice(8, 12)).toString("latin1")).toBe("RIFFWAVE")
  expect(wav.size).toBeGreaterThan(190_000)
  expect(Buffer.from(m4a.head.slice(4, 8)).toString("latin1")).toBe("ftyp")
  expect(m4a.path).toBe("webcodecs")
  expect(weba.head.slice(0, 4)).toEqual([0x1a, 0x45, 0xdf, 0xa3])
  expect(mp3).toMatchObject({ type: "audio/mpeg", path: "ffmpeg" })
  expect(mp3.size).toBeGreaterThan(10_000)
})
