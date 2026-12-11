import { readFile } from "node:fs/promises"
import { expect, test, type Page } from "./support/test"

import { audioStats, makeVideo, pixelsAt, probe, serveMediabunny } from "./support/media"

// The Demo Recorder's clicks: placed with K and a press on the preview, drawn as a click effect and a styled cursor
// in the preview and in the exported MP4, zoomed to, and deleted.

test.use({ launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } })

const errors = new WeakMap<Page, string[]>()
test.beforeEach(async ({ page, context }) => {
  const list: string[] = []
  errors.set(page, list)
  page.on("pageerror", (error) => list.push(error.message))
  await serveMediabunny(context)
})
test.afterEach(async ({ page }) => expect(errors.get(page)).toEqual([]))

const previewPixel = (page: Page, fx: number, fy: number) => page.getByTestId("preview-canvas").evaluate((canvas: HTMLCanvasElement, [fx, fy]) => {
  const data = canvas.getContext("2d")!.getImageData(Math.round(fx * canvas.width), Math.round(fy * canvas.height), 1, 1).data
  return [data[0], data[1], data[2]]
}, [fx, fy])
const near = (a: number[], b: number[], tolerance = 30) => a.every((value, index) => Math.abs(value - b[index]) <= tolerance)
const WHITE = [255, 255, 255]
/** Points just inside the drawn pointer when its tip is on (0.3, 0.35), as fractions of a 16:9 frame. */
const INSIDE: [number, number][] = [[0.304, 0.368], [0.303, 0.372], [0.306, 0.366]]
const dark = (pixels: number[][]) => pixels.some((pixel) => pixel.every((value) => value < 80))

async function openWhiteVideo(page: Page) {
  await page.goto("/tools/screen-recorder")
  await expect(page.getByRole("heading", { name: "Demo Recorder" })).toBeVisible()
  // No sound of its own, so whatever the export has is the clicks.
  const buffer = await makeVideo(page, { container: "mp4", video: "avc", audio: null, width: 1280, height: 720, seconds: 4, fps: 30, pattern: "solid", color: "#ffffff" })
  await page.locator('input[aria-label="Choose a screen recording or project"]').setInputFiles({ name: "demo.mp4", mimeType: "video/mp4", buffer })
  await expect(page.getByTestId("preview-canvas")).toHaveAttribute("data-ready", "true")
}

/** Seeks with the keyboard: Home, then whole seconds and frames forward. */
async function seek(page: Page, seconds: number, frames = 0) {
  await page.getByTestId("play").focus()
  await page.keyboard.press("Home")
  for (let index = 0; index < seconds; index++) await page.keyboard.press("Shift+ArrowRight")
  for (let index = 0; index < frames; index++) await page.keyboard.press("ArrowRight")
}

test("a click placed on the preview shows its effect and a styled cursor, in the preview and the exported MP4", async ({ page }) => {
  test.setTimeout(150_000)
  await openWhiteVideo(page)

  // K adds a click at the playhead (1 s in); pressing the preview puts it there.
  await seek(page, 1)
  await page.keyboard.press("k")
  const lane = page.getByTestId("click-lane")
  await expect(lane.locator("[data-lane=click]")).toHaveCount(1)
  await expect(lane.locator("[data-lane=click]")).toHaveAttribute("data-start", "1.000")
  const picker = page.getByTestId("click-picker")
  await expect(picker).toBeVisible()
  await expect(page.getByTestId("click-position")).toHaveText("50% · 50%")
  const canvas = (await page.getByTestId("preview-canvas").boundingBox())!
  const at = { x: canvas.x + canvas.width * 0.3, y: canvas.y + canvas.height * 0.35 }
  await page.mouse.click(at.x, at.y)
  await expect(page.getByTestId("click-position")).not.toHaveText("50% · 50%")
  const marker = (await page.getByTestId("click-marker").boundingBox())!
  expect(Math.abs(marker.x + marker.width / 2 - at.x)).toBeLessThan(2)
  expect(Math.abs(marker.y + marker.height / 2 - at.y)).toBeLessThan(2)

  // The Clicks tab: a new project draws a dark pointer, a subtle ring and a mouse click sound.
  await page.keyboard.press("Escape")
  await page.getByRole("tab", { name: "Clicks", exact: true }).click()
  await expect(page.getByTestId("click-list").getByRole("button")).toHaveCount(1)
  const pointer = page.getByRole("group", { name: "Pointer" })
  const effect = page.getByRole("group", { name: "Click", exact: true })
  await expect(pointer.getByRole("button", { name: "Dark" })).toHaveAttribute("aria-pressed", "true")
  await expect(effect.getByRole("button", { name: "Subtle" })).toHaveAttribute("aria-pressed", "true")
  await expect(page.getByRole("group", { name: "Sound" }).getByRole("button", { name: "Mouse" })).toHaveAttribute("aria-pressed", "true")
  // On the click, the pointer's tip is where the press was (no ring, to check its pixels).
  await effect.getByRole("button", { name: "None" }).click()
  await seek(page, 1)
  const inside = () => Promise.all(INSIDE.map(([fx, fy]) => previewPixel(page, fx, fy)))
  await expect.poll(() => inside().then(dark)).toBe(true)
  // Before it comes in, there's no pointer, just the white recording.
  await seek(page, 0)
  await expect.poll(() => inside().then(dark)).toBe(false)
  // Off draws none.
  await pointer.getByRole("button", { name: "Off" }).click()
  await seek(page, 1)
  await expect.poll(() => inside().then(dark)).toBe(false)
  await pointer.getByRole("button", { name: "Dark" }).click()

  // A spotlight dims the recording away from the click while it plays.
  await effect.getByRole("button", { name: "Spotlight" }).click()
  await seek(page, 1, 15)
  await expect.poll(() => previewPixel(page, 0.7, 0.6).then((pixel) => pixel[0] < 200)).toBe(true)
  await seek(page, 3)
  await expect.poll(() => previewPixel(page, 0.7, 0.6).then((pixel) => near(pixel, WHITE, 8))).toBe(true)

  // The export draws the same: the pointer on the click, the spotlight around it.
  await page.getByTestId("export").click()
  const dialog = page.getByRole("dialog", { name: "Export video" })
  await dialog.getByRole("button", { name: "720p" }).click()
  await dialog.getByRole("button", { name: "Export MP4" }).click()
  await expect(dialog.getByTestId("export-result")).toBeVisible({ timeout: 100_000 })
  const [download] = await Promise.all([page.waitForEvent("download"), dialog.getByRole("button", { name: /^Download/ }).click()])
  const bytes = new Uint8Array(await readFile((await download.path())!))
  const toPixels = (points: [number, number][]) => points.map(([fx, fy]) => [Math.round(fx * 1280), Math.round(fy * 720)] as [number, number])
  const onClick = await pixelsAt(page, bytes, 1.5, toPixels(INSIDE))
  expect(dark(onClick), `pointer ${onClick.join(" ")}`).toBe(true)
  const [away] = await pixelsAt(page, bytes, 1.5, toPixels([[0.7, 0.6]]))
  expect(away[0], `spotlight ${away}`).toBeLessThan(200)
  const before = await pixelsAt(page, bytes, 0.05, toPixels(INSIDE))
  expect(before.every((pixel) => near(pixel, WHITE, 16)), `before ${before.join(" ")}`).toBe(true)

  // The click is heard: a silent recording gets a sound track, loud at the click and quiet elsewhere.
  expect((await probe(page, bytes)).audio?.codec).toBe("aac")
  const click = await audioStats(page, bytes, 0.97, 1.12)
  const quiet = await audioStats(page, bytes, 0.2, 0.8)
  expect(click.rms, `click ${click.rms}`).toBeGreaterThan(0.02)
  expect(quiet.rms, `quiet ${quiet.rms}`).toBeLessThan(0.002)
})

test("Zoom to clicks adds a zoom on each group of clicks, and Delete removes a click", async ({ page }) => {
  test.setTimeout(60_000)
  await openWhiteVideo(page)
  await seek(page, 0, 15)
  await page.keyboard.press("k")
  await page.keyboard.press("Escape")
  await seek(page, 1)
  await page.getByRole("button", { name: "Click", exact: true }).click()
  await page.keyboard.press("Escape")
  const clicks = page.getByTestId("click-lane").locator("[data-lane=click]")
  await expect(clicks).toHaveCount(2)

  // Playing past the two clicks plays the click sound twice.
  await page.evaluate(() => {
    const start = AudioBufferSourceNode.prototype.start
    ;(window as unknown as { clicksHeard: number }).clicksHeard = 0
    AudioBufferSourceNode.prototype.start = function (...args: Parameters<typeof start>) {
      (window as unknown as { clicksHeard: number }).clicksHeard++
      return start.apply(this, args)
    }
  })
  await page.getByTestId("play").focus()
  await page.keyboard.press("Home")
  await page.getByTestId("play").click()
  await expect.poll(() => page.evaluate(() => (window as unknown as { clicksHeard: number }).clicksHeard), { timeout: 5_000 }).toBe(2)
  await page.getByTestId("play").click()

  await page.getByRole("tab", { name: "Clicks", exact: true }).click()
  await page.getByRole("button", { name: "Zoom to clicks" }).click()
  // Half a second apart: one zoom for both.
  await expect(page.locator("[data-lane=zoom]")).toHaveCount(1)
  await page.getByRole("button", { name: "Zoom to clicks" }).click()
  await expect(page.getByTestId("editor-notice")).toContainText("Every click already has a zoom")

  await clicks.first().click()
  await expect(page.getByTestId("click-picker")).toBeVisible()
  await page.keyboard.press("Delete")
  await expect(clicks).toHaveCount(1)
  await page.keyboard.press("Control+z")
  await expect(clicks).toHaveCount(2)
})

test("Find clicks finds where the pointer clicked in the recording", async ({ page }) => {
  test.setTimeout(60_000)
  await page.goto("/tools/screen-recorder")
  const buffer = await makeVideo(page, { container: "mp4", video: "avc", audio: null, width: 1280, height: 720, seconds: 5.5, fps: 30, pattern: "pointer" })
  await page.locator('input[aria-label="Choose a screen recording or project"]').setInputFiles({ name: "app.mp4", mimeType: "video/mp4", buffer })
  await expect(page.getByTestId("preview-canvas")).toHaveAttribute("data-ready", "true")
  await page.getByRole("tab", { name: "Clicks", exact: true }).click()
  await page.getByRole("button", { name: "Find clicks" }).click()
  await expect(page.getByTestId("editor-notice")).toContainText("Found 2 clicks")
  const clicks = page.getByTestId("click-lane").locator("[data-lane=click]")
  await expect(clicks).toHaveCount(2)
  const starts = await clicks.evaluateAll((items) => items.map((item) => Number(item.getAttribute("data-start"))))
  expect(Math.abs(starts[0] - 2.5), `first at ${starts[0]}`).toBeLessThan(0.2)
  expect(Math.abs(starts[1] - 4.3), `second at ${starts[1]}`).toBeLessThan(0.2)
  // Each sits where the pointer rested.
  for (const [index, x, y] of [[0, 0.6, 0.5], [1, 0.3, 0.7]] as const) {
    await clicks.nth(index).click()
    const [px, py] = (await page.getByTestId("click-position").textContent())!.split("·").map((part) => parseInt(part) / 100)
    expect(Math.abs(px - x), `click ${index + 1} x ${px}`).toBeLessThan(0.04)
    expect(Math.abs(py - y), `click ${index + 1} y ${py}`).toBeLessThan(0.05)
    await page.keyboard.press("Escape")
  }
  // Looking again finds nothing new.
  await page.getByRole("tab", { name: "Clicks", exact: true }).click()
  await page.getByRole("button", { name: "Find clicks" }).click()
  await expect(page.getByTestId("editor-notice")).toContainText("already on the timeline")
  await expect(clicks).toHaveCount(2)
})
