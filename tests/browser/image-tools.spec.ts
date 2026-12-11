import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { expect, test, type Download, type Page } from "./support/test"
import JSZip from "jszip"

import { exifSegment, exifTiff, insertJpegSegments, insertPngChunks, pngMetadataChunks, webpChunks, webpWithMetadata, xmpSegment } from "../features/image-tools/fixtures"

// Every image is made in the page by its own canvas, so the tests need no binary fixtures; metadata is then
// added byte by byte in Node, the way a phone or editor would write it.

const errors = new WeakMap<Page, string[]>()
test.beforeEach(({ page }) => {
  const list: string[] = []
  errors.set(page, list)
  page.on("pageerror", (error) => list.push(error.message))
})
test.afterEach(async ({ page }) => expect(errors.get(page)).toEqual([]))

type Made = { width: number; height: number; type: "image/jpeg" | "image/png" | "image/webp"; quality?: number; alpha?: boolean }

/** A photo-like picture (gradients and detail) or, with `alpha`, a logo on a transparent background. */
async function canvasImage(page: Page, spec: Made) {
  const base64 = await page.evaluate(async ({ width, height, type, quality, alpha }) => {
    const canvas = new OffscreenCanvas(width, height)
    const context = canvas.getContext("2d")!
    if (alpha) {
      context.clearRect(0, 0, width, height)
      context.fillStyle = "rgba(220, 40, 60, 0.9)"
      context.beginPath()
      context.arc(width / 2, height / 2, Math.min(width, height) / 3, 0, Math.PI * 2)
      context.fill()
    } else {
      const gradient = context.createLinearGradient(0, 0, width, height)
      gradient.addColorStop(0, "#1d4e89")
      gradient.addColorStop(0.5, "#f2b134")
      gradient.addColorStop(1, "#2a9d8f")
      context.fillStyle = gradient
      context.fillRect(0, 0, width, height)
      let seed = 7
      const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
      for (let index = 0; index < 1500; index++) {
        context.fillStyle = `hsl(${random() * 360} 60% ${30 + random() * 40}%)`
        context.fillRect(random() * width, random() * height, 2 + random() * 30, 2 + random() * 30)
      }
    }
    const bytes = new Uint8Array(await (await canvas.convertToBlob({ type, quality })).arrayBuffer())
    let binary = ""
    for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000))
    return btoa(binary)
  }, { quality: 0.92, alpha: false, ...spec })
  return new Uint8Array(Buffer.from(base64, "base64"))
}

/** Decodes an image in the page: its size, and one pixel. */
async function decode(page: Page, bytes: Uint8Array, at: [number, number] = [0, 0]) {
  return page.evaluate(async ({ base64, at }) => {
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))
    const bitmap = await createImageBitmap(new Blob([bytes]))
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    const context = canvas.getContext("2d")!
    context.drawImage(bitmap, 0, 0)
    return { width: bitmap.width, height: bitmap.height, pixel: [...context.getImageData(at[0], at[1], 1, 1).data] }
  }, { base64: Buffer.from(bytes).toString("base64"), at })
}

async function open(page: Page, path: string) {
  await page.goto(path)
  // Tool pages load as their own chunk; wait until React is listening before handing it files.
  await page.waitForFunction(() => {
    const input = document.querySelector('input[aria-label="Choose images"]')
    return Boolean(input && Object.keys(input).some((key) => key.startsWith("__reactProps")))
  })
}

const file = (name: string, bytes: Uint8Array, mimeType: string) => ({ name, mimeType, buffer: Buffer.from(bytes) })

async function add(page: Page, files: ReturnType<typeof file>[]) {
  await page.locator('input[aria-label="Choose images"]').setInputFiles(files)
  await expect(page.locator("li[data-image-status]")).toHaveCount(files.length)
}

const row = (page: Page, name: string) => page.locator(`li[data-image-name="${name}"]`)

async function bytesOf(download: Download) {
  return new Uint8Array(await readFile((await download.path())!))
}

async function downloadFrom(page: Page, click: () => Promise<void>) {
  const [download] = await Promise.all([page.waitForEvent("download"), click()])
  return { name: download.suggestedFilename(), bytes: await bytesOf(download) }
}

const isJpeg = (bytes: Uint8Array) => bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
const isPng = (bytes: Uint8Array) => Buffer.from(bytes.subarray(0, 4)).toString("latin1") === "\x89PNG"
const isWebp = (bytes: Uint8Array) => Buffer.from(bytes.subarray(0, 4)).toString() === "RIFF" && Buffer.from(bytes.subarray(8, 12)).toString() === "WEBP"
const has = (bytes: Uint8Array, text: string) => Buffer.from(bytes).includes(Buffer.from(text))

test("compress: JPEGs get smaller, a PNG that can't shrink keeps its original, and the batch downloads as a ZIP", async ({ page }) => {
  await open(page, "/tools/compress-image")
  const photo = await canvasImage(page, { width: 1600, height: 1200, type: "image/jpeg", quality: 1 })
  const second = await canvasImage(page, { width: 1200, height: 900, type: "image/jpeg", quality: 1 })
  const logo = await canvasImage(page, { width: 300, height: 300, type: "image/png", alpha: true })
  await add(page, [file("photo.jpg", photo, "image/jpeg"), file("second.jpg", second, "image/jpeg"), file("logo.png", logo, "image/png")])
  await page.getByRole("button", { name: "Compress 3 images" }).click()
  await expect(page.locator('li[data-image-status="done"]')).toHaveCount(3)

  await expect(row(page, "photo.jpg")).toContainText(/→ .* \(−\d+%\)/)
  await expect(row(page, "logo.png")).toContainText("original is kept")
  await expect(page.getByTestId("compress-total")).toContainText(/Total .* → .* \(−\d+%\) for 3 images/)

  const single = await downloadFrom(page, () => page.getByRole("button", { name: "Download photo-compressed.jpg" }).click())
  expect(single.name).toBe("photo-compressed.jpg")
  expect(isJpeg(single.bytes)).toBe(true)
  expect(single.bytes.length).toBeLessThan(photo.length * 0.8)
  expect(await decode(page, single.bytes)).toMatchObject({ width: 1600, height: 1200 })

  const zip = await downloadFrom(page, () => page.getByRole("button", { name: "Download all 3 (ZIP)" }).click())
  expect(zip.name).toBe("compressed-images.zip")
  const archive = await JSZip.loadAsync(zip.bytes)
  expect(Object.keys(archive.files).sort()).toEqual(["logo.png", "photo-compressed.jpg", "second-compressed.jpg"])
  expect(new Uint8Array(await archive.file("logo.png")!.async("uint8array"))).toEqual(logo)

  // Saving as WebP instead clears the old results and makes WebP files.
  await page.getByRole("button", { name: "WebP", exact: true }).click()
  await expect(page.locator('li[data-image-status="ready"]')).toHaveCount(3)
  await page.getByRole("button", { name: "Compress 3 images" }).click()
  await expect(page.locator('li[data-image-status="done"]')).toHaveCount(3)
  const webp = await downloadFrom(page, () => page.getByRole("button", { name: "Download second-compressed.webp" }).click())
  expect(isWebp(webp.bytes)).toBe(true)
  expect(webp.bytes.length).toBeLessThan(second.length)
})

test("convert: transparent PNG to JPG gets the chosen background; JPG to PNG and WebP keep the size", async ({ page }) => {
  await open(page, "/tools/convert-image")
  const logo = await canvasImage(page, { width: 200, height: 200, type: "image/png", alpha: true })
  const photo = await canvasImage(page, { width: 640, height: 480, type: "image/jpeg" })
  await add(page, [file("logo.png", logo, "image/png"), file("photo.jpg", photo, "image/jpeg")])

  // JPG is the default; make the background black so it's clearly applied.
  await page.locator('input[type="color"]').fill("#000000")
  await page.getByRole("button", { name: "Convert 2 images" }).click()
  await expect(page.locator('li[data-image-status="done"]')).toHaveCount(2)
  await expect(row(page, "logo.png")).toContainText("PNG → JPG")
  const jpg = await downloadFrom(page, () => page.getByRole("button", { name: "Download logo.jpg" }).click())
  expect(isJpeg(jpg.bytes)).toBe(true)
  const corner = await decode(page, jpg.bytes, [2, 2])
  expect(corner.width).toBe(200)
  expect(corner.pixel.slice(0, 3).every((channel) => channel < 16)).toBe(true)
  // Same format in and out: the copy is marked so it never shadows the original.
  await expect(page.getByRole("button", { name: "Download photo-converted.jpg" })).toBeVisible()

  await page.getByRole("button", { name: "PNG", exact: true }).click()
  await page.getByRole("button", { name: "Convert 2 images" }).click()
  await expect(page.locator('li[data-image-status="done"]')).toHaveCount(2)
  const png = await downloadFrom(page, () => page.getByRole("button", { name: "Download photo.png" }).click())
  expect(isPng(png.bytes)).toBe(true)
  expect(await decode(page, png.bytes)).toMatchObject({ width: 640, height: 480 })
  const transparent = await downloadFrom(page, () => page.getByRole("button", { name: "Download logo-converted.png" }).click())
  expect((await decode(page, transparent.bytes, [2, 2])).pixel[3]).toBe(0)

  // AVIF is offered only when this browser really writes AVIF.
  const avif = page.getByRole("button", { name: "AVIF", exact: true })
  const canWriteAvif = await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(2, 2)
    canvas.getContext("2d")
    const blob = await canvas.convertToBlob({ type: "image/avif" })
    return blob.type === "image/avif"
  })
  if (canWriteAvif) await expect(avif).toBeEnabled()
  else await expect(avif).toBeDisabled()
})

test("resize: by longest side, percentage and fill, without enlarging small images", async ({ page }) => {
  await open(page, "/tools/resize-image")
  const landscape = await canvasImage(page, { width: 1600, height: 1200, type: "image/jpeg" })
  const portrait = await canvasImage(page, { width: 900, height: 1200, type: "image/png" })
  const small = await canvasImage(page, { width: 400, height: 300, type: "image/webp" })
  await add(page, [file("landscape.jpg", landscape, "image/jpeg"), file("portrait.png", portrait, "image/png"), file("small.webp", small, "image/webp")])

  await page.getByRole("button", { name: "Longest side" }).click()
  await page.getByRole("button", { name: "1080 px" }).click()
  await page.getByRole("button", { name: "Resize 3 images" }).click()
  await expect(page.locator('li[data-image-status="done"]')).toHaveCount(3)
  await expect(row(page, "landscape.jpg")).toContainText("1600 × 1200 → 1080 × 810")
  await expect(row(page, "portrait.png")).toContainText("900 × 1200 → 810 × 1080")
  await expect(row(page, "small.webp")).toContainText("not enlarged")

  const zip = await JSZip.loadAsync((await downloadFrom(page, () => page.getByRole("button", { name: "Download all 3 (ZIP)" }).click())).bytes)
  expect(Object.keys(zip.files).sort()).toEqual(["landscape-resized.jpg", "portrait-resized.png", "small-resized.webp"])
  const portraitOut = await zip.file("portrait-resized.png")!.async("uint8array")
  expect(isPng(portraitOut)).toBe(true)
  expect(await decode(page, portraitOut)).toMatchObject({ width: 810, height: 1080 })

  await page.getByRole("button", { name: "Width × height" }).click()
  await page.getByLabel("Width").fill("500")
  await page.getByLabel("Height").fill("500")
  await page.getByRole("button", { name: "Fill & crop" }).click()
  await page.getByRole("button", { name: "Resize 3 images" }).click()
  await expect(page.locator('li[data-image-status="done"]')).toHaveCount(3)
  await expect(row(page, "landscape.jpg")).toContainText("→ 500 × 500")
  await expect(row(page, "small.webp")).toContainText("→ 300 × 300")

  await page.getByRole("button", { name: "Percentage" }).click()
  await page.getByRole("button", { name: "Resize 3 images" }).click()
  await expect(page.locator('li[data-image-status="done"]')).toHaveCount(3)
  await expect(row(page, "landscape.jpg")).toContainText("→ 800 × 600")
})

test("crop: a preset crops every image from the centre; a box placed by hand crops exactly that", async ({ page }) => {
  await open(page, "/tools/crop-image")
  const wide = await canvasImage(page, { width: 1600, height: 900, type: "image/jpeg" })
  const tall = await canvasImage(page, { width: 600, height: 1000, type: "image/png" })
  await add(page, [file("wide.jpg", wide, "image/jpeg"), file("tall.png", tall, "image/png")])

  await expect(page.getByTestId("crop-size")).toHaveText("900 × 900 px")
  await page.getByRole("button", { name: "Crop 2 images" }).click()
  await expect(page.locator('li[data-image-status="done"]')).toHaveCount(2)
  await expect(row(page, "wide.jpg")).toContainText("Cropped to 900 × 900")
  await expect(row(page, "tall.png")).toContainText("Cropped to 600 × 600")

  await page.getByRole("button", { name: "16:9" }).click()
  await page.getByRole("button", { name: "Edit crop for tall.png" }).click()
  await expect(page.getByTestId("crop-size")).toHaveText("600 × 338 px")
  // Keyboard: shrink from the bottom-right corner, then move the box down.
  const corner = page.getByRole("button", { name: "Resize crop from the bottom-right corner" })
  await corner.focus()
  for (let index = 0; index < 4; index++) await page.keyboard.press("Shift+ArrowLeft")
  const size = await page.getByTestId("crop-size").textContent()
  const [width, height] = size!.match(/\d+/g)!.map(Number)
  expect(width).toBeLessThan(600)
  expect(Math.abs(width / height - 16 / 9)).toBeLessThan(0.02)
  await page.getByTestId("crop-box").focus()
  await page.keyboard.press("Shift+ArrowDown")

  // Pointer: drag the box down a little further.
  const box = (await page.getByTestId("crop-box").boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 20, { steps: 4 })
  await page.mouse.up()

  await page.getByRole("button", { name: "Crop 2 images" }).click()
  await expect(page.locator('li[data-image-status="done"]')).toHaveCount(2)
  await expect(row(page, "tall.png")).toContainText(`Cropped to ${width} × ${height}`)
  await expect(row(page, "wide.jpg")).toContainText("Cropped to 1600 × 900")
  const out = await downloadFrom(page, () => page.getByRole("button", { name: "Download tall-cropped.png" }).click())
  expect(await decode(page, out.bytes)).toMatchObject({ width, height })
})

test("resize and crop say that a GIF is saved as a still image", async ({ page }) => {
  // A 1 × 1 GIF is enough: browsers can't write GIFs, so any GIF loses its animation.
  const gif = new Uint8Array(Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64"))
  for (const path of ["/tools/resize-image", "/tools/crop-image"]) {
    await open(page, path)
    const photo = await canvasImage(page, { width: 320, height: 240, type: "image/jpeg" })
    await add(page, [file("photo.jpg", photo, "image/jpeg")])
    await expect(page.getByTestId("gif-note")).toHaveCount(0)
    await page.locator('input[aria-label="Choose images"]').setInputFiles([file("dance.gif", gif, "image/gif")])
    await expect(page.getByTestId("gif-note")).toHaveText("GIFs are saved as a still PNG of their first frame; animation isn’t kept.")
  }
})

test("remove metadata: GPS and camera details are listed, then removed without touching the picture", async ({ page }) => {
  await open(page, "/tools/remove-image-metadata")
  const jpeg = await canvasImage(page, { width: 400, height: 300, type: "image/jpeg" })
  const tagged = insertJpegSegments(jpeg, [exifSegment(exifTiff({ orientation: 1 })), xmpSegment()])
  const png = await canvasImage(page, { width: 120, height: 80, type: "image/png", alpha: true })
  const pngTagged = insertPngChunks(png, pngMetadataChunks())
  const webp = await canvasImage(page, { width: 160, height: 120, type: "image/webp" })
  const webpTagged = webpWithMetadata(webp, 160, 120)
  // Stored sideways with a rotation tag, as phones do: 400 × 300 pixels shown as 300 × 400.
  const rotated = insertJpegSegments(jpeg, [exifSegment(exifTiff({ orientation: 6 }))])
  expect(await decode(page, rotated)).toMatchObject({ width: 300, height: 400 })

  await add(page, [file("trip.jpg", tagged, "image/jpeg"), file("logo.png", pngTagged, "image/png"), file("sticker.webp", webpTagged, "image/webp"), file("sideways.jpg", rotated, "image/jpeg")])
  await expect(row(page, "trip.jpg")).toContainText("Found: GPS location, camera make and model")
  await expect(row(page, "logo.png")).toContainText("Found: GPS location")
  await expect(page.getByText("4 of 4 images have hidden details, 4 with a GPS location.")).toBeVisible()

  await page.getByRole("button", { name: "Clean 4 images" }).click()
  await expect(page.locator('li[data-image-status="done"]')).toHaveCount(4)
  await expect(row(page, "trip.jpg")).toContainText("Removed: GPS location")
  await expect(row(page, "trip.jpg")).toContainText("nothing left")
  await expect(row(page, "trip.jpg")).toContainText("Picture data unchanged")
  await expect(row(page, "sideways.jpg")).toContainText("Re-saved at high quality")

  const zip = await JSZip.loadAsync((await downloadFrom(page, () => page.getByRole("button", { name: "Download all 4 (ZIP)" }).click())).bytes)
  expect(Object.keys(zip.files).sort()).toEqual(["logo-clean.png", "sideways-clean.jpg", "sticker-clean.webp", "trip-clean.jpg"])
  const read = (name: string) => zip.file(name)!.async("uint8array")

  // JPEG and PNG come back exactly as the canvas made them, before metadata was added.
  expect(await read("trip-clean.jpg")).toEqual(jpeg)
  expect(await read("logo-clean.png")).toEqual(png)

  const cleanWebp = await read("sticker-clean.webp")
  expect(webpChunks(cleanWebp).map((chunk) => chunk.type)).not.toContain("EXIF")
  expect(webpChunks(cleanWebp).map((chunk) => chunk.type)).not.toContain("XMP ")
  expect(cleanWebp[20] & 0x0c).toBe(0)
  expect(await decode(page, cleanWebp)).toMatchObject({ width: 160, height: 120 })

  // The rotation is now in the pixels, and there is no EXIF left to rotate it again.
  const upright = await read("sideways-clean.jpg")
  expect(isJpeg(upright) && !has(upright, "Exif") && !has(upright, "Phonemaker")).toBe(true)
  expect(await decode(page, upright)).toMatchObject({ width: 300, height: 400 })
  for (const name of Object.keys(zip.files)) {
    const bytes = await read(name)
    expect(has(bytes, "Phonemaker") || has(bytes, "GPSLatitude") || has(bytes, "Jane Example"), name).toBe(false)
  }
})

test("images a browser can't open get a clear error and don't stop the others", async ({ page }) => {
  await open(page, "/tools/convert-image")
  const photo = await canvasImage(page, { width: 320, height: 240, type: "image/jpeg" })
  const heic = new Uint8Array(await readFile(join(process.cwd(), "tests/fixtures/images/photo.heic")))
  const broken = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 1, 2, 3, 4, 5, 6, 7, 8])
  await add(page, [file("photo.heic", heic, "image/heic"), file("broken.jpg", broken, "image/jpeg"), file("fine.jpg", photo, "image/jpeg")])
  await page.getByRole("button", { name: "WebP", exact: true }).click()
  await page.getByRole("button", { name: "Convert 3 images" }).click()
  await expect(row(page, "fine.jpg")).toHaveAttribute("data-image-status", "done")
  await expect(row(page, "photo.heic")).toHaveAttribute("data-image-status", "failed")
  await expect(row(page, "photo.heic")).toContainText("can’t open HEIC photos")
  await expect(row(page, "broken.jpg")).toHaveAttribute("data-image-status", "failed")
  await expect(row(page, "broken.jpg")).toContainText("couldn’t be read")
  await expect(page.getByRole("alert").filter({ hasText: "2 images couldn’t be processed" })).toBeVisible()
  // Trying again only retries the ones that failed.
  await expect(page.getByRole("button", { name: "Retry 2 images" })).toBeVisible()
})

/** Adds many large photos made in the page, so they don't have to cross from the test runner. */
async function addLargePhotos(page: Page, count: number) {
  await page.evaluate(async (count) => {
    const canvas = new OffscreenCanvas(4000, 3000)
    const context = canvas.getContext("2d")!
    const gradient = context.createLinearGradient(0, 0, 4000, 3000)
    gradient.addColorStop(0, "#123")
    gradient.addColorStop(1, "#fc8")
    context.fillStyle = gradient
    context.fillRect(0, 0, 4000, 3000)
    const blob = await canvas.convertToBlob({ type: "image/png" })
    const transfer = new DataTransfer()
    for (let index = 0; index < count; index++) transfer.items.add(new File([blob], `big-${index + 1}.png`, { type: "image/png" }))
    const input = document.querySelector<HTMLInputElement>('input[aria-label="Choose images"]')!
    input.files = transfer.files
    input.dispatchEvent(new Event("change", { bubbles: true }))
  }, count)
  await expect(page.locator("li[data-image-status]")).toHaveCount(count)
}

test("cancel stops the batch at once and leaves no worker running", async ({ page }) => {
  await open(page, "/tools/resize-image")
  await addLargePhotos(page, 12)
  await page.getByRole("button", { name: "Percentage" }).click()
  await page.getByRole("button", { name: "Resize 12 images" }).click()
  await expect(page.locator('li[data-image-status="working"]')).toHaveCount(1)
  await expect.poll(() => page.workers().length).toBe(1)
  await page.getByRole("button", { name: "Cancel" }).click()
  await expect(page.getByRole("status").filter({ hasText: "Stopped." })).toBeVisible()
  await expect(page.locator('li[data-image-status="working"]')).toHaveCount(0)
  const done = await page.locator('li[data-image-status="done"]').count()
  expect(done).toBeLessThan(12)
  await expect(page.locator('li[data-image-status="ready"]')).toHaveCount(12 - done)
  await expect.poll(() => page.workers().length).toBe(0)
  // The rest can still be run afterwards.
  await expect(page.getByRole("button", { name: `Resize ${12 - done} images` })).toBeEnabled()
})

test("leaving the page mid-batch stops its worker", async ({ page }) => {
  await page.goto("/image")
  await page.getByRole("main").getByRole("link", { name: /Compress Images/ }).click()
  await expect(page).toHaveURL(/\/tools\/compress-image$/)
  await page.waitForFunction(() => {
    const input = document.querySelector('input[aria-label="Choose images"]')
    return Boolean(input && Object.keys(input).some((key) => key.startsWith("__reactProps")))
  })
  await addLargePhotos(page, 8)
  await page.getByRole("button", { name: "Compress 8 images" }).click()
  await expect.poll(() => page.workers().length).toBe(1)
  await page.goBack()
  await expect(page).toHaveURL(/\/image$/)
  await expect.poll(() => page.workers().length).toBe(0)
})

test("the Image Studio lists its working tools", async ({ page }) => {
  await page.goto("/image")
  for (const name of ["Compress Images", "Convert Images", "Resize Images", "Crop Images", "Rotate & Flip Images", "Remove Image Metadata", "Passport Photo", "Collage Maker", "Image to SVG", "Image Editor", "Watermark Images", "Photo Filters", "Remove Background", "Upscale Image", "Remove Objects"]) {
    await expect(page.getByRole("main").getByRole("link", { name: new RegExp(name) })).toHaveAttribute("href", /\/tools\//)
  }
  await expect(page.getByText(/15 working tools/)).toBeVisible()
})

test("an image tool keeps its images and results after leaving the page and after a reload", async ({ page }) => {
  await open(page, "/tools/resize-image")
  const photo = await canvasImage(page, { width: 800, height: 600, type: "image/jpeg" })
  await add(page, [file("kept.jpg", photo, "image/jpeg")])
  await page.getByRole("button", { name: "Resize 1 image" }).click()
  await expect(row(page, "kept.jpg")).toHaveAttribute("data-image-status", "done")
  await page.goto("/image")
  await page.goBack()
  await expect(row(page, "kept.jpg")).toContainText("800 × 600 → 400 × 300")
  await page.reload()
  await expect(row(page, "kept.jpg")).toContainText("800 × 600 → 400 × 300")
  const out = await downloadFrom(page, () => page.getByRole("button", { name: "Download kept-resized.jpg" }).click())
  expect(await decode(page, out.bytes)).toMatchObject({ width: 400, height: 300 })
})

/** A white PNG with a red square in its top-left corner, so turns and flips can be told apart. */
async function cornerImage(page: Page, width: number, height: number) {
  const base64 = await page.evaluate(async ({ width, height }) => {
    const canvas = new OffscreenCanvas(width, height)
    const context = canvas.getContext("2d")!
    context.fillStyle = "#ffffff"
    context.fillRect(0, 0, width, height)
    context.fillStyle = "#ff0000"
    context.fillRect(0, 0, 60, 60)
    const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: "image/png" })).arrayBuffer())
    return btoa(String.fromCharCode(...bytes))
  }, { width, height })
  return new Uint8Array(Buffer.from(base64, "base64"))
}

/** Red pixels in each quarter of an image (top-left, top-right, bottom-left, bottom-right), and how grey it is. */
async function redByQuarter(page: Page, bytes: Uint8Array) {
  return page.evaluate(async (base64) => {
    const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))]))
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    const context = canvas.getContext("2d")!
    context.drawImage(bitmap, 0, 0)
    const { data, width, height } = context.getImageData(0, 0, bitmap.width, bitmap.height)
    const quarters = [0, 0, 0, 0]
    let spread = 0
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const at = (y * width + x) * 4
        const [r, g, b] = [data[at], data[at + 1], data[at + 2]]
        spread = Math.max(spread, Math.max(r, g, b) - Math.min(r, g, b))
        if (r > 190 && g < 90 && b < 90) quarters[(y < height / 2 ? 0 : 2) + (x < width / 2 ? 0 : 1)]++
      }
    }
    return { quarters, spread, width, height }
  }, Buffer.from(bytes).toString("base64"))
}

test("rotate & flip: right turns a quarter clockwise and swaps the sides; flip mirrors; the preview follows", async ({ page }) => {
  await open(page, "/tools/rotate-image")
  const corner = await cornerImage(page, 400, 200)
  await add(page, [file("corner.png", corner, "image/png")])
  await expect(page.getByTestId("effect-preview")).toBeVisible()
  await page.getByRole("button", { name: "Rotate right" }).click()
  await expect(page.getByTestId("turn-summary")).toHaveText("Turned 90° right.")
  await expect.poll(() => page.getByTestId("effect-preview").evaluate((canvas: HTMLCanvasElement) => [canvas.width, canvas.height])).toEqual([200, 400])
  await page.getByRole("button", { name: "Rotate 1 image" }).click()
  await expect(row(page, "corner.png")).toContainText("Saved at 200 × 400")
  const turned = await downloadFrom(page, () => page.getByRole("button", { name: "Download corner-rotated.png" }).click())
  expect(turned.name).toBe("corner-rotated.png")
  // Clockwise: the top-left corner ends up top-right.
  expect(await redByQuarter(page, turned.bytes)).toMatchObject({ width: 200, height: 400, quarters: [0, 3600, 0, 0] })

  await page.getByRole("button", { name: "Rotate left" }).click()
  await page.getByRole("button", { name: "Flip left to right" }).click()
  await expect(page.getByTestId("turn-summary")).toHaveText("Flipped left to right.")
  await page.getByRole("button", { name: "Rotate 1 image" }).click()
  await expect(row(page, "corner.png")).toContainText("Saved at 400 × 200")
  const flipped = await downloadFrom(page, () => page.getByRole("button", { name: "Download corner-rotated.png" }).click())
  expect(await redByQuarter(page, flipped.bytes)).toMatchObject({ width: 400, height: 200, quarters: [0, 3600, 0, 0] })
})

test("watermark: text in a chosen spot, repeated across, and a logo, at the same place as the preview", async ({ page }) => {
  await open(page, "/tools/watermark-image")
  // A plain white picture, so only the watermark is red.
  const white = await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(800, 600)
    const context = canvas.getContext("2d")!
    context.fillStyle = "#ffffff"
    context.fillRect(0, 0, 800, 600)
    const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: "image/png" })).arrayBuffer())
    return btoa(String.fromCharCode(...bytes))
  })
  await add(page, [file("white.png", new Uint8Array(Buffer.from(white, "base64")), "image/png")])
  await page.getByLabel("Text").fill("HELLO WORLD")
  await page.locator('input[type="color"]').fill("#ff0000")
  await page.getByLabel("Opacity").fill("100")
  await page.getByRole("button", { name: "Bottom right" }).click()
  await page.getByRole("button", { name: "Watermark 1 image" }).click()
  await expect(page.locator('li[data-image-status="done"]')).toHaveCount(1)
  const corner = await downloadFrom(page, () => page.getByRole("button", { name: "Download white-watermarked.png" }).click())
  const placed = await redByQuarter(page, corner.bytes)
  expect(placed.quarters[3]).toBeGreaterThan(200)
  expect(placed.quarters.slice(0, 3)).toEqual([0, 0, 0])

  await page.getByRole("button", { name: "Repeat across the image" }).click()
  await page.getByRole("button", { name: "Watermark 1 image" }).click()
  await expect(page.locator('li[data-image-status="done"]')).toHaveCount(1)
  const tiled = await downloadFrom(page, () => page.getByRole("button", { name: "Download white-watermarked.png" }).click())
  for (const count of (await redByQuarter(page, tiled.bytes)).quarters) expect(count).toBeGreaterThan(100)

  // A logo in the top-left corner.
  await page.getByRole("button", { name: "Logo", exact: true }).click()
  await expect(page.getByRole("button", { name: "Watermark 1 image" })).toBeDisabled()
  const logo = await canvasImage(page, { width: 200, height: 200, type: "image/png", alpha: true })
  await page.locator('input[aria-label="Choose logo"]').setInputFiles([file("logo.png", logo, "image/png")])
  await expect(page.getByTestId("logo-name")).toHaveText("logo.png")
  await page.getByRole("button", { name: "Top left" }).click()
  await page.getByRole("button", { name: "Watermark 1 image" }).click()
  await expect(page.locator('li[data-image-status="done"]')).toHaveCount(1)
  const branded = await downloadFrom(page, () => page.getByRole("button", { name: "Download white-watermarked.png" }).click())
  const logoAt = await redByQuarter(page, branded.bytes)
  expect(logoAt.quarters[0]).toBeGreaterThan(1000)
  expect(logoAt.quarters.slice(1)).toEqual([0, 0, 0])
})

test("photo filters: black & white makes a colour photo grey, and a batch downloads as a ZIP", async ({ page }) => {
  await open(page, "/tools/photo-filters")
  const one = await canvasImage(page, { width: 600, height: 400, type: "image/png" })
  const two = await canvasImage(page, { width: 300, height: 300, type: "image/jpeg" })
  await add(page, [file("one.png", one, "image/png"), file("two.jpg", two, "image/jpeg")])
  expect((await redByQuarter(page, one)).spread).toBeGreaterThan(100)
  await page.getByRole("button", { name: "Black & white" }).click()
  await expect(page.getByRole("button", { name: "B&W" })).toHaveAttribute("aria-pressed", "true")
  await expect(page.getByTestId("effect-preview")).toBeVisible()
  await page.getByRole("button", { name: "Apply to 2 images" }).click()
  await expect(page.locator('li[data-image-status="done"]')).toHaveCount(2)
  const grey = await downloadFrom(page, () => page.getByRole("button", { name: "Download one-edited.png" }).click())
  expect(isPng(grey.bytes)).toBe(true)
  expect(await redByQuarter(page, grey.bytes)).toMatchObject({ width: 600, height: 400, spread: 0 })
  const zip = await downloadFrom(page, () => page.getByRole("button", { name: "Download all 2 (ZIP)" }).click())
  expect(Object.keys((await JSZip.loadAsync(zip.bytes)).files).sort()).toEqual(["one-edited.png", "two-edited.jpg"])

  // Original: nothing to apply.
  await page.getByRole("button", { name: "Original" }).click()
  await expect(page.getByRole("button", { name: "Apply to 2 images" })).toBeDisabled()
})
