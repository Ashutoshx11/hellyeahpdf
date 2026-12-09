import { readFile } from "node:fs/promises"
import { expect, test, type Download, type Page } from "./support/test"

// The Screenshot Editor end to end: Screenshot Studio opens it, a screenshot is framed on a wallpaper with text and an arrow,
// and the exported PNG is decoded back and compared with the canvas on screen (corners, the text, and the whole
// picture at a small size). Text-only and code designs export too; undo, redo and reload keep the design; it fits a phone.

const errors = new WeakMap<Page, string[]>()
test.beforeEach(({ page }) => {
  const list: string[] = []
  errors.set(page, list)
  page.on("pageerror", (error) => list.push(error.message))
})
test.afterEach(async ({ page }) => expect(errors.get(page)).toEqual([]))

/** A made-up app screen with a sidebar, cards and an accent colour. */
async function appScreenshot(page: Page, width = 1600, height = 1000) {
  const base64 = await page.evaluate(async ({ width, height }) => {
    const canvas = new OffscreenCanvas(width, height)
    const ctx = canvas.getContext("2d")!
    ctx.fillStyle = "#f7f8fa"
    ctx.fillRect(0, 0, width, height)
    ctx.fillStyle = "#e9edf3"
    ctx.fillRect(0, 0, width * 0.18, height)
    ctx.fillStyle = "#2563eb"
    for (let row = 0; row < 3; row++) ctx.fillRect(width * 0.24 + row * width * 0.25, height * 0.12, width * 0.22, height * 0.3)
    ctx.fillStyle = "#111827"
    ctx.fillRect(width * 0.24, height * 0.5, width * 0.6, height * 0.05)
    const blob = await canvas.convertToBlob({ type: "image/png" })
    const bytes = new Uint8Array(await blob.arrayBuffer())
    let binary = ""
    for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000))
    return btoa(binary)
  }, { width, height })
  return Buffer.from(base64, "base64")
}

async function openEditor(page: Page, path = "/design") {
  await page.goto(path)
  await expect(page.getByTestId("design-canvas")).toBeVisible()
  await page.waitForFunction(() => {
    const input = document.querySelector('[data-testid="picture-input"]')
    return Boolean(input && Object.keys(input).some((key) => key.startsWith("__reactProps")))
  })
}

async function saved(download: Download) {
  return { name: download.suggestedFilename(), bytes: await readFile((await download.path())!) }
}

/**
 * Compares an exported picture with the canvas on screen: the mean difference over the whole picture at 64 px wide,
 * and the average colour of named regions (fractions of the picture), channel by channel.
 */
async function compareWithPreview(page: Page, png: Buffer, regions: Record<string, [number, number, number, number]>) {
  return page.evaluate(async ({ base64, regions }) => {
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))
    const exported = await createImageBitmap(new Blob([bytes], { type: "image/png" }))
    const preview = document.querySelector<HTMLCanvasElement>('[data-testid="design-canvas"]')!
    const small = (source: CanvasImageSource) => {
      const canvas = new OffscreenCanvas(64, Math.round((64 * exported.height) / exported.width))
      const ctx = canvas.getContext("2d")!
      ctx.imageSmoothingQuality = "high"
      ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
      return ctx.getImageData(0, 0, canvas.width, canvas.height).data
    }
    const a = small(exported)
    const b = small(preview)
    let total = 0
    for (let index = 0; index < a.length; index += 4) total += (Math.abs(a[index] - b[index]) + Math.abs(a[index + 1] - b[index + 1]) + Math.abs(a[index + 2] - b[index + 2])) / 3
    const average = (source: CanvasImageSource, width: number, height: number, [x, y, w, h]: number[]) => {
      const canvas = new OffscreenCanvas(1, 1)
      const ctx = canvas.getContext("2d")!
      ctx.imageSmoothingQuality = "high"
      ctx.drawImage(source, x * width, y * height, w * width, h * height, 0, 0, 1, 1)
      return [...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)]
    }
    const spread = (source: CanvasImageSource, width: number, height: number, [x, y, w, h]: number[]) => {
      const canvas = new OffscreenCanvas(48, 16)
      const ctx = canvas.getContext("2d")!
      ctx.drawImage(source, x * width, y * height, w * width, h * height, 0, 0, 48, 16)
      const data = ctx.getImageData(0, 0, 48, 16).data
      let min = 255, max = 0
      for (let index = 0; index < data.length; index += 4) { const l = (data[index] + data[index + 1] + data[index + 2]) / 3; min = Math.min(min, l); max = Math.max(max, l) }
      return max - min
    }
    const out: Record<string, { exported: number[]; preview: number[]; delta: number; spread: number }> = {}
    for (const [name, region] of Object.entries(regions)) {
      const e = average(exported, exported.width, exported.height, region)
      const p = average(preview, preview.width, preview.height, region)
      out[name] = { exported: e, preview: p, delta: Math.max(...e.map((value, index) => Math.abs(value - p[index]))), spread: spread(exported, exported.width, exported.height, region) }
    }
    return { width: exported.width, height: exported.height, meanDifference: total / (a.length / 4), regions: out }
  }, { base64: png.toString("base64"), regions })
}

test("clicking Screenshot Studio opens the editor, not a page of cards", async ({ page }) => {
  await page.goto("/dashboard")
  const rail = page.getByRole("navigation", { name: "Studios" })
  await rail.getByRole("link", { name: "Screenshot Studio", exact: true }).click()
  await expect(page).toHaveURL(/\/design$/)
  await expect(page.getByTestId("design-editor")).toBeVisible()
  await expect(page.getByTestId("empty-state")).toContainText("Drag & drop, click to browse, or paste")
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Screenshot Studio")
  // The editor opens with the studio sidebar folded, and the top bar's actions stay clear of the corner buttons.
  await expect(page.getByRole("separator", { name: "Resize sidebar" })).toHaveCount(0)
  const exportBox = (await page.getByTestId("open-export").boundingBox())!
  for (const name of [/Switch to (light|dark) mode/]) {
    const corner = (await page.getByRole("button", { name }).boundingBox())!
    expect(exportBox.x + exportBox.width, `Export clears ${name}`).toBeLessThan(corner.x)
  }
  // Ctrl+B brings the sidebar back; it lists templates, which open in the editor.
  await page.keyboard.press("Control+b")
  await expect(page.getByRole("separator", { name: "Resize sidebar" })).toBeVisible()
  const sidebar = page.getByRole("complementary", { name: "Screenshot Studio tools" })
  await expect(sidebar.getByRole("link", { name: "Screenshot Editor" })).toBeVisible()
  await sidebar.getByTestId("design-sidebar-templates").getByRole("link", { name: "Open Graph card" }).click()
  await expect(page.getByTestId("document-summary")).toHaveText("Untitled design · 1200 × 630")
  await expect(page.getByRole("tab", { name: /Layers/ })).toHaveText("Layers · 2")

  // The top bar's template library shows all twelve, and the pill over the canvas makes an App Store screen.
  await page.getByTestId("open-templates").click()
  const library = page.getByTestId("templates-dialog")
  await expect(library.locator("[data-template]")).toHaveCount(12)
  await library.locator('[data-template="clean"]').click()
  await expect(library).toHaveCount(0)
  await expect(page.getByTestId("document-summary")).toHaveText("Untitled design · 1600 × 900")
  await page.getByRole("button", { name: /Create App Store screenshots/ }).click()
  await expect(page.getByTestId("document-summary")).toHaveText("Untitled design · 1320 × 2868")
})

test("a screenshot on a wallpaper, in a frame, with text and an arrow exports a PNG that matches the preview", async ({ page }) => {
  test.setTimeout(120_000)
  await openEditor(page)
  await page.getByTestId("picture-input").setInputFiles({ name: "app.png", mimeType: "image/png", buffer: await appScreenshot(page) })
  await expect(page.getByTestId("shot-row")).toHaveCount(1)
  await expect(page.getByTestId("empty-state")).toHaveCount(0)

  // BG: a wallpaper.
  await page.getByRole("tab", { name: "BG" }).click()
  await page.locator('[data-wallpaper="tide"]').click()
  await expect(page.locator('[data-wallpaper="tide"]')).toHaveAttribute("aria-checked", "true")

  // Design: a dark browser window.
  await page.getByRole("tab", { name: "Design" }).click()
  await page.getByRole("radio", { name: "Browser", exact: true }).click()
  await expect(page.getByRole("radio", { name: "Browser", exact: true })).toHaveAttribute("aria-checked", "true")
  await page.getByRole("radiogroup", { name: "Window" }).getByRole("radio", { name: "Dark", exact: true }).click()
  await expect(page.getByRole("radiogroup", { name: "Window" }).getByRole("radio", { name: "Dark", exact: true })).toHaveAttribute("aria-checked", "true")

  // Text, typed in place, and an arrow.
  await page.getByRole("button", { name: "Text", exact: true }).click()
  const editor = page.getByTestId("text-editor")
  await expect(editor).toBeFocused()
  await editor.fill("Ship it today")
  await editor.press("Control+Enter")
  await expect(page.getByTestId("text-editor")).toHaveCount(0)
  await page.getByRole("button", { name: "Arrow", exact: true }).click()
  await expect(page.getByTestId("layer-inspector")).toContainText("Arrow")
  await page.keyboard.press("Escape")
  await page.getByRole("tab", { name: /Layers/ }).click()
  await expect(page.getByTestId("layers").getByRole("button", { name: "Ship it today", exact: true })).toBeVisible()
  await expect(page.getByTestId("layers").getByRole("button", { name: "Arrow", exact: true })).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(400)

  // Export a PNG at 1× and compare it with the preview.
  await page.getByTestId("open-export").click()
  const dialog = page.getByTestId("export-dialog")
  await dialog.getByRole("button", { name: "PNG", exact: true }).click()
  await dialog.getByRole("button", { name: /^1× · 1600 × 900/ }).click()
  const downloading = page.waitForEvent("download")
  await dialog.getByTestId("export-image").click()
  const png = await saved(await downloading)
  expect(png.name).toBe("Untitled-design.png")
  const result = await compareWithPreview(page, png.bytes, {
    "top left": [0, 0, 0.05, 0.05], "top right": [0.95, 0, 0.05, 0.05], "bottom left": [0, 0.95, 0.05, 0.05], "bottom right": [0.95, 0.95, 0.05, 0.05],
    text: [0.3, 0.085, 0.4, 0.06], screenshot: [0.35, 0.45, 0.3, 0.2],
  })
  expect(result.width).toBe(1600)
  expect(result.height).toBe(900)
  // The preview is drawn smaller than the export, so a detailed area (the screenshot) averages a little differently.
  for (const [name, region] of Object.entries(result.regions)) expect(region.delta, `${name}: ${JSON.stringify(region)}`).toBeLessThanOrEqual(name === "screenshot" ? 24 : 12)
  expect(result.regions.text.spread, "the text is drawn").toBeGreaterThan(60)
  expect(result.meanDifference).toBeLessThan(6)
  await expect(dialog.getByTestId("export-message")).toContainText("Saved Untitled-design.png")

  // JPEG and WebP save too, and a batch of sizes comes as one ZIP.
  for (const [format, extension] of [["JPEG", "jpg"], ["WebP", "webp"]] as const) {
    await dialog.getByRole("button", { name: format, exact: true }).click()
    const next = page.waitForEvent("download")
    await dialog.getByTestId("export-image").click()
    expect((await next).suggestedFilename()).toBe(`Untitled-design.${extension}`)
  }
  await dialog.getByRole("tab", { name: "Several sizes" }).click()
  const zip = page.waitForEvent("download")
  await dialog.getByTestId("export-sizes").click()
  const archive = await saved(await zip)
  expect(archive.name).toBe("Untitled-design-sizes.zip")
  expect(archive.bytes.subarray(0, 2).toString()).toBe("PK")
})

test("a text-only design and a code image both export", async ({ page }) => {
  test.setTimeout(90_000)
  await openEditor(page)
  await page.getByTestId("empty-state").getByRole("button", { name: "Start with text" }).click()
  const editor = page.getByTestId("text-editor")
  await expect(editor).toBeFocused()
  await editor.fill("Launch day")
  await editor.press("Control+Enter")
  await expect(page.getByTestId("empty-state")).toHaveCount(0)
  await page.keyboard.press("Escape")
  await page.getByRole("tab", { name: "Design" }).click()
  await expect(page.getByRole("button", { name: "Text only", exact: true })).toHaveAttribute("aria-pressed", "true")
  // A text-only design has no frame, so none of the frame modes is chosen.
  await expect(page.getByRole("radiogroup", { name: "Frame" }).getByRole("radio", { checked: true })).toHaveCount(0)
  await page.evaluate(() => document.fonts.ready)
  await page.getByTestId("open-export").click()
  const dialog = page.getByTestId("export-dialog")
  await dialog.getByRole("tab", { name: "Image" }).click()
  await dialog.getByRole("button", { name: "PNG", exact: true }).click()
  await dialog.getByRole("button", { name: /^1× · 1600 × 900/ }).click()
  let downloading = page.waitForEvent("download")
  await dialog.getByTestId("export-image").click()
  const textOnly = await compareWithPreview(page, (await saved(await downloading)).bytes, { middle: [0.3, 0.45, 0.4, 0.1] })
  expect(textOnly.regions.middle.spread, "the headline is in the middle").toBeGreaterThan(60)
  expect(textOnly.meanDifference).toBeLessThan(6)
  await dialog.getByRole("button", { name: "Close export" }).click()

  // A code image: highlighted on this device, more than one colour in the code.
  await page.getByRole("tab", { name: "Design" }).click()
  await page.getByRole("button", { name: "Code", exact: true }).click()
  await page.getByTestId("code-input").fill("const answer = 42\nfunction greet(name: string) {\n  return `Hi ${name}`\n}")
  await page.waitForTimeout(1500)
  await page.getByTestId("open-export").click()
  downloading = page.waitForEvent("download")
  await dialog.getByTestId("export-image").click()
  const code = await saved(await downloading)
  const colours = await page.evaluate(async (base64) => {
    const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))], { type: "image/png" }))
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    const ctx = canvas.getContext("2d")!
    ctx.drawImage(bitmap, 0, 0)
    const { data } = ctx.getImageData(0, 0, bitmap.width, bitmap.height)
    const seen = new Set<string>()
    // Saturated pixels: syntax colours, not the greys of plain text.
    for (let index = 0; index < data.length; index += 4 * 7) {
      const [r, g, b] = [data[index], data[index + 1], data[index + 2]]
      if (Math.max(r, g, b) - Math.min(r, g, b) > 80) seen.add(`${r >> 5},${g >> 5},${b >> 5}`)
    }
    return seen.size
  }, code.bytes.toString("base64"))
  expect(colours).toBeGreaterThan(4)
})

test("a motion preset exports as an animated GIF and a WebM video", async ({ page }) => {
  test.setTimeout(120_000)
  await openEditor(page)
  await page.getByTestId("picture-input").setInputFiles({ name: "app.png", mimeType: "image/png", buffer: await appScreenshot(page, 800, 500) })
  await expect(page.getByTestId("shot-row")).toHaveCount(1)
  await page.getByTestId("canvas-size-button").click()
  await page.getByRole("dialog", { name: "Canvas size" }).getByRole("button", { name: "Chrome promo tile" }).click()
  await expect(page.getByRole("dialog", { name: "Canvas size" })).toHaveCount(0)
  await page.getByRole("tab", { name: "Motion" }).click()
  await page.getByRole("button", { name: "Slide up", exact: true }).click()
  await expect(page.getByTestId("play-motion")).toHaveAttribute("aria-pressed", "true")
  await page.getByRole("slider", { name: "Length" }).fill("1")
  await page.getByTestId("open-export").click()
  const dialog = page.getByTestId("export-dialog")
  await dialog.getByRole("tab", { name: "Video or GIF" }).click()
  await dialog.getByRole("button", { name: "GIF", exact: true }).click()
  await dialog.getByRole("button", { name: "15 fps" }).click()
  await expect(dialog.getByTestId("video-summary")).toHaveText("440 × 280 · 1.3 s · 20 frames")
  let downloading = page.waitForEvent("download")
  await dialog.getByTestId("export-video").click()
  const gif = await saved(await downloading)
  expect(gif.name).toBe("Untitled-design.gif")
  expect(gif.bytes.subarray(0, 6).toString()).toBe("GIF89a")
  const frames = gif.bytes.toString("latin1").split("\x2c\x00\x00\x00\x00").length - 1
  expect(frames).toBeGreaterThan(5)

  await dialog.getByRole("button", { name: "WebM", exact: true }).click()
  downloading = page.waitForEvent("download")
  await dialog.getByTestId("export-video").click()
  const webm = await saved(await downloading)
  expect(webm.name).toBe("Untitled-design.webm")
  expect([...webm.bytes.subarray(0, 4)]).toEqual([0x1a, 0x45, 0xdf, 0xa3])
  // The browser can play it back at the canvas's size.
  const played = await page.evaluate(async (base64) => {
    const video = document.createElement("video")
    video.src = URL.createObjectURL(new Blob([Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))], { type: "video/webm" }))
    await new Promise((resolve, reject) => { video.onloadedmetadata = resolve; video.onerror = reject })
    return { width: video.videoWidth, height: video.videoHeight }
  }, webm.bytes.toString("base64"))
  expect(played).toEqual({ width: 440, height: 280 })
})

test("undo and redo work, and the design comes back after a reload", async ({ page }) => {
  await openEditor(page)
  await page.getByTestId("picture-input").setInputFiles({ name: "app.png", mimeType: "image/png", buffer: await appScreenshot(page, 1200, 800) })
  await expect(page.getByTestId("shot-row")).toHaveCount(1)
  await page.getByRole("button", { name: "Highlight", exact: true }).click()
  await page.keyboard.press("Escape")
  await page.getByRole("tab", { name: /Layers/ }).click()
  await expect(page.getByTestId("layers").getByRole("button", { name: "Highlight", exact: true })).toBeVisible()

  await page.getByRole("button", { name: "Undo" }).click()
  await expect(page.getByTestId("layers").getByRole("button", { name: "Highlight", exact: true })).toHaveCount(0)
  await page.getByRole("button", { name: "Redo" }).click()
  await expect(page.getByTestId("layers").getByRole("button", { name: "Highlight", exact: true })).toBeVisible()
  await page.keyboard.press("Control+z")
  await expect(page.getByTestId("layers").getByRole("button", { name: "Highlight", exact: true })).toHaveCount(0)
  await page.keyboard.press("Control+Shift+z")
  await expect(page.getByTestId("layers").getByRole("button", { name: "Highlight", exact: true })).toBeVisible()

  // Change the canvas, then reload: everything, screenshot included, is back.
  await page.getByTestId("canvas-size-button").click()
  await page.getByRole("dialog", { name: "Canvas size" }).getByRole("button", { name: "Open Graph image" }).click()
  await expect(page.getByTestId("document-summary")).toHaveText("Untitled design · 1200 × 630")
  await expect(page.getByTestId("save-status")).toHaveAttribute("data-state", "saved")
  await page.reload()
  await expect(page.getByTestId("document-summary")).toHaveText("Untitled design · 1200 × 630")
  await expect(page.getByTestId("shot-row")).toHaveCount(1)
  await page.getByRole("tab", { name: /Layers/ }).click()
  await expect(page.getByTestId("layers").getByRole("button", { name: "Highlight", exact: true })).toBeVisible()
  await expect(page.getByTestId("empty-state")).toHaveCount(0)
})

test("the 3D pad places and tilts the screenshot from the keyboard, and style and layout tiles change the design", async ({ page }) => {
  await openEditor(page)
  await page.getByTestId("picture-input").setInputFiles({ name: "app.png", mimeType: "image/png", buffer: await appScreenshot(page, 1200, 800) })
  await expect(page.getByTestId("shot-row")).toHaveCount(1)
  const pixels = () => page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="design-canvas"]')!
    const small = new OffscreenCanvas(32, 18)
    small.getContext("2d")!.drawImage(canvas, 0, 0, 32, 18)
    return [...small.getContext("2d")!.getImageData(0, 0, 32, 18).data]
  })
  const changed = (a: number[], b: number[]) => a.reduce((sum, value, index) => sum + Math.abs(value - b[index]), 0) / a.length

  // Place: arrow keys move the knob (Shift: bigger steps), Home centres it.
  const place = page.getByRole("slider", { name: "Place" })
  await place.focus()
  const before = await pixels()
  await page.keyboard.press("Shift+ArrowRight")
  await page.keyboard.press("Shift+ArrowDown")
  await expect(place).toHaveAttribute("aria-valuetext", "5% across, 5% down")
  await page.waitForTimeout(200)
  expect(changed(before, await pixels()), "the screenshot moved").toBeGreaterThan(1)
  await page.keyboard.press("Home")
  await expect(place).toHaveAttribute("aria-valuetext", "0% across, 0% down")

  // Tilt: the same pad turns and leans it, and the Flat preset lets go.
  await page.getByRole("radiogroup", { name: "The pad sets" }).getByRole("radio", { name: "Tilt" }).click()
  const tilt = page.getByRole("slider", { name: "Tilt" })
  await tilt.focus()
  await page.keyboard.press("Shift+ArrowLeft")
  await page.keyboard.press("Shift+ArrowUp")
  await expect(tilt).toHaveAttribute("aria-valuetext", "Turned 10°, leaning 10°")
  await expect(page.getByRole("radiogroup", { name: "3D presets" }).getByRole("radio", { name: "Flat" })).toHaveAttribute("aria-checked", "false")
  await page.getByRole("radiogroup", { name: "3D presets" }).getByRole("radio", { name: "Flat" }).click()
  await expect(tilt).toHaveAttribute("aria-valuetext", "Turned 0°, leaning 0°")

  // Image mode: a style tile; then a layout preset. Fan needs a second screenshot.
  await page.getByRole("radiogroup", { name: "Frame" }).getByRole("radio", { name: "Image" }).click()
  const flat = await pixels()
  await page.getByTestId("style-border-dark").click()
  await expect(page.getByTestId("style-border-dark")).toHaveAttribute("aria-checked", "true")
  // The style is a real border around the image, and its width can be changed.
  const width = page.getByRole("slider", { name: "Border width" })
  await expect(width).toHaveValue("4")
  await page.waitForTimeout(200)
  const thin = await pixels()
  await width.focus()
  await page.keyboard.press("End")
  await expect(width).toHaveValue("12")
  await page.waitForTimeout(200)
  expect(changed(thin, await pixels()), "a wider border changed the canvas").toBeGreaterThan(1)
  await page.getByTestId("layout-rise").click()
  await expect(page.getByTestId("layout-rise")).toHaveAttribute("aria-checked", "true")
  await page.waitForTimeout(200)
  expect(changed(flat, await pixels()), "the style and layout changed the canvas").toBeGreaterThan(1)
  await expect(page.getByTestId("layout-fan")).toBeDisabled()
  await page.getByRole("button", { name: "Undo" }).click()
  await expect(page.getByTestId("layout-centre")).toHaveAttribute("aria-checked", "true")
})

test("the editor fits a 390 px phone with nothing clipped and no sideways scroll", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openEditor(page)
  await page.getByTestId("picture-input").setInputFiles({ name: "app.png", mimeType: "image/png", buffer: await appScreenshot(page) })
  await expect(page.getByTestId("shot-row")).toHaveCount(1)
  const overflow = await page.evaluate(() => {
    const editor = document.querySelector<HTMLElement>('[data-testid="design-editor"]')!
    const outside = [...editor.querySelectorAll<HTMLElement>("button, input, select, textarea, canvas, [role=tab]")]
      .filter((element) => element.offsetParent !== null && !element.classList.contains("sr-only"))
      .filter((element) => { const box = element.getBoundingClientRect(); return box.width > 0 && (box.left < -1 || box.right > window.innerWidth + 1) })
      .map((element) => element.getAttribute("aria-label") ?? element.textContent?.trim().slice(0, 30))
    return { page: document.scrollingElement!.scrollWidth - window.innerWidth, editor: editor.scrollWidth - editor.clientWidth, outside }
  })
  expect(overflow).toEqual({ page: 0, editor: 0, outside: [] })
  // The tabs never wrap, and stacked controls are as tall as the toolbar's touch targets (2.75 rem).
  const tab = (await page.getByRole("tab", { name: "BG" }).boundingBox())!
  const tool = (await page.getByRole("button", { name: "Text", exact: true }).boundingBox())!
  expect(tab.height).toBe(tool.height)
  expect(tool.height).toBeGreaterThanOrEqual(40)
  // One row for the title and project buttons, one for size, undo and copy.
  const title = (await page.getByRole("heading", { level: 1 }).boundingBox())!
  const exportButton = (await page.getByTestId("open-export").boundingBox())!
  expect(Math.abs(exportButton.y + exportButton.height / 2 - (title.y + title.height / 2))).toBeLessThan(12)
  await expect(page.getByTestId("open-export")).toBeInViewport()
  await page.getByTestId("more-menu").click()
  await expect(page.getByRole("menuitem", { name: "New design" })).toBeVisible()
})

test("starting over never loses a design: Start blank can be undone, and New design asks first", async ({ page }) => {
  // At phone width New design lives under ⋯.
  await page.setViewportSize({ width: 390, height: 844 })
  await openEditor(page)
  await page.getByTestId("picture-input").setInputFiles({ name: "app.png", mimeType: "image/png", buffer: await appScreenshot(page, 1200, 800) })
  await expect(page.getByTestId("shot-row")).toHaveCount(1)

  // Templates → Start blank clears the design as one undo step.
  await page.getByTestId("open-templates").click()
  const library = page.getByTestId("templates-dialog")
  await expect(library).toContainText("Undo brings your design back")
  await library.getByTestId("start-blank").click()
  await expect(library).toHaveCount(0)
  await expect(page.getByTestId("empty-state")).toBeVisible()
  await expect(page.getByTestId("editor-notice")).toContainText("Undo brings the old one back")
  await page.keyboard.press("Control+z")
  await expect(page.getByTestId("shot-row")).toHaveCount(1)
  await expect(page.getByTestId("empty-state")).toHaveCount(0)

  // The sidebar's New design link (#new) and ⋯ → New design ask first; Cancel keeps the design.
  const asked: string[] = []
  let answer = false
  page.on("dialog", (dialog) => { asked.push(dialog.message()); void (answer ? dialog.accept() : dialog.dismiss()) })
  await page.evaluate(() => { window.location.hash = "new" })
  await expect.poll(() => asked.length).toBe(1)
  expect(asked[0]).toMatch(/^Start a new design\? The open one is replaced/)
  await expect(page).not.toHaveURL(/#new/)
  await expect(page.getByTestId("shot-row")).toHaveCount(1)

  await page.getByTestId("more-menu").click()
  await page.getByRole("menuitem", { name: "New design" }).click()
  await expect.poll(() => asked.length).toBe(2)
  await expect(page.getByTestId("shot-row")).toHaveCount(1)

  answer = true
  await page.getByTestId("more-menu").click()
  await page.getByRole("menuitem", { name: "New design" }).click()
  await expect.poll(() => asked.length).toBe(3)
  await expect(page.getByTestId("empty-state")).toBeVisible()
  await expect(page.getByRole("button", { name: "Undo" })).toBeDisabled()

  // An empty design is replaced without asking.
  await page.getByTestId("more-menu").click()
  await page.getByRole("menuitem", { name: "New design" }).click()
  await expect(page.getByTestId("empty-state")).toBeVisible()
  expect(asked).toHaveLength(3)
})

test("shortcuts don't act behind Templates or Canvas size", async ({ page }) => {
  await openEditor(page)
  const layersTab = page.getByRole("tab", { name: /Layers/ })
  await page.getByRole("button", { name: "Highlight", exact: true }).click()
  await expect(layersTab).toHaveText("Layers · 1")

  // With the highlight selected, Delete and the add-a-layer keys do nothing while a dialog or popover is open.
  await page.getByTestId("open-templates").click()
  await expect(page.getByTestId("templates-dialog")).toBeVisible()
  for (const key of ["Delete", "r", "a", "h", "b", "t"]) await page.keyboard.press(key)
  await page.keyboard.press("Escape")
  await expect(page.getByTestId("templates-dialog")).toHaveCount(0)
  await expect(layersTab).toHaveText("Layers · 1")

  await page.getByTestId("canvas-size-button").click()
  await expect(page.getByRole("dialog", { name: "Canvas size" })).toBeVisible()
  for (const key of ["Delete", "r", "a"]) await page.keyboard.press(key)
  await page.keyboard.press("Escape")
  await expect(page.getByRole("dialog", { name: "Canvas size" })).toHaveCount(0)
  await expect(layersTab).toHaveText("Layers · 1")

  // Closed again, the shortcuts work.
  await page.keyboard.press("r")
  await expect(layersTab).toHaveText("Layers · 2")
})

test("Escape while typing keeps the text, and a text layer left empty is removed", async ({ page }) => {
  await openEditor(page)
  const layers = page.getByTestId("layers")
  await page.getByRole("button", { name: "Text", exact: true }).click()
  const editor = page.getByTestId("text-editor")
  await expect(editor).toBeFocused()
  await page.keyboard.type("Launch day")
  await page.keyboard.press("Escape")
  await expect(editor).toHaveCount(0)
  await page.getByRole("tab", { name: /Layers/ }).click()
  await expect(layers.getByRole("button", { name: "Launch day", exact: true })).toBeVisible()
  await expect(layers.getByRole("button", { name: "Your headline", exact: true })).toHaveCount(0)

  // Editing it again starts from what was typed; clearing it and pressing Escape removes the layer.
  await layers.getByRole("button", { name: "Launch day", exact: true }).click()
  await page.keyboard.press("Enter")
  await expect(editor).toHaveValue("Launch day")
  await page.keyboard.press("Control+a")
  await page.keyboard.press("Backspace")
  await page.keyboard.press("Escape")
  await expect(editor).toHaveCount(0)
  await expect(page.getByRole("tab", { name: /Layers/ })).toHaveText("Layers")
  // Undo brings it back.
  await page.keyboard.press("Control+z")
  await expect(page.getByRole("tab", { name: /Layers/ })).toHaveText("Layers · 1")
})
