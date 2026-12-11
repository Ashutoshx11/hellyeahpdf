import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { GIFEncoder } from "gifenc"
import { expect, test, type Page } from "./support/test"

import { audioStats, colourName, makeVideo, pixelsAt, probe, serveMediabunny, type VideoSpec } from "./support/media"

// Mute, Reverse, Loop and GIF to MP4. Clips are made in the page (support/media.ts); the "thirds" pattern is red,
// then green, then blue, so the order of time in a result can be read from its colours.

const errors = new WeakMap<Page, string[]>()

test.beforeEach(async ({ page, context }) => {
  const list: string[] = []
  errors.set(page, list)
  page.on("pageerror", (error) => list.push(error.message))
  await serveMediabunny(context)
})

test.afterEach(async ({ page }) => expect(errors.get(page)).toEqual([]))

async function open(page: Page, path: string, noun = "videos") {
  await page.goto(path)
  await page.waitForFunction((label) => {
    const input = document.querySelector(`input[aria-label="${label}"]`)
    return Boolean(input && Object.keys(input).some((key) => key.startsWith("__reactProps")))
  }, `Choose ${noun}`)
}

const MIME = { mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime", mkv: "video/x-matroska" } as const

async function video(page: Page, name: string, spec: VideoSpec) {
  return { name, buffer: await makeVideo(page, spec), mimeType: MIME[spec.container] }
}

async function add(page: Page, files: { name: string; buffer: Buffer; mimeType: string }[], noun = "videos") {
  await page.locator(`input[aria-label="Choose ${noun}"]`).setInputFiles(files)
  await expect(page.locator("li[data-video-status]")).toHaveCount(files.length)
  await expect(page.locator('li[data-video-status="probing"]')).toHaveCount(0, { timeout: 90_000 })
}

const row = (page: Page, name: string) => page.locator(`li[data-video-name="${name}"]`)

async function downloadFrom(page: Page, click: () => Promise<void>) {
  const [download] = await Promise.all([page.waitForEvent("download"), click()])
  return { name: download.suggestedFilename(), bytes: new Uint8Array(await readFile((await download.path())!)) }
}

const colourAt = async (page: Page, bytes: Uint8Array, time: number) => colourName((await pixelsAt(page, bytes, time, [[40, 30]]))[0])

test("mute: the sound is gone, the picture is copied, and a silent video is turned down", async ({ page }) => {
  await open(page, "/tools/mute-video")
  await add(page, [
    await video(page, "talk.mp4", { container: "mp4", video: "avc", audio: "opus", width: 320, height: 240, seconds: 2, fps: 30 }),
    await video(page, "clip.webm", { container: "webm", video: "vp9", audio: "opus", width: 320, height: 240, seconds: 2, fps: 30 }),
    await video(page, "quiet.mp4", { container: "mp4", video: "avc", audio: null, width: 320, height: 240, seconds: 1, fps: 30 }),
  ])
  await expect(page.getByText("no sound already")).toBeVisible()
  await page.getByRole("button", { name: "Mute 3 videos" }).click()
  await expect(page.locator('li[data-video-status="done"]')).toHaveCount(2, { timeout: 60_000 })
  await expect(row(page, "quiet.mp4")).toContainText("This video has no sound already.")

  const mp4 = await downloadFrom(page, () => page.getByRole("button", { name: "Download talk-muted.mp4" }).click())
  const probed = await probe(page, mp4.bytes)
  expect(probed.audio).toBeNull()
  expect(probed.video).toMatchObject({ codec: "avc", width: 320, height: 240 })
  expect(probed.duration).toBeCloseTo(2, 1)
  const webm = await downloadFrom(page, () => page.getByRole("button", { name: "Download clip-muted.webm" }).click())
  expect(await probe(page, webm.bytes)).toMatchObject({ audio: null, video: { codec: "vp9" } })
})

test("reverse: the last frame comes first and the sound plays backwards", async ({ page }) => {
  test.setTimeout(120_000)
  await open(page, "/tools/reverse-video")
  // Sound only in the second half: reversed, it's in the first half.
  await add(page, [await video(page, "run.mp4", { container: "mp4", video: "avc", audio: "opus", width: 320, height: 240, seconds: 3, fps: 30, pattern: "thirds", audioStart: 1.5 })])
  await page.getByRole("button", { name: "Reverse 1 video" }).click()
  await expect(row(page, "run.mp4")).toHaveAttribute("data-video-status", "done", { timeout: 90_000 })
  await expect(row(page, "run.mp4")).toContainText("Reversed")
  await expect(page.getByTestId("edit-result")).toBeVisible()
  const out = await downloadFrom(page, () => page.getByRole("button", { name: "Download run-reversed.mp4" }).click())
  const probed = await probe(page, out.bytes)
  expect(probed.duration).toBeCloseTo(3, 1)
  expect(probed.audio?.codec).toBe("aac")
  expect([await colourAt(page, out.bytes, 0.2), await colourAt(page, out.bytes, 1.5), await colourAt(page, out.bytes, 2.8)]).toEqual(["blue", "green", "red"])
  expect((await audioStats(page, out.bytes, 0.2, 1.2)).rms).toBeGreaterThan(0.1)
  expect((await audioStats(page, out.bytes, 1.8, 2.8)).rms).toBeLessThan(0.02)

  // Muted, as WebM.
  await page.getByRole("button", { name: "Mute" }).click()
  await page.getByRole("button", { name: "WebM" }).click()
  await page.getByRole("button", { name: "Reverse 1 video" }).click()
  await expect(row(page, "run.mp4")).toHaveAttribute("data-video-status", "done", { timeout: 90_000 })
  const webm = await downloadFrom(page, () => page.getByRole("button", { name: "Download run-reversed.webm" }).click())
  expect(await probe(page, webm.bytes)).toMatchObject({ audio: null, video: { codec: "vp9" } })
  expect(await colourAt(page, webm.bytes, 0.2)).toBe("blue")
})

test("reverse: an AVI goes through ffmpeg's reverse filter", async ({ page }) => {
  test.setTimeout(180_000)
  await open(page, "/tools/reverse-video")
  await add(page, [{ name: "tiny.avi", buffer: await readFile(join(__dirname, "../fixtures/video/tiny.avi")), mimeType: "video/x-msvideo" }])
  await expect(page.getByText(/compatibility/i).first()).toBeVisible()
  await page.getByRole("button", { name: "Reverse 1 video" }).click()
  await expect(row(page, "tiny.avi")).toHaveAttribute("data-video-status", "done", { timeout: 150_000 })
  const out = await downloadFrom(page, () => page.getByRole("button", { name: "Download tiny-reversed.mp4" }).click())
  const probed = await probe(page, out.bytes)
  expect(probed.video).toMatchObject({ codec: "avc", width: 320, height: 240 })
  expect(probed.duration).toBeGreaterThan(0.5)
})

test("loop: the clip plays the chosen number of times, back to back", async ({ page }) => {
  test.setTimeout(120_000)
  await open(page, "/tools/loop-video")
  await add(page, [await video(page, "wave.mp4", { container: "mp4", video: "avc", audio: "opus", width: 320, height: 240, seconds: 1.5, fps: 30, pattern: "thirds" })])
  await page.getByRole("button", { name: "3×" }).click()
  await expect(page.getByTestId("loop-summary")).toContainText("played 3 times")
  await page.getByRole("button", { name: "Loop 1 video" }).click()
  await expect(row(page, "wave.mp4")).toHaveAttribute("data-video-status", "done", { timeout: 90_000 })
  const out = await downloadFrom(page, () => page.getByRole("button", { name: "Download wave-3x.mp4" }).click())
  const probed = await probe(page, out.bytes)
  expect(probed.duration).toBeCloseTo(4.5, 1)
  expect(probed.audio?.codec).toBe("aac")
  // Each repeat starts red and ends blue.
  const colours = []
  for (const time of [0.2, 1.3, 1.7, 2.8, 3.2, 4.3]) colours.push(await colourAt(page, out.bytes, time))
  expect(colours).toEqual(["red", "blue", "red", "blue", "red", "blue"])
})

/** A GIF of odd size (H.264 needs even sides): half a second red, then half a second blue. */
function twoColourGif(width: number, height: number) {
  const gif = GIFEncoder()
  const palette = [[255, 0, 0], [0, 0, 255]]
  for (const colour of [0, 1]) gif.writeFrame(new Uint8Array(width * height).fill(colour), width, height, { palette, delay: 500, repeat: 0 })
  gif.finish()
  return Buffer.from(gif.bytes())
}

test("GIF to MP4: an animated GIF becomes a video of the same look, played as many times as asked", async ({ page }) => {
  test.setTimeout(180_000)
  await open(page, "/tools/gif-to-video", "GIFs")
  await add(page, [{ name: "flash.gif", buffer: twoColourGif(101, 75), mimeType: "image/gif" }], "GIFs")
  await expect(page.getByRole("img", { name: "Preview of flash.gif" })).toBeVisible()
  await page.getByLabel("Play the GIF").fill("2")
  await page.getByRole("button", { name: "Convert 1 GIF" }).click()
  await expect(row(page, "flash.gif")).toHaveAttribute("data-video-status", "done", { timeout: 150_000 })
  await expect(row(page, "flash.gif")).toContainText("100 × 74")
  const out = await downloadFrom(page, () => page.getByRole("button", { name: "Download flash-2x.mp4" }).click())
  const probed = await probe(page, out.bytes)
  expect(probed.video).toMatchObject({ codec: "avc", width: 100, height: 74 })
  expect(probed.audio).toBeNull()
  expect(probed.duration).toBeCloseTo(2, 0)
  expect([await colourAt(page, out.bytes, 0.25), await colourAt(page, out.bytes, 0.75), await colourAt(page, out.bytes, 1.25), await colourAt(page, out.bytes, 1.75)]).toEqual(["red", "blue", "red", "blue"])
})

test("the Video Studio lists the new tools", async ({ page }) => {
  await page.goto("/video")
  for (const name of ["Mute Video", "Reverse Video", "Loop Video", "GIF to MP4"]) {
    await expect(page.getByRole("main").getByRole("link", { name: new RegExp(name) })).toHaveAttribute("href", /\/tools\//)
  }
})
