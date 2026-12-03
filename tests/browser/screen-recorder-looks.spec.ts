import { mkdir, readFile } from "node:fs/promises"
import { expect, test, type Page } from "./support/test"

import { makeVideo, pixelsAt, serveMediabunny } from "./support/media"

// The Screen Recorder's looks: one-click Looks, the browser and device frames, the 3D camera, the crop and the
// green-screen key, each exported to MP4 and checked pixel by pixel; and camera-only recording.

test.use({
  launchOptions: {
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
    args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"],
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

/** 1280×720, four flat colours: red top left, green top right, blue bottom left, white bottom right. */
const quadrants = (page: Page, seconds = 2) => makeVideo(page, { container: "mp4", video: "avc", width: 1280, height: 720, seconds, fps: 30, pattern: "quadrants" })

async function importFile(page: Page, buffer: Buffer) {
  await page.locator('input[aria-label="Choose a screen recording or project"]').setInputFiles({ name: "demo.mp4", mimeType: "video/mp4", buffer })
  await expect(page.getByTestId("preview-canvas")).toHaveAttribute("data-ready", "true")
}

/** Exports a 720p MP4 (1280×720) and returns its bytes. */
async function exportMp4(page: Page) {
  await page.getByTestId("export").click()
  const dialog = page.getByRole("dialog", { name: "Export video" })
  await dialog.getByRole("button", { name: "720p" }).click()
  await dialog.getByRole("button", { name: "Export MP4" }).click()
  await expect(dialog.getByTestId("export-result")).toBeVisible({ timeout: 150_000 })
  const [download] = await Promise.all([page.waitForEvent("download"), dialog.getByRole("button", { name: /^Download/ }).click()])
  const bytes = new Uint8Array(await readFile((await download.path())!))
  await dialog.getByRole("button", { name: "Close" }).first().click().catch(() => undefined)
  return bytes
}

const near = (a: number[], b: number[], tolerance = 34) => a.every((value, index) => Math.abs(value - b[index]) <= tolerance)
const RED = [255, 0, 0]
const BLUE = [0, 0, 255]
const WHITE = [255, 255, 255]
const GREEN = [0, 255, 0]

/** A colour background (#111827), so what isn't the recording is easy to tell apart; then the Frame tab. */
async function solidBackground(page: Page) {
  await inkBackground(page)
  await lookTab(page, "Frame")
}
const BG = [17, 24, 39]

test("a Look restyles the whole video in one click, undoes in one step, and the export shows it", async ({ page }) => {
  test.setTimeout(180_000)
  await open(page)
  await importFile(page, await quadrants(page))
  await lookTab(page, "Frame")
  // A new project already looks like Studio.
  await expect(page.getByTestId("look-studio")).toHaveAttribute("aria-checked", "true")

  await page.getByTestId("look-midnight").click()
  await expect(page.getByTestId("look-midnight")).toHaveAttribute("aria-checked", "true")
  await expect(page.getByRole("radio", { name: "Dark browser" })).toHaveAttribute("aria-checked", "true")
  await expect(page.getByRole("radiogroup", { name: "Shadow" }).getByRole("radio", { name: "Strong" })).toHaveAttribute("aria-checked", "true")
  await page.getByTestId("frame-address").fill("acme.dev")

  // The address edit and the Look are separate steps; one undo takes the address back, another the whole Look.
  await page.locator("body").click({ position: { x: 2, y: 2 } })
  await page.keyboard.press("Control+z")
  await expect(page.getByTestId("frame-address")).toHaveValue("yourproduct.com")
  await page.keyboard.press("Control+z")
  await expect(page.getByTestId("look-studio")).toHaveAttribute("aria-checked", "true")
  await expect(page.getByTestId("frame-address")).toHaveCount(0)
  await page.keyboard.press("Control+Shift+z")
  await expect(page.getByTestId("look-midnight")).toHaveAttribute("aria-checked", "true")

  // Live thumbnails: each is drawn from the recording (its middle shows the quadrants' colours, not a placeholder).
  const thumb = await page.getByTestId("look-desk").locator("canvas").evaluate((canvas: HTMLCanvasElement) => {
    const data = canvas.getContext("2d")!.getImageData(Math.round(canvas.width * 0.35), Math.round(canvas.height * 0.3), 1, 1).data
    return [data[0], data[1], data[2]]
  })
  expect(near(thumb, RED, 60)).toBe(true)

  const bytes = await exportMp4(page)
  // Midnight at 1280×720: a dark browser window 978 px wide inside 8% padding (57.6 px); its 55 px bar on top.
  // Frame units: page 1000×562.5 with a 56-unit bar → 0.978 px per unit, window from x 151, y 57.6.
  const [bar, page1, page4, corner] = await pixelsAt(page, bytes, 1, [[347, 85], [347, 210], [930, 560], [4, 4]])
  expect(near(bar, [35, 36, 40], 20)).toBe(true)
  expect(near(page1, RED)).toBe(true)
  expect(near(page4, WHITE)).toBe(true)
  expect(Math.max(...corner)).toBeLessThan(90)
})

test("a laptop frame wraps the recording, and the 3D camera turns it in perspective", async ({ page }) => {
  test.setTimeout(240_000)
  await open(page)
  await importFile(page, await quadrants(page))
  await solidBackground(page)
  await page.getByRole("radio", { name: "Laptop" }).click()
  await expect(page.getByRole("radio", { name: "Laptop" })).toHaveAttribute("aria-checked", "true")

  const flat = await exportMp4(page)
  // Laptop at 1280×720: 1225×672.5 units (lid 1056 wide, base 1225), 0.8993 px per unit, from x 89.2, y 57.6.
  // Bezel at units (99.5, 300); the screen from units (112.5, 34), 1000×562.5; the base around unit y 650.
  const [bezel, topLeft, bottomRight, base, background] = await pixelsAt(page, flat, 1, [[179, 327], [415, 214], [864, 467], [640, 642], [30, 360]])
  expect(Math.max(...bezel)).toBeLessThan(40)
  expect(near(topLeft, RED)).toBe(true)
  expect(near(bottomRight, WHITE)).toBe(true)
  expect(Math.max(...base)).toBeGreaterThan(20)
  expect(Math.max(...base)).toBeLessThan(120)
  expect(near(background, BG, 12)).toBe(true)

  // Screen turned left: the left side goes away from the eye, so it is shorter than the right side.
  await page.getByRole("radiogroup", { name: "3D camera" }).getByRole("radio", { name: "Left", exact: true }).click()
  const tilted = await exportMp4(page)
  const column = async (x: number) => {
    const ys = Array.from({ length: 72 }, (_, index) => index * 10 + 5)
    const pixels = await pixelsAt(page, tilted, 1, ys.map((y) => [x, y] as [number, number]))
    const inside = ys.filter((_, index) => !near(pixels[index], BG, 14))
    return inside.length ? inside[inside.length - 1] - inside[0] : 0
  }
  const left = await column(330)
  const right = await column(950)
  expect(left).toBeGreaterThan(200)
  expect(right).toBeGreaterThan(left + 20)
})

test("the crop cuts the captured area: dragged on the preview, set exactly in pixels, and exported", async ({ page }) => {
  test.setTimeout(180_000)
  await open(page)
  await importFile(page, await quadrants(page))
  await solidBackground(page)

  // Drag the top edge down by half: about 360 px of the recording.
  await page.getByTestId("crop-toggle").click()
  await expect(page.getByTestId("crop-overlay")).toBeVisible()
  const box = (await page.getByTestId("crop-box").boundingBox())!
  const handle = (await page.getByTestId("crop-n").boundingBox())!
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2)
  await page.mouse.down()
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2 + box.height / 4, { steps: 4 })
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2 + box.height / 2, { steps: 4 })
  await page.mouse.up()
  const top = Number(await page.getByTestId("crop-field-y").inputValue())
  expect(top).toBeGreaterThan(340)
  expect(top).toBeLessThan(380)
  // The preview shows the whole recording while cropping, so the handles sit on it.
  await page.getByTestId("crop-toggle").click()
  await expect(page.getByTestId("crop-overlay")).toHaveCount(0)

  // Exactly the bottom half: blue on the left, white on the right.
  await page.getByTestId("crop-field-y").fill("360")
  await page.getByTestId("crop-field-height").fill("360")
  await expect(page.getByTestId("crop-field-height")).toHaveValue("360")

  const bytes = await exportMp4(page)
  // 1280×360 in 1164.8×604.8 of room: 1164.8×327.6 px at x 57.6, y 196.2.
  const [left, right, above, below] = await pixelsAt(page, bytes, 1, [[349, 360], [931, 360], [640, 150], [640, 580]])
  expect(near(left, BLUE)).toBe(true)
  expect(near(right, WHITE)).toBe(true)
  expect(near(above, BG, 12)).toBe(true)
  expect(near(below, BG, 12)).toBe(true)
})

test("a green-screen key cuts the camera's background out, in the preview and the export", async ({ page }) => {
  test.setTimeout(180_000)
  await open(page)
  await importFile(page, await quadrants(page))
  await lookTab(page, "Webcam")
  await page.locator('input[aria-label="Choose a camera video"]').setInputFiles({ name: "camera.mp4", mimeType: "video/mp4", buffer: await makeVideo(page, { container: "mp4", video: "avc", width: 320, height: 320, seconds: 2, fps: 30, pattern: "solid", color: "#00ff00" }) })
  await expect(page.getByRole("switch", { name: "Remove the camera’s background colour" })).toBeVisible()
  // The bubble sits over the recording's white quadrant at (1160, 600) of a 1280×720 frame.
  const preview = async () => page.getByTestId("preview-canvas").evaluate((canvas: HTMLCanvasElement) => {
    const data = canvas.getContext("2d")!.getImageData(Math.round(canvas.width * (1160 / 1280)), Math.round(canvas.height * (600 / 720)), 1, 1).data
    return [data[0], data[1], data[2]]
  })
  await expect.poll(async () => near(await preview(), GREEN, 50)).toBe(true)

  await page.getByRole("switch", { name: "Remove the camera’s background colour" }).click()
  await page.getByRole("button", { name: "#00ff00" }).click()
  await expect.poll(async () => near(await preview(), WHITE, 40)).toBe(true)

  const bytes = await exportMp4(page)
  const [keyed] = await pixelsAt(page, bytes, 1, [[1160, 600]])
  expect(near(keyed, WHITE)).toBe(true)
})

test("camera-only mode records the webcam and microphone into the same editor", async ({ page }) => {
  test.setTimeout(90_000)
  await open(page)
  await page.getByTestId("mode-camera").click()
  await expect(page.getByRole("heading", { name: "Record yourself" })).toBeVisible()
  await expect(page.getByRole("switch", { name: /Tab and system audio/ })).toHaveCount(0)
  const countdown = page.getByRole("switch", { name: /Countdown/ })
  if ((await countdown.getAttribute("aria-checked")) === "true") await countdown.click()
  await page.getByTestId("start-recording").click()
  await expect(page.getByTestId("rec-time")).toBeVisible()
  await expect(page.getByTestId("rec-time")).toHaveText(/0:0[2-9]/, { timeout: 10_000 })
  await page.getByRole("button", { name: "Stop" }).click()
  await expect(page.getByTestId("preview-canvas")).toHaveAttribute("data-ready", "true", { timeout: 30_000 })
  // The webcam is the main picture (Chromium's fake camera gives the 1920×1080 asked for), with no separate bubble.
  await expect(page.getByTestId("document-summary")).toContainText("1920 × 1080")
  await lookTab(page, "Webcam")
  await expect(page.getByText("This take has no camera.")).toBeVisible()
  await lookTab(page, "Frame")
  await page.getByTestId("look-orbit").click()
  await expect(page.getByTestId("look-orbit")).toHaveAttribute("aria-checked", "true")
})

/* ------------------------------------------------------------------ screenshots */

for (const [width, height] of [[1440, 900], [390, 844]] as const) {
  for (const scheme of ["light", "dark"] as const) {
    test(`screenshots: Looks at ${width} px, ${scheme}`, async ({ page }) => {
      test.setTimeout(90_000)
      await page.emulateMedia({ colorScheme: scheme })
      await page.setViewportSize({ width, height })
      await open(page)
      await page.evaluate((value) => { try { localStorage.setItem("theme", value) } catch { /* private mode */ } }, scheme)
      await page.reload()
      await expect(page.getByTestId("record-setup")).toBeVisible()
      await mkdir("/tmp/claude-1000/looks", { recursive: true })
      await page.screenshot({ path: `/tmp/claude-1000/looks/record-${width}-${scheme}.png` })
      await importFile(page, await makeVideo(page, { container: "mp4", video: "avc", width: 1280, height: 720, seconds: 2, fps: 30, pattern: "noise" }))
      await lookTab(page, "Frame")
      await page.getByTestId("look-keynote").click()
      await expect(page.getByTestId("look-keynote")).toHaveAttribute("aria-checked", "true")
      await page.waitForTimeout(600)
      await page.screenshot({ path: `/tmp/claude-1000/looks/keynote-${width}-${scheme}.png` })
      await page.getByTestId("look-midnight").click()
      await page.getByRole("radiogroup", { name: "3D camera" }).getByRole("radio", { name: "Orbit", exact: true }).click()
      await page.waitForTimeout(600)
      await page.screenshot({ path: `/tmp/claude-1000/looks/midnight-orbit-${width}-${scheme}.png` })
      if (width > 1000) {
        await page.getByTestId("crop-toggle").scrollIntoViewIfNeeded()
        await page.getByTestId("crop-toggle").click()
        await page.waitForTimeout(400)
        await page.screenshot({ path: `/tmp/claude-1000/looks/crop-${width}-${scheme}.png` })
        await page.getByTestId("crop-toggle").click()
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
    })
  }
}
