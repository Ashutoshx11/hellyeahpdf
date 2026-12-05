import { readFile } from "node:fs/promises"
import { expect, test, type Download, type Page } from "./support/test"
import { PDFDocument } from "pdf-lib"

// Passport Photo, Collage Maker and Image to SVG: each test makes its input images in the page with a canvas,
// runs the tool for real, and checks the files it downloads.

const errors = new WeakMap<Page, string[]>()
test.beforeEach(({ page }) => {
  const list: string[] = []
  errors.set(page, list)
  page.on("pageerror", (error) => list.push(error.message))
})
test.afterEach(async ({ page }) => expect(errors.get(page)).toEqual([]))

type Shape = { kind: "rect" | "circle"; color: string; x: number; y: number; w: number; h: number }
type Spec = { width: number; height: number; type?: "image/png" | "image/jpeg"; background?: string | null; gradient?: boolean; noise?: number; shapes?: Shape[] }

/** Draws a test image in the page: a background (colour, gradient or none), optional noise, then shapes. */
async function makeImage(page: Page, spec: Spec) {
  const base64 = await page.evaluate(async ({ width, height, type, background, gradient, noise, shapes }) => {
    const canvas = new OffscreenCanvas(width, height)
    const context = canvas.getContext("2d")!
    if (gradient) {
      const fill = context.createLinearGradient(0, 0, width, height)
      fill.addColorStop(0, "#1d4e89")
      fill.addColorStop(0.5, "#f2b134")
      fill.addColorStop(1, "#2a9d8f")
      context.fillStyle = fill
      context.fillRect(0, 0, width, height)
    } else if (background) {
      context.fillStyle = background
      context.fillRect(0, 0, width, height)
    }
    let seed = 11
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    for (let index = 0; index < noise; index++) {
      context.fillStyle = `hsl(${random() * 360} 70% ${25 + random() * 50}%)`
      context.fillRect(random() * width, random() * height, 2 + random() * 40, 2 + random() * 40)
    }
    for (const shape of shapes) {
      context.fillStyle = shape.color
      if (shape.kind === "rect") context.fillRect(shape.x, shape.y, shape.w, shape.h)
      else {
        context.beginPath()
        context.ellipse(shape.x, shape.y, shape.w, shape.h, 0, 0, Math.PI * 2)
        context.fill()
      }
    }
    const bytes = new Uint8Array(await (await canvas.convertToBlob({ type, quality: 0.92 })).arrayBuffer())
    let binary = ""
    for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000))
    return btoa(binary)
  }, { type: "image/png" as const, background: "#ffffff", gradient: false, noise: 0, shapes: [] as Shape[], ...spec })
  return Buffer.from(base64, "base64")
}

/** Decodes an image in the page: its size and the colour at each point asked for. */
async function decode(page: Page, bytes: Uint8Array, points: [number, number][] = []) {
  return page.evaluate(async ({ base64, points, svg }) => {
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))
    const blob = new Blob([bytes], { type: svg ? "image/svg+xml" : "" })
    let source: ImageBitmap | HTMLImageElement
    if (svg) {
      // SVGs decode through an <img>, the way people will open them.
      const url = URL.createObjectURL(blob)
      source = await new Promise<HTMLImageElement>((resolve, reject) => { const image = new Image(); image.onload = () => resolve(image); image.onerror = reject; image.src = url })
    } else source = await createImageBitmap(blob)
    const width = source.width
    const height = source.height
    const canvas = new OffscreenCanvas(width, height)
    const context = canvas.getContext("2d")!
    context.drawImage(source, 0, 0, width, height)
    return { width, height, pixels: points.map(([x, y]) => [...context.getImageData(x, y, 1, 1).data]) }
  }, { base64: Buffer.from(bytes).toString("base64"), points, svg: Buffer.from(bytes.subarray(0, 64)).toString().includes("<?xml") })
}

async function open(page: Page, path: string, inputLabel: string) {
  await page.goto(path)
  // Tool pages load as their own chunk; wait until React is listening before handing it files.
  await page.waitForFunction((label) => {
    const input = document.querySelector(`input[aria-label="${label}"]`)
    return Boolean(input && Object.keys(input).some((key) => key.startsWith("__reactProps")))
  }, inputLabel)
}

const file = (name: string, bytes: Buffer, mimeType = "image/png") => ({ name, mimeType, buffer: bytes })

async function downloadFrom(page: Page, click: () => Promise<void>) {
  const [download] = await Promise.all([page.waitForEvent("download"), click()])
  return { name: download.suggestedFilename(), bytes: await bytesOf(download) }
}

async function bytesOf(download: Download) {
  return new Uint8Array(await readFile((await download.path())!))
}

const isJpeg = (bytes: Uint8Array) => bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
const isPng = (bytes: Uint8Array) => Buffer.from(bytes.subarray(0, 4)).toString("latin1") === "\x89PNG"
/** The print resolution in a JPEG's JFIF header, in dots per inch. */
const jfifDpi = (bytes: Uint8Array) => (bytes[13] === 1 ? [(bytes[14] << 8) | bytes[15], (bytes[16] << 8) | bytes[17]] : null)
const near = (pixel: number[], rgb: [number, number, number], tolerance = 30) => rgb.every((channel, index) => Math.abs(pixel[index] - channel) <= tolerance)

/* --------------------------------------------------------------- passport */

test("passport photo: an exact 300 dpi JPG, then 4 × 6 and A4 sheets as JPG and as a PDF at the real paper size", async ({ page }) => {
  await open(page, "/tools/passport-photo", "Choose a photo")
  const portrait = await makeImage(page, { width: 1200, height: 1600, type: "image/jpeg", gradient: true, noise: 400, shapes: [{ kind: "circle", color: "#e0b090", x: 600, y: 700, w: 260, h: 340 }] })
  await page.locator('input[aria-label="Choose a photo"]').setInputFiles(file("me.jpg", portrait, "image/jpeg"))
  await expect(page.getByTestId("passport-frame")).toBeVisible()
  await expect(page.getByTestId("head-guide")).toBeVisible()

  await page.getByRole("button", { name: /^United States/ }).click()
  await expect(page.getByTestId("sheet-count")).toContainText("2 copies on 4 × 6 in")
  await page.getByRole("button", { name: "Make passport photo" }).click()
  await expect(page.getByTestId("passport-result")).toBeVisible()

  const photo = await downloadFrom(page, () => page.getByRole("button", { name: "Download photo (JPG)" }).click())
  expect(photo.name).toBe("me-passport-2x2in.jpg")
  expect(isJpeg(photo.bytes)).toBe(true)
  expect(jfifDpi(photo.bytes)).toEqual([300, 300])
  expect(await decode(page, photo.bytes)).toMatchObject({ width: 600, height: 600 })

  const sheet = await downloadFrom(page, () => page.getByRole("button", { name: "Download sheet (JPG)" }).click())
  expect(sheet.name).toBe("me-passport-sheet-4x6.jpg")
  expect(jfifDpi(sheet.bytes)).toEqual([300, 300])
  // 4 × 6 in at 300 dpi; a white margin round the copies.
  const sheetImage = await decode(page, sheet.bytes, [[1, 1]])
  expect(sheetImage).toMatchObject({ width: 1200, height: 1800 })
  expect(near(sheetImage.pixels[0], [255, 255, 255], 6)).toBe(true)

  // A4, with the Indian size: 30 copies; the PDF is one A4 page.
  await page.getByRole("button", { name: /^India/ }).click()
  await page.getByRole("button", { name: "A4", exact: true }).click()
  await expect(page.getByTestId("sheet-count")).toContainText("30 copies on A4")
  await expect(page.getByRole("button", { name: "Make passport photo" })).toBeVisible()
  await page.getByRole("button", { name: "Make passport photo" }).click()
  const indian = await downloadFrom(page, () => page.getByRole("button", { name: "Download photo (JPG)" }).click())
  expect(await decode(page, indian.bytes)).toMatchObject({ width: 413, height: 531 })
  const a4 = await downloadFrom(page, () => page.getByRole("button", { name: "Download sheet (JPG)" }).click())
  expect(await decode(page, a4.bytes)).toMatchObject({ width: 2480, height: 3508 })
  const pdf = await downloadFrom(page, () => page.getByRole("button", { name: "Download sheet (PDF)" }).click())
  expect(pdf.name).toBe("me-passport-sheet-a4.pdf")
  const document = await PDFDocument.load(pdf.bytes)
  expect(document.getPageCount()).toBe(1)
  const { width, height } = document.getPage(0).getSize()
  expect(width).toBeCloseTo(595.28, 1)
  expect(height).toBeCloseTo(841.89, 1)
})

test("passport photo: custom sizes, zooming out shows the chosen background, and brightness changes the output", async ({ page }) => {
  await open(page, "/tools/passport-photo", "Choose a photo")
  const portrait = await makeImage(page, { width: 900, height: 1200, background: "#808080" })
  await page.locator('input[aria-label="Choose a photo"]').setInputFiles(file("grey.png", portrait))
  await page.getByRole("button", { name: /^Custom size/ }).click()
  await page.getByRole("spinbutton", { name: "Width" }).fill("40")
  await page.getByRole("spinbutton", { name: "Height" }).fill("50")
  // Zoom out with the keyboard so the photo no longer fills the frame.
  const frame = page.getByTestId("passport-frame")
  await frame.focus()
  for (let step = 0; step < 8; step++) await frame.press("-")
  await page.locator('input[type="color"]').fill("#000000")
  // Brightness and contrast are folded away until asked for.
  await page.getByRole("button", { name: "Adjust photo" }).click()
  await page.getByRole("slider", { name: "Brightness" }).fill("40")
  await page.getByRole("button", { name: "Make passport photo" }).click()
  const photo = await downloadFrom(page, () => page.getByRole("button", { name: "Download photo (JPG)" }).click())
  expect(photo.name).toBe("grey-passport-40x50mm.jpg")
  const image = await decode(page, photo.bytes, [[2, 2], [236, 295]])
  expect(image).toMatchObject({ width: 472, height: 591 })
  expect(near(image.pixels[0], [0, 0, 0], 12)).toBe(true)
  // Grey 128 × 1.4 brightness ≈ 179 in the middle.
  expect(near(image.pixels[1], [179, 179, 179], 12)).toBe(true)
})

test("passport photo keeps the photo and result after leaving the page", async ({ page }) => {
  await open(page, "/tools/passport-photo", "Choose a photo")
  await page.locator('input[aria-label="Choose a photo"]').setInputFiles(file("kept.png", await makeImage(page, { width: 600, height: 800, gradient: true })))
  await page.getByRole("button", { name: "Make passport photo" }).click()
  await expect(page.getByTestId("passport-result")).toBeVisible()
  await page.goto("/image")
  await page.goBack()
  await expect(page.getByTestId("passport-result")).toBeVisible()
  await expect(page.getByText("kept.png")).toBeVisible()
})

/* ---------------------------------------------------------------- collage */

const COLOURS: [string, [number, number, number]][] = [["red", [230, 30, 40]], ["green", [30, 180, 60]], ["blue", [30, 60, 220]], ["yellow", [240, 210, 20]]]
const hex = (rgb: [number, number, number]) => `#${rgb.map((value) => value.toString(16).padStart(2, "0")).join("")}`

async function addCollagePhotos(page: Page) {
  const files = []
  for (const [name, rgb] of COLOURS) files.push(file(`${name}.png`, await makeImage(page, { width: 400, height: 300, background: hex(rgb) })))
  await page.locator('input[aria-label="Choose photos"]').setInputFiles(files)
  await expect(page.locator("[data-photo]")).toHaveCount(4)
}

test("collage: four photos fill a 2 × 2 grid, spacing shows the background, and the PNG is the chosen size", async ({ page }) => {
  await open(page, "/tools/collage", "Choose photos")
  await addCollagePhotos(page)
  await expect(page.getByRole("button", { name: "2 × 2 grid, 4 photos" })).toHaveAttribute("aria-pressed", "true")
  await page.getByRole("button", { name: "1:1", exact: true }).click()
  // Size, corners and background sit under "More settings".
  await page.getByRole("button", { name: "More settings" }).click()
  await page.getByRole("button", { name: "1080", exact: true }).click()
  await page.getByRole("button", { name: "PNG", exact: true }).click()
  await page.locator('input[type="color"]').fill("#000000")
  await expect(page.getByTestId("collage-size")).toHaveText("1080 × 1080 px")
  await page.getByRole("button", { name: "Make collage" }).click()
  const out = await downloadFrom(page, () => page.getByRole("button", { name: "Download collage (PNG)" }).click())
  expect(out.name).toBe("collage-1080x1080.png")
  expect(isPng(out.bytes)).toBe(true)
  const centres: [number, number][] = [[280, 280], [800, 280], [280, 800], [800, 800]]
  const image = await decode(page, out.bytes, [[5, 5], [540, 540], ...centres])
  expect(image).toMatchObject({ width: 1080, height: 1080 })
  expect(near(image.pixels[0], [0, 0, 0], 4)).toBe(true)
  expect(near(image.pixels[1], [0, 0, 0], 4)).toBe(true)
  COLOURS.forEach(([, rgb], index) => expect(near(image.pixels[index + 2], rgb, 6)).toBe(true))

  // Swap the first two with the keyboard, then export as a 9:16 JPG.
  await page.locator('[data-cell="0"]').focus()
  await expect(page.getByTestId("cell-toolbar")).toContainText("Cell 1 of 4")
  await page.getByRole("button", { name: "Swap with next" }).click()
  await page.getByRole("button", { name: "9:16", exact: true }).click()
  await page.getByRole("button", { name: "2048", exact: true }).click()
  await page.getByRole("button", { name: "JPG", exact: true }).click()
  await page.getByRole("button", { name: "Make collage" }).click()
  const tall = await downloadFrom(page, () => page.getByRole("button", { name: "Download collage (JPG)" }).click())
  expect(isJpeg(tall.bytes)).toBe(true)
  const swapped = await decode(page, tall.bytes, [[288, 512], [864, 512]])
  expect(swapped).toMatchObject({ width: 1152, height: 2048 })
  expect(near(swapped.pixels[0], COLOURS[1][1])).toBe(true)
  expect(near(swapped.pixels[1], COLOURS[0][1])).toBe(true)
})

test("collage: a file that can't be opened is left out and named, not shown as a grey cell", async ({ page }) => {
  await open(page, "/tools/collage", "Choose photos")
  const good = file("good.png", await makeImage(page, { width: 400, height: 300, background: "#e61e28" }))
  const broken = file("broken.jpg", Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 1, 2, 3, 4, 5, 6, 7, 8]), "image/jpeg")
  await page.locator('input[aria-label="Choose photos"]').setInputFiles([good, broken])
  await expect(page.locator("[data-photo]")).toHaveCount(1)
  await expect(page.locator("main").getByRole("alert")).toContainText("“broken.jpg” couldn’t be opened as an image")
})

test("collage: photos are dragged into cells and swapped, zoomed with the keyboard, and empty cells block export", async ({ page }) => {
  // Tall enough that the photo tray and the cells are on screen together: a native drag can't scroll the page.
  await page.setViewportSize({ width: 1440, height: 1500 })
  await open(page, "/tools/collage", "Choose photos")
  await addCollagePhotos(page)
  // A layout with more cells than photos leaves cells empty until filled.
  await page.getByRole("button", { name: "1 big, 4 beside it, 5 photos" }).click()
  await expect(page.getByRole("button", { name: "Make collage" })).toBeDisabled()
  await expect(page.getByText("1 cell is empty.", { exact: false })).toBeVisible()
  await page.getByRole("button", { name: "2 × 2 grid, 4 photos" }).click()
  await expect(page.getByRole("button", { name: "Make collage" })).toBeEnabled()

  // Drag the cell-1 photo's handle onto cell 4: they swap.
  await page.locator('[data-cell="0"] [title="Drag onto another cell to swap"]').dragTo(page.locator('[data-cell="3"]'))
  await expect(page.locator('[data-cell="0"]')).toHaveAttribute("data-photo", "yellow.png")
  await expect(page.locator('[data-cell="3"]')).toHaveAttribute("data-photo", "red.png")
  // Drag a photo from the tray onto a cell.
  await page.getByRole("button", { name: /^blue\.png/ }).dragTo(page.locator('[data-cell="0"]'))
  await expect(page.locator('[data-cell="0"]')).toHaveAttribute("data-photo", "blue.png")

  // Keyboard zoom on the focused cell.
  await page.locator('[data-cell="1"]').focus()
  await page.locator('[data-cell="1"]').press("+")
  await expect(page.getByTestId("cell-toolbar").getByRole("slider")).toHaveAttribute("aria-valuetext", "110%")
  await page.locator('[data-cell="1"]').press("0")
  await expect(page.getByTestId("cell-toolbar").getByRole("slider")).toHaveAttribute("aria-valuetext", "100%")
})

/* ------------------------------------------------------------------ trace */

const LOGO: Shape[] = [
  { kind: "circle", color: "#dc1e28", x: 100, y: 100, w: 60, h: 60 },
  { kind: "rect", color: "#1e3cc8", x: 190, y: 50, w: 80, h: 100 },
]

test("image to SVG: a logo traces into a valid SVG of its colours, without its background when asked", async ({ page }) => {
  await open(page, "/tools/image-to-svg", "Choose an image")
  await page.locator('input[aria-label="Choose an image"]').setInputFiles(file("logo.png", await makeImage(page, { width: 300, height: 200, shapes: LOGO })))
  await page.getByRole("slider", { name: "Number of colours" }).fill("3")
  await page.getByRole("button", { name: "More settings" }).click()
  await page.getByRole("switch", { name: /Remove background/ }).click()
  await page.getByRole("button", { name: "Trace to SVG" }).click()
  await expect(page.getByTestId("svg-preview")).toBeVisible()
  await expect(page.getByTestId("svg-stats")).toContainText("2 colours")

  const out = await downloadFrom(page, () => page.getByRole("button", { name: "Download SVG" }).click())
  expect(out.name).toBe("logo.svg")
  const text = Buffer.from(out.bytes).toString("utf8")
  expect(text.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true)
  expect(text).toContain('width="300" height="200" viewBox="0 0 300 200"')
  const parsed = await page.evaluate((svg) => {
    const doc = new DOMParser().parseFromString(svg, "image/svg+xml")
    return { error: Boolean(doc.querySelector("parsererror")), root: doc.documentElement.nodeName, paths: doc.querySelectorAll("path").length, fills: [...new Set([...doc.querySelectorAll("path")].map((path) => path.getAttribute("fill")))] }
  }, text)
  expect(parsed.error).toBe(false)
  expect(parsed.root).toBe("svg")
  expect(parsed.paths).toBeGreaterThanOrEqual(2)
  expect(parsed.fills).not.toContain("rgb(255,255,255)")
  // Rendered, the shapes are where they were and the background is transparent.
  const image = await decode(page, out.bytes, [[100, 100], [230, 100], [5, 5]])
  expect(image).toMatchObject({ width: 300, height: 200 })
  expect(near(image.pixels[0], [220, 30, 40])).toBe(true)
  expect(near(image.pixels[1], [30, 60, 200])).toBe(true)
  expect(image.pixels[2][3]).toBe(0)
})

test("image to SVG: big images are traced at a capped size, huge ones get a clear error, and tracing can be cancelled", async ({ page }) => {
  await open(page, "/tools/image-to-svg", "Choose an image")
  const input = page.locator('input[aria-label="Choose an image"]')

  await input.setInputFiles(file("wide.png", await makeImage(page, { width: 3000, height: 1000, shapes: [{ kind: "rect", color: "#000000", x: 500, y: 200, w: 2000, h: 600 }] })))
  await page.getByRole("button", { name: "Black & white" }).click()
  await page.getByRole("button", { name: "Trace to SVG" }).click()
  await expect(page.getByTestId("trace-scaled")).toContainText("scaled down from 3000 × 1000")
  const out = await downloadFrom(page, () => page.getByRole("button", { name: "Download SVG" }).click())
  expect(Buffer.from(out.bytes).toString("utf8")).toMatch(/width="3000" height="1000" viewBox="0 0 1732 577"/)

  await input.setInputFiles(file("huge.png", await makeImage(page, { width: 17_000, height: 20 })))
  await page.getByRole("button", { name: "Trace to SVG" }).click()
  await expect(page.getByTestId("trace-error")).toContainText("too big to trace")
  await expect.poll(() => page.workers().length).toBe(0)

  // A busy 1-megapixel photo at 32 colours and full detail takes long enough to stop.
  await input.setInputFiles(file("busy.jpg", await makeImage(page, { width: 1000, height: 1000, type: "image/jpeg", gradient: true, noise: 6000 }), "image/jpeg"))
  await page.getByRole("button", { name: "Colour", exact: true }).click()
  await page.getByRole("slider", { name: "Number of colours" }).fill("32")
  await page.getByRole("slider", { name: /^Detail/ }).fill("5")
  await page.getByRole("button", { name: "Trace to SVG" }).click()
  await expect.poll(() => page.workers().length).toBe(1)
  await page.getByRole("button", { name: "Cancel" }).click()
  await expect(page.getByRole("status").filter({ hasText: "Stopped. Nothing was traced." })).toBeVisible()
  await expect.poll(() => page.workers().length).toBe(0)
  await expect(page.getByRole("button", { name: "Trace to SVG" })).toBeEnabled()
})

test("empty, tiny and low-resolution images are explained as soon as they're added", async ({ page }) => {
  // Image to SVG: an empty file, then a 1 × 1 image that would trace to nothing, are both turned down.
  await open(page, "/tools/image-to-svg", "Choose an image")
  const svgInput = page.locator('input[aria-label="Choose an image"]')
  await svgInput.setInputFiles(file("empty.png", Buffer.alloc(0)))
  await expect(page.getByTestId("svg-rejected")).toHaveText("That file is empty.")
  await svgInput.setInputFiles(file("dot.png", await makeImage(page, { width: 1, height: 1, background: "#000000" })))
  await expect(page.getByTestId("svg-rejected")).toHaveText("1 × 1 px is too small to trace. Use an image at least 8 px on each side.")
  await expect(page.getByRole("button", { name: "Trace to SVG" })).toBeDisabled()
  await svgInput.setInputFiles(file("logo.png", await makeImage(page, { width: 64, height: 64, shapes: LOGO })))
  await expect(page.getByTestId("svg-rejected")).toHaveCount(0)
  await expect(page.getByRole("button", { name: "Trace to SVG" })).toBeEnabled()

  // Passport Photo: an empty file is named; a small photo is enlarged a lot to fill the frame, and that's said.
  await open(page, "/tools/passport-photo", "Choose a photo")
  const photoInput = page.locator('input[aria-label="Choose a photo"]')
  await photoInput.setInputFiles(file("empty.jpg", Buffer.alloc(0), "image/jpeg"))
  await expect(page.locator("main").getByRole("alert")).toHaveText("That file is empty.")
  await photoInput.setInputFiles(file("small.jpg", await makeImage(page, { width: 120, height: 160, type: "image/jpeg", gradient: true }), "image/jpeg"))
  await expect(page.getByTestId("passport-low-res")).toContainText("enlarged 3.4× to make 413 × 531 px")
  await expect(page.locator("main").getByRole("alert")).toHaveCount(0)
  await photoInput.setInputFiles(file("big.jpg", await makeImage(page, { width: 1200, height: 1600, type: "image/jpeg", gradient: true }), "image/jpeg"))
  await expect(page.getByTestId("passport-frame")).toBeVisible()
  await expect(page.getByTestId("passport-low-res")).toHaveCount(0)

  // Remove Objects: an empty file is named too.
  await open(page, "/tools/remove-object", "Choose image")
  await page.locator('input[aria-label="Choose image"]').setInputFiles(file("empty.png", Buffer.alloc(0)))
  await expect(page.locator("main").getByRole("alert")).toContainText("That file is empty.")
})

test("the Image Studio lists the create tools as working", async ({ page }) => {
  await page.goto("/image")
  for (const [name, path] of [["Passport Photo", "/tools/passport-photo"], ["Collage Maker", "/tools/collage"], ["Image to SVG", "/tools/image-to-svg"]]) {
    await expect(page.getByRole("main").getByRole("link", { name: new RegExp(name) })).toHaveAttribute("href", path)
  }
})
