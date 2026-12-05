import { readFile } from "node:fs/promises"
import { expect, test, type Download, type Locator, type Page } from "./support/test"

// The Image Editor end to end: a design made of a generated image, text and shapes is reordered, hidden,
// faded and blended, undone and redone, then exported and checked pixel by pixel against the composition
// (and against the canvas on screen). Reloading must bring the design back from IndexedDB.

const errors = new WeakMap<Page, string[]>()
test.beforeEach(({ page }) => {
  const list: string[] = []
  errors.set(page, list)
  page.on("pageerror", (error) => list.push(error.message))
})
test.afterEach(async ({ page }) => expect(errors.get(page)).toEqual([]))

type Rgb = [number, number, number]

/** A PNG made by the page's own canvas: left half red, right half blue. */
async function splitImage(page: Page, width: number, height: number) {
  const base64 = await page.evaluate(async ({ width, height }) => {
    const canvas = new OffscreenCanvas(width, height)
    const context = canvas.getContext("2d")!
    context.fillStyle = "#ff0000"
    context.fillRect(0, 0, width / 2, height)
    context.fillStyle = "#0000ff"
    context.fillRect(width / 2, 0, width / 2, height)
    const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: "image/png" })).arrayBuffer())
    let binary = ""
    for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000))
    return btoa(binary)
  }, { width, height })
  return Buffer.from(base64, "base64")
}

/** Decodes an image in the page: its size and the colour at each point. */
async function decode(page: Page, bytes: Uint8Array, points: [number, number][]) {
  return page.evaluate(async ({ base64, points }) => {
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))
    const bitmap = await createImageBitmap(new Blob([bytes]))
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    const context = canvas.getContext("2d")!
    context.drawImage(bitmap, 0, 0)
    return { width: bitmap.width, height: bitmap.height, pixels: points.map(([x, y]) => [...context.getImageData(x, y, 1, 1).data].slice(0, 3)) }
  }, { base64: Buffer.from(bytes).toString("base64"), points })
}

/** The colour the on-screen canvas shows at a document point. */
async function previewPixel(page: Page, point: [number, number]) {
  return page.evaluate(([x, y]) => {
    const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="editor-canvas"] canvas')!
    const zoom = Number(canvas.dataset.zoom)
    const dpr = Number(canvas.dataset.dpr)
    const sx = Math.round((x * zoom + Number(canvas.dataset.panX)) * dpr)
    const sy = Math.round((y * zoom + Number(canvas.dataset.panY)) * dpr)
    return [...canvas.getContext("2d")!.getImageData(sx, sy, 1, 1).data].slice(0, 3)
  }, point)
}

function expectColor(actual: number[], expected: Rgb, tolerance = 4) {
  for (let channel = 0; channel < 3; channel++) expect(Math.abs(actual[channel] - expected[channel]), `${actual} ≈ ${expected}`).toBeLessThanOrEqual(tolerance)
}

async function hydrated(page: Page, label: string) {
  await page.waitForFunction((label) => {
    const input = document.querySelector(`input[aria-label="${label}"]`)
    return Boolean(input && Object.keys(input).some((key) => key.startsWith("__reactProps")))
  }, label)
}

async function bytesOf(download: Download) {
  return new Uint8Array(await readFile((await download.path())!))
}

async function download(page: Page, click: () => Promise<void>) {
  const [file] = await Promise.all([page.waitForEvent("download"), click()])
  return { name: file.suggestedFilename(), bytes: await bytesOf(file) }
}

/** Range inputs can't be typed into; set them the way a drag does. */
async function setRange(input: Locator, value: number) {
  await input.evaluate((element, value) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!
    setter.call(element, String(value))
    element.dispatchEvent(new Event("input", { bubbles: true }))
    element.dispatchEvent(new Event("change", { bubbles: true }))
  }, value)
}

const rows = (page: Page) => page.locator("li[data-layer-name]")
const layerNames = (page: Page) => rows(page).evaluateAll((items) => items.map((item) => item.getAttribute("data-layer-name")))
const row = (page: Page, name: string) => page.locator(`li[data-layer-name="${name}"]`)
const properties = (page: Page) => page.getByTestId("layer-properties")

async function createDocument(page: Page, width: number, height: number) {
  await page.goto("/tools/image-editor")
  await hydrated(page, "Choose an image to start from")
  const form = page.getByRole("form", { name: "Custom size" })
  await form.getByLabel("Width", { exact: true }).fill(String(width))
  await form.getByLabel("Height", { exact: true }).fill(String(height))
  await form.getByRole("button", { name: `Create ${width} × ${height}` }).click()
  await expect(page.getByTestId("document-summary")).toHaveText(`Untitled design · ${width} × ${height}`)
  await hydrated(page, "Choose images to add")
}

async function exportImage(page: Page, format: "PNG" | "JPG" | "WebP", scale: "1×" | "2×") {
  await page.getByRole("button", { name: "Export", exact: true }).click()
  const dialog = page.getByRole("dialog", { name: "Export image" })
  await dialog.getByRole("button", { name: `Export as ${format}` }).click()
  await dialog.getByRole("button", { name: scale === "1×" ? "Actual size" : "Double size" }).click()
  const result = await download(page, () => dialog.getByRole("button", { name: `Download ${format}`, exact: true }).click())
  await expect(dialog.getByRole("status")).toContainText("Exported")
  await dialog.getByRole("button", { name: "Close export" }).click()
  return result
}

test("compose layers, reorder, hide, fade and blend, undo and redo, export exactly what's shown, and restore after reload", async ({ page }) => {
  await createDocument(page, 400, 300)
  await expect(page.getByText("Add an image, text or a shape from the toolbar.")).toBeVisible()

  // A 200×100 image lands centred at (100, 100): red on the left half, blue on the right.
  await page.locator('input[aria-label="Choose images to add"]').setInputFiles({ name: "split.png", mimeType: "image/png", buffer: await splitImage(page, 200, 100) })
  await expect(row(page, "split")).toBeVisible()
  // The default rectangle is 120×120, centred: (140, 90) to (260, 210).
  await page.getByRole("button", { name: "Rectangle", exact: true }).click()
  await properties(page).getByLabel("Fill colour").fill("#00ff00")
  await page.getByRole("button", { name: "Text", exact: true }).click()
  await properties(page).getByRole("textbox", { name: "Text", exact: true }).fill("Hidden words")
  expect(await layerNames(page)).toEqual(["Text", "Rectangle", "split"])

  // Drag the rectangle to the bottom of the stack by its grip…
  const grip = row(page, "Rectangle").locator("[data-layer-grip]")
  const target = await row(page, "split").boundingBox()
  const from = (await grip.boundingBox())!
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(from.x + from.width / 2, target!.y + target!.height + 6, { steps: 8 })
  await page.mouse.up()
  expect(await layerNames(page)).toEqual(["Text", "split", "Rectangle"])
  // …and bring it back above the image from the keyboard.
  await row(page, "Rectangle").locator("button[data-layer-select]").focus()
  await page.keyboard.press("Alt+ArrowUp")
  expect(await layerNames(page)).toEqual(["Text", "Rectangle", "split"])
  await expect(row(page, "Rectangle").locator("button[data-layer-select]")).toBeFocused()

  // Hide the text, fade the rectangle to 50% and multiply it.
  await row(page, "Text").getByRole("button", { name: "Hide Text" }).click()
  await expect(row(page, "Text")).toHaveAttribute("data-hidden", "true")
  await row(page, "Rectangle").locator("button[data-layer-select]").click()
  await setRange(properties(page).getByLabel("Opacity"), 50)
  const blend = properties(page).getByLabel("Blend mode")
  await blend.selectOption("multiply")

  // Undo the blend, then the opacity; redo both.
  await page.getByRole("button", { name: "Undo" }).click()
  await expect(blend).toHaveValue("normal")
  await page.keyboard.press("Control+z")
  await expect(properties(page).getByText("100%")).toBeVisible()
  await page.keyboard.press("Control+Shift+z")
  await page.getByRole("button", { name: "Redo" }).click()
  await expect(blend).toHaveValue("multiply")
  await expect(properties(page).getByText("50%", { exact: true })).toBeVisible()

  // Expected colours: white background; green×red multiplied is black, so 50% of it over red is dark red.
  const expected: [[number, number], Rgb][] = [
    [[20, 20], [255, 255, 255]], // background
    [[110, 150], [255, 0, 0]], // image only (left of the rectangle)
    [[290, 150], [0, 0, 255]], // image only (right of the rectangle)
    [[200, 95], [128, 255, 128]], // 50% green multiplied over white
    [[150, 150], [128, 0, 0]], // 50% black over red (the hidden text would be here)
    [[250, 150], [0, 0, 128]], // 50% black over blue
  ]
  for (const [point, color] of expected) expectColor(await previewPixel(page, point), color, 6)

  const png = await exportImage(page, "PNG", "1×")
  expect(png.name).toBe("Untitled-design.png")
  const decoded = await decode(page, png.bytes, expected.map(([point]) => point))
  expect([decoded.width, decoded.height]).toEqual([400, 300])
  expected.forEach(([, color], index) => expectColor(decoded.pixels[index], color))

  const double = await exportImage(page, "PNG", "2×")
  expect(double.name).toBe("Untitled-design@2x.png")
  const big = await decode(page, double.bytes, expected.map(([[x, y]]) => [x * 2, y * 2]))
  expect([big.width, big.height]).toEqual([800, 600])
  expected.forEach(([, color], index) => expectColor(big.pixels[index], color))

  const jpg = await exportImage(page, "JPG", "1×")
  expect(jpg.name).toBe("Untitled-design.jpg")
  expect([...jpg.bytes.slice(0, 3)]).toEqual([0xff, 0xd8, 0xff])
  const lossy = await decode(page, jpg.bytes, [[20, 20], [110, 150], [250, 150]])
  expect([lossy.width, lossy.height]).toEqual([400, 300])
  expectColor(lossy.pixels[0], [255, 255, 255], 8)
  expectColor(lossy.pixels[1], [255, 0, 0], 16)
  expectColor(lossy.pixels[2], [0, 0, 128], 16)

  const webp = await exportImage(page, "WebP", "1×")
  expect(webp.name).toBe("Untitled-design.webp")
  expect(Buffer.from(webp.bytes.subarray(8, 12)).toString()).toBe("WEBP")
  const webpPixels = await decode(page, webp.bytes, [[110, 150], [200, 95]])
  expect([webpPixels.width, webpPixels.height]).toEqual([400, 300])
  expectColor(webpPixels.pixels[0], [255, 0, 0], 16)
  expectColor(webpPixels.pixels[1], [128, 255, 128], 16)

  // Autosave: reload and the whole design is back, image included.
  await expect(page.getByTestId("save-status")).toHaveAttribute("data-state", "saved")
  await page.reload()
  await expect(rows(page)).toHaveCount(3)
  expect(await layerNames(page)).toEqual(["Text", "Rectangle", "split"])
  await expect(row(page, "Text")).toHaveAttribute("data-hidden", "true")
  await row(page, "Rectangle").locator("button[data-layer-select]").click()
  await expect(properties(page).getByLabel("Blend mode")).toHaveValue("multiply")
  await expect.poll(() => previewPixel(page, [110, 150])).toEqual([255, 0, 0])
  expectColor(await previewPixel(page, [150, 150]), [128, 0, 0], 6)
})

test("start from an image, move, scale and nudge layers, Delete only on the canvas, and save and reopen a project file", async ({ page }) => {
  await page.goto("/tools/image-editor")
  await hydrated(page, "Choose an image to start from")
  await page.locator('input[aria-label="Choose an image to start from"]').setInputFiles({ name: "holiday.png", mimeType: "image/png", buffer: await splitImage(page, 640, 480) })
  await expect(page.getByTestId("document-summary")).toHaveText("holiday · 640 × 480")
  expect(await layerNames(page)).toEqual(["holiday"])

  // Add a rectangle and drag it on the canvas.
  await page.getByRole("button", { name: "Rectangle", exact: true }).click()
  const x = properties(page).getByLabel("X", { exact: true })
  const width = properties(page).getByLabel("Width", { exact: true })
  await expect(x).toHaveValue("224")
  const box = (await page.getByTestId("editor-canvas").boundingBox())!
  const zoom = Number(await page.locator('[data-testid="editor-canvas"] canvas').getAttribute("data-zoom"))
  const panX = Number(await page.locator('[data-testid="editor-canvas"] canvas').getAttribute("data-pan-x"))
  const panY = Number(await page.locator('[data-testid="editor-canvas"] canvas').getAttribute("data-pan-y"))
  const screen = (dx: number, dy: number) => ({ x: box.x + panX + dx * zoom, y: box.y + panY + dy * zoom })
  // Centre of the 192×192 rectangle is (320, 240); drag it 80 document pixels left (no snapping nearby).
  const start = screen(320, 240)
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(start.x - 80 * zoom, start.y, { steps: 6 })
  await page.mouse.up()
  await expect(x).toHaveValue("144")

  // Scale from the bottom-right handle with Shift to keep it square.
  const handle = page.locator('[data-handle="se"]')
  const corner = (await handle.boundingBox())!
  await page.keyboard.down("Shift")
  await page.mouse.move(corner.x + corner.width / 2, corner.y + corner.height / 2)
  await page.mouse.down()
  await page.mouse.move(corner.x + corner.width / 2 + 48 * zoom, corner.y + corner.height / 2 + 10 * zoom, { steps: 6 })
  await page.mouse.up()
  await page.keyboard.up("Shift")
  await expect(width).toHaveValue("240")
  await expect(properties(page).getByLabel("Height", { exact: true })).toHaveValue("240")

  // Arrow keys nudge while the canvas has focus; Shift moves 10.
  await page.getByTestId("editor-canvas").focus()
  await page.keyboard.press("ArrowRight")
  await page.keyboard.press("Shift+ArrowRight")
  await expect(x).toHaveValue("155")

  // Backspace in a text field edits the text, never deletes the layer.
  await page.getByRole("button", { name: "Text", exact: true }).click()
  const text = properties(page).getByRole("textbox", { name: "Text", exact: true })
  await text.fill("Hello!")
  await text.press("Backspace")
  await expect(text).toHaveValue("Hello")
  await page.keyboard.press("Delete")
  expect(await layerNames(page)).toEqual(["Text", "Rectangle", "holiday"])
  // On the canvas, Delete removes the selected layer.
  await page.getByTestId("editor-canvas").focus()
  await page.keyboard.press("Delete")
  expect(await layerNames(page)).toEqual(["Rectangle", "holiday"])
  await page.keyboard.press("Control+z")
  expect(await layerNames(page)).toEqual(["Text", "Rectangle", "holiday"])

  // The app's own shortcuts still work here.
  await page.keyboard.press("Control+k")
  const palette = page.getByRole("dialog", { name: "Search everything" })
  await expect(palette).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(palette).toBeHidden()

  // Save the project, start something else, then open the project file again.
  const project = await download(page, () => page.getByRole("button", { name: "Save project" }).click())
  expect(project.name).toBe("holiday.hyimage")
  expect(Buffer.from(project.bytes.subarray(0, 2)).toString()).toBe("PK")
  await page.getByRole("button", { name: "New design" }).click()
  await page.getByRole("button", { name: /Square post/ }).click()
  await expect(page.getByTestId("document-summary")).toHaveText("Square post · 1080 × 1080")
  expect(await layerNames(page)).toEqual([])
  await page.locator('input[aria-label="Choose a project file to open"]').setInputFiles({ name: "holiday.hyimage", mimeType: "application/zip", buffer: Buffer.from(project.bytes) })
  await expect(page.getByTestId("document-summary")).toHaveText("holiday · 640 × 480")
  expect(await layerNames(page)).toEqual(["Text", "Rectangle", "holiday"])
  await expect.poll(() => previewPixel(page, [20, 20])).toEqual([255, 0, 0])

  // A file that isn't a project is refused with a reason.
  await page.locator('input[aria-label="Choose a project file to open"]').setInputFiles({ name: "broken.hyimage", mimeType: "application/zip", buffer: Buffer.from("not a zip") })
  await expect(page.getByRole("alert").filter({ hasText: "isn’t an Image Editor project" })).toBeVisible()
})

test("stays responsive with 20 layers on a 4000×3000 photo, exports it at full size, and adjustments export as previewed", async ({ page }) => {
  await page.goto("/tools/image-editor")
  await hydrated(page, "Choose an image to start from")
  await page.locator('input[aria-label="Choose an image to start from"]').setInputFiles({ name: "big.png", mimeType: "image/png", buffer: await splitImage(page, 4000, 3000) })
  await expect(page.getByTestId("document-summary")).toHaveText("big · 4000 × 3000")
  await hydrated(page, "Choose images to add")

  const add = ["Rectangle", "Ellipse", "Line", "Text"]
  for (let index = 0; index < 19; index++) await page.getByRole("button", { name: add[index % add.length], exact: true }).click()
  await expect(rows(page)).toHaveCount(20)

  // Grayscale on the photo: red becomes 21% grey and blue 7% grey, on screen and in the file.
  await row(page, "big").locator("button[data-layer-select]").click()
  await setRange(properties(page).getByLabel("Grayscale"), 100)
  await row(page, "big").getByRole("button", { name: "Lock big" }).click()
  for (const name of await layerNames(page)) if (name && name !== "big") await row(page, name).getByRole("button", { name: `Hide ${name}` }).click()
  expectColor(await previewPixel(page, [500, 1500]), [54, 54, 54], 6)
  expectColor(await previewPixel(page, [3500, 1500]), [18, 18, 18], 6)

  // Dragging a layer over the big photo keeps up: no frame longer than a quarter second.
  await row(page, "Rectangle").getByRole("button", { name: "Show Rectangle" }).click()
  await row(page, "Rectangle").locator("button[data-layer-select]").click()
  await page.evaluate(() => {
    const frames: number[] = []
    ;(window as unknown as { __frames: number[] }).__frames = frames
    if (PerformanceObserver.supportedEntryTypes.includes("long-animation-frame")) {
      new PerformanceObserver((list) => list.getEntries().forEach((entry) => frames.push(entry.duration))).observe({ type: "long-animation-frame" })
    }
  })
  const canvas = page.locator('[data-testid="editor-canvas"] canvas')
  const box = (await page.getByTestId("editor-canvas").boundingBox())!
  const zoom = Number(await canvas.getAttribute("data-zoom"))
  const at = { x: box.x + Number(await canvas.getAttribute("data-pan-x")) + 2000 * zoom, y: box.y + Number(await canvas.getAttribute("data-pan-y")) + 1500 * zoom }
  await page.mouse.move(at.x, at.y)
  await page.mouse.down()
  for (let step = 1; step <= 30; step++) await page.mouse.move(at.x + step * 4, at.y + step * 2)
  await page.mouse.up()
  await expect(properties(page).getByLabel("X", { exact: true })).not.toHaveValue("1400")
  const frames = await page.evaluate(() => (window as unknown as { __frames: number[] }).__frames)
  expect(Math.max(0, ...frames)).toBeLessThan(250)

  await row(page, "Rectangle").getByRole("button", { name: "Hide Rectangle" }).click()
  const png = await exportImage(page, "PNG", "1×")
  const decoded = await decode(page, png.bytes, [[500, 1500], [3500, 1500], [10, 10]])
  expect([decoded.width, decoded.height]).toEqual([4000, 3000])
  expectColor(decoded.pixels[0], [54, 54, 54])
  expectColor(decoded.pixels[1], [18, 18, 18])
  expectColor(decoded.pixels[2], [54, 54, 54])
})

/** A PNG in four flat quarters: red top left, green top right, blue bottom left, white bottom right. */
async function quarters(page: Page, width: number, height: number) {
  const base64 = await page.evaluate(async ({ width, height }) => {
    const canvas = new OffscreenCanvas(width, height)
    const context = canvas.getContext("2d")!
    const colours = ["#ff0000", "#00ff00", "#0000ff", "#ffffff"]
    colours.forEach((colour, index) => {
      context.fillStyle = colour
      context.fillRect((index % 2) * (width / 2), Math.floor(index / 2) * (height / 2), width / 2, height / 2)
    })
    const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: "image/png" })).arrayBuffer())
    let binary = ""
    for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000))
    return btoa(binary)
  }, { width, height })
  return Buffer.from(base64, "base64")
}

/** Every pixel of an exported PNG, as rgba rows. */
async function allPixels(page: Page, bytes: Uint8Array) {
  return page.evaluate(async (base64) => {
    const data = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))
    const bitmap = await createImageBitmap(new Blob([data]))
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    const context = canvas.getContext("2d")!
    context.drawImage(bitmap, 0, 0)
    return { width: bitmap.width, height: bitmap.height, data: [...context.getImageData(0, 0, bitmap.width, bitmap.height).data] }
  }, Buffer.from(bytes).toString("base64"))
}

const GREEN = [0, 255, 0, 255]
const WHITE = [255, 255, 255, 255]
const CLEAR = [0, 0, 0, 0]

test("crop an image layer without losing it, crop the canvas to it, export exact pixels, undo, and keep it through a project file", async ({ page }) => {
  await page.goto("/tools/image-editor")
  await hydrated(page, "Choose an image to start from")
  await page.locator('input[aria-label="Choose an image to start from"]').setInputFiles({ name: "quarters.png", mimeType: "image/png", buffer: await quarters(page, 400, 200) })
  await expect(page.getByTestId("document-summary")).toHaveText("quarters · 400 × 200")
  const panel = properties(page)
  const field = (label: string) => panel.getByLabel(label, { exact: true })

  // Keep the right half's middle: image pixels x 200–399, y 50–149. The kept part stays where it was.
  await field("Crop left").fill("200")
  await expect(field("Crop width")).toHaveValue("200")
  await field("Crop top").fill("50")
  await field("Crop height").fill("100")
  await expect(field("X")).toHaveValue("200")
  await expect(field("Y")).toHaveValue("50")
  await expect(field("Width")).toHaveValue("200")
  await expect(field("Height")).toHaveValue("100")
  await expect.poll(() => previewPixel(page, [100, 100])).not.toEqual([255, 0, 0])

  // The whole canvas, exported: only the kept part is drawn, to the pixel.
  const wide = await allPixels(page, (await exportImage(page, "PNG", "1×")).bytes)
  expect([wide.width, wide.height]).toEqual([400, 200])
  const at = (image: { width: number; data: number[] }, x: number, y: number) => image.data.slice((y * image.width + x) * 4, (y * image.width + x) * 4 + 4)
  expect(at(wide, 200, 50)).toEqual(GREEN)
  expect(at(wide, 399, 99)).toEqual(GREEN)
  expect(at(wide, 200, 100)).toEqual(WHITE)
  expect(at(wide, 399, 149)).toEqual(WHITE)
  for (const [x, y] of [[199, 50], [200, 49], [200, 150], [100, 100], [0, 0]]) expect(at(wide, x, y), `${x},${y}`).toEqual(CLEAR)

  // Crop the canvas to the layer: 200 × 100, every pixel green above white.
  await page.getByRole("button", { name: "Crop canvas to selection" }).click()
  await expect(page.getByTestId("document-summary")).toHaveText("quarters · 200 × 100")
  await expect(field("X")).toHaveValue("0")
  await expect(field("Y")).toHaveValue("0")
  const exact = async () => {
    const image = await allPixels(page, (await exportImage(page, "PNG", "1×")).bytes)
    expect([image.width, image.height]).toEqual([200, 100])
    for (let y = 0; y < 100; y++) {
      for (let x = 0; x < 200; x++) {
        const pixel = at(image, x, y)
        const want = y < 50 ? GREEN : WHITE
        if (pixel.some((value, channel) => value !== want[channel])) throw new Error(`pixel ${x},${y} is ${pixel}, not ${want}`)
      }
    }
  }
  await exact()

  // Crop on the canvas with a handle: the right edge 50 document pixels in is 50 image pixels at this scale.
  await panel.getByRole("button", { name: "Crop on canvas" }).click()
  await expect(panel.getByRole("button", { name: "Done cropping" })).toHaveAttribute("aria-pressed", "true")
  const handle = (await page.locator('[data-crop-handle="e"]').boundingBox())!
  const zoom = Number(await page.locator('[data-testid="editor-canvas"] canvas').getAttribute("data-zoom"))
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2)
  await page.mouse.down()
  await page.mouse.move(handle.x + handle.width / 2 - 50 * zoom, handle.y + handle.height / 2, { steps: 6 })
  await page.mouse.up()
  await expect(field("Crop width")).toHaveValue("150")
  await expect(field("Width")).toHaveValue("150")
  await expect(field("X")).toHaveValue("0")
  // The cut-away part stays on the image: the overlay shows the whole image while cropping.
  await expect(page.locator("[data-crop]")).toBeVisible()
  await page.getByTestId("editor-canvas").focus()
  await page.keyboard.press("Enter")
  await expect(page.locator("[data-crop]")).toHaveCount(0)
  await expect(panel.getByRole("button", { name: "Crop on canvas" })).toHaveAttribute("aria-pressed", "false")

  // Undo: the handle drag, then the canvas crop, then the three crop fields.
  await page.keyboard.press("Control+z")
  await expect(field("Crop width")).toHaveValue("200")
  await page.keyboard.press("Control+z")
  await expect(page.getByTestId("document-summary")).toHaveText("quarters · 400 × 200")
  for (let step = 0; step < 3; step++) await page.keyboard.press("Control+z")
  await expect(field("Crop left")).toHaveValue("0")
  await expect(field("Crop width")).toHaveValue("400")
  await expect(field("Crop height")).toHaveValue("200")
  await expect(field("Width")).toHaveValue("400")
  await expect.poll(() => previewPixel(page, [100, 50])).toEqual([255, 0, 0])
  for (let step = 0; step < 4; step++) await page.keyboard.press("Control+Shift+z")
  await expect(page.getByTestId("document-summary")).toHaveText("quarters · 200 × 100")
  await expect(field("Crop width")).toHaveValue("200")

  // Through a project file (format 2), the crop and the canvas come back exactly.
  const project = await download(page, () => page.getByRole("button", { name: "Save project" }).click())
  const { default: JSZip } = await import("jszip")
  const json = JSON.parse(await (await JSZip.loadAsync(project.bytes)).file("project.json")!.async("string"))
  expect(json.version).toBe(2)
  expect(json.document.layers[0].crop).toEqual({ x: 200, y: 50, width: 200, height: 100 })
  await page.getByRole("button", { name: "New design" }).click()
  await page.getByRole("button", { name: /Square post/ }).click()
  await expect(page.getByTestId("document-summary")).toHaveText("Square post · 1080 × 1080")
  await page.locator('input[aria-label="Choose a project file to open"]').setInputFiles({ name: "quarters.hyimage", mimeType: "application/zip", buffer: Buffer.from(project.bytes) })
  await expect(page.getByTestId("document-summary")).toHaveText("quarters · 200 × 100")
  await rows(page).first().click()
  await expect(field("Crop left")).toHaveValue("200")
  await expect(field("Crop top")).toHaveValue("50")
  await exact()
  // Moving the crop up shows rows that were cut away: nothing was thrown out.
  await field("Crop top").fill("0")
  await expect(field("Crop height")).toHaveValue("100")
  await expect(field("Y")).toHaveValue("-50")

  // Double-clicking an image starts cropping; Escape finishes.
  const box = (await page.getByTestId("editor-canvas").boundingBox())!
  const panX = Number(await page.locator('[data-testid="editor-canvas"] canvas').getAttribute("data-pan-x"))
  const panY = Number(await page.locator('[data-testid="editor-canvas"] canvas').getAttribute("data-pan-y"))
  const now = Number(await page.locator('[data-testid="editor-canvas"] canvas').getAttribute("data-zoom"))
  await page.mouse.dblclick(box.x + panX + 100 * now, box.y + panY + 30 * now)
  await expect(page.locator("[data-crop]")).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(page.locator("[data-crop]")).toHaveCount(0)

  // Fit the canvas around every visible layer: a rectangle out to the right grows it.
  await page.getByRole("button", { name: "Rectangle", exact: true }).click()
  await field("X").fill("250")
  await field("Y").fill("10")
  await page.getByRole("button", { name: "Fit canvas to layers" }).click()
  await expect(page.getByTestId("document-summary")).toHaveText("quarters · 290 × 100")
})

test("select several layers with a marquee and Shift-click, then move, scale, align, distribute, duplicate and delete them together", async ({ page }) => {
  await createDocument(page, 400, 300)
  const field = (label: string) => properties(page).getByLabel(label, { exact: true })
  // Three 50 × 50 rectangles at (20, 20), (150, 100) and (300, 40).
  for (const [x, y] of [[20, 20], [150, 100], [300, 40]]) {
    await page.getByRole("button", { name: "Rectangle", exact: true }).click()
    await field("Width").fill("50")
    await field("Height").fill("50")
    await field("X").fill(String(x))
    await field("Y").fill(String(y))
  }
  expect(await layerNames(page)).toEqual(["Rectangle 3", "Rectangle 2", "Rectangle"])

  const canvas = page.locator('[data-testid="editor-canvas"] canvas')
  const box = (await page.getByTestId("editor-canvas").boundingBox())!
  const zoom = Number(await canvas.getAttribute("data-zoom"))
  const panX = Number(await canvas.getAttribute("data-pan-x"))
  const panY = Number(await canvas.getAttribute("data-pan-y"))
  const screen = (x: number, y: number) => ({ x: box.x + panX + x * zoom, y: box.y + panY + y * zoom })
  const drag = async (from: { x: number; y: number }, to: { x: number; y: number }) => {
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(to.x, to.y, { steps: 8 })
    await page.mouse.up()
  }
  const selectionBox = page.getByTestId("selection-box")
  const numbers = async () => (await selectionBox.innerText()).match(/-?\d+/g)!.map(Number)

  // A marquee over the first two; then Shift-click adds the third.
  await drag(screen(5, 5), screen(220, 170))
  await expect(page.getByTestId("selection-properties")).toContainText("2 layers selected")
  await expect(page.locator('li[data-layer-name] [aria-current="true"]')).toHaveCount(2)
  await page.keyboard.down("Shift")
  await page.mouse.click(screen(325, 65).x, screen(325, 65).y)
  await page.keyboard.up("Shift")
  await expect(page.getByTestId("selection-properties")).toContainText("3 layers selected")
  await expect(selectionBox).toHaveText("330 × 130 px at 20, 20")
  // Shift-click in the list takes one out and puts it back.
  await row(page, "Rectangle 2").getByRole("button", { name: /^Rectangle 2,/ }).click({ modifiers: ["Shift"] })
  await expect(page.getByTestId("selection-properties")).toContainText("2 layers selected")
  await row(page, "Rectangle 2").getByRole("button", { name: /^Rectangle 2,/ }).click({ modifiers: ["Shift"] })
  await expect(page.getByTestId("selection-properties")).toContainText("3 layers selected")

  // Drag one of them: all three move by the same amount.
  await drag(screen(175, 125), screen(205, 140))
  await expect(selectionBox).toHaveText("330 × 130 px at 50, 35")
  await expect.poll(() => previewPixel(page, [75, 60])).toEqual([59, 130, 246])
  // Arrow keys nudge them all.
  await page.getByTestId("editor-canvas").focus()
  await page.keyboard.press("ArrowLeft")
  await page.keyboard.press("ArrowRight")
  await expect(selectionBox).toHaveText("330 × 130 px at 50, 35")

  // Scale from the south-east corner to half size: the north-west corner stays.
  const handle = (await page.locator('[data-group-handle="se"]').boundingBox())!
  await drag({ x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 }, screen(50 + 165, 35 + 65))
  const [w, h, x, y] = await numbers()
  expect(Math.abs(w - 165)).toBeLessThanOrEqual(1)
  expect(Math.abs(h - 65)).toBeLessThanOrEqual(1)
  expect([x, y]).toEqual([50, 35])
  await page.keyboard.press("Control+z")
  await expect(selectionBox).toHaveText("330 × 130 px at 50, 35")

  // Align their left edges, then undo.
  await page.getByTestId("selection-properties").getByRole("button", { name: "Align left edges" }).click()
  await expect(selectionBox).toHaveText("50 × 130 px at 50, 35")
  await page.keyboard.press("Control+z")
  await expect(selectionBox).toHaveText("330 × 130 px at 50, 35")
  await page.getByTestId("selection-properties").getByRole("button", { name: "Align top edges" }).click()
  await expect(selectionBox).toHaveText("330 × 50 px at 50, 35")
  await page.keyboard.press("Control+z")

  // Distribute across: the outer two stay; the gaps (80 and 100) become 90 each.
  await page.getByTestId("selection-properties").getByRole("button", { name: "Distribute across" }).click()
  await row(page, "Rectangle 2").getByRole("button", { name: /^Rectangle 2,/ }).click()
  await expect(field("X")).toHaveValue("190")
  await expect(field("Y")).toHaveValue("115")

  // Ctrl + A selects every layer; Ctrl + D duplicates them all, and the copies are selected; Delete removes them.
  await page.getByTestId("editor-canvas").focus()
  await page.keyboard.press("Control+a")
  await expect(page.getByTestId("selection-properties")).toContainText("3 layers selected")
  await page.keyboard.press("Control+d")
  expect(await layerNames(page)).toHaveLength(6)
  await expect(page.getByTestId("selection-properties")).toContainText("3 layers selected")
  await expect(selectionBox).toHaveText("330 × 130 px at 70, 55")
  await page.keyboard.press("Delete")
  expect(await layerNames(page)).toEqual(["Rectangle 3", "Rectangle 2", "Rectangle"])

  // A locked layer is selected but stays put, and isn't deleted.
  await row(page, "Rectangle").getByRole("button", { name: "Lock Rectangle" }).click()
  await page.getByTestId("editor-canvas").focus()
  await drag(screen(5, 5), screen(395, 295))
  await expect(page.getByTestId("selection-properties")).toContainText("2 layers selected")
  await row(page, "Rectangle").getByRole("button", { name: /^Rectangle,/ }).click({ modifiers: ["Shift"] })
  await expect(page.getByTestId("selection-properties")).toContainText("1 locked (they stay put)")
  await page.getByTestId("editor-canvas").focus()
  await page.keyboard.press("Delete")
  expect(await layerNames(page)).toEqual(["Rectangle"])
  await page.keyboard.press("Control+z")
  expect(await layerNames(page)).toEqual(["Rectangle 3", "Rectangle 2", "Rectangle"])

  // The canvas crops to the whole selection.
  await page.getByTestId("editor-canvas").focus()
  await drag(screen(5, 5), screen(395, 295))
  await row(page, "Rectangle").getByRole("button", { name: /^Rectangle,/ }).click({ modifiers: ["Shift"] })
  await page.getByRole("button", { name: "Crop canvas to selection" }).click()
  await expect(page.getByTestId("document-summary")).toHaveText("Untitled design · 330 × 130")
})

test("a custom size too big for a browser to draw can't be created, and a big canvas exports at 1×", async ({ page }) => {
  await page.goto("/tools/image-editor")
  await hydrated(page, "Choose an image to start from")
  const form = page.getByRole("form", { name: "Custom size" })
  await form.getByLabel("Width", { exact: true }).fill("12000")
  await form.getByLabel("Height", { exact: true }).fill("11000")
  // Each side is allowed, but not both together: nothing could export it.
  await expect(form.getByTestId("custom-size-error")).toContainText("more pixels than browsers can draw")
  await expect(form.getByRole("button", { name: "Create 12000 × 11000" })).toBeDisabled()

  await form.getByLabel("Height", { exact: true }).fill("9000")
  await form.getByLabel("Width", { exact: true }).fill("9000")
  await expect(form.getByTestId("custom-size-error")).toHaveCount(0)
  await form.getByRole("button", { name: "Create 9000 × 9000" }).click()
  await expect(page.getByTestId("document-summary")).toHaveText("Untitled design · 9000 × 9000")

  await page.getByRole("button", { name: "Export", exact: true }).click()
  const dialog = page.getByRole("dialog", { name: "Export image" })
  await dialog.getByRole("button", { name: "Double size" }).click()
  await expect(dialog.getByTestId("export-too-big")).toHaveText("That’s larger than browsers can draw. Choose 1×.")
  await expect(dialog.getByRole("button", { name: "Download PNG", exact: true })).toBeDisabled()
  await dialog.getByRole("button", { name: "Actual size" }).click()
  await expect(dialog.getByTestId("export-too-big")).toHaveCount(0)
  await expect(dialog.getByRole("button", { name: "Download PNG", exact: true })).toBeEnabled()
})
