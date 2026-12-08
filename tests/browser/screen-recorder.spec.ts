import { readFile } from "node:fs/promises"
import { expect, test, type Page } from "./support/test"

import { makeVideo, pixelsAt, probe, serveMediabunny } from "./support/media"

// The Screen Recorder end to end: a real recording from Chromium's fake screen, camera and microphone, and an
// imported file polished (zoom, background, webcam bubble, text) and exported to MP4, then read back and checked.

test.use({
  launchOptions: {
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
    args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--auto-select-desktop-capture-source=Entire screen", "--auto-accept-this-tab-capture", "--enable-usermedia-screen-capturing"],
  },
})

const errors = new WeakMap<Page, string[]>()

test.beforeEach(async ({ page, context }) => {
  const list: string[] = []
  errors.set(page, list)
  page.on("pageerror", (error) => list.push(error.message))
  await serveMediabunny(context)
})

test.afterEach(async ({ page }) => expect(errors.get(page)).toEqual([]))

async function open(page: Page) {
  await page.goto("/tools/screen-recorder")
  await expect(page.getByTestId("record-setup")).toBeVisible()
}

/** The left panel's tabs: Fill (wallpapers, gradients, colours), Frame (Looks, window, style, 3D, crop) and Webcam. */
const lookTab = (page: Page, name: "Fill" | "Frame" | "Webcam") => page.getByRole("tab", { name, exact: true }).click()

/** A solid #111827 background (the "Ink" colour tile). */
async function inkBackground(page: Page) {
  await lookTab(page, "Fill")
  await page.getByRole("radiogroup", { name: "Colour", exact: true }).getByRole("radio", { name: "Ink" }).click()
}

async function importFile(page: Page, buffer: Buffer, name = "demo.mp4") {
  await page.locator('input[aria-label="Choose a screen recording or project"]').setInputFiles({ name, mimeType: "video/mp4", buffer })
  await expect(page.getByTestId("preview-canvas")).toHaveAttribute("data-ready", "true")
}

async function downloadFrom(page: Page, click: () => Promise<void>) {
  const [download] = await Promise.all([page.waitForEvent("download"), click()])
  return { name: download.suggestedFilename(), bytes: new Uint8Array(await readFile((await download.path())!)) }
}

const screenVideo = (page: Page, seconds = 4) => makeVideo(page, { container: "mp4", video: "avc", audio: "opus", width: 1280, height: 720, seconds, fps: 30, pattern: "quadrants" })
const near = (a: number[], b: number[], tolerance = 30) => a.every((value, index) => Math.abs(value - b[index]) <= tolerance)

test("an imported recording gets a zoom, a background, a webcam bubble and text, and exports as a real MP4", async ({ page }) => {
  test.setTimeout(180_000)
  await open(page)
  await importFile(page, await screenVideo(page))
  await expect(page.getByTestId("document-summary")).toContainText("1280 × 720")
  await expect(page.getByTestId("clip")).toBeVisible()

  // Background: a solid colour, so the export's corners can be checked.
  await inkBackground(page)

  // Webcam: an imported camera video (a recording would bring its own).
  await lookTab(page, "Webcam")
  await page.locator('input[aria-label="Choose a camera video"]').setInputFiles({ name: "camera.mp4", mimeType: "video/mp4", buffer: await makeVideo(page, { container: "mp4", video: "avc", width: 320, height: 320, seconds: 4, fps: 30, pattern: "solid", color: "#00ff00" }) })
  await expect(page.locator('[data-lane="camera"]').first().or(page.getByRole("button", { name: "Hide camera" }))).toBeVisible()

  // A zoom at the start, its target picked on the preview.
  await page.getByTestId("play").focus()
  await page.keyboard.press("Home")
  await page.getByRole("button", { name: "Zoom", exact: true }).click()
  await expect(page.getByTestId("item-editor")).toBeVisible()
  await expect(page.getByTestId("zoom-picker")).toBeVisible()
  const picker = (await page.getByTestId("zoom-picker").boundingBox())!
  await page.mouse.click(picker.x + picker.width * 0.3, picker.y + picker.height * 0.3)
  await expect(page.getByTestId("zoom-target")).not.toHaveText("50% · 50%")
  await page.keyboard.press("Escape")

  // Text, then back to the start.
  await page.getByRole("button", { name: "Text", exact: true }).click()
  await expect(page.locator('[data-lane="annotation"]')).toHaveCount(1)
  await page.keyboard.press("Escape")
  await expect(page.locator('[data-lane="zoom"]')).toHaveCount(1)

  // Undo and redo the text.
  await page.keyboard.press("Control+z")
  await expect(page.locator('[data-lane="annotation"]')).toHaveCount(0)
  await page.keyboard.press("Control+Shift+z")
  await expect(page.locator('[data-lane="annotation"]')).toHaveCount(1)

  await page.getByTestId("export").click()
  const dialog = page.getByRole("dialog", { name: "Export video" })
  await dialog.getByRole("button", { name: "720p" }).click()
  await dialog.getByRole("button", { name: "Export MP4" }).click()
  const result = dialog.getByTestId("export-result")
  await expect(result).toBeVisible({ timeout: 150_000 })
  const file = await downloadFrom(page, () => dialog.getByRole("button", { name: /^Download/ }).click())
  expect(file.name).toBe("demo.mp4")
  expect(file.bytes.byteLength).toBeGreaterThan(20_000)

  const info = await probe(page, file.bytes)
  expect(info.video?.codec).toBe("avc")
  expect(info.video?.width).toBe(1280)
  expect(info.video?.height).toBe(720)
  expect(info.audio?.codec).toBe("aac")
  expect(info.duration).toBeGreaterThan(3.8)
  expect(info.duration).toBeLessThan(4.3)
  expect(Number(await result.getAttribute("data-frames"))).toBeGreaterThanOrEqual(118)

  // The corners are the solid background (#111827), the recording sits inside it, and the camera bubble is green.
  const [corner] = await pixelsAt(page, file.bytes, 3.5, [[6, 6]])
  expect(near(corner, [17, 24, 39])).toBe(true)
  const [middle] = await pixelsAt(page, file.bytes, 3.5, [[640, 120]])
  expect(near(middle, [17, 24, 39])).toBe(false)
  const camera = await pixelsAt(page, file.bytes, 3.5, [[1280 - 120, 720 - 120]])
  expect(camera[0][1]).toBeGreaterThan(180)
})

/** The preview canvas's colour at a point given as fractions of the frame. */
const previewPixel = (page: Page, fx: number, fy: number) => page.getByTestId("preview-canvas").evaluate((canvas: HTMLCanvasElement, [fx, fy]) => {
  const data = canvas.getContext("2d")!.getImageData(Math.round(fx * canvas.width), Math.round(fy * canvas.height), 1, 1).data
  return [data[0], data[1], data[2]]
}, [fx, fy] as const)

test("a new wallpaper looks the same in the preview and the exported MP4", async ({ page }) => {
  test.setTimeout(120_000)
  await open(page)
  await importFile(page, await screenVideo(page, 2))
  await expect(page.getByTestId("document-summary")).toContainText("1280 × 720")
  // New projects start on Horizon; pick Tide from the thumbnails.
  const wallpapers = page.getByRole("radiogroup", { name: "Wallpaper", exact: true })
  await expect(wallpapers.getByRole("radio", { name: "Horizon" })).toHaveAttribute("aria-checked", "true")
  await expect(wallpapers.getByRole("radio")).toHaveCount(24)
  await wallpapers.getByRole("radio", { name: "Tide" }).click()
  await expect(wallpapers.getByRole("radio", { name: "Tide" })).toHaveAttribute("aria-checked", "true")
  await page.getByRole("button", { name: "Older" }).click()
  await expect(page.getByRole("radiogroup", { name: "Older wallpapers" }).getByRole("radio")).toHaveCount(12)

  // What the corners should be: the picture itself, cropped to fill a 1280×720 frame.
  const corners = [[0.03, 0.04], [0.97, 0.04], [0.03, 0.96], [0.97, 0.96]] as const
  const expected = await page.evaluate(async (points) => {
    const bitmap = await createImageBitmap(await (await fetch("/wallpapers/tide.webp")).blob())
    const canvas = new OffscreenCanvas(1280, 720)
    const context = canvas.getContext("2d")!
    const scale = Math.max(1280 / bitmap.width, 720 / bitmap.height)
    const [w, h] = [1280 / scale, 720 / scale]
    context.drawImage(bitmap, (bitmap.width - w) / 2, (bitmap.height - h) / 2, w, h, 0, 0, 1280, 720)
    return points.map(([fx, fy]) => [...context.getImageData(Math.round(fx * 1280), Math.round(fy * 720), 1, 1).data.slice(0, 3)])
  }, corners)
  // The preview draws the picture once it has loaded.
  await expect.poll(async () => {
    const seen = await Promise.all(corners.map(([fx, fy]) => previewPixel(page, fx, fy)))
    return seen.every((pixel, index) => near(pixel, expected[index], 6))
  }, { timeout: 15_000 }).toBe(true)
  const preview = await Promise.all(corners.map(([fx, fy]) => previewPixel(page, fx, fy)))

  await page.getByTestId("export").click()
  const dialog = page.getByRole("dialog", { name: "Export video" })
  await dialog.getByRole("button", { name: "720p" }).click()
  await dialog.getByRole("button", { name: "Export MP4" }).click()
  await expect(dialog.getByTestId("export-result")).toBeVisible({ timeout: 100_000 })
  const file = await downloadFrom(page, () => dialog.getByRole("button", { name: /^Download/ }).click())
  const exported = await pixelsAt(page, file.bytes, 1, corners.map(([fx, fy]) => [Math.round(fx * 1280), Math.round(fy * 720)] as [number, number]))
  exported.forEach((pixel, index) => expect(near(pixel, preview[index], 14), `corner ${index}: export ${pixel} vs preview ${preview[index]}`).toBe(true))
})

test("an arrow sticks to the screen during a zoom unless told not to", async ({ page }) => {
  test.setTimeout(90_000)
  await open(page)
  await importFile(page, await screenVideo(page, 4))
  await page.getByTestId("play").focus()
  await page.keyboard.press("Home")
  await page.getByRole("button", { name: "Zoom", exact: true }).click()
  const picker = (await page.getByTestId("zoom-picker").boundingBox())!
  await page.mouse.click(picker.x + picker.width * 0.3, picker.y + picker.height * 0.3)
  await page.keyboard.press("Escape")

  // A new arrow sticks by default, so inside the zoom it has moved off its place on the unzoomed frame.
  await page.getByRole("button", { name: "Arrow", exact: true }).click()
  const stick = page.getByRole("switch", { name: "Stick to the screen" })
  await expect(stick).toHaveAttribute("aria-checked", "true")
  // A second in, past the arrow's fade-in and inside the zoom.
  await page.getByTestId("play").focus()
  await page.keyboard.press("Shift+ArrowRight")
  const arrow = [244, 63, 94]
  // The middle of the arrow's line on the unzoomed frame.
  await expect.poll(async () => near(await previewPixel(page, 0.43, 0.4), arrow, 40)).toBe(false)
  await page.screenshot({ path: "/tmp/claude-1000/gaps2/recorder-arrow-stuck.png" })

  // Unstuck, it stays put on the finished frame however far the zoom goes.
  await stick.click()
  await expect(stick).toHaveAttribute("aria-checked", "false")
  await expect.poll(async () => near(await previewPixel(page, 0.43, 0.4), arrow, 40)).toBe(true)
  await page.screenshot({ path: "/tmp/claude-1000/gaps2/recorder-arrow-unstuck.png" })

  // Text stays put by default.
  await page.getByTestId("play").focus()
  await page.keyboard.press("Escape")
  await page.getByRole("button", { name: "Text", exact: true }).click()
  await expect(page.getByRole("switch", { name: "Stick to the screen" })).toHaveAttribute("aria-checked", "false")
})

/** The parts of a GIF that matter here: its size, its frames' delays and how often it loops (0: forever). */
function readGif(bytes: Uint8Array) {
  const text = (from: number, length: number) => String.fromCharCode(...bytes.subarray(from, from + length))
  expect(text(0, 6)).toBe("GIF89a")
  const word = (at: number) => bytes[at] | (bytes[at + 1] << 8)
  const width = word(6)
  const height = word(8)
  let at = 13
  if (bytes[10] & 0x80) at += 3 * 2 ** ((bytes[10] & 7) + 1)
  const skipBlocks = () => { while (bytes[at] !== 0) at += bytes[at] + 1; at++ }
  const delays: number[] = []
  let loops: number | null = null
  let frames = 0
  while (at < bytes.length && bytes[at] !== 0x3b) {
    if (bytes[at] === 0x21) {
      const label = bytes[at + 1]
      at += 2
      if (label === 0xf9) delays.push(word(at + 2) * 10)
      if (label === 0xff && text(at + 1, 11) === "NETSCAPE2.0") loops = word(at + 14)
      skipBlocks()
    } else if (bytes[at] === 0x2c) {
      frames++
      const packed = bytes[at + 9]
      at += 10
      if (packed & 0x80) at += 3 * 2 ** ((packed & 7) + 1)
      at++ // LZW minimum code size
      skipBlocks()
    } else {
      throw new Error(`Unexpected GIF block 0x${bytes[at].toString(16)} at ${at}`)
    }
  }
  expect(bytes[at]).toBe(0x3b)
  return { width, height, frames, delays, loops }
}

test("a GIF export has the chosen size, one frame per tick of its frame rate, and loops forever", async ({ page }) => {
  test.setTimeout(120_000)
  await open(page)
  await importFile(page, await screenVideo(page, 3))
  await page.getByTestId("export").click()
  const dialog = page.getByRole("dialog", { name: "Export video" })
  await dialog.getByRole("button", { name: "GIF", exact: true }).click()
  await dialog.getByRole("button", { name: "480px" }).click()
  await dialog.getByRole("button", { name: "10 fps" }).click()
  await dialog.getByRole("button", { name: "Export GIF" }).click()
  const result = dialog.getByTestId("export-result")
  await expect(result).toBeVisible({ timeout: 90_000 })
  const file = await downloadFrom(page, () => dialog.getByRole("button", { name: /^Download/ }).click())
  expect(file.name).toBe("demo.gif")

  const gif = readGif(file.bytes)
  // 16:9 output, 480 px wide; 3 s at 10 fps.
  expect([gif.width, gif.height]).toEqual([480, 270])
  expect(gif.frames).toBe(30)
  expect(Number(await result.getAttribute("data-frames"))).toBe(30)
  expect(gif.delays).toHaveLength(30)
  expect(new Set(gif.delays)).toEqual(new Set([100]))
  expect(gif.loops).toBe(0)
})

test("Suggest zooms finds the one corner of a still screen that changes", async ({ page }) => {
  test.setTimeout(120_000)
  await open(page)
  await importFile(page, await makeVideo(page, { container: "mp4", video: "avc", width: 1280, height: 720, seconds: 6, fps: 30, pattern: "corner" }))
  await page.getByRole("button", { name: "Suggest zooms" }).click()
  await expect(page.getByTestId("editor-notice")).toContainText("Suggested 1 zoom", { timeout: 60_000 })
  const zooms = page.locator('[data-lane="zoom"]')
  await expect(zooms).toHaveCount(1)

  // It frames the box near the top right (x 82–96%, y 4–20% of the recording) around when it changed (2–3.5 s).
  await zooms.first().click()
  const [x, y] = (await page.getByTestId("zoom-target").innerText()).split("·").map((part) => parseInt(part, 10))
  expect(x).toBeGreaterThanOrEqual(80)
  expect(x).toBeLessThanOrEqual(97)
  expect(y).toBeGreaterThanOrEqual(4)
  expect(y).toBeLessThanOrEqual(22)
  const label = (await zooms.first().getAttribute("aria-label"))!
  const [start, end] = [...label.matchAll(/(\d+):(\d+(?:\.\d+)?)/g)].map((match) => Number(match[1]) * 60 + Number(match[2]))
  expect(start).toBeGreaterThan(1)
  expect(start).toBeLessThan(2.2)
  expect(end).toBeGreaterThan(3.4)
  expect(end).toBeLessThanOrEqual(5.2)
})

test("a project file saves and reopens, and the edit survives a reload", async ({ page }) => {
  test.setTimeout(120_000)
  await open(page)
  await importFile(page, await screenVideo(page, 3))
  await page.getByRole("button", { name: "Zoom", exact: true }).click()
  await page.keyboard.press("Escape")
  await page.getByRole("button", { name: "Cut", exact: true }).click()
  await expect(page.locator('[data-lane="zoom"]')).toHaveCount(1)
  await expect(page.getByTestId("save-status")).toHaveAttribute("data-state", "saved")

  await page.reload()
  await expect(page.getByTestId("preview-canvas")).toHaveAttribute("data-ready", "true")
  await expect(page.locator('[data-lane="zoom"]')).toHaveCount(1)

  await page.getByTestId("project-menu").click()
  const project = await downloadFrom(page, () => page.getByTestId("save-project").click())
  expect(project.name).toBe("demo.hyscreen")
  page.once("dialog", (dialog) => void dialog.accept())
  await page.getByTestId("project-menu").click()
  await page.getByRole("menuitem", { name: "New project" }).click()
  await expect(page.getByTestId("record-setup")).toBeVisible()
  await page.locator('input[aria-label="Choose a screen recording or project"]').setInputFiles({ name: "demo.hyscreen", mimeType: "application/zip", buffer: Buffer.from(project.bytes) })
  await expect(page.getByTestId("preview-canvas")).toHaveAttribute("data-ready", "true")
  await expect(page.locator('[data-lane="zoom"]')).toHaveCount(1)
  await expect(page.getByTestId("document-summary")).toContainText("demo")

  await page.locator('input[aria-label="Choose a project file to open"]').setInputFiles({ name: "broken.hyscreen", mimeType: "application/zip", buffer: Buffer.from("not a project") })
  await expect(page.getByTestId("editor-notice")).toBeVisible()
  await expect(page.locator('[data-lane="zoom"]')).toHaveCount(1)
})

test("records the fake screen with a camera and microphone, with pause, and opens the take in the editor", async ({ page }) => {
  test.setTimeout(120_000)
  await open(page)
  const setup = page.getByTestId("record-setup")
  await setup.getByRole("switch", { name: /Camera/ }).click()
  await expect(setup.getByRole("switch", { name: /Camera/ })).toHaveAttribute("aria-checked", "true")
  await setup.getByRole("switch", { name: /Countdown/ }).click()
  await page.getByTestId("start-recording").click()

  const error = page.getByTestId("record-error")
  const time = page.getByTestId("rec-time")
  await expect(time.or(error)).toBeVisible()
  if (await error.isVisible()) test.skip(true, `This Chromium can't share a screen headlessly: ${await error.textContent()}`)
  await expect(page.getByTestId("live-screen")).toBeVisible()
  await expect(time).toHaveText("0:02", { timeout: 10_000 })
  await page.getByRole("button", { name: "Pause" }).click()
  await expect(page.getByRole("button", { name: "Resume" })).toBeVisible()
  await page.getByRole("button", { name: "Resume" }).click()
  await expect(time).toHaveText("0:03", { timeout: 10_000 })
  await page.getByRole("button", { name: "Stop" }).click()

  await expect(page.getByTestId("preview-canvas")).toHaveAttribute("data-ready", "true", { timeout: 60_000 })
  // A camera track means the camera lane's controls show up.
  await expect(page.getByRole("button", { name: "Hide camera" })).toBeVisible()
  const summary = await page.getByTestId("document-summary").textContent()
  expect(summary).toMatch(/0:0[2-4]/)
})

test("a take interrupted by a reload is offered back and opens in the editor", async ({ page }) => {
  test.setTimeout(120_000)
  await open(page)
  await page.getByTestId("record-setup").getByRole("switch", { name: /Countdown/ }).click()
  await page.getByTestId("start-recording").click()
  const time = page.getByTestId("rec-time")
  const error = page.getByTestId("record-error")
  await expect(time.or(error)).toBeVisible()
  if (await error.isVisible()) test.skip(true, `This Chromium can't share a screen headlessly: ${await error.textContent()}`)
  await expect(time).toHaveText("0:03", { timeout: 10_000 })

  // Pieces are written every second, so a reload (or a crash) keeps what was recorded.
  await page.reload()
  const recover = page.getByTestId("recover")
  await expect(recover).toBeVisible()
  await recover.getByRole("button", { name: "Recover" }).click()
  await expect(page.getByTestId("preview-canvas")).toHaveAttribute("data-ready", "true", { timeout: 60_000 })
  expect(await page.getByTestId("document-summary").textContent()).toMatch(/0:0[1-4]/)
  // Once recovered it's the project, not an unfinished take.
  await expect(page.getByTestId("save-status")).toHaveAttribute("data-state", "saved")
  await page.reload()
  await expect(page.getByTestId("preview-canvas")).toHaveAttribute("data-ready", "true")
  await expect(page.getByTestId("recover")).toHaveCount(0)
})

test("on a phone the top bar fits: nothing overlaps, and Recordings is in the Project menu", async ({ page }) => {
  test.setTimeout(60_000)
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page)
  await importFile(page, await screenVideo(page, 2))
  const boxes = await page.locator("header button:visible").evaluateAll((buttons) => buttons.map((button) => {
    const rect = button.getBoundingClientRect()
    return { name: button.getAttribute("aria-label") ?? button.textContent, left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom }
  }))
  for (const [index, a] of boxes.entries()) {
    for (const b of boxes.slice(index + 1)) {
      const overlaps = a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1
      expect(overlaps, `${a.name} overlaps ${b.name}`).toBe(false)
    }
    expect(a.right, `${a.name} fits`).toBeLessThanOrEqual(390)
  }
  await expect(page.getByRole("button", { name: "Redo" })).toBeVisible()
  await page.getByTestId("project-menu").click()
  await page.getByRole("menuitem", { name: /Recordings/ }).click()
  await expect(page.getByRole("dialog", { name: /Recordings/ })).toBeVisible()
})

// The editor opens with the app's sidebar folded. From a 1024 px screen the Look panel, the preview and the
// Properties panel sit side by side with the timeline across the bottom; on a tablet it is one column: the preview,
// its timeline right under it, then the two panels side by side.
for (const [width, height, sideBySide] of [[1024, 768, true], [768, 1024, false]] as const) {
  test(`at ${width} px the panels are ${sideBySide ? "beside the preview" : "under it, side by side"}, with nothing scrolling sideways`, async ({ page }) => {
    test.setTimeout(60_000)
    await page.setViewportSize({ width, height })
    await open(page)
    await importFile(page, await screenVideo(page, 2))
    const stage = (await page.getByTestId("stage").boundingBox())!
    const look = (await page.getByRole("complementary", { name: "Look" }).boundingBox())!
    const inspector = (await page.getByRole("complementary", { name: "Properties" }).boundingBox())!
    const timeline = (await page.getByTestId("play").boundingBox())!
    if (sideBySide) {
      expect(look.x + look.width).toBeLessThanOrEqual(stage.x + 1)
      expect(inspector.x).toBeGreaterThanOrEqual(stage.x + stage.width - 1)
      expect(Math.abs(inspector.y - look.y)).toBeLessThan(2)
      expect(timeline.y).toBeGreaterThan(stage.y + stage.height - 1)
      expect(timeline.y).toBeGreaterThan(look.y + look.height - 1)
      expect(stage.height).toBeGreaterThan(220)
      await expect(page.getByRole("tab", { name: "Fill" })).toBeInViewport()
      await expect(page.getByRole("radiogroup", { name: "Silk wallpapers" })).toBeInViewport()
    } else {
      expect(timeline.y).toBeGreaterThan(stage.y + stage.height - 1)
      expect(look.y).toBeGreaterThan(timeline.y)
      expect(Math.abs(inspector.y - look.y)).toBeLessThan(2)
      expect(inspector.x).toBeGreaterThanOrEqual(look.x + look.width - 1)
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
  })
}

// Full screen covers the app's rail and corner buttons; the Panels menu hides and swaps the side panels, their inner
// edges resize them, and the choice is remembered after a reload.
test("full screen, and the side panels hide, swap sides and resize", async ({ page }) => {
  test.setTimeout(60_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await open(page)
  await importFile(page, await screenVideo(page, 2))
  const workspace = page.getByTestId("workspace")
  const look = page.getByRole("complementary", { name: "Look" })
  const properties = page.getByRole("complementary", { name: "Properties" })
  const stage = page.getByTestId("stage")

  // F, or the button, toggles full screen: the editor then fills the window, over the rail.
  await page.getByTestId("stage").click({ position: { x: 5, y: 5 } })
  await page.keyboard.press("f")
  await expect(workspace).toHaveAttribute("data-fullscreen", "true")
  const viewport = page.viewportSize()!
  const box = (await workspace.boundingBox())!
  expect([box.x, box.y, Math.round(box.width), Math.round(box.height)]).toEqual([0, 0, viewport.width, viewport.height])
  await expect(page.getByRole("button", { name: /Switch to (light|dark) mode/ })).toBeHidden()
  await page.getByRole("button", { name: "Exit full screen" }).click()
  await expect(workspace).not.toHaveAttribute("data-fullscreen", "true")
  await expect(page.getByRole("button", { name: /Switch to (light|dark) mode/ })).toBeVisible()

  // Hide the Properties panel: the preview grows into its place.
  const wide = (await stage.boundingBox())!.width
  await page.getByTestId("panels-menu").click()
  await page.getByRole("menuitemcheckbox", { name: "Properties" }).click()
  await page.keyboard.press("Escape")
  await expect(page.getByRole("menu")).toHaveCount(0)
  await expect(properties).toBeHidden()
  expect((await stage.boundingBox())!.width).toBeGreaterThan(wide + 100)

  // Show it again and swap sides: Look is now on the right of the preview, Properties on the left.
  await page.getByTestId("panels-menu").click()
  await page.getByRole("menuitemcheckbox", { name: "Properties" }).click()
  await page.getByRole("menuitemcheckbox", { name: "Swap sides" }).click()
  await page.keyboard.press("Escape")
  await expect(page.getByRole("menu")).toHaveCount(0)
  await expect(properties).toBeVisible()
  const swapped = { look: (await look.boundingBox())!, stage: (await stage.boundingBox())!, properties: (await properties.boundingBox())! }
  expect(swapped.properties.x + swapped.properties.width).toBeLessThanOrEqual(swapped.stage.x + 1)
  expect(swapped.look.x).toBeGreaterThanOrEqual(swapped.stage.x + swapped.stage.width - 1)

  // The Look panel's inner edge (now its left one) resizes it from the keyboard.
  const handle = page.getByRole("separator", { name: "Resize Look" })
  const before = swapped.look.width
  await handle.focus()
  await page.keyboard.press("ArrowLeft")
  await page.keyboard.press("ArrowLeft")
  await expect.poll(async () => Math.round((await look.boundingBox())!.width)).toBe(Math.round(before) + 32)

  // A reload keeps the layout; Reset layout puts it back.
  await page.reload()
  await expect(page.getByTestId("preview-canvas")).toHaveAttribute("data-ready", "true")
  const kept = { look: (await look.boundingBox())!, stage: (await stage.boundingBox())! }
  expect(kept.look.x).toBeGreaterThan(kept.stage.x)
  expect(Math.round(kept.look.width)).toBe(Math.round(before) + 32)
  await page.getByTestId("panels-menu").click()
  await page.getByRole("menuitem", { name: "Reset layout" }).click()
  const reset = { look: (await look.boundingBox())!, stage: (await stage.boundingBox())! }
  expect(reset.look.x + reset.look.width).toBeLessThanOrEqual(reset.stage.x + 1)
})

test("shortcuts don't add zooms or text behind the Recordings dialog", async ({ page }) => {
  test.setTimeout(120_000)
  await open(page)
  await importFile(page, await screenVideo(page, 2))
  const items = page.locator('[data-lane="zoom"], [data-lane="annotation"]')
  await expect(items).toHaveCount(0)

  await page.getByTestId("open-recordings").click()
  await expect(page.getByTestId("recordings")).toBeVisible()
  for (const key of ["z", "t", "a"]) await page.keyboard.press(key)
  await page.getByRole("button", { name: "Close recordings" }).click()
  await expect(page.getByTestId("recordings")).toHaveCount(0)
  await expect(items).toHaveCount(0)

  // Closed again, Z adds a zoom.
  await page.getByTestId("play").focus()
  await page.keyboard.press("z")
  await expect(page.locator('[data-lane="zoom"]')).toHaveCount(1)
})
