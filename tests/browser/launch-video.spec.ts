import { readFile } from "node:fs/promises"

import { expect, test, type Page } from "./support/test"
import { makeWav } from "./support/audio"
import { pixelsAt, probe, serveMediabunny } from "./support/media"

// Launch Video and Animated Typography: a template with a screenshot and music exported to MP4 (checked for its
// length, size, sound, the title drawn in the first scene and the screenshot in the device), typography frames that
// change over time, undo and redo, and a project that survives a reload and a .hylaunch round trip.

async function downloadFrom(page: Page, click: () => Promise<void>) {
  const [download] = await Promise.all([page.waitForEvent("download"), click()])
  return { name: download.suggestedFilename(), bytes: new Uint8Array(await readFile((await download.path())!)) }
}

/** A 1600×1000 magenta "screenshot" with white bars, made in the page. */
async function screenshotPng(page: Page) {
  return Buffer.from(await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(1600, 1000)
    const ctx = canvas.getContext("2d")!
    ctx.fillStyle = "#ff00aa"
    ctx.fillRect(0, 0, 1600, 1000)
    ctx.fillStyle = "#ffffff"
    for (let y = 100; y < 1000; y += 200) ctx.fillRect(100, y, 1400, 30)
    const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: "image/png" })).arrayBuffer())
    let text = ""
    for (const byte of bytes) text += String.fromCharCode(byte)
    return btoa(text)
  }), "base64")
}

const grid = (width: number, height: number, xs: [number, number], ys: [number, number], nx: number, ny: number) =>
  Array.from({ length: nx * ny }, (_, index): [number, number] => {
    const x = xs[0] + ((xs[1] - xs[0]) * (index % nx)) / (nx - 1)
    const y = ys[0] + ((ys[1] - ys[0]) * Math.floor(index / nx)) / (ny - 1)
    return [Math.round(x * width), Math.round(y * height)]
  })

async function exportAs(page: Page, format: string, resolution = "720p") {
  await page.getByTestId("export").click()
  const dialog = page.getByRole("dialog", { name: "Export video" })
  await dialog.getByRole("button", { name: format, exact: true }).click()
  if (resolution) await dialog.getByRole("button", { name: resolution, exact: true }).click()
  await dialog.getByTestId("start-export").click()
  await expect(dialog.getByTestId("export-result")).toBeVisible({ timeout: 240_000 })
  const result = dialog.getByTestId("export-result")
  const expected = { duration: Number(await result.getAttribute("data-duration")), width: Number(await result.getAttribute("data-width")), height: Number(await result.getAttribute("data-height")) }
  const file = await downloadFrom(page, () => dialog.getByTestId("download-export").click())
  await dialog.getByRole("button", { name: "Close export" }).click()
  return { ...file, expected }
}

test("a template with a screenshot and music exports an MP4 with the title, the screenshot and sound", async ({ page, context }) => {
  test.setTimeout(360_000)
  await serveMediabunny(context)
  await page.goto("/tools/launch-video")
  await expect(page.getByTestId("preview-canvas")).toBeVisible()

  await page.getByTestId("tab-style").click()
  await page.getByTestId("template-keynote").click()
  await expect(page.getByTestId("scene-clip")).toHaveCount(6)

  // The feature scene gets a screenshot.
  await page.getByTestId("scene-clip").nth(1).click()
  await page.getByTestId("tab-scene").click()
  await page.getByTestId("feature-media-input").setInputFiles({ name: "app.png", mimeType: "image/png", buffer: await screenshotPng(page) })
  await expect(page.getByText("app.png")).toBeVisible()

  // Music: a 6 s tone, looped to cover the video.
  await page.getByTestId("music-input").setInputFiles({ name: "song.wav", mimeType: "audio/wav", buffer: makeWav([{ seconds: 6, hz: 440, amplitude: 0.3 }]) })
  await expect(page.getByTestId("music-fit")).toContainText("plays")

  const { name, bytes, expected } = await exportAs(page, "MP4")
  expect(name).toMatch(/\.mp4$/)
  const info = await probe(page, bytes)
  expect(info.video).toMatchObject({ codec: "avc", width: 1280, height: 720 })
  expect(expected).toMatchObject({ width: 1280, height: 720 })
  expect(Math.abs(info.duration - expected.duration)).toBeLessThan(0.15)
  expect(expected.duration).toBeGreaterThan(20)
  expect(info.audio?.codec).toBe("aac")

  // The title, white on the dark template, is drawn in the first scene once it has risen in, and not before.
  const titleBand = grid(1280, 720, [0.36, 0.64], [0.47, 0.56], 48, 4)
  const bright = (pixels: [number, number, number][]) => pixels.filter(([r, g, b]) => r > 200 && g > 200 && b > 200).length
  expect(bright(await pixelsAt(page, bytes, 0, titleBand))).toBe(0)
  expect(bright(await pixelsAt(page, bytes, 2.5, titleBand))).toBeGreaterThan(8)

  // The screenshot shows in the laptop during the feature scene.
  const device = await pixelsAt(page, bytes, 5, grid(1280, 720, [0.08, 0.6], [0.2, 0.8], 24, 14))
  expect(device.filter(([r, g, b]) => r > 170 && g < 100 && b > 110).length).toBeGreaterThan(10)
})

test("Animated Typography exports frames that change over time and labels transparent support honestly", async ({ page, context }) => {
  test.setTimeout(240_000)
  await serveMediabunny(context)
  await page.goto("/tools/animated-typography")
  await expect(page.getByTestId("preview-canvas")).toBeVisible()
  await expect(page.getByTestId("line-card")).toHaveCount(3)

  await page.getByTestId("export").click()
  const dialog = page.getByRole("dialog", { name: "Export video" })
  await dialog.getByRole("button", { name: "Transparent", exact: true }).click()
  await expect(dialog.getByTestId("alpha-support")).toHaveText(/^(Supported here|Not supported in this browser)/)
  await dialog.getByRole("button", { name: "Close export" }).click()

  const { bytes, expected } = await exportAs(page, "WebM")
  const info = await probe(page, bytes)
  expect(info.video).toMatchObject({ codec: "vp9", width: 1280, height: 720 })
  expect(Math.abs(info.duration - expected.duration)).toBeLessThan(0.15)
  const points = grid(1280, 720, [0.15, 0.85], [0.3, 0.7], 32, 12)
  const early = await pixelsAt(page, bytes, 0.1, points)
  const late = await pixelsAt(page, bytes, 3, points)
  const changed = early.filter((pixel, index) => Math.abs(pixel[0] - late[index][0]) + Math.abs(pixel[1] - late[index][1]) + Math.abs(pixel[2] - late[index][2]) > 90).length
  expect(changed).toBeGreaterThan(15)
})

test("edits undo and redo, and the project survives a reload and a .hylaunch round trip", async ({ page }) => {
  test.setTimeout(120_000)
  await page.goto("/tools/launch-video")
  const title = page.getByTestId("field-title")
  await expect(title).toBeVisible()
  await title.fill("Ship it")
  await page.getByTestId("tab-style").click()
  await page.getByRole("button", { name: "9:16" }).click()
  await page.getByTestId("undo").click()
  await expect(page.getByTestId("document-summary")).toContainText("16:9")
  await page.getByTestId("redo").click()
  await expect(page.getByTestId("document-summary")).toContainText("9:16")

  await expect(page.getByTestId("save-status")).toHaveAttribute("data-state", "saved")
  await page.reload()
  await expect(page.getByTestId("document-summary")).toContainText("9:16")
  await expect(page.getByTestId("field-title")).toHaveValue("Ship it")

  const saved = await downloadFrom(page, () => page.getByTestId("save-project").click())
  expect(saved.name).toMatch(/\.hylaunch$/)
  page.once("dialog", (dialog) => void dialog.accept())
  await page.getByRole("button", { name: "New project" }).click()
  await expect(page.getByTestId("field-title")).toHaveValue("Meet Nova")
  await page.getByTestId("project-input").setInputFiles({ name: saved.name, mimeType: "application/zip", buffer: Buffer.from(saved.bytes) })
  await expect(page.getByTestId("field-title")).toHaveValue("Ship it")
  await expect(page.getByTestId("document-summary")).toContainText("9:16")
})
