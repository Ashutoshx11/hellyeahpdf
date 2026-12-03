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
  await page.getByRole("button", { name: "Colour", exact: true }).first().click()

  // Webcam: an imported camera video (a recording would bring its own).
  await page.getByRole("tab", { name: "Camera" }).click()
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

  const project = await downloadFrom(page, () => page.getByTestId("save-project").click())
  expect(project.name).toBe("demo.hyscreen")
  page.once("dialog", (dialog) => void dialog.accept())
  await page.getByRole("button", { name: "New project" }).click()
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
