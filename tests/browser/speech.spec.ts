import { existsSync } from "node:fs"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { expect, test, type BrowserContext, type Download, type Page, type Request } from "./support/test"

import { noiseFloor, rms } from "../../lib/speech/model/audio"
import { parseSubtitles } from "../../lib/speech/model/cues"
import { DEFAULT_CAPTION_STYLE, layoutCaption } from "../../lib/media/model/captions"
import { makeVideo, pixelsAt, probe, serveMediabunny } from "./support/media"
import { decodeWav, encodeWav } from "../../lib/speech/model/wav"

const fixtures = join(process.cwd(), "tests", "fixtures", "speech")
// Whisper's files are downloaded from Hugging Face once and then served from here (gitignored).
const modelCache = join(process.cwd(), "tests", ".cache", "huggingface")
const HF = /^https:\/\/huggingface\.co\//

/** `hf`: full downloads from Hugging Face; `probes`: 1-byte range requests transformers.js makes to read a file's size. */
type Traffic = { requests: Request[]; hf: string[]; probes: string[] }

/**
 * Answers Hugging Face requests from tests/.cache (fetching and saving them the first time), and records every
 * request the page and its workers make.
 */
async function watchNetwork(context: BrowserContext): Promise<Traffic> {
  const traffic: Traffic = { requests: [], hf: [], probes: [] }
  context.on("request", (request) => traffic.requests.push(request))
  await context.route(HF, async (route) => {
    const url = new URL(route.request().url())
    const headers = route.request().headers()
    const range = headers["range"]?.match(/^bytes=(\d+)-(\d+)$/)
    ;(range ? traffic.probes : traffic.hf).push(url.pathname)
    const path = join(modelCache, decodeURIComponent(url.pathname))
    if (!existsSync(path)) {
      // Always the whole file for the cache, even when the page asked for a byte range.
      delete headers["range"]
      const response = await route.fetch({ maxRedirects: 10, headers })
      if (!response.ok()) return route.fulfill({ response })
      await mkdir(dirname(path), { recursive: true })
      await writeFile(path, await response.body())
    }
    const body = await readFile(path)
    if (range) {
      const [from, to] = [Number(range[1]), Math.min(Number(range[2]), body.length - 1)]
      return route.fulfill({ status: 206, body: body.subarray(from, to + 1), headers: { "content-type": "application/octet-stream", "content-range": `bytes ${from}-${to}/${body.length}`, "access-control-allow-origin": "*" } })
    }
    await route.fulfill({ status: 200, body, headers: { "content-type": "application/octet-stream", "content-length": String(body.length), "access-control-allow-origin": "*" } })
  })
  return traffic
}

/** Nothing the page sends carries a body except analytics pings; nothing goes anywhere but this site and Hugging Face. */
function expectNoUploads(traffic: Traffic, baseURL: string) {
  const site = new URL(baseURL).origin
  for (const request of traffic.requests) {
    const url = new URL(request.url())
    if (url.protocol === "blob:" || url.protocol === "data:") continue
    expect([site, "https://huggingface.co"], request.url()).toContain(url.origin)
    if (url.origin === "https://huggingface.co") expect(request.method(), request.url()).toBe("GET")
    const body = request.postDataBuffer()
    if (body?.length) {
      expect(url.pathname, `a request with a body: ${request.method()} ${request.url()}`).toMatch(/^\/_vercel\//)
      expect(body.length).toBeLessThan(4096)
    }
  }
}

async function saved(download: Download) {
  return { name: download.suggestedFilename(), text: await readFile((await download.path())!, "utf8"), bytes: await readFile((await download.path())!) }
}

async function downloadFrom(page: Page, click: () => Promise<void>) {
  const pending = page.waitForEvent("download")
  await click()
  return saved(await pending)
}

const jfk = async (name = "jfk.ogg", mimeType = "audio/ogg") => ({ name, mimeType, buffer: await readFile(join(fixtures, name)) })

const consent = (page: Page) => page.getByRole("dialog", { name: "Download the speech model?" })

/** Starts a run in a fresh browser profile and accepts the model download it asks for. */
async function transcribe(page: Page, button: string) {
  await page.getByRole("button", { name: button, exact: true }).click()
  const dialog = consent(page)
  await expect(dialog).toBeVisible({ timeout: 60_000 })
  await dialog.getByRole("button", { name: /^Download/ }).click()
  await expect(dialog).toHaveCount(0)
}

const alert = (page: Page) => page.locator("main").getByRole("alert")

/* ----------------------------------------------------------------- tests */

const pageErrors = new WeakMap<Page, string[]>()
test.beforeEach(async ({ page }) => {
  const errors: string[] = []
  pageErrors.set(page, errors)
  page.on("pageerror", (error) => errors.push(error.message))
})
test.afterEach(async ({ page }) => {
  expect(pageErrors.get(page)).toEqual([])
})

test("nothing is downloaded until the model download is accepted", async ({ page, context }) => {
  const traffic = await watchNetwork(context)
  await page.goto("/tools/speech-to-text")
  await expect(page.getByTestId("model-status")).toHaveAttribute("data-ready", "false")
  await expect(page.getByTestId("model-status")).toContainText("43.6 MB")
  await page.getByLabel("Choose a recording").setInputFiles(await jfk())
  await page.getByRole("button", { name: "Transcribe", exact: true }).click()

  const dialog = consent(page)
  await expect(dialog).toBeVisible()
  await expect(dialog.getByTestId("consent-size")).toHaveText("43.6 MB")
  await expect(dialog).toContainText("Hugging Face (huggingface.co/onnx-community/whisper-tiny)")
  await expect(dialog).toContainText("never uploaded")
  expect([...traffic.hf, ...traffic.probes]).toEqual([])

  // Focus starts on the download button and Tab stays inside the dialog.
  await expect(dialog.getByRole("button", { name: /^Download/ })).toBeFocused()
  for (let press = 0; press < 4; press++) {
    await page.keyboard.press(press % 2 ? "Shift+Tab" : "Tab")
    expect(await dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true)
  }
  await page.keyboard.press("Tab")
  await page.keyboard.press("Tab")
  expect(await dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true)

  await dialog.getByRole("button", { name: "Not now" }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.locator("main").getByRole("status")).toContainText("Nothing was downloaded")
  // Focus goes back to the button that asked.
  await expect(page.getByRole("button", { name: "Transcribe", exact: true })).toBeFocused()
  // The bigger model asks for its own size.
  await page.getByRole("button", { name: "Base", exact: true }).click()
  await expect(page.getByTestId("model-status")).toContainText("79.7 MB")
  await page.getByRole("button", { name: "Transcribe", exact: true }).click()
  await expect(consent(page).getByTestId("consent-size")).toHaveText("79.7 MB")
  await page.keyboard.press("Escape")
  await expect(consent(page)).toHaveCount(0)
  await expect(page.getByRole("button", { name: "Transcribe", exact: true })).toBeFocused()
  expect([...traffic.hf, ...traffic.probes]).toEqual([])
  expect(traffic.requests.filter((request) => /\/ort\//.test(request.url()))).toEqual([])
})

test("Speech to Text transcribes a recording on this device and saves TXT, SRT, VTT and JSON", async ({ page, context, baseURL }) => {
  test.setTimeout(240_000)
  const traffic = await watchNetwork(context)
  await page.goto("/tools/speech-to-text")
  await page.getByLabel("Spoken language").selectOption("en")
  await page.getByLabel("Choose a recording").setInputFiles(await jfk())
  await transcribe(page, "Transcribe")

  const transcript = page.getByTestId("transcript")
  await expect(transcript).toBeVisible({ timeout: 180_000 })
  const text = (await transcript.innerText()).toLowerCase()
  for (const words of ["fellow americans", "ask not", "your country"]) expect(text).toContain(words)
  await expect(page.getByTestId("model-status")).toHaveAttribute("data-ready", "true")
  await expect(page.getByTestId("model-status")).toContainText("Downloaded · ready")

  const srt = await downloadFrom(page, () => page.getByRole("button", { name: "SRT", exact: true }).click())
  expect(srt.name).toBe("jfk.srt")
  expect(srt.text).toMatch(/^1\n\d\d:\d\d:\d\d,\d{3} --> \d\d:\d\d:\d\d,\d{3}\n\S/)
  const srtCues = parseSubtitles(srt.text)
  expect(srtCues.length).toBeGreaterThan(0)
  for (const cue of srtCues) expect(cue.end).toBeGreaterThan(cue.start)
  expect(srtCues.at(-1)!.end).toBeLessThanOrEqual(11.1)
  expect(srtCues.map((cue) => cue.text).join(" ").toLowerCase()).toContain("country")

  const vtt = await downloadFrom(page, () => page.getByRole("button", { name: "VTT", exact: true }).click())
  expect(vtt.name).toBe("jfk.vtt")
  expect(vtt.text).toMatch(/^WEBVTT\n\n\d\d:\d\d:\d\d\.\d{3} --> \d\d:\d\d:\d\d\.\d{3}\n/)
  expect(parseSubtitles(vtt.text)).toEqual(srtCues)

  const txt = await downloadFrom(page, () => page.getByRole("button", { name: "TXT", exact: true }).click())
  expect(txt.text).toMatch(/^\[0:\d\d\] /)
  const json = JSON.parse((await downloadFrom(page, () => page.getByRole("button", { name: "JSON", exact: true }).click())).text)
  expect(json).toMatchObject({ model: "Whisper Tiny", language: "en", task: "transcribe", source: "jfk.ogg" })
  expect(json.segments.length).toBe(srtCues.length)

  // Only model files and this site's assets were fetched; the recording never left the page.
  // Every file downloaded once, at the pinned revision. (transformers.js also reads one byte of some files to
  // learn their size; those probes are pinned too and carry no data from the page.)
  const pinned = "/onnx-community/whisper-tiny/resolve/ff4177021cc41f7db950912b73ea4fdf7d01d8e7/"
  expect(traffic.hf.every((path) => path.startsWith(pinned)), traffic.hf.join("\n")).toBe(true)
  expect(new Set(traffic.hf).size).toBe(traffic.hf.length)
  expect(traffic.probes.every((path) => path.startsWith(pinned)), traffic.probes.join("\n")).toBe(true)
  expect(traffic.hf.some((path) => path.endsWith("/onnx/decoder_model_merged_quantized.onnx"))).toBe(true)
  expectNoUploads(traffic, baseURL!)
  const ort = traffic.requests.filter((request) => request.url().includes("/ort/"))
  expect(ort.length).toBeGreaterThan(0)
  expect(ort.every((request) => request.url().startsWith(new URL(baseURL!).origin))).toBe(true)

  // Next time the model is here: no prompt, no model download.
  const before = traffic.hf.length
  await page.reload()
  await expect(page.getByTestId("model-status")).toHaveAttribute("data-ready", "true")
  await page.getByRole("button", { name: "Transcribe again", exact: true }).click()
  await expect(page.getByTestId("transcript")).toBeVisible({ timeout: 120_000 })
  await expect(consent(page)).toHaveCount(0)
  expect(traffic.hf.length).toBe(before)
})

test("a downloaded model works with no network: nothing is asked of Hugging Face", async ({ page, context }) => {
  test.setTimeout(240_000)
  const traffic = await watchNetwork(context)
  const warnings: string[] = []
  page.on("console", (message) => { if (/Failed to cache/.test(message.text())) warnings.push(message.text()) })
  // The app itself offline (as a user who turned on "Offline use"), then the model downloaded once.
  await page.goto("/dashboard")
  await page.getByRole("button", { name: "Workspace settings" }).click()
  await page.getByRole("switch", { name: "Offline use" }).click()
  await expect(page.locator("[data-offline-state]")).toHaveAttribute("data-offline-state", "ready", { timeout: 60_000 })
  await page.keyboard.press("Escape")
  await page.goto("/tools/speech-to-text")
  await page.getByLabel("Spoken language").selectOption("en")
  await page.getByLabel("Choose a recording").setInputFiles(await jfk())
  await transcribe(page, "Transcribe")
  await expect(page.getByTestId("transcript")).toBeVisible({ timeout: 180_000 })

  // ONNX Runtime, served by this site but not precached, was kept with the model.
  const runtime = await page.evaluate(async () => (await (await caches.open("transformers-cache")).keys()).map((request) => new URL(request.url).pathname).filter((path) => path.startsWith("/ort/")))
  expect(runtime.map((path) => path.split("/").pop()).sort()).toEqual(["ort-wasm-simd-threaded.asyncify.mjs", "ort-wasm-simd-threaded.asyncify.wasm"])

  await context.setOffline(true)
  const online = traffic.requests.length
  await page.reload()
  await expect(page.getByTestId("model-status")).toContainText("Downloaded · ready")
  await page.getByLabel("Spoken language").selectOption("en")
  await page.getByLabel("Choose a recording").setInputFiles(await jfk())
  await page.getByRole("button", { name: "Transcribe", exact: true }).click()
  await expect(consent(page)).toHaveCount(0)
  await expect(alert(page)).toHaveCount(0)
  await expect(page.getByTestId("transcript")).toBeVisible({ timeout: 120_000 })
  expect((await page.getByTestId("transcript").innerText()).toLowerCase()).toContain("your country")
  const offline = traffic.requests.slice(online).map((request) => request.url()).filter((url) => url.startsWith("https://huggingface.co/"))
  expect(offline).toEqual([])
  expect(warnings).toEqual([])
  await context.setOffline(false)
})

test("language detection and translation run, and the result says what was used", async ({ page, context }) => {
  test.setTimeout(180_000)
  await watchNetwork(context)
  await page.goto("/tools/speech-to-text")
  await page.getByLabel("Choose a recording").setInputFiles(await jfk())
  await page.getByLabel("Spoken language").selectOption("auto")
  await transcribe(page, "Transcribe")
  await expect(page.getByTestId("transcript")).toBeVisible({ timeout: 150_000 })
  await expect(page.getByRole("region", { name: "Copy or download" })).toContainText("English (detected)")
  await page.getByRole("switch", { name: /Translate to English/ }).click()
  await page.getByRole("button", { name: "Transcribe again", exact: true }).click()
  await expect(page.getByRole("region", { name: "Copy or download" })).toContainText("→ English", { timeout: 120_000 })
})

test("a long transcription can be cancelled", async ({ page, context }) => {
  test.setTimeout(180_000)
  await watchNetwork(context)
  await page.goto("/tools/speech-to-text")
  await page.getByLabel("Spoken language").selectOption("en")
  // Three minutes of quiet noise: several 30-second windows.
  const rate = 16_000
  const noise = Float32Array.from({ length: rate * 180 }, () => (Math.random() - 0.5) * 0.02)
  await page.getByLabel("Choose a recording").setInputFiles({ name: "long.wav", mimeType: "audio/wav", buffer: Buffer.from(encodeWav([noise], rate)) })
  await transcribe(page, "Transcribe")
  await expect(page.getByTestId("run-stage")).toBeVisible()
  await page.getByRole("button", { name: "Cancel" }).click()
  await expect(page.locator("main").getByRole("status")).toContainText("Stopped. Nothing was transcribed.")
  await expect(page.getByRole("button", { name: "Transcribe", exact: true })).toBeEnabled()
  await expect(page.getByTestId("transcript")).toHaveCount(0)
})

test("a file the browser can't decode gets a clear error, before anything is downloaded", async ({ page, context }) => {
  const traffic = await watchNetwork(context)
  await page.goto("/tools/speech-to-text")
  await page.getByLabel("Choose a recording").setInputFiles({ name: "broken.mp3", mimeType: "audio/mpeg", buffer: Buffer.from("this is not really audio at all, just text pretending") })
  await page.getByRole("button", { name: "Transcribe", exact: true }).click()
  await expect(alert(page)).toContainText("This browser can’t read “broken.mp3” as audio")
  await expect(consent(page)).toHaveCount(0)
  expect([...traffic.hf, ...traffic.probes]).toEqual([])

  await page.goto("/tools/noise-reduction")
  await page.getByLabel("Choose a recording").setInputFiles({ name: "broken.wav", mimeType: "audio/wav", buffer: Buffer.from("RIFF....WAVEnope") })
  await page.getByRole("button", { name: "Reduce noise" }).click()
  await expect(alert(page)).toContainText("This browser can’t read “broken.wav” as audio")
})

test("an empty file is turned down when it's added, not when it's run", async ({ page, context }) => {
  const traffic = await watchNetwork(context)
  const tools = [
    { path: "/tools/speech-to-text", input: "Choose a recording", name: "empty.mp3", mimeType: "audio/mpeg", start: "Add a recording to start." },
    { path: "/tools/noise-reduction", input: "Choose a recording", name: "empty.wav", mimeType: "audio/wav", start: null },
    { path: "/tools/auto-subtitles", input: "Choose a video", name: "empty.mp4", mimeType: "video/mp4", start: null },
  ]
  for (const tool of tools) {
    await page.goto(tool.path)
    await page.getByLabel(tool.input).setInputFiles({ name: tool.name, mimeType: tool.mimeType, buffer: Buffer.alloc(0) })
    await expect(alert(page)).toHaveText("That file is empty.")
    // Nothing was taken: no file name, no player.
    await expect(page.locator("main")).not.toContainText(tool.name)
    await expect(page.locator("main audio, main video")).toHaveCount(0)
    if (tool.start) await expect(page.getByText(tool.start)).toBeVisible()
  }
  expect([...traffic.hf, ...traffic.probes]).toEqual([])
})

test("Automatic Subtitles captions a video, edits cues and saves SRT and WebVTT", async ({ page, context, baseURL }) => {
  test.setTimeout(240_000)
  const traffic = await watchNetwork(context)
  await page.goto("/tools/auto-subtitles")
  await expect(page.getByTestId("burn-in-planned")).toHaveCount(0)
  await page.getByLabel("Spoken language").selectOption("en")
  await page.getByLabel("Choose a video").setInputFiles(await jfk("jfk.webm", "video/webm"))
  await expect(page.getByTestId("video-preview")).toBeVisible()
  await transcribe(page, "Make subtitles")

  const list = page.getByTestId("cue-list")
  await expect(list).toBeVisible({ timeout: 180_000 })
  const rows = list.getByRole("listitem")
  const count = await rows.count()
  expect(count).toBeGreaterThan(0)
  const said = (await list.getByRole("textbox").evaluateAll((boxes) => boxes.map((box) => (box as HTMLTextAreaElement).value))).join(" ")
  expect(said.toLowerCase()).toContain("country")

  // Seeking into a cue shows it over the video.
  await page.getByRole("button", { name: "Play from cue 1" }).click()
  await expect(page.getByTestId("caption-overlay")).toBeVisible()

  // Edit, split, merge back, nudge.
  await page.getByLabel("Text of cue 1").fill("And so my fellow Americans, ask not")
  await expect(page.getByTestId("caption-overlay")).toContainText("And so my fellow Americans")
  await page.getByRole("button", { name: "Split cue 1" }).click()
  await expect(rows).toHaveCount(count + 1)
  await expect(page.getByLabel("Text of cue 1")).toHaveValue("And so my fellow")
  await expect(page.getByLabel("Text of cue 2")).toHaveValue("Americans, ask not")
  await page.getByRole("button", { name: "Merge cue 1 with the next" }).click()
  await expect(rows).toHaveCount(count)
  await expect(page.getByLabel("Text of cue 1")).toHaveValue("And so my fellow Americans, ask not")
  const end = await page.getByTestId("cue-1-end").innerText()
  await page.getByRole("button", { name: "End of cue 1 earlier" }).click()
  await expect(page.getByTestId("cue-1-end")).not.toHaveText(end)

  // A short line length wraps the saved lines.
  await page.getByLabel("Characters per line").fill("20")
  const srt = await downloadFrom(page, () => page.getByRole("button", { name: "SRT", exact: true }).click())
  expect(srt.name).toBe("jfk.srt")
  const cues = parseSubtitles(srt.text)
  expect(cues.length).toBe(count)
  expect(cues[0].text).toBe("And so my fellow\nAmericans, ask not")
  for (const cue of cues) for (const line of cue.text.split("\n")) expect(line.length <= 20 || !line.includes(" ")).toBe(true)
  const vtt = await downloadFrom(page, () => page.getByRole("button", { name: "WebVTT", exact: true }).click())
  expect(vtt.name).toBe("jfk.vtt")
  expect(vtt.text.startsWith("WEBVTT\n\n")).toBe(true)
  expect(parseSubtitles(vtt.text)).toEqual(cues)

  expectNoUploads(traffic, baseURL!)
})

/* ------------------------------------------------------- burned-in captions */

const SRT = "1\n00:00:00,500 --> 00:00:01,500\nHELLO WORLD\n\n2\n00:00:02,000 --> 00:00:02,600\nBYE\n"
const YELLOW = "#ffeb3b"

/** A solid blue video with sound, made in the page. */
const blueVideo = (page: Page, seconds = 3, size = { width: 640, height: 360 }) =>
  makeVideo(page, { container: "mp4", video: "avc", audio: "opus", ...size, seconds, fps: 30, pattern: "solid", color: "#0000ff" })

/** Opens a video in Automatic Subtitles with two cues from an SRT file. */
async function openWithCues(page: Page, buffer: Buffer) {
  await page.getByLabel("Choose a video").setInputFiles({ name: "clip.mp4", mimeType: "video/mp4", buffer })
  await expect(page.getByTestId("video-preview")).toBeVisible()
  await page.getByLabel("Choose a subtitle file").setInputFiles({ name: "clip.srt", mimeType: "application/x-subrip", buffer: Buffer.from(SRT) })
  await expect(page.getByTestId("cue-list").getByRole("listitem")).toHaveCount(2)
}

const dark = ([r, g, b]: [number, number, number]) => r < 50 && g < 50 && b < 110
const blue = ([r, g, b]: [number, number, number]) => r < 60 && g < 60 && b > 190
const yellow = ([r, g, b]: [number, number, number]) => r > 180 && g > 170 && b < 130

test("burned-in captions keep the video's size and length, and show the cue's colour and box only while it's on", async ({ page, context }) => {
  test.setTimeout(180_000)
  await serveMediabunny(context)
  await page.goto("/tools/auto-subtitles")
  await expect(page.getByTestId("burn-in-planned")).toHaveCount(0)
  await openWithCues(page, await blueVideo(page))
  await expect(page.getByTestId("cue-list")).toContainText("HELLO WORLD")

  const burn = page.getByTestId("burn-captions")
  await burn.getByLabel("Text size").fill("10")
  await burn.getByRole("button", { name: `Text colour ${YELLOW}` }).click()
  await expect(burn.getByRole("button", { name: "MP4" })).toHaveAttribute("aria-pressed", "true")
  // The preview shows the same style.
  await page.getByRole("button", { name: "Play from cue 1" }).click()
  await expect(page.getByTestId("caption-overlay")).toContainText("HELLO WORLD")
  await page.getByTestId("video-preview").evaluate((video: HTMLVideoElement) => video.pause())
  await expect(page.getByTestId("caption-overlay").locator("p")).toHaveCSS("color", "rgb(255, 235, 59)")

  await burn.getByRole("button", { name: "Burn captions into video" }).click()
  const result = burn.getByTestId("burn-result")
  await expect(result).toBeVisible({ timeout: 120_000 })
  await expect(result).toContainText("clip-captioned.mp4 · 640×360")
  const mp4 = await downloadFrom(page, () => result.getByRole("button", { name: "Download MP4" }).click())
  expect(mp4.name).toBe("clip-captioned.mp4")
  expect(mp4.bytes.subarray(4, 8).toString("latin1")).toBe("ftyp")
  const info = await probe(page, mp4.bytes)
  expect(info.video).toMatchObject({ codec: "avc", width: 640, height: 360 })
  expect(info.audio?.codec).toBe("aac")
  expect(info.duration).toBeCloseTo(3, 1)

  // Where the box and the text line are, from the same layout the renderer uses (width doesn't matter here).
  const layout = layoutCaption("HELLO WORLD", { ...DEFAULT_CAPTION_STYLE, fontSize: 0.1 }, { width: 640, height: 360 }, () => 100)!
  const box = layout.box!
  const textRow = Math.round(layout.lines[0].baseline - layout.fontPx * 0.35)
  const row: [number, number][] = Array.from({ length: 120 }, (_, index) => [200 + index * 2, textRow])
  const points: [number, number][] = [[320, box.y + 3], [320, box.y + box.height - 3], [320, 120], ...row]
  for (const [time, cue] of [[1, true], [1.8, false], [2.3, true], [2.8, false]] as const) {
    const [top, bottom, above, ...line] = await pixelsAt(page, mp4.bytes, time, points)
    expect(blue(above), `above the box at ${time}s: ${above}`).toBe(true)
    if (cue) {
      expect(dark(top) && dark(bottom), `box at ${time}s: ${top} ${bottom}`).toBe(true)
      expect(line.some(yellow), `caption colour at ${time}s`).toBe(true)
    } else {
      expect(blue(top) && blue(bottom), `no box at ${time}s: ${top} ${bottom}`).toBe(true)
      expect(line.every(blue), `no caption at ${time}s`).toBe(true)
    }
  }

  // WebM, at the top, without a box: the text is outlined and the frame around it untouched.
  await burn.getByRole("button", { name: "WebM" }).click()
  await burn.getByRole("button", { name: "Top" }).click()
  await burn.getByRole("switch", { name: /^Background box/ }).click()
  await expect(result).toHaveCount(0)
  await burn.getByRole("button", { name: "Burn captions into video" }).click()
  await expect(result).toBeVisible({ timeout: 120_000 })
  const webm = await downloadFrom(page, () => result.getByRole("button", { name: "Download WebM" }).click())
  expect(webm.name).toBe("clip-captioned.webm")
  expect(webm.bytes.subarray(0, 4).toString("hex")).toBe("1a45dfa3")
  const webmInfo = await probe(page, webm.bytes)
  expect(webmInfo.video).toMatchObject({ codec: "vp9", width: 640, height: 360 })
  expect(webmInfo.audio?.codec).toBe("opus")
  expect(webmInfo.duration).toBeCloseTo(3, 1)
  const topLayout = layoutCaption("HELLO WORLD", { ...DEFAULT_CAPTION_STYLE, fontSize: 0.1, position: "top", background: false }, { width: 640, height: 360 }, () => 100)!
  const topRow = Math.round(topLayout.lines[0].baseline - topLayout.fontPx * 0.35)
  const topPoints: [number, number][] = [[320, 12], [320, 300], ...Array.from({ length: 120 }, (_, index) => [200 + index * 2, topRow] as [number, number])]
  const [edge, bottomArea, ...topLine] = await pixelsAt(page, webm.bytes, 1, topPoints)
  expect(blue(edge) && blue(bottomArea), `${edge} ${bottomArea}`).toBe(true)
  expect(topLine.some(yellow)).toBe(true)
  expect(topLine.some(dark), "the outline").toBe(true)
})

test("burning captions can be cancelled, and a browser without WebCodecs is told so", async ({ page, context }) => {
  test.setTimeout(180_000)
  await serveMediabunny(context)
  await page.goto("/tools/auto-subtitles")
  const small = await blueVideo(page, 1)
  await openWithCues(page, await blueVideo(page, 20, { width: 1280, height: 720 }))
  const burn = page.getByTestId("burn-captions")
  await burn.getByRole("button", { name: "Burn captions into video" }).click()
  await expect(burn.getByRole("progressbar", { name: "Burning captions" })).toBeVisible()
  await burn.getByRole("button", { name: "Cancel" }).click()
  await expect(burn.getByRole("status")).toHaveText("Stopped. No video was made.")
  await expect(burn.getByTestId("burn-result")).toHaveCount(0)
  await expect(burn.getByRole("button", { name: "Burn captions into video" })).toBeEnabled()

  const bare = await context.newPage()
  await bare.addInitScript(() => {
    for (const name of ["VideoEncoder", "VideoDecoder", "AudioEncoder", "AudioDecoder"]) Reflect.deleteProperty(window, name)
  })
  await bare.goto("/tools/auto-subtitles")
  await openWithCues(bare, small)
  const unsupported = bare.getByTestId("burn-captions").getByRole("alert")
  await expect(unsupported).toContainText("This browser can’t burn captions in: it needs WebCodecs")
  await expect(bare.getByTestId("burn-captions").getByRole("button", { name: "Burn captions into video" })).toHaveCount(0)
  await bare.close()
})

/** A 3-second voice-like test signal: a second of noise only, then a buzzy 140 Hz "vowel" pulsing at 4 Hz, all with hiss. */
function noisyVoice(rate = 48_000) {
  const samples = new Float32Array(rate * 3)
  let seed = 7
  const random = () => ((seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648) / 2_147_483_648) - 0.5
  for (let index = 0; index < samples.length; index++) {
    const t = index / rate
    let voice = 0
    if (t >= 1) {
      for (let harmonic = 1; harmonic <= 12; harmonic++) voice += Math.sin(2 * Math.PI * 140 * harmonic * t) / harmonic
      voice *= 0.25 * (0.5 + 0.5 * Math.sin(2 * Math.PI * 4 * t))
    }
    samples[index] = voice + random() * 0.1
  }
  return samples
}

test("Noise Reduction lowers the noise, keeps the length, and the strength blends the original back", async ({ page, context, baseURL }) => {
  test.setTimeout(120_000)
  const traffic = await watchNetwork(context)
  const rate = 48_000
  const input = noisyVoice(rate)
  await page.goto("/tools/noise-reduction")
  await page.getByLabel("Choose a recording").setInputFiles({ name: "interview.wav", mimeType: "audio/wav", buffer: Buffer.from(encodeWav([input], rate)) })
  await page.getByRole("button", { name: "Reduce noise" }).click()
  await expect(page.getByTestId("noise-stats")).toBeVisible({ timeout: 60_000 })
  await expect(page.getByRole("button", { name: "Before (original)" })).toBeVisible()
  await expect(page.getByRole("button", { name: "After (cleaned)" })).toHaveAttribute("aria-pressed", "true")
  await page.getByRole("button", { name: "Before (original)" }).click()
  await expect(page.getByRole("button", { name: "Before (original)" })).toHaveAttribute("aria-pressed", "true")

  const cleaned = await downloadFrom(page, () => page.getByRole("button", { name: "Download WAV" }).click())
  expect(cleaned.name).toBe("interview-clean.wav")
  const wav = decodeWav(cleaned.bytes)
  expect(wav.sampleRate).toBe(rate)
  expect(wav.channels.length).toBe(1)
  expect(wav.channels[0].length).toBe(input.length)
  const out = wav.channels[0]
  const noiseBefore = rms(input, 0, rate)
  const noiseAfter = rms(out, Math.round(rate * 0.1), rate)
  expect(20 * Math.log10(noiseAfter / noiseBefore)).toBeLessThan(-10)
  expect(noiseFloor(out, rate)).toBeLessThan(noiseFloor(input, rate) / 3)

  // At 0% strength the download is the original.
  await page.getByLabel("Strength").fill("0")
  await expect(page.getByTestId("noise-stats")).toContainText(/(-?\d+) dB → \1 dB/)
  const dry = decodeWav((await downloadFrom(page, () => page.getByRole("button", { name: "Download WAV" }).click())).bytes).channels[0]
  expect(dry.length).toBe(input.length)
  let error = 0
  for (let index = 0; index < dry.length; index++) error = Math.max(error, Math.abs(dry[index] - input[index]))
  expect(error).toBeLessThan(1e-3)

  expectNoUploads(traffic, baseURL!)
  expect([...traffic.hf, ...traffic.probes]).toEqual([])
})

test("Noise Reduction keeps stereo, cleaning each channel on its own, and saves WAV, FLAC, M4A, MP3 and OGG", async ({ page, context, baseURL }) => {
  test.setTimeout(180_000)
  await serveMediabunny(context)
  const traffic = await watchNetwork(context)
  const rate = 48_000
  // Left: the voice over hiss. Right: hiss only, at another seed, so a copied channel would show.
  const left = noisyVoice(rate)
  const right = new Float32Array(left.length)
  let seed = 99
  for (let index = 0; index < right.length; index++) right[index] = (((seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648) / 2_147_483_648) - 0.5) * 0.1
  await page.goto("/tools/noise-reduction")
  await expect(page.locator("main")).not.toContainText("planned")
  await page.getByLabel("Choose a recording").setInputFiles({ name: "duet.wav", mimeType: "audio/wav", buffer: Buffer.from(encodeWav([left, right], rate)) })
  await expect(page.getByLabel("Save as")).toHaveValue("source")
  await expect(page.getByLabel("Save as").locator("option").first()).toHaveText("Same as the original (WAV)")
  await page.getByRole("button", { name: "Reduce noise" }).click()
  await expect(page.getByTestId("noise-stats")).toContainText("stereo", { timeout: 60_000 })

  const wav = await downloadFrom(page, () => page.getByRole("button", { name: "Download WAV" }).click())
  expect(wav.name).toBe("duet-clean.wav")
  const decoded = decodeWav(wav.bytes)
  expect(decoded.sampleRate).toBe(rate)
  expect(decoded.channels.length).toBe(2)
  for (const channel of decoded.channels) expect(channel.length).toBe(left.length)
  const [outLeft, outRight] = decoded.channels
  // Both channels lose their hiss; the voice stays on the left only.
  expect(20 * Math.log10(rms(outLeft, Math.round(rate * 0.1), rate) / rms(left, 0, rate))).toBeLessThan(-10)
  expect(20 * Math.log10(rms(outRight, rate, 3 * rate) / rms(right, rate, 3 * rate))).toBeLessThan(-10)
  expect(rms(outLeft, rate, 3 * rate)).toBeGreaterThan(rms(outRight, rate, 3 * rate) * 5)

  const formats = [
    { value: "flac", button: "Download FLAC", name: "duet-clean.flac", magic: (bytes: Buffer) => bytes.subarray(0, 4).toString("latin1") === "fLaC", codec: "flac" },
    { value: "m4a", button: "Download M4A", name: "duet-clean.m4a", magic: (bytes: Buffer) => bytes.subarray(4, 8).toString("latin1") === "ftyp", codec: "aac" },
    { value: "mp3", button: "Download MP3", name: "duet-clean.mp3", magic: (bytes: Buffer) => bytes.subarray(0, 3).toString("latin1") === "ID3" || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0), codec: "mp3" },
    { value: "ogg", button: "Download OGG", name: "duet-clean.ogg", magic: (bytes: Buffer) => bytes.subarray(0, 4).toString("latin1") === "OggS", codec: "opus" },
    { value: "wav", button: "Download WAV", name: "duet-clean.wav", magic: (bytes: Buffer) => bytes.subarray(0, 4).toString("latin1") === "RIFF" && bytes.subarray(8, 12).toString("latin1") === "WAVE", codec: "pcm-s16" },
  ]
  for (const format of formats) {
    await page.getByLabel("Save as").selectOption(format.value)
    const file = await downloadFrom(page, () => page.getByRole("button", { name: format.button }).click())
    expect(file.name).toBe(format.name)
    expect(format.magic(file.bytes), `${format.value} magic bytes: ${file.bytes.subarray(0, 12).toString("hex")}`).toBe(true)
    const info = await probe(page, file.bytes)
    expect(info.audio, format.value).toMatchObject({ codec: format.codec, channels: 2, sampleRate: rate })
    expect(info.duration, format.value).toBeGreaterThan(2.9)
    expect(info.duration, format.value).toBeLessThan(3.1)
  }
  await expect(alert(page)).toHaveCount(0)
  expectNoUploads(traffic, baseURL!)
})

test("the speech pages fit a phone screen without sideways scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  for (const path of ["/tools/speech-to-text", "/tools/auto-subtitles", "/tools/noise-reduction", "/audio", "/video"]) {
    await page.goto(path)
    await expect(page.locator("h1").first()).toBeVisible()
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow, path).toBeLessThanOrEqual(0)
  }
})
