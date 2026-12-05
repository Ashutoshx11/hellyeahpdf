import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { expect, test, type Page } from "./support/test"

import { makeWav } from "./support/audio"
import { audioStats, colourName, makeVideo, pixelsAt, probe, serveMediabunny, type VideoSpec } from "./support/media"

// The editing tools (Trim & Crop, Change Speed, Social Formats, Merge) on real files: clips are made in the page by
// Mediabunny, results are read back the same way (duration, size, tracks) and checked pixel by pixel on a test
// pattern of four flat colours: red top left, green top right, blue bottom left, white bottom right.

declare global {
  interface Window {
    __workers: Record<string, number>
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
    const NativeWorker = window.Worker
    window.Worker = class extends NativeWorker {
      private label: string
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options)
        this.label = options?.name ?? "unnamed"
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
  await page.waitForFunction(() => {
    const input = document.querySelector('input[aria-label="Choose videos"]')
    return Boolean(input && Object.keys(input).some((key) => key.startsWith("__reactProps")))
  })
}

const MIME = { mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime", mkv: "video/x-matroska" } as const

async function video(page: Page, name: string, spec: VideoSpec) {
  return { name, buffer: await makeVideo(page, spec), mimeType: MIME[spec.container] }
}

async function add(page: Page, files: { name: string; buffer: Buffer; mimeType?: string }[]) {
  await page.locator('input[aria-label="Choose videos"]').setInputFiles(files.map((file) => ({ mimeType: "application/octet-stream", ...file })))
  await expect(page.locator("li[data-video-status]")).toHaveCount(files.length)
}

const row = (page: Page, name: string) => page.locator(`li[data-video-name="${name}"]`)
const workers = (page: Page) => page.evaluate(() => window.__workers["hellyeah-media"] ?? 0)

async function downloadFrom(page: Page, click: () => Promise<void>) {
  const [download] = await Promise.all([page.waitForEvent("download"), click()])
  return { name: download.suggestedFilename(), bytes: new Uint8Array(await readFile((await download.path())!)) }
}

const QUADRANTS = { container: "mp4", video: "avc", audio: "opus", width: 640, height: 360, seconds: 3, fps: 30, pattern: "quadrants" } as const satisfies VideoSpec

test("trim & crop: an exact cut of a cropped part, then turned, then a fast keyframe cut", async ({ page }) => {
  test.setTimeout(120_000)
  await open(page, "/tools/trim-video")
  const source = await video(page, "clip.mp4", QUADRANTS)
  await add(page, [source])
  await expect(row(page, "clip.mp4")).toHaveAttribute("data-video-status", "ready")
  await expect(page.getByRole("slider", { name: "In point" })).toBeVisible()

  // The red quadrant, from 0.5 s to 2 s.
  await page.getByLabel("In (seconds)").fill("0.5")
  await page.getByLabel("Out (seconds)").fill("2")
  await page.getByLabel("Width", { exact: true }).fill("320")
  await page.getByLabel("Height", { exact: true }).fill("180")
  await expect(page.getByTestId("trim-range")).toContainText("1.50 s")
  await expect(page.getByTestId("trim-summary")).toContainText("Output 320×180")
  // Cropping rules out a keyframe cut, and the page says why.
  await expect(page.getByRole("button", { name: "Fast (keyframes)" })).toBeDisabled()
  await expect(page.getByTestId("engine-note")).toContainText("Hardware (WebCodecs)")
  await page.getByRole("button", { name: "Export 1 video" }).click()
  await expect(row(page, "clip.mp4")).toHaveAttribute("data-video-status", "done", { timeout: 60_000 })
  await expect(page.getByTestId("edit-result")).toBeVisible()
  const cut = await downloadFrom(page, () => page.getByRole("button", { name: "Download clip-trimmed.mp4" }).click())
  expect(cut.name).toBe("clip-trimmed.mp4")
  const info = await probe(page, cut.bytes)
  expect(info.video).toMatchObject({ codec: "avc", width: 320, height: 180 })
  expect(info.audio?.codec).toBe("aac")
  expect(info.duration).toBeGreaterThan(1.4)
  expect(info.duration).toBeLessThan(1.6)
  expect((await pixelsAt(page, cut.bytes, 0.5, [[10, 10], [160, 90], [310, 170]])).map(colourName)).toEqual(["red", "red", "red"])

  // The whole picture turned a quarter right: portrait, with red now top right and blue top left.
  await page.getByRole("button", { name: "Reset crop" }).click()
  await page.getByRole("button", { name: "Rotate right" }).click()
  await expect(page.getByTestId("turn-state")).toContainText("Turned 90°")
  await expect(page.getByTestId("trim-summary")).toContainText("Output 360×640")
  await expect(page.getByTestId("frame-preview")).toBeVisible()
  await page.getByRole("button", { name: "Export 1 video" }).click()
  await expect(row(page, "clip.mp4")).toHaveAttribute("data-video-status", "done", { timeout: 60_000 })
  const turned = await downloadFrom(page, () => page.getByRole("button", { name: "Download clip-trimmed.mp4" }).click())
  const turnedInfo = await probe(page, turned.bytes)
  expect(turnedInfo.video).toMatchObject({ width: 360, height: 640 })
  expect((await pixelsAt(page, turned.bytes, 0.5, [[270, 100], [90, 100], [270, 540], [90, 540]])).map(colourName)).toEqual(["red", "blue", "green", "white"])

  // Flipped left to right as well: red comes back to the left.
  await page.getByRole("button", { name: "Flip horizontally" }).click()
  await page.getByRole("button", { name: "Export 1 video" }).click()
  await expect(row(page, "clip.mp4")).toHaveAttribute("data-video-status", "done", { timeout: 60_000 })
  const flipped = await downloadFrom(page, () => page.getByRole("button", { name: "Download clip-trimmed.mp4" }).click())
  expect((await pixelsAt(page, flipped.bytes, 0.5, [[90, 100], [270, 100]])).map(colourName)).toEqual(["red", "blue"])

  // A plain cut can copy packets. The fixture has a keyframe every second, so 1.3 s starts at 1.0 s.
  await page.getByRole("button", { name: "Flip horizontally" }).click()
  await page.getByRole("button", { name: "Rotate left" }).click()
  await page.getByLabel("In (seconds)").fill("1.3")
  await page.getByLabel("Out (seconds)").fill("2.5")
  await page.getByRole("button", { name: "Fast (keyframes)" }).click()
  await expect(page.getByTestId("trim-summary")).toContainText("starts at the last keyframe")
  await page.getByRole("button", { name: "Export 1 video" }).click()
  await expect(row(page, "clip.mp4")).toHaveAttribute("data-video-status", "done", { timeout: 60_000 })
  await expect(row(page, "clip.mp4")).toContainText("copied from the keyframe at 0:01.0")
  const fast = await downloadFrom(page, () => page.getByRole("button", { name: "Download clip-trimmed.mp4" }).click())
  const fastInfo = await probe(page, fast.bytes)
  expect(fastInfo.video).toMatchObject({ codec: "avc", width: 640, height: 360 })
  expect(fastInfo.duration).toBeGreaterThan(1.4)
  expect(fastInfo.duration).toBeLessThan(1.6)
  // Copied, not re-encoded: about half of the 3 s, 6 Mb/s source.
  expect(fast.bytes.length).toBeGreaterThan(source.buffer.length * 0.35)
  expect(await workers(page)).toBe(0)
})

test("trim: sound that starts after the picture stays in sync when the cut starts before it", async ({ page }) => {
  test.setTimeout(90_000)
  await open(page, "/tools/trim-video")
  // A tone from 1 s to 3 s over 3 s of picture: cut from 0.5 s, it must start 0.5 s into the result.
  await add(page, [await video(page, "late.mp4", { ...QUADRANTS, audioStart: 1 })])
  await expect(row(page, "late.mp4")).toHaveAttribute("data-video-status", "ready")
  await page.getByLabel("In (seconds)").fill("0.5")
  await expect(page.getByTestId("trim-range")).toContainText("Keeping 0:00.5")
  await page.getByRole("button", { name: "Export 1 video" }).click()
  await expect(row(page, "late.mp4")).toHaveAttribute("data-video-status", "done", { timeout: 60_000 })
  const cut = await downloadFrom(page, () => page.getByRole("button", { name: "Download late-trimmed.mp4" }).click())
  expect((await audioStats(page, cut.bytes, 0.05, 0.4)).rms).toBeLessThan(0.02)
  expect((await audioStats(page, cut.bytes, 0.6, 2.4)).rms).toBeGreaterThan(0.15)
})

test("trim & crop: the in/out handles step a frame with the arrow keys, and I/O set them at the playhead", async ({ page }) => {
  await open(page, "/tools/trim-video")
  await add(page, [await video(page, "steps.webm", { container: "webm", video: "vp9", audio: null, width: 320, height: 240, seconds: 2, fps: 25 })])
  await expect(row(page, "steps.webm")).toHaveAttribute("data-video-status", "ready")
  const inPoint = page.getByRole("slider", { name: "In point" })
  await inPoint.focus()
  await page.keyboard.press("ArrowRight")
  await page.keyboard.press("ArrowRight")
  await expect(inPoint).toHaveAttribute("aria-valuenow", "0.08")
  await page.keyboard.press("Shift+ArrowRight")
  await expect(inPoint).toHaveAttribute("aria-valuenow", "1.08")
  const playhead = page.getByRole("slider", { name: "Playhead" })
  await playhead.focus()
  await page.keyboard.press("Shift+ArrowRight")
  await page.keyboard.press(".")
  await expect(playhead).toHaveAttribute("aria-valuenow", "1.04")
  await page.keyboard.press("o")
  await expect(page.getByRole("slider", { name: "Out point" })).toHaveAttribute("aria-valuenow", "1.18")
  await page.keyboard.press("i")
  await expect(inPoint).toHaveAttribute("aria-valuenow", "1.04")
  await expect(page.getByTestId("trim-range")).toContainText("0.14 s")
})

test("change speed: 2× halves the length with the sound kept; 0.5× muted doubles it", async ({ page }) => {
  test.setTimeout(120_000)
  await open(page, "/tools/video-speed")
  await add(page, [await video(page, "walk.webm", { container: "webm", video: "vp9", audio: "opus", width: 320, height: 240, seconds: 2, fps: 30 })])
  await expect(row(page, "walk.webm")).toHaveAttribute("data-video-status", "ready")
  await page.getByRole("button", { name: "2×", exact: true }).click()
  await expect(page.getByTestId("speed-summary")).toContainText("0:02.0 → 0:01.0 at 2×")
  await page.getByRole("button", { name: "WebM", exact: true }).click()
  await page.getByRole("button", { name: "Change speed of 1 video" }).click()
  await expect(row(page, "walk.webm")).toHaveAttribute("data-video-status", "done", { timeout: 60_000 })
  const fast = await downloadFrom(page, () => page.getByRole("button", { name: "Download walk-2x.webm" }).click())
  const info = await probe(page, fast.bytes)
  expect(info.video).toMatchObject({ codec: "vp9", width: 320, height: 240 })
  expect(info.audio?.codec).toBe("opus")
  expect(info.duration).toBeGreaterThan(0.95)
  expect(info.duration).toBeLessThan(1.1)
  // The 440 Hz tone is twice as short but still 440 Hz (time-stretched, not sped up like a tape).
  const sound = await audioStats(page, fast.bytes, 0.2, 0.8)
  expect(sound.rms).toBeGreaterThan(0.15)
  expect(sound.frequency).toBeGreaterThan(425)
  expect(sound.frequency).toBeLessThan(455)

  await page.getByRole("button", { name: "0.5×", exact: true }).click()
  await page.getByRole("button", { name: "Mute" }).click()
  await page.getByRole("button", { name: "MP4", exact: true }).click()
  await page.getByRole("button", { name: "Change speed of 1 video" }).click()
  await expect(row(page, "walk.webm")).toHaveAttribute("data-video-status", "done", { timeout: 60_000 })
  const slow = await downloadFrom(page, () => page.getByRole("button", { name: "Download walk-0.5x.mp4" }).click())
  const slowInfo = await probe(page, slow.bytes)
  expect(slowInfo.audio).toBeNull()
  expect(slowInfo.duration).toBeGreaterThan(3.9)
  expect(slowInfo.duration).toBeLessThan(4.1)

  // A custom speed is kept as typed.
  await page.getByLabel("Custom speed").fill("1.35")
  await expect(page.getByTestId("speed-summary")).toContainText("at 1.35×")
})

test("social formats: a 9:16 crop around a focus point, then fitted on a colour and on a blur", async ({ page }) => {
  test.setTimeout(150_000)
  await open(page, "/tools/social-resize-video")
  await add(page, [await video(page, "wide.mp4", { ...QUADRANTS, seconds: 1 })])
  await expect(row(page, "wide.mp4")).toHaveAttribute("data-video-status", "ready")
  await expect(page.getByTestId("social-summary")).toContainText("1080×1920")
  // Slide the kept part all the way left: red above, blue below.
  const focus = page.getByTestId("focus-box")
  await focus.focus()
  for (let press = 0; press < 6; press++) await page.keyboard.press("Shift+ArrowLeft")
  await expect(focus).toHaveAttribute("aria-label", /0% across/)
  await page.getByRole("button", { name: "Reframe 1 video" }).click()
  await expect(row(page, "wide.mp4")).toHaveAttribute("data-video-status", "done", { timeout: 90_000 })
  const reel = await downloadFrom(page, () => page.getByRole("button", { name: "Download wide-reel.mp4" }).click())
  const reelInfo = await probe(page, reel.bytes)
  expect(reelInfo.video).toMatchObject({ width: 1080, height: 1920 })
  expect(reelInfo.audio?.codec).toBe("aac")
  expect((await pixelsAt(page, reel.bytes, 0.3, [[540, 400], [540, 1500], [1000, 900]])).map(colourName)).toEqual(["red", "blue", "red"])

  // Square, fitted on magenta: the picture keeps its shape with bars above and below.
  await page.getByRole("button", { name: /^Square/ }).click()
  await page.getByRole("button", { name: "Colour behind" }).click()
  await page.getByLabel("Background colour").evaluate((input: HTMLInputElement) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "#ff00ff")
    input.dispatchEvent(new Event("input", { bubbles: true }))
  })
  await page.getByRole("button", { name: "Reframe 1 video" }).click()
  await expect(row(page, "wide.mp4")).toHaveAttribute("data-video-status", "done", { timeout: 90_000 })
  const square = await downloadFrom(page, () => page.getByRole("button", { name: "Download wide-square.mp4" }).click())
  expect((await probe(page, square.bytes)).video).toMatchObject({ width: 1080, height: 1080 })
  // 640×360 fitted to 1080 wide is 607.5 tall, from y = 236 to 844.
  expect((await pixelsAt(page, square.bytes, 0.3, [[540, 100], [540, 1000], [270, 400], [810, 400], [270, 700]])).map(colourName)).toEqual(["magenta", "magenta", "red", "green", "blue"])

  // A blurred copy fills the bars instead: neither magenta nor black at the top.
  await page.getByRole("button", { name: "Blur behind" }).click()
  await page.getByRole("button", { name: "Reframe 1 video" }).click()
  await expect(row(page, "wide.mp4")).toHaveAttribute("data-video-status", "done", { timeout: 90_000 })
  const blurred = await downloadFrom(page, () => page.getByRole("button", { name: "Download wide-square.mp4" }).click())
  const [top] = await pixelsAt(page, blurred.bytes, 0.3, [[100, 60]])
  expect(colourName(top)).not.toBe("black")
  expect(colourName(top)).not.toBe("magenta")
})

test("merge: clips of different sizes, rates and with and without sound join in the chosen order", async ({ page }) => {
  test.setTimeout(150_000)
  await open(page, "/tools/merge-videos")
  const wide = await video(page, "wide.mp4", { ...QUADRANTS, seconds: 2 })
  const box = await video(page, "box.webm", { container: "webm", video: "vp9", audio: null, width: 320, height: 240, seconds: 1.5, fps: 24, pattern: "quadrants" })
  await add(page, [wide, box])
  await expect(page.locator('li[data-video-status="ready"]')).toHaveCount(2)
  await expect(row(page, "box.webm")).toContainText("no sound")

  // The box clip goes first: by keyboard on its handle.
  await page.getByRole("button", { name: /Reorder box\.webm/ }).focus()
  await page.keyboard.press("Alt+ArrowUp")
  await expect(page.getByRole("list", { name: "Clips in order" }).locator("li").first()).toHaveAttribute("data-video-name", "box.webm")
  // And back with the buttons, then again by drag and drop.
  await page.getByRole("button", { name: "Move box.webm down" }).click()
  await expect(page.getByRole("list", { name: "Clips in order" }).locator("li").first()).toHaveAttribute("data-video-name", "wide.mp4")
  await row(page, "box.webm").dragTo(row(page, "wide.mp4"))
  await expect(page.getByRole("list", { name: "Clips in order" }).locator("li").first()).toHaveAttribute("data-video-name", "box.webm")

  await page.getByRole("button", { name: "720p" }).click()
  await expect(page.getByTestId("merge-summary")).toContainText("2 clips, 0:03.5 in all, joined at 1280×720 and 30 fps")
  await expect(page.getByTestId("merge-summary")).toContainText("1 clip has no sound")
  await page.getByRole("button", { name: "Merge 2 videos" }).click()
  await expect(page.getByTestId("merge-result")).toBeVisible({ timeout: 90_000 })
  await expect(page.getByTestId("merge-result")).toContainText("1280×720")
  const merged = await downloadFrom(page, () => page.getByRole("button", { name: "Download", exact: true }).click())
  expect(merged.name).toBe("box-merged.mp4")
  const info = await probe(page, merged.bytes)
  expect(info.video).toMatchObject({ codec: "avc", width: 1280, height: 720 })
  // The silent clip got silence, so the whole video has a sound track.
  expect(info.audio).toMatchObject({ codec: "aac", channels: 2, sampleRate: 48_000 })
  expect(info.duration).toBeGreaterThan(3.4)
  expect(info.duration).toBeLessThan(3.65)
  // Silence while the silent clip plays, then the other clip's 440 Hz tone.
  expect((await audioStats(page, merged.bytes, 0.2, 1.3)).rms).toBeLessThan(0.01)
  const tone = await audioStats(page, merged.bytes, 1.8, 3.2)
  expect(tone.rms).toBeGreaterThan(0.15)
  expect(Math.abs(tone.frequency - 440)).toBeLessThan(15)
  // 4:3 into 16:9 is pillarboxed: black bars left and right, the picture between x = 160 and 1120.
  expect((await pixelsAt(page, merged.bytes, 0.5, [[60, 360], [1220, 360], [400, 180], [880, 540]])).map(colourName)).toEqual(["black", "black", "red", "white"])
  // Then the 16:9 clip fills the frame.
  expect((await pixelsAt(page, merged.bytes, 2.5, [[60, 60], [1220, 660]])).map(colourName)).toEqual(["red", "white"])
  expect(await workers(page)).toBe(0)

  // The order and the result survive a reload.
  await page.reload()
  await expect(page.getByRole("list", { name: "Clips in order" }).locator("li").first()).toHaveAttribute("data-video-name", "box.webm")
  await expect(page.getByTestId("merge-result")).toContainText("1280×720")
})

test("cancel stops an edit or a merge at once and frees the worker", async ({ page }) => {
  test.setTimeout(120_000)
  await open(page, "/tools/video-speed")
  const long = await video(page, "long.webm", { container: "webm", video: "vp9", audio: "opus", width: 1280, height: 720, seconds: 6, fps: 30 })
  await add(page, [long])
  await expect(row(page, "long.webm")).toHaveAttribute("data-video-status", "ready")
  await page.getByRole("button", { name: "0.25×", exact: true }).click()
  await page.getByRole("button", { name: "Change speed of 1 video" }).click()
  await expect(row(page, "long.webm")).toHaveAttribute("data-video-status", "working")
  await expect.poll(() => workers(page)).toBe(1)
  await page.getByRole("button", { name: "Cancel" }).click()
  await expect(row(page, "long.webm")).toHaveAttribute("data-video-status", "ready")
  await expect(page.getByRole("status").filter({ hasText: "Stopped." })).toBeVisible()
  await expect.poll(() => workers(page)).toBe(0)

  await open(page, "/tools/merge-videos")
  await add(page, [{ ...long, name: "a.webm" }, { ...long, name: "b.webm" }])
  await expect(page.locator('li[data-video-status="ready"]')).toHaveCount(2)
  await page.getByRole("button", { name: "Merge 2 videos" }).click()
  await expect(page.getByRole("progressbar", { name: "Merge progress" })).toBeVisible()
  await expect.poll(() => workers(page)).toBe(1)
  await page.getByRole("button", { name: "Cancel" }).click()
  await expect(page.getByRole("status").filter({ hasText: "Stopped. Nothing was saved" })).toBeVisible()
  await expect.poll(() => workers(page)).toBe(0)
  await expect(page.getByRole("button", { name: "Merge 2 videos" })).toBeEnabled()
})

test("merge: an empty file and a sound-only file are turned down where you can see them", async ({ page }) => {
  test.setTimeout(90_000)
  await open(page, "/tools/merge-videos")
  const clip = await video(page, "clip.webm", { container: "webm", video: "vp9", audio: "opus", width: 320, height: 240, seconds: 1, fps: 24 })
  await page.locator('input[aria-label="Choose videos"]').setInputFiles([
    { ...clip, name: "a.webm" },
    { ...clip, name: "b.webm" },
    { name: "song.wav", buffer: makeWav([{ seconds: 1, amplitude: 0.3 }]), mimeType: "audio/wav" },
    { name: "blank.mp4", buffer: Buffer.alloc(0), mimeType: "video/mp4" },
  ])
  // The empty file is skipped with a message, not dropped silently.
  await expect(page.getByRole("alert").filter({ hasText: "1 empty file was skipped." })).toBeVisible()
  await expect(page.locator("li[data-video-status]")).toHaveCount(3)
  await expect(row(page, "blank.mp4")).toHaveCount(0)
  // The sound-only file says why it can't be a clip, and every count agrees it isn't one.
  await expect(row(page, "song.wav")).toHaveAttribute("data-video-status", "failed")
  await expect(row(page, "song.wav")).toContainText("This file has no video track.")
  await expect(page.locator('li[data-video-status="ready"]')).toHaveCount(2)
  await expect(page.getByTestId("merge-count")).toContainText("2 videos")
  await expect(page.getByTestId("merge-count")).toContainText("1 can’t be merged")
  await expect(page.getByTestId("merge-summary")).toContainText("2 clips")
  await expect(page.getByRole("button", { name: "Merge 2 videos" })).toBeEnabled()
  // Without it, the header has nothing to explain.
  await page.getByRole("button", { name: "Remove song.wav" }).click()
  await expect(page.getByTestId("merge-count")).not.toContainText("can’t be merged")
})

test("a file that isn't a video gets a clear message, without downloading ffmpeg", async ({ page }) => {
  await open(page, "/tools/trim-video")
  await add(page, [{ name: "notes.mp4", buffer: Buffer.from("these are not the frames you are looking for ".repeat(40)), mimeType: "video/mp4" }])
  await expect(row(page, "notes.mp4")).toHaveAttribute("data-video-status", "failed")
  await expect(row(page, "notes.mp4")).toContainText("isn’t a video or audio file")
  // Only the row's message: the player doesn't also offer to process it.
  await expect(page.getByText("can still process it")).toHaveCount(0)
  await expect(page.getByLabel("Preview of notes.mp4")).toHaveCount(0)
  expect(await page.evaluate(() => performance.getEntriesByType("resource").some((entry) => entry.name.includes("/ffmpeg/")))).toBe(false)

  await open(page, "/tools/merge-videos")
  await add(page, [{ name: "list.webm", buffer: Buffer.from("not a video at all ".repeat(50)), mimeType: "video/webm" }])
  await expect(row(page, "list.webm")).toContainText("isn’t a video or audio file")
  await expect(page.getByText("can still process it")).toHaveCount(0)
  await expect(page.getByRole("button", { name: "Add two or more videos" })).toBeDisabled()
})

test("tool memory: crops, ranges and settings survive leaving the page and a reload", async ({ page }) => {
  await open(page, "/tools/trim-video")
  await add(page, [await video(page, "keep.webm", { container: "webm", video: "vp9", audio: null, width: 320, height: 240, seconds: 2, fps: 24 })])
  await expect(row(page, "keep.webm")).toHaveAttribute("data-video-status", "ready")
  await page.getByLabel("In (seconds)").fill("0.4")
  await page.getByRole("button", { name: "1:1" }).click()
  await page.getByRole("button", { name: "Rotate right" }).click()
  await page.getByRole("button", { name: "WebM", exact: true }).click()
  await expect(page.getByTestId("trim-summary")).toContainText("Output 240×240")

  await page.getByRole("navigation", { name: "Studios" }).getByRole("link", { name: "Home", exact: true }).click()
  await expect(page).toHaveURL(/\/dashboard$/)
  await page.goBack()
  await expect(row(page, "keep.webm")).toHaveAttribute("data-video-status", "ready")
  await expect(page.getByTestId("trim-range")).toContainText("Keeping 0:00.4")
  await expect(page.getByTestId("turn-state")).toContainText("Turned 90°")
  await expect(page.getByRole("button", { name: "1:1" })).toHaveAttribute("aria-pressed", "true")
  await expect(page.getByRole("button", { name: "WebM", exact: true })).toHaveAttribute("aria-pressed", "true")

  await page.reload()
  await expect(row(page, "keep.webm")).toHaveAttribute("data-video-status", "ready")
  await expect(page.getByTestId("trim-range")).toContainText("Keeping 0:00.4")
  await expect(page.getByTestId("trim-summary")).toContainText("Output 240×240")

  // Social Formats keeps its preset and focus too.
  await open(page, "/tools/social-resize-video")
  await page.getByRole("button", { name: /^YouTube/ }).click()
  // The setting is written to IndexedDB straight away; wait for that write to land before reloading.
  await expect.poll(() => page.evaluate(() => new Promise<string>((resolve) => {
    const open = indexedDB.open("hell-yeah-pdf-tools")
    open.onsuccess = () => {
      const read = open.result.transaction("state").objectStore("state").get("video-social:options")
      read.onsuccess = () => { resolve(JSON.stringify(read.result ?? null)); open.result.close() }
      read.onerror = () => { resolve("null"); open.result.close() }
    }
    open.onerror = () => resolve("null")
  }))).toMatch(/youtube/i)
  await page.reload()
  await expect(page.getByRole("button", { name: /^YouTube/ })).toHaveAttribute("aria-pressed", "true")
})

test("trim & crop through the compatibility engine: an AVI is cut and cropped by ffmpeg's filters", async ({ page }) => {
  test.setTimeout(180_000)
  await open(page, "/tools/trim-video")
  await add(page, [{ name: "tiny.avi", buffer: await readFile(join(__dirname, "../fixtures/video/tiny.avi")), mimeType: "video/x-msvideo" }])
  await expect(row(page, "tiny.avi")).toHaveAttribute("data-video-status", "ready", { timeout: 90_000 })
  await page.getByLabel("Out (seconds)").fill("1")
  await page.getByLabel("Width", { exact: true }).fill("160")
  await page.getByLabel("Height", { exact: true }).fill("120")
  await expect(page.getByTestId("engine-note")).toContainText("Compatibility (ffmpeg)")
  await page.getByRole("button", { name: "Export 1 video" }).click()
  await expect(row(page, "tiny.avi")).toHaveAttribute("data-video-status", "done", { timeout: 120_000 })
  await expect(row(page, "tiny.avi").locator("[data-path]")).toHaveAttribute("data-path", "ffmpeg")
  const out = await downloadFrom(page, () => page.getByRole("button", { name: "Download tiny-trimmed.mp4" }).click())
  const info = await probe(page, out.bytes)
  expect(info.video).toMatchObject({ codec: "avc", width: 160, height: 120 })
  expect(info.duration).toBeGreaterThan(0.9)
  expect(info.duration).toBeLessThan(1.15)
})

test("merge through the compatibility engine: an AVI and a WebM joined by ffmpeg's concat filter", async ({ page }) => {
  test.setTimeout(240_000)
  await open(page, "/tools/merge-videos")
  const avi = { name: "tiny.avi", buffer: await readFile(join(__dirname, "../fixtures/video/tiny.avi")), mimeType: "video/x-msvideo" }
  await add(page, [avi, await video(page, "after.webm", { container: "webm", video: "vp9", audio: null, width: 640, height: 360, seconds: 1, fps: 30, pattern: "quadrants" })])
  await expect(page.locator('li[data-video-status="ready"]')).toHaveCount(2, { timeout: 90_000 })
  await expect(page.getByTestId("engine-note")).toContainText("Compatibility (ffmpeg)")
  const summary = await page.getByTestId("merge-summary").textContent()
  const total = Number(summary!.match(/0:0(\d\.\d) in all/)![1])
  await page.getByRole("button", { name: "Merge 2 videos" }).click()
  await expect(page.getByTestId("merge-result")).toBeVisible({ timeout: 180_000 })
  await expect(page.getByTestId("merge-result").locator("[data-path]")).toHaveAttribute("data-path", "ffmpeg")
  const merged = await downloadFrom(page, () => page.getByRole("button", { name: "Download", exact: true }).click())
  const info = await probe(page, merged.bytes)
  // The first clip sets the size: the AVI's 320×240, with the 16:9 clip letterboxed into it.
  expect(info.video).toMatchObject({ codec: "avc", width: 320, height: 240 })
  expect(info.audio?.codec).toBe("aac")
  expect(Math.abs(info.duration - total)).toBeLessThan(0.15)
  expect((await pixelsAt(page, merged.bytes, total - 0.5, [[160, 10], [80, 80], [240, 160]])).map(colourName)).toEqual(["black", "red", "white"])
})
