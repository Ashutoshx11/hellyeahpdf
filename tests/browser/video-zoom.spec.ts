import { readFile } from "node:fs/promises"
import { expect, test, type Page } from "./support/test"

import { ZOOM_THROUGH_IN, ZOOM_THROUGH_OUT } from "../../features/video-editor/model/compose.ts"
import { ease, scaleLerp } from "../../lib/media/model/motion.ts"
import { makeVideo, pixelsAt, probe, serveMediabunny } from "./support/media"

// Zoom regions and keyframes in the Video Editor, on a quadrants clip (red, green / blue, white): a 2× zoom into the
// bottom-right corner fills the whole frame with the white quadrant, so magnification shows pixel by pixel, in the
// preview and in the exported file.

type Rgb = [number, number, number]
const RED: Rgb = [255, 0, 0]
const GREEN: Rgb = [0, 255, 0]
const BLUE: Rgb = [0, 0, 255]
const WHITE: Rgb = [255, 255, 255]

const errors = new WeakMap<Page, string[]>()

test.beforeEach(async ({ page, context }) => {
  const list: string[] = []
  errors.set(page, list)
  page.on("pageerror", (error) => list.push(error.message))
  await serveMediabunny(context)
})

test.afterEach(async ({ page }) => expect(errors.get(page)).toEqual([]))

async function open(page: Page) {
  await page.goto("/tools/video-editor")
  await page.waitForFunction(() => {
    const input = document.querySelector('input[aria-label="Choose media files"]')
    return Boolean(input && Object.keys(input).some((key) => key.startsWith("__reactProps")))
  })
  await page.getByRole("button", { name: /^720p/ }).click()
  await expect(page.getByTestId("document-summary")).toContainText("1280 × 720")
}

async function addQuadrants(page: Page, seconds: number) {
  const buffer = await makeVideo(page, { container: "mp4", video: "avc", width: 640, height: 360, seconds, fps: 30, pattern: "quadrants" })
  await page.locator('input[aria-label="Choose media files"]').setInputFiles([{ name: "quads.mp4", buffer, mimeType: "video/mp4" }])
  await expect(page.locator("li[data-media-name]")).toHaveCount(1, { timeout: 30_000 })
  await page.getByRole("button", { name: "Add quads.mp4 to the timeline" }).click()
  await expect(page.locator("[data-clip-id]")).toHaveCount(1)
}

const canvas = (page: Page) => page.getByTestId("preview-canvas")

async function timeX(page: Page, time: number) {
  const ruler = (await page.getByTestId("time-ruler").boundingBox())!
  const zoom = Number(await page.getByTestId("timeline-scroller").getAttribute("data-zoom"))
  return { x: ruler.x + time * zoom, y: ruler.y + ruler.height / 2 }
}

/** Moves the playhead with the ruler and waits for the paused preview to draw that frame. */
async function seek(page: Page, time: number) {
  const { x, y } = await timeX(page, time)
  await page.mouse.click(x, y)
  await expect.poll(async () => Number(await page.getByTestId("playhead").getAttribute("data-time"))).toBeCloseTo(time, 1)
  const at = Number(await page.getByTestId("playhead").getAttribute("data-time"))
  await expect.poll(async () => {
    const [drawn, ready] = await canvas(page).evaluate((element) => [(element as HTMLCanvasElement).dataset.time, (element as HTMLCanvasElement).dataset.ready])
    return Math.abs(Number(drawn) - at) < 0.0005 && ready === "true"
  }).toBe(true)
  return at
}

async function previewPixels(page: Page, points: [number, number][]): Promise<Rgb[]> {
  return canvas(page).evaluate((element, points) => {
    const target = element as HTMLCanvasElement
    const context = target.getContext("2d")!
    return points.map(([fx, fy]) => {
      const [r, g, b] = context.getImageData(Math.round(fx * (target.width - 1)), Math.round(fy * (target.height - 1)), 1, 1).data
      return [r, g, b] as Rgb
    })
  }, points)
}

function expectColors(actual: Rgb[], expected: Rgb[], tolerance: number, what: string) {
  actual.forEach((pixel, index) => {
    const off = Math.max(...pixel.map((value, channel) => Math.abs(value - expected[index][channel])))
    expect(off, `${what}, point ${index + 1}: ${pixel} vs ${expected[index]}`).toBeLessThanOrEqual(tolerance)
  })
}

/** One point in each quadrant, as fractions of the frame. */
const POINTS: [number, number][] = [[0.1, 0.1], [0.9, 0.1], [0.1, 0.9], [0.9, 0.9]]
const UNZOOMED: Rgb[] = [RED, GREEN, BLUE, WHITE]
const ZOOMED: Rgb[] = [WHITE, WHITE, WHITE, WHITE]
/** Points either side of where the source's middle lands at √2× into the bottom-right corner (29% of the frame). */
const EASING_POINTS: [number, number][] = [[0.2, 0.1], [0.4, 0.1], [0.2, 0.4], [0.4, 0.4]]
/** The target field once dragged to the corner: 99.x or 100 (%). */
const CORNER = /^(99(\.\d+)?|100)$/

test("a 2× zoom region aimed at a corner magnifies the preview and the export inside it, and nothing outside it", async ({ page }) => {
  test.setTimeout(180_000)
  await open(page)
  await addQuadrants(page, 4)

  // A zoom region at 1 s from the toolbar: it lands on the Zoom lane, selected, 3 s long and 2× deep.
  await seek(page, 1)
  await page.getByRole("button", { name: "Zoom", exact: true }).click()
  const region = page.locator("[data-zoom-id]")
  await expect(region).toHaveCount(1)
  await expect(region).toHaveAttribute("data-start", "1.000")
  await expect(region).toHaveAttribute("data-duration", "3.000")
  const settings = page.getByRole("region", { name: "Zoom settings" })
  await expect(settings.getByRole("slider", { name: "Depth" })).toHaveValue("2")

  // Its end edge dragged to 3.04 s: nothing to snap to there.
  const edge = (await region.locator('[data-trim="end"]').boundingBox())!
  const target = await timeX(page, 3.04)
  await page.mouse.move(edge.x + edge.width / 2, edge.y + edge.height / 2)
  await page.mouse.down()
  await page.mouse.move(target.x, edge.y + edge.height / 2, { steps: 6 })
  await page.mouse.up()
  await expect(region).toHaveAttribute("data-duration", /^2\.0[0-9]{2}$/)
  // With the playhead at 3 s, dragging the end edge close to it snaps it there.
  await seek(page, 3)
  await region.click()
  const edge2 = (await region.locator('[data-trim="end"]').boundingBox())!
  const near = await timeX(page, 3.06)
  await page.mouse.move(edge2.x + edge2.width / 2, edge2.y + edge2.height / 2)
  await page.mouse.down()
  await page.mouse.move(near.x, edge2.y + edge2.height / 2, { steps: 6 })
  await expect(page.getByTestId("snap-guide")).toBeVisible()
  await page.mouse.up()
  await expect(region).toHaveAttribute("data-duration", "2.000")

  // While it's selected (and paused), the preview shows the whole frame with the zoom's view; drag the target to the
  // bottom-right corner.
  const aim = page.getByTestId("zoom-aim")
  await expect(aim).toBeVisible()
  const box = (await aim.boundingBox())!
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.8, { steps: 4 })
  await page.mouse.move(box.x + box.width - 2, box.y + box.height - 2, { steps: 4 })
  await page.mouse.up()
  await expect(settings.getByRole("spinbutton", { name: "Target X" })).toHaveValue(CORNER)
  await expect(settings.getByRole("spinbutton", { name: "Target Y" })).toHaveValue(CORNER)
  // The view box covers the bottom-right quarter of the frame.
  const view = (await page.getByTestId("zoom-view").boundingBox())!
  expect(Math.abs(view.width - box.width / 2)).toBeLessThan(2)
  expect(Math.abs(view.x + view.width - (box.x + box.width))).toBeLessThan(2)
  // While aiming, the preview draws the frame unzoomed.
  await seek(page, 2)
  expectColors(await previewPixels(page, POINTS), UNZOOMED, 30, "aiming preview")

  // One drag is one undo step.
  await page.keyboard.press("Control+z")
  await expect(settings.getByRole("spinbutton", { name: "Target X" })).toHaveValue("50")
  await page.keyboard.press("Control+Shift+z")
  await expect(settings.getByRole("spinbutton", { name: "Target X" })).toHaveValue(CORNER)

  // Deselected, the preview shows the camera: magnified inside the region's hold, untouched outside it.
  await page.keyboard.press("Escape")
  await expect(aim).toHaveCount(0)
  await seek(page, 2)
  const held = await previewPixels(page, POINTS)
  expectColors(held, ZOOMED, 30, "preview at 2 s (zoomed)")
  await seek(page, 0.5)
  expectColors(await previewPixels(page, POINTS), UNZOOMED, 30, "preview at 0.5 s (before)")
  await seek(page, 3.5)
  expectColors(await previewPixels(page, POINTS), UNZOOMED, 30, "preview at 3.5 s (after)")
  // Halfway through the 0.6 s ease-in (smooth), the camera is at √2×, so the source's middle is drawn about 29% in from
  // the top left: points at 20% and 40% straddle it (unzoomed, all four would be red).
  await seek(page, 1.3)
  const easing = await previewPixels(page, EASING_POINTS)
  expectColors(easing, UNZOOMED, 30, "preview at 1.3 s (easing in)")

  // Export MP4 at half size (640 × 360) and read frames back.
  await page.getByRole("button", { name: "Export", exact: true }).click()
  const dialog = page.getByRole("dialog", { name: "Export video" })
  await dialog.getByRole("button", { name: "Half" }).click()
  await dialog.getByRole("button", { name: "30", exact: true }).click()
  await dialog.getByRole("button", { name: "Export MP4" }).click()
  await expect(dialog.getByTestId("export-result")).toBeVisible({ timeout: 120_000 })
  const [download] = await Promise.all([page.waitForEvent("download"), dialog.getByRole("button", { name: "Download Untitled-video.mp4" }).click()])
  const bytes = new Uint8Array(await readFile((await download.path())!))
  const info = await probe(page, bytes)
  expect(info.video).toMatchObject({ width: 640, height: 360 })
  const at = (time: number) => pixelsAt(page, bytes, time, POINTS.map(([x, y]) => [Math.round(x * 639), Math.round(y * 359)]))
  // Inside the hold: every corner is the white quadrant, magnified 2× — and matches the preview.
  const exported = await at(2)
  expectColors(exported, ZOOMED, 35, "export at 2 s (zoomed)")
  expectColors(exported, held, 40, "export vs preview at 2 s")
  // Outside the region: the source pattern, unmagnified.
  expectColors(await at(0.5), UNZOOMED, 35, "export at 0.5 s (before)")
  expectColors(await at(3.5), UNZOOMED, 35, "export at 3.5 s (after)")
  // Easing in, the export matches the preview's √2× frame.
  const eased = await pixelsAt(page, bytes, 1.3, EASING_POINTS.map(([x, y]) => [Math.round(x * 639), Math.round(y * 359)]))
  expectColors(eased, UNZOOMED, 35, "export at 1.3 s (easing in)")
  expectColors(eased, easing, 40, "export vs preview at 1.3 s")
  await dialog.getByRole("button", { name: "Close export" }).click()

  // Saved and reopened, the region is back (autosave keeps it across a reload).
  await expect(page.getByTestId("save-status")).toHaveAttribute("data-state", "saved")
  await page.reload()
  await expect(page.locator("[data-zoom-id]")).toHaveCount(1)
  await expect(page.locator("[data-zoom-id]")).toHaveAttribute("data-duration", "2.000")
})

test("Ken Burns: a pan-left preset writes keyframes that move the picture across the clip, and they can be edited", async ({ page }) => {
  test.setTimeout(120_000)
  await open(page)
  await addQuadrants(page, 3)
  const settings = page.getByRole("region", { name: "Clip settings" })
  await settings.getByRole("button", { name: "Pan left" }).click()
  const keys = settings.getByRole("list", { name: "Keyframes" }).locator("li")
  await expect(keys).toHaveCount(2)
  await expect(page.locator("[data-clip-id] [data-keyframe]")).toHaveCount(2)
  // Each key is one line (time, scale, x and y) until opened; one opens at a time.
  await expect(settings.getByRole("list", { name: "Keyframes" }).getByRole("spinbutton")).toHaveCount(0)
  const key1 = settings.getByRole("button", { name: /^Key 1: 0\.00 s, 120%/ })
  await expect(key1).toHaveAttribute("aria-expanded", "false")
  for (const row of await keys.all()) expect((await row.boundingBox())!.height).toBeLessThanOrEqual(46)
  await key1.click()
  await expect(key1).toHaveAttribute("aria-expanded", "true")
  await expect(settings.getByRole("spinbutton", { name: "Key 1 scale" })).toHaveValue("120")
  await page.screenshot({ path: "/tmp/claude-1000/gaps2/video-keyframes.png" })
  await settings.getByRole("button", { name: /^Key 2:/ }).click()
  await expect(settings.getByRole("spinbutton", { name: "Key 1 scale" })).toHaveCount(0)
  await expect(settings.getByRole("spinbutton", { name: "Key 2 X" })).toBeVisible()

  // Jump to a key moves the playhead to it; that key is marked as the current one.
  await settings.getByRole("button", { name: "Jump to key 2" }).click()
  await expect.poll(async () => Number(await page.getByTestId("playhead").getAttribute("data-time"))).toBeGreaterThan(2.5)
  await expect(keys.nth(1)).toHaveAttribute("data-current", "true")
  await settings.getByRole("button", { name: "Jump to key 1" }).click()
  await expect.poll(async () => Number(await page.getByTestId("playhead").getAttribute("data-time"))).toBe(0)

  // A key added at the playhead opens for editing; its delete button removes it.
  await seek(page, 1.5)
  await settings.getByRole("button", { name: "Key at playhead" }).click()
  await expect(keys).toHaveCount(3)
  await expect(settings.getByRole("button", { name: /^Key 2: 1\.50 s/ })).toHaveAttribute("aria-expanded", "true")
  await settings.getByRole("button", { name: "Remove key 2" }).click()
  await expect(keys).toHaveCount(2)
  await settings.getByRole("button", { name: /^Key 2:/ }).click()

  // Pan left: the picture slides right, so a point left of the middle shows the right-hand (green) quadrant at the
  // start and the left-hand (red) one by the end.
  await seek(page, 0)
  expectColors(await previewPixels(page, [[0.45, 0.25]]), [GREEN], 30, "start of the pan")
  await seek(page, 2.9)
  expectColors(await previewPixels(page, [[0.45, 0.25]]), [RED], 30, "end of the pan")

  // Edit the last key: no move at all.
  await settings.getByRole("spinbutton", { name: "Key 2 X" }).fill("-121.6")
  await page.keyboard.press("Tab")
  await seek(page, 2.9)
  expectColors(await previewPixels(page, [[0.45, 0.25]]), [GREEN], 30, "edited key")
  // Undo puts the pan back.
  await page.keyboard.press("Control+z")
  await seek(page, 2.9)
  expectColors(await previewPixels(page, [[0.45, 0.25]]), [RED], 30, "undone edit")
})

test("a zoom-through transition really scales the export: the outgoing clip rushes in while the incoming one settles", async ({ page }) => {
  test.setTimeout(180_000)
  await open(page)
  // Two 2 s clips, each a box over the middle 40% of a black frame: red, then green. Drawn at the same size as the
  // export (640 × 360), so the box's width in a frame is 40% times the zoom.
  const box = (color: string) => makeVideo(page, { container: "mp4", video: "avc", width: 640, height: 360, seconds: 2, fps: 30, pattern: "box", color })
  await page.locator('input[aria-label="Choose media files"]').setInputFiles([
    { name: "red.mp4", buffer: await box("#ff0000"), mimeType: "video/mp4" },
    { name: "green.mp4", buffer: await box("#00ff00"), mimeType: "video/mp4" },
  ])
  await expect(page.locator("li[data-media-name]")).toHaveCount(2, { timeout: 30_000 })
  await page.getByRole("button", { name: "Add red.mp4 to the timeline" }).click()
  await page.getByRole("button", { name: "Add green.mp4 to the timeline" }).click()
  const green = page.locator('[data-clip-name="green.mp4"]')
  await expect(green).toHaveAttribute("data-start", /^2(\.0+)?$/)
  await green.click()
  const settings = page.getByRole("region", { name: "Clip settings" })
  await settings.getByLabel("Transition", { exact: true }).selectOption("zoom")
  await settings.getByLabel("Transition length").fill("1")
  await expect(green).toHaveAttribute("data-transition", "zoom:1")

  await page.getByRole("button", { name: "Export", exact: true }).click()
  const dialog = page.getByRole("dialog", { name: "Export video" })
  await dialog.getByRole("button", { name: "Half" }).click()
  await dialog.getByRole("button", { name: "30", exact: true }).click()
  await dialog.getByRole("button", { name: "Export MP4" }).click()
  await expect(dialog.getByTestId("export-result")).toBeVisible({ timeout: 120_000 })
  const [download] = await Promise.all([page.waitForEvent("download"), dialog.getByRole("button", { name: /^Download/ }).click()])
  const bytes = new Uint8Array(await readFile((await download.path())!))
  expect((await probe(page, bytes)).video).toMatchObject({ width: 640, height: 360 })

  // Each clip's zoom in a frame, from its box's left edge along the middle row. Over the transition the green clip
  // is drawn over the red one at partial opacity, so the red channel shows the red clip and the green channel the
  // green one; each edge is where its channel first reaches half the row's brightest.
  const row: [number, number][] = Array.from({ length: 320 }, (_, x) => [x, 180])
  const zoomOf = (pixels: [number, number, number][], channel: 0 | 1) => {
    const values = pixels.map((pixel) => pixel[channel])
    const peak = Math.max(...values)
    if (peak < 30) return null
    const edge = values.findIndex((value) => value >= peak / 2)
    return (320 - (edge - 0.5)) / (640 * 0.2)
  }
  // The model: the cut is at 2 s and the transition runs 1.5–2.5 s.
  const progress = (time: number) => Math.min(1, Math.max(0, time - 1.5))
  const outgoing = (time: number) => scaleLerp(1, ZOOM_THROUGH_OUT, progress(time) ** 2)
  const incoming = (time: number) => scaleLerp(ZOOM_THROUGH_IN, 1, ease("ease", progress(time)))
  const within = (actual: number | null, expected: number, what: string) => {
    expect(actual, what).not.toBeNull()
    expect(Math.abs(actual! - expected), `${what}: ${actual!.toFixed(3)} vs ${expected.toFixed(3)}`).toBeLessThanOrEqual(Math.max(0.03, expected * 0.03))
  }

  const red: number[] = []
  const greens: number[] = []
  // Frame times (multiples of 1/30 s), read a hair later so each lands inside its frame.
  for (const time of [1, 1.7, 1.9, 2, 2.1, 2.2, 2.4, 3]) {
    const pixels = await pixelsAt(page, bytes, time + 0.01, row)
    const redZoom = time <= 2.2 ? zoomOf(pixels, 0) : null
    const greenZoom = time >= 1.9 ? zoomOf(pixels, 1) : null
    if (time <= 2.2) { within(redZoom, outgoing(time), `red clip at ${time} s`); red.push(redZoom!) }
    if (time >= 1.9) { within(greenZoom, incoming(time), `green clip at ${time} s`); greens.push(greenZoom!) }
  }
  // Before the transition the red clip is at 1×; across it, it grows every frame, past 1.5× by 2.2 s.
  expect(red[0]).toBeLessThan(1.02)
  for (let index = 1; index < red.length; index++) expect(red[index], `red zoom ${red.join(", ")}`).toBeGreaterThan(red[index - 1])
  expect(red.at(-1)!).toBeGreaterThan(1.5)
  // The green clip starts magnified and settles at 1× by the end.
  expect(greens[0]).toBeGreaterThan(1.08)
  for (let index = 1; index < greens.length; index++) expect(greens[index], `green zoom ${greens.join(", ")}`).toBeLessThanOrEqual(greens[index - 1] + 0.01)
  expect(greens.at(-1)!).toBeLessThan(1.02)
})
