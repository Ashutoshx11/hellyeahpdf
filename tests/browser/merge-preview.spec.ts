import { readFile } from "node:fs/promises"
import { expect, test, type Page } from "./support/test"
import { degrees, PDFDocument, rgb, StandardFonts } from "pdf-lib"

declare global {
  interface Window {
    __previewWorkers: { active: number; created: number; maximum: number }
  }
}

async function fixture(count: number, width = 400, rotated = false) {
  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  for (let index = 0; index < count; index++) {
    const page = pdf.addPage([width, 560])
    page.drawRectangle({ width, height: 560, color: index % 2 ? rgb(0.1, 0.65, 0.2) : rgb(0.8, 0.15, 0.1) })
    page.drawText(`Synthetic page ${index + 1}`, { x: 20, y: 500, size: 18, font })
    if (rotated) page.setRotation(degrees(90))
  }
  return Buffer.from(await pdf.save())
}

const viewer = (page: Page) => page.getByLabel(/^PDF page \d+ viewport$/)
const pageErrors = new WeakMap<Page, string[]>()

async function renderedPage(page: Page, number = 1) {
  const canvas = viewer(page).locator(`canvas[data-pdf-page="${number}"]`)
  await expect(canvas).toBeVisible()
  await expect(canvas.locator("..")).toHaveAttribute("data-render-state", "ready")
  return canvas
}

test.beforeEach(async ({ page, context, baseURL }) => {
  const errors: string[] = []
  pageErrors.set(page, errors)
  page.on("pageerror", (error) => errors.push(error.message))
  await context.route("**/*", (route) => new URL(route.request().url()).origin === new URL(baseURL!).origin ? route.continue() : route.abort())
  await page.addInitScript(() => {
    window.__previewWorkers = { active: 0, created: 0, maximum: 0 }
    const NativeWorker = window.Worker
    window.Worker = class extends NativeWorker {
      private counted = false
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options)
        if (options?.name === "hell-yeah-pdf-preview") {
          this.counted = true
          const stats = window.__previewWorkers
          stats.created++
          stats.active++
          stats.maximum = Math.max(stats.maximum, stats.active)
        }
      }
      terminate() {
        if (this.counted) { this.counted = false; window.__previewWorkers.active-- }
        return super.terminate()
      }
    }
  })
  await page.goto("/tools/merge-pdfs")
})

test.afterEach(async ({ page }) => {
  expect(pageErrors.get(page)).toEqual([])
})

test("renders real original pages, virtualizes long documents, and cleans up on navigation", async ({ page }) => {
  const errors: string[] = []
  page.on("pageerror", (error) => errors.push(error.message))
  await page.getByLabel("Choose PDFs to merge").setInputFiles([
    { name: "long.pdf", mimeType: "application/pdf", buffer: await fixture(100) },
    { name: "rotated.pdf", mimeType: "application/pdf", buffer: await fixture(1, 300, true) },
  ])
  let canvas = await renderedPage(page)
  const pixel = await canvas.evaluate((element: HTMLCanvasElement) => Array.from(element.getContext("2d")!.getImageData(10, 10, 1, 1).data))
  expect(pixel[0]).toBeGreaterThan(pixel[1] * 2)
  await expect(page.getByRole("img", { name: "First page of file 1", exact: true })).toBeVisible()
  await page.getByRole("button", { name: "Next PDF page", exact: true }).click()
  canvas = await renderedPage(page, 2)
  const nextPixel = await canvas.evaluate((element: HTMLCanvasElement) => Array.from(element.getContext("2d")!.getImageData(10, 10, 1, 1).data))
  expect(nextPixel[1]).toBeGreaterThan(nextPixel[0] * 2)
  await page.getByLabel("Preview page number").fill("100")
  await page.getByLabel("Preview page number").press("Enter")
  await renderedPage(page, 100)
  await expect(page.getByRole("button", { name: "Next PDF page", exact: true })).toBeDisabled()
  expect(await page.getByRole("button", { name: /^Go to PDF page / }).count()).toBeLessThanOrEqual(10)
  await page.getByRole("button", { name: "Go to PDF page 99", exact: true }).click()
  await renderedPage(page, 99)
  await page.getByLabel("PDF zoom", { exact: true }).selectOption("3")
  canvas = await renderedPage(page, 99)
  expect(await canvas.evaluate((element: HTMLCanvasElement) => element.width * element.height)).toBeLessThanOrEqual(4_000_000)
  await page.getByRole("button", { name: "Fit PDF to width", exact: true }).click()
  await renderedPage(page, 99)
  expect(await viewer(page).evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
  await page.getByRole("button", { name: "Preview file 2: rotated.pdf", exact: true }).click()
  canvas = await renderedPage(page)
  expect(await canvas.evaluate((element: HTMLCanvasElement) => element.width > element.height)).toBe(true)
  // Rapid switches must never paint a previous document's page into the current canvas.
  await page.getByRole("button", { name: "Preview file 1: long.pdf", exact: true }).click()
  await page.getByRole("button", { name: "Preview file 2: rotated.pdf", exact: true }).click()
  canvas = await renderedPage(page)
  expect(await canvas.evaluate((element: HTMLCanvasElement) => element.width > element.height)).toBe(true)
  expect(await page.evaluate(() => window.__previewWorkers.active)).toBeLessThanOrEqual(2)
  expect(await page.evaluate(() => window.__previewWorkers.maximum)).toBeLessThanOrEqual(2)
  await page.getByRole("navigation", { name: "Studios" }).getByRole("link", { name: "Home", exact: true }).click()
  await expect.poll(() => page.evaluate(() => window.__previewWorkers.active)).toBe(0)
  expect(errors).toEqual([])
})

test("preview switches to the downloaded artifact and never retains a stale merge", async ({ page }) => {
  await page.getByLabel("Choose PDFs to merge").setInputFiles([
    { name: "same.pdf", mimeType: "application/pdf", buffer: await fixture(2, 400) },
    { name: "same.pdf", mimeType: "application/pdf", buffer: await fixture(1, 300, true) },
  ])
  await renderedPage(page)
  const downloaded = page.waitForEvent("download")
  await page.getByRole("button", { name: "Merge & download", exact: true }).click()
  const download = await downloaded
  expect(await download.failure()).toBeNull()
  const pdf = await PDFDocument.load(await readFile((await download.path())!))
  expect(pdf.getPages().map((item) => item.getWidth())).toEqual([400, 400, 300])
  await expect(page.getByLabel("Preview document", { exact: true }).locator("option:checked")).toHaveText("Merged PDF · 3 pages")
  await renderedPage(page)
  await page.getByLabel("Preview page number").fill("3")
  await page.getByLabel("Preview page number").press("Enter")
  const last = await renderedPage(page, 3)
  expect(await last.evaluate((element: HTMLCanvasElement) => element.width > element.height)).toBe(true)
  await page.getByRole("button", { name: "Preview file 1: same.pdf", exact: true }).click()
  await renderedPage(page)
  await page.getByRole("button", { name: "Preview merged PDF", exact: true }).click()
  await renderedPage(page)
  await page.getByRole("button", { name: "Move file 1 down", exact: true }).click()
  await expect(page.getByRole("button", { name: /Download again/ })).toHaveCount(0)
  await expect(page.getByLabel("Preview document", { exact: true }).locator("option")).toHaveCount(2)
  await expect(page.getByLabel("Preview document", { exact: true }).locator("option:checked")).toHaveText("1. same.pdf · 1 page")
  const repeat = page.waitForEvent("download")
  await page.getByRole("button", { name: "Merge & download", exact: true }).click()
  const newer = await repeat
  const revised = await PDFDocument.load(await readFile((await newer.path())!))
  expect(revised.getPages().map((item) => item.getWidth())).toEqual([300, 400, 400])
  await renderedPage(page)
  await page.getByRole("button", { name: "Remove file 1: same.pdf", exact: true }).click()
  await expect(page.getByRole("button", { name: "Preview merged PDF", exact: true })).toHaveCount(0)
  await renderedPage(page)
})

test("an empty file is named and left out while the other PDFs are added and merged", async ({ page }) => {
  await page.getByLabel("Choose PDFs to merge").setInputFiles([
    { name: "normal.pdf", mimeType: "application/pdf", buffer: await fixture(2, 400) },
    { name: "empty.pdf", mimeType: "application/pdf", buffer: Buffer.alloc(0) },
    { name: "normal2.pdf", mimeType: "application/pdf", buffer: await fixture(1, 300) },
  ])
  await expect(page.getByRole("alert").filter({ hasText: "“empty.pdf” is empty." })).toBeVisible()
  await expect(page.getByRole("button", { name: "Remove file 1: normal.pdf", exact: true })).toBeVisible()
  await expect(page.getByRole("button", { name: "Remove file 2: normal2.pdf", exact: true })).toBeVisible()
  await expect(page.getByRole("button", { name: /^Remove file \d+: empty\.pdf$/ })).toHaveCount(0)
  // Reading the good files doesn't hide why the empty one is missing.
  await expect(page.getByText("2 files · 3 pages")).toBeVisible()
  await expect(page.getByRole("alert").filter({ hasText: "“empty.pdf” is empty." })).toBeVisible()

  const downloaded = page.waitForEvent("download")
  await page.getByRole("button", { name: "Merge & download", exact: true }).click()
  const pdf = await PDFDocument.load(await readFile((await (await downloaded).path())!))
  expect(pdf.getPages().map((item) => item.getWidth())).toEqual([400, 400, 300])
  await expect(page.getByRole("alert").filter({ hasText: "empty.pdf" })).toHaveCount(0)
})

test("a blocked preview worker has a retry path and never blocks merging", async ({ page, context }) => {
  const previewAlert = page.getByRole("region", { name: "PDF preview", exact: true }).getByRole("alert")
  const worker = "**/pdfjs/*/pdf.worker.min.mjs"
  await context.route(worker, (route) => route.abort())
  await page.getByLabel("Choose PDFs to merge").setInputFiles([
    { name: "a.pdf", mimeType: "application/pdf", buffer: await fixture(1) },
    { name: "b.pdf", mimeType: "application/pdf", buffer: await fixture(1) },
  ])
  await expect(previewAlert).toContainText("preview worker")
  const downloaded = page.waitForEvent("download")
  await page.getByRole("button", { name: "Merge & download", exact: true }).click()
  expect(await (await downloaded).failure()).toBeNull()
  await expect(previewAlert).toContainText("preview worker")
  await context.unroute(worker)
  await page.getByRole("button", { name: "Retry preview", exact: true }).first().click()
  await renderedPage(page)
  await expect(previewAlert).toHaveCount(0)
})

for (const theme of ["light", "dark"]) {
  test(`mobile ${theme} preview retains reachable controls without horizontal overflow`, async ({ page }) => {
    await page.evaluate((value) => localStorage.setItem("theme", value), theme)
    await page.reload()
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByLabel("Choose PDFs to merge").setInputFiles({ name: "mobile.pdf", mimeType: "application/pdf", buffer: await fixture(3) })
    await renderedPage(page)
    await expect(page.getByRole("button", { name: "Next PDF page", exact: true })).toBeVisible()
    await page.getByRole("button", { name: "Next PDF page", exact: true }).click()
    await renderedPage(page, 2)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    expect(await viewer(page).evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
  })
}
