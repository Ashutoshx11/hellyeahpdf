import { readFile } from "node:fs/promises"
import { expect, test, type Page } from "@playwright/test"
import JSZip from "jszip"
import { PDFDocument } from "pdf-lib"

async function fixture(name: string, pages: number) {
  const pdf = await PDFDocument.create()
  for (let index = 0; index < pages; index++) pdf.addPage([300 + index * 10, 500])
  return { name, mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) }
}

async function download(page: Page, button: ReturnType<Page["getByRole"]>) {
  const pending = page.waitForEvent("download")
  await button.click()
  const file = await pending
  return { name: file.suggestedFilename(), bytes: await readFile((await file.path())!) }
}

test("single filing prepares the chosen pages in the worker", async ({ page }) => {
  const errors: string[] = []
  page.on("pageerror", (error) => errors.push(error.message))
  await page.goto("/tools/gst-filing-prep")
  await page.locator('main input[type="file"]').setInputFiles([await fixture("reply.pdf", 2), await fixture("annex.pdf", 1)])
  await expect(page.getByText("2 sources ready")).toBeVisible()
  await page.getByLabel("Pages to include").fill("3, 1")
  await page.getByRole("button", { name: "Prepare filing set" }).click()
  await expect(page.getByText("gst-filing-set-prepared.pdf")).toBeVisible()
  const output = await download(page, page.getByRole("button", { name: "Download PDF" }))
  expect(output.name).toBe("gst-filing-set-prepared.pdf")
  expect((await PDFDocument.load(output.bytes)).getPages().map((item) => item.getWidth())).toEqual([300, 300])
  expect(errors).toEqual([])
})

test("batch output downloads as one ZIP and a bad range is reported", async ({ page }) => {
  await page.goto("/tools/gst-filing-prep")
  await page.getByRole("button", { name: "Single filing" }).click()
  await page.locator('main input[type="file"]').setInputFiles([await fixture("first.pdf", 1), await fixture("first.pdf", 2)])
  await page.getByLabel("Pages to include").fill("9")
  await page.getByRole("button", { name: "Prepare filing set" }).click()
  await expect(page.getByText("Page selection must stay between 1 and 3.")).toBeVisible()

  await page.getByRole("button", { name: "Batch" }).click()
  await page.getByRole("button", { name: "Prepare 2 PDFs" }).click()
  await expect(page.getByText("2 files", { exact: true })).toBeVisible()
  const output = await download(page, page.getByRole("button", { name: "Download ZIP" }))
  expect(output.name).toBe("gst-filing-ready.zip")
  expect(Object.keys((await JSZip.loadAsync(output.bytes)).files)).toEqual(["first-prepared.pdf", "first-prepared-2.pdf"])
})

test("image compression lets a large scanned filing fit in fewer portal parts", async ({ page }) => {
  await page.goto("/tools/gst-filing-prep")
  // Two pages with large, grainy photos (made by the browser) push the PDF past the 5 MB preset.
  const jpegBase64 = await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(3000, 2200)
    const context = canvas.getContext("2d")!
    const pixels = context.createImageData(3000, 2200)
    for (let index = 0; index < pixels.data.length; index += 4) {
      const value = 120 + Math.random() * 120
      pixels.data[index] = value; pixels.data[index + 1] = value * 0.9; pixels.data[index + 2] = value * 0.8; pixels.data[index + 3] = 255
    }
    context.putImageData(pixels, 0, 0)
    const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: "image/jpeg", quality: 0.95 })).arrayBuffer())
    let binary = ""
    for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000))
    return btoa(binary)
  })
  const pdf = await PDFDocument.create()
  for (let index = 0; index < 2; index++) {
    const image = await pdf.embedJpg(Buffer.from(jpegBase64, "base64"))
    pdf.addPage([595, 842]).drawImage(image, { x: 0, y: 0, width: 595, height: 842 })
  }
  const buffer = Buffer.from(await pdf.save())
  expect(buffer.length).toBeGreaterThan(5 * 1024 * 1024)
  await page.locator('main input[type="file"]').setInputFiles({ name: "notice.pdf", mimeType: "application/pdf", buffer })
  await expect(page.getByText("1 source ready")).toBeVisible()
  const compression = page.getByRole("group", { name: "Image compression" })

  await compression.getByRole("button", { name: "Off" }).click()
  await page.getByRole("button", { name: "Prepare filing set" }).click()
  await expect(page.getByText("notice-part-2.pdf")).toBeVisible()
  await expect(page.getByText("2 files", { exact: true })).toBeVisible()

  await compression.getByRole("button", { name: "Balanced" }).click()
  await page.getByRole("button", { name: "Prepare filing set" }).click()
  await expect(page.getByText("notice-prepared.pdf")).toBeVisible()
  const output = await download(page, page.getByRole("button", { name: "Download PDF" }))
  expect(output.bytes.length).toBeLessThan(5 * 1024 * 1024)
  expect((await PDFDocument.load(output.bytes)).getPageCount()).toBe(2)
})

test("fit limit, the default, brings an oversized scan within the portal limit", async ({ page }) => {
  await page.goto("/tools/gst-filing-prep")
  const jpegBase64 = await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(3000, 2200)
    const context = canvas.getContext("2d")!
    const pixels = context.createImageData(3000, 2200)
    for (let index = 0; index < pixels.data.length; index += 4) {
      const value = 120 + Math.random() * 120
      pixels.data[index] = value; pixels.data[index + 1] = value * 0.9; pixels.data[index + 2] = value * 0.8; pixels.data[index + 3] = 255
    }
    context.putImageData(pixels, 0, 0)
    const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: "image/jpeg", quality: 0.95 })).arrayBuffer())
    let binary = ""
    for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000))
    return btoa(binary)
  })
  const pdf = await PDFDocument.create()
  for (let index = 0; index < 3; index++) {
    const image = await pdf.embedJpg(Buffer.from(jpegBase64, "base64"))
    pdf.addPage([595, 842]).drawImage(image, { x: 0, y: 0, width: 595, height: 842 })
  }
  const buffer = Buffer.from(await pdf.save())
  expect(buffer.length).toBeGreaterThan(5 * 1024 * 1024)
  await page.locator('main input[type="file"]').setInputFiles({ name: "scan.pdf", mimeType: "application/pdf", buffer })
  await expect(page.getByText("1 source ready")).toBeVisible()
  await expect(page.getByRole("group", { name: "Image compression" }).getByRole("button", { name: "Fit limit" })).toHaveAttribute("aria-pressed", "true")

  await page.getByRole("button", { name: "Prepare filing set" }).click()
  await expect(page.getByText("Ready for portal upload", { exact: false }).first()).toBeVisible()
  await expect(page.getByText("Review filing limits")).toHaveCount(0)
  const output = await download(page, page.getByRole("button", { name: /Download (PDF|ZIP)/ }))
  if (output.name.endsWith(".zip")) {
    const zip = await JSZip.loadAsync(output.bytes)
    for (const name of Object.keys(zip.files)) expect((await zip.files[name].async("uint8array")).length).toBeLessThanOrEqual(5 * 1024 * 1024)
  } else {
    expect(output.bytes.length).toBeLessThanOrEqual(5 * 1024 * 1024)
    expect((await PDFDocument.load(output.bytes)).getPageCount()).toBe(3)
  }
})
