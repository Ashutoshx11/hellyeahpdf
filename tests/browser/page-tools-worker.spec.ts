import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { expect, test, type Page } from "@playwright/test"
import JSZip from "jszip"
import { PDFDocument, StandardFonts } from "pdf-lib"

async function fixture(name: string, pages: number, width = 300) {
  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  for (let index = 0; index < pages; index++) pdf.addPage([width + index * 10, 500]).drawText(`${name} ${index + 1}`, { x: 20, y: 450, size: 18, font })
  return { name: `${name}.pdf`, mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) }
}

async function runTool(page: Page, action: string) {
  const download = page.waitForEvent("download")
  await page.getByRole("button", { name: action }).click()
  const file = await download
  return { name: file.suggestedFilename(), bytes: await readFile((await file.path())!) }
}

const errors = new WeakMap<Page, string[]>()

test.beforeEach(async ({ page }) => {
  const list: string[] = []
  errors.set(page, list)
  page.on("pageerror", (error) => list.push(error.message))
})

test.afterEach(async ({ page }) => {
  expect(errors.get(page)).toEqual([])
})

test("split reads the PDF in the worker and downloads a ZIP of single pages", async ({ page }) => {
  await page.goto("/tools/split-pdf")
  await page.locator('main input[type="file"]').setInputFiles(await fixture("report", 3))
  await expect(page.getByText(/1 file · 3 pages/)).toBeVisible()
  const output = await runTool(page, "Split & download")
  expect(output.name).toBe("report-split.zip")
  expect(Object.keys((await JSZip.loadAsync(output.bytes)).files)).toEqual(["report-pages-1.pdf", "report-pages-2.pdf", "report-pages-3.pdf"])
  await expect(page.getByText("3 PDFs created")).toBeVisible()
})

test("an out-of-range split shows an actionable error and recovers", async ({ page }) => {
  await page.goto("/tools/split-pdf")
  await page.locator('main input[type="file"]').setInputFiles(await fixture("report", 2))
  await page.getByRole("button", { name: "Ranges", exact: true }).click()
  const range = page.getByRole("textbox").first()
  await range.fill("1-9")
  await page.getByRole("button", { name: "Split & download" }).click()
  await expect(page.getByText("Page selection must stay between 1 and 2.")).toBeVisible()
  await range.fill("2")
  const output = await runTool(page, "Split & download")
  expect(output.name).toBe("report-pages-2.pdf")
  expect((await PDFDocument.load(output.bytes)).getPageCount()).toBe(1)
})

test("alternate mix interleaves two PDFs through the worker", async ({ page }) => {
  await page.goto("/tools/alternate-mix")
  await page.locator('main input[type="file"]').setInputFiles([await fixture("fronts", 2, 200), await fixture("backs", 2, 400)])
  await expect(page.getByText(/2 files · 4 pages/)).toBeVisible()
  const output = await runTool(page, "Mix & download")
  expect(output.name).toBe("alternated-mix.pdf")
  expect((await PDFDocument.load(output.bytes)).getPages().map((item) => item.getWidth())).toEqual([200, 400, 210, 410])
})

test("a broken file is rejected when added, without a page crash", async ({ page }) => {
  await page.goto("/tools/organize-pages")
  await page.locator('main input[type="file"]').setInputFiles({ name: "broken.pdf", mimeType: "application/pdf", buffer: Buffer.from("not a pdf") })
  await expect(page.getByText(/“broken.pdf” could not be opened as a PDF/)).toBeVisible()
  await page.locator('main input[type="file"]').setInputFiles(await fixture("deck", 3))
  await expect(page.getByText(/1 file · 3 pages/)).toBeVisible()
  const output = await runTool(page, "Organize & download")
  expect((await PDFDocument.load(output.bytes)).getPageCount()).toBe(3)
})

test("export images saves the embedded JPEG exactly, in a ZIP", async ({ page }) => {
  const photo = await readFile(join(process.cwd(), "tests/fixtures/images/photo.jpg"))
  const pdf = await PDFDocument.create()
  pdf.addPage([300, 300]).drawImage(await pdf.embedJpg(photo), { x: 0, y: 0, width: 60, height: 40 })
  await page.goto("/tools/extract-images")
  await page.locator('main input[type="file"]').setInputFiles({ name: "flyer.pdf", mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) })
  await expect(page.getByText(/1 file · 1 page/)).toBeVisible()
  const output = await runTool(page, "Save pictures")
  expect(output.name).toBe("flyer-images.zip")
  const zip = await JSZip.loadAsync(output.bytes)
  expect(Object.keys(zip.files)).toEqual(["flyer-page-1-image-1.jpg"])
  expect(Buffer.from(await zip.files["flyer-page-1-image-1.jpg"].async("uint8array")).equals(photo)).toBe(true)
  await expect(page.getByText("1 picture saved")).toBeVisible()
})

test("downloads appear under Recent files and tools can be starred", async ({ page }) => {
  await page.goto("/tools/split-pdf")
  await page.getByRole("button", { name: "Star Split PDF" }).click()
  await expect(page.getByRole("button", { name: "Remove Split PDF from Starred" })).toHaveAttribute("aria-pressed", "true")
  await page.locator('main input[type="file"]').setInputFiles(await fixture("minutes", 2))
  await runTool(page, "Split & download")

  await page.goto("/recent-files")
  await expect(page.getByRole("list", { name: "Recently downloaded files" })).toContainText("minutes-split.zip")
  await expect(page.getByRole("link", { name: /Open Split PDF/ })).toHaveAttribute("href", "/tools/split-pdf")
  await page.getByLabel("Remember the names of files I download").uncheck()
  await expect(page.getByText("History is off")).toBeVisible()

  await page.goto("/starred")
  await expect(page.getByRole("link", { name: "Split PDF" })).toHaveAttribute("href", "/tools/split-pdf")
})
