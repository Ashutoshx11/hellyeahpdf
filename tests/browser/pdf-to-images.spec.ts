import { readFile } from "node:fs/promises"
import { expect, test, type Page } from "./support/test"
import JSZip from "jszip"
import { PDFDocument, rgb } from "pdf-lib"

async function fixture() {
  const pdf = await PDFDocument.create()
  for (const [width, height] of [[200, 300], [400, 250], [144, 144]]) {
    pdf.addPage([width, height]).drawRectangle({ x: 0, y: 0, width, height, color: rgb(0.8, 0.2, 0.2) })
  }
  return { name: "slides.pdf", mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) }
}

/** Width × height from a PNG IHDR or a JPEG SOF marker. */
function imageSize(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (bytes[0] === 0x89) return [view.getUint32(16), view.getUint32(20)]
  for (let offset = 2; offset < bytes.length;) {
    const marker = bytes[offset + 1]
    if (marker >= 0xc0 && marker <= 0xc2) return [view.getUint16(offset + 7), view.getUint16(offset + 5)]
    offset += 2 + view.getUint16(offset + 2)
  }
  throw new Error("Unknown image")
}

async function download(page: Page) {
  const pending = page.waitForEvent("download")
  await page.getByRole("button", { name: "Convert & download" }).click()
  const file = await pending
  return { name: file.suggestedFilename(), bytes: new Uint8Array(await readFile((await file.path())!)) }
}

test("pages become PNGs at the chosen DPI, zipped when there are several", async ({ page }) => {
  const errors: string[] = []
  page.on("pageerror", (error) => errors.push(error.message))
  await page.goto("/tools/pdf-to-images")
  await page.locator('main input[type="file"]').setInputFiles(await fixture())
  await expect(page.getByText("3 pages", { exact: true })).toBeVisible()
  await page.getByRole("button", { name: "72 DPI" }).click()

  const zip = await download(page)
  expect(zip.name).toBe("slides-images.zip")
  const files = (await JSZip.loadAsync(zip.bytes)).files
  expect(Object.keys(files)).toEqual(["slides-page-1.png", "slides-page-2.png", "slides-page-3.png"])
  const sizes = await Promise.all(Object.values(files).map(async (file) => imageSize(await file.async("uint8array"))))
  expect(sizes).toEqual([[200, 300], [400, 250], [144, 144]])
  await expect(page.getByText("3 PNGs ready", { exact: true })).toBeVisible()
  await expect(page.getByText(/First page 200 × 300 px/)).toBeVisible()
  expect(errors).toEqual([])
})

test("one selected page downloads as a single JPG; bad ranges are explained", async ({ page }) => {
  await page.goto("/tools/pdf-to-images")
  await page.locator('main input[type="file"]').setInputFiles(await fixture())
  await page.getByRole("button", { name: "JPG" }).click()
  await page.getByLabel("Pages").fill("9")
  await expect(page.getByText("Page selection must stay between 1 and 3.")).toBeVisible()
  await expect(page.getByRole("button", { name: "Convert & download" })).toBeDisabled()
  await page.getByLabel("Pages").fill("2")

  const image = await download(page)
  expect(image.name).toBe("slides-page-2.jpg")
  // The renderer floors bitmap sizes: 400 pt → 833 px, 250 pt → 520 px at 150 DPI.
  expect(imageSize(image.bytes)).toEqual([Math.floor(400 * 150 / 72), Math.floor(250 * 150 / 72)])
})
