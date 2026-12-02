import { readFile } from "node:fs/promises"
import { expect, test, type Page } from "@playwright/test"
import { PDFDocument, PDFName, PDFNumber, PDFRawStream, StandardFonts } from "pdf-lib"

import { pageOperators } from "../document-runtime/fixtures.ts"

/** A 3000 × 2000 photo-like JPEG made by the browser itself, so no large fixture is committed. */
async function photoJpeg(page: Page) {
  const base64 = await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(3000, 2000)
    const context = canvas.getContext("2d")!
    const gradient = context.createLinearGradient(0, 0, 3000, 2000)
    gradient.addColorStop(0, "#3a6ea5"); gradient.addColorStop(1, "#e3b04b")
    context.fillStyle = gradient
    context.fillRect(0, 0, 3000, 2000)
    const pixels = context.getImageData(0, 0, 3000, 2000)
    for (let index = 0; index < pixels.data.length; index += 4) {
      const grain = (Math.random() - 0.5) * 40
      pixels.data[index] += grain; pixels.data[index + 1] += grain; pixels.data[index + 2] += grain
    }
    context.putImageData(pixels, 0, 0)
    const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: "image/jpeg", quality: 0.95 })).arrayBuffer())
    let binary = ""
    for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000))
    return btoa(binary)
  })
  return Buffer.from(base64, "base64")
}

async function scannedPdf(jpeg: Buffer) {
  const document = await PDFDocument.create()
  const image = await document.embedJpg(jpeg)
  const font = await document.embedFont(StandardFonts.Helvetica)
  const page = document.addPage([595, 842])
  page.drawImage(image, { x: 20, y: 300, width: 555, height: 370 })
  page.drawText("Invoice 0042 - keep this text", { x: 40, y: 200, size: 14, font })
  document.addPage([595, 842]).drawText("Second page", { x: 40, y: 700, size: 14, font })
  return Buffer.from(await document.save())
}

function imageWidths(document: PDFDocument) {
  return document.context.enumerateIndirectObjects()
    .filter(([, object]) => object instanceof PDFRawStream && object.dict.lookup(PDFName.of("Subtype")) === PDFName.of("Image"))
    .map(([, object]) => ((object as PDFRawStream).dict.lookup(PDFName.of("Width")) as PDFNumber).asNumber())
}

async function compress(page: Page, level: string) {
  await page.getByRole("button", { name: level, exact: true }).click()
  const pending = page.waitForEvent("download")
  await page.getByRole("button", { name: "Compress & download" }).click()
  const file = await pending
  return readFile((await file.path())!)
}

test("balanced and strong shrink photos in the worker; lossless leaves them alone", async ({ page }) => {
  const errors: string[] = []
  page.on("pageerror", (error) => errors.push(error.message))
  await page.goto("/tools/compress-pdf")
  const original = await scannedPdf(await photoJpeg(page))
  await page.locator('main input[type="file"]').setInputFiles({ name: "scan.pdf", mimeType: "application/pdf", buffer: original })
  await expect(page.getByText(/1 file · 2 pages/)).toBeVisible()

  const balanced = await compress(page, "Balanced")
  await expect(page.getByText(/% smaller · 1 image re-encoded/)).toBeVisible()
  const balancedDoc = await PDFDocument.load(balanced)
  expect(balanced.length).toBeLessThan(original.length * 0.6)
  expect(balancedDoc.getPageCount()).toBe(2)
  expect(imageWidths(balancedDoc)).toEqual([2500])
  expect(pageOperators(balancedDoc.getPage(0))).toContain(Buffer.from("Invoice 0042 - keep this text").toString("hex").toUpperCase())

  const strong = await compress(page, "Strong")
  expect(strong.length).toBeLessThan(balanced.length)
  expect(imageWidths(await PDFDocument.load(strong))).toEqual([1500])

  const lossless = await compress(page, "Lossless")
  expect(imageWidths(await PDFDocument.load(lossless))).toEqual([3000])
  expect(lossless.length).toBeLessThanOrEqual(original.length)
  expect(errors).toEqual([])
})

test("a target size is reached, and an impossible one says so honestly", async ({ page }) => {
  const errors: string[] = []
  page.on("pageerror", (error) => errors.push(error.message))
  await page.goto("/tools/compress-pdf")
  const original = await scannedPdf(await photoJpeg(page))
  await page.locator('main input[type="file"]').setInputFiles({ name: "scan.pdf", mimeType: "application/pdf", buffer: original })
  await expect(page.getByText(/1 file · 2 pages/)).toBeVisible()

  await page.getByRole("button", { name: "Target size", exact: true }).click()
  const targetMb = Math.round((original.length / 3 / (1024 * 1024)) * 100) / 100
  await page.getByLabel("Target size (MB)").fill(String(targetMb))
  const fitted = await compress(page, "Target size")
  await expect(page.getByText(/ · under /)).toBeVisible()
  expect(fitted.length).toBeLessThanOrEqual(Math.round(targetMb * 1024 * 1024))
  expect((await PDFDocument.load(fitted)).getPageCount()).toBe(2)

  await page.getByLabel("Target size (MB)").fill("0.01")
  const smallest = await compress(page, "Target size")
  await expect(page.getByText(/Smallest readable size is .*, still over 10 KB/)).toBeVisible()
  expect(smallest.length).toBeLessThan(fitted.length)
  expect(smallest.length).toBeGreaterThan(10 * 1024)

  await page.getByLabel("Target size (MB)").fill("")
  await expect(page.getByRole("button", { name: "Compress & download" })).toBeDisabled()
  await page.getByLabel("Target size (MB)").pressSequentially("0.5")
  await expect(page.getByLabel("Target size (MB)")).toHaveValue("0.5")
  await expect(page.getByRole("button", { name: "Compress & download" })).toBeEnabled()
  expect(errors).toEqual([])
})
