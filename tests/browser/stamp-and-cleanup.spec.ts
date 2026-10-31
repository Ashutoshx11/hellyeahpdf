import { readFile } from "node:fs/promises"
import { expect, test, type Page } from "@playwright/test"
import { PDFArray, PDFDocument, PDFName, PDFRawStream, StandardFonts, decodePDFRawStream, type PDFPage } from "pdf-lib"

async function fixture(name: string, pages: number, build?: (document: PDFDocument) => void) {
  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  for (let index = 0; index < pages; index++) pdf.addPage([300 + index * 10, 500]).drawText(`${name} ${index + 1}`, { x: 20, y: 450, size: 18, font })
  build?.(pdf)
  return { name: `${name}.pdf`, mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) }
}

async function runTool(page: Page, action: string) {
  const download = page.waitForEvent("download")
  await page.getByRole("button", { name: action, exact: true }).click()
  const file = await download
  return { name: file.suggestedFilename(), bytes: await readFile((await file.path())!) }
}

/** The strings drawn with Tj on a page (pdf-lib writes them as hex). */
function shownText(page: PDFPage) {
  const contents = page.node.Contents()
  const streams = contents instanceof PDFArray ? contents.asArray().map((ref) => page.doc.context.lookup(ref)) : [contents]
  const operators = streams.map((stream) => stream instanceof PDFRawStream ? Buffer.from(decodePDFRawStream(stream).decode()).toString("latin1") : "").join("\n")
  return [...operators.matchAll(/<([0-9A-F]+)> Tj/g)].map((match) => Buffer.from(match[1], "hex").toString("latin1"))
}

async function open(page: Page, path: string, file: Awaited<ReturnType<typeof fixture>>, pages: number) {
  await page.goto(path)
  await page.locator('input[type="file"]').setInputFiles(file)
  await expect(page.getByText(new RegExp(`1 file · ${pages} pages?`))).toBeVisible()
}

const errors = new WeakMap<Page, string[]>()
test.beforeEach(({ page }) => {
  const list: string[] = []
  errors.set(page, list)
  page.on("pageerror", (error) => list.push(error.message))
})
test.afterEach(async ({ page }) => expect(errors.get(page)).toEqual([]))

test("page numbers skip the cover when the pages are limited", async ({ page }) => {
  await open(page, "/tools/page-numbers", await fixture("report", 3), 3)
  // The field's name includes its hint, so it's matched by how it starts.
  await page.getByRole("textbox", { name: /^Pages / }).fill("2-3")
  const output = await runTool(page, "Add page numbers")
  expect(output.name).toBe("report-stamped.pdf")
  const pages = (await PDFDocument.load(output.bytes)).getPages()
  expect(pages.map((item) => shownText(item).filter((text) => text.startsWith("Page")))).toEqual([[], ["Page 1 of 3"], ["Page 2 of 3"]])
  await expect(page.getByText("Page numbers added, starting at 1")).toBeVisible()
})

test("watermark, header and Bates text land on every page", async ({ page }) => {
  await open(page, "/tools/add-watermark", await fixture("memo", 2), 2)
  await page.getByLabel("Watermark text").fill("DRAFT")
  await page.getByRole("button", { name: "Tiled" }).click()
  const watermarked = await PDFDocument.load((await runTool(page, "Add watermark")).bytes)
  expect(shownText(watermarked.getPage(0)).filter((text) => text === "DRAFT").length).toBeGreaterThan(4)

  await open(page, "/tools/header-footer", await fixture("memo", 2), 2)
  await page.getByLabel("Top centre").fill("Internal · {date}")
  const header = await PDFDocument.load((await runTool(page, "Add header & footer")).bytes)
  const firstPage = shownText(header.getPage(0))
  expect(firstPage).toContain("memo")
  expect(firstPage).toContain("Page 1 of 2")
  expect(firstPage.some((text) => /^Internal · \d{4}-\d{2}-\d{2}$/.test(text))).toBe(true)

  await open(page, "/tools/bates-numbering", await fixture("exhibit", 2), 2)
  await page.getByLabel("Prefix").fill("ACME-")
  await page.getByLabel("Start at").fill("120")
  await expect(page.getByText("ACME-000120")).toBeVisible()
  const bates = await PDFDocument.load((await runTool(page, "Add Bates numbers")).bytes)
  expect(bates.getPages().map((item) => shownText(item).at(-1))).toEqual(["ACME-000120", "ACME-000121"])
})

test("₹ is drawn with DejaVu Sans from this site; Hindi and scripts it lacks are explained", async ({ page }) => {
  const fonts: string[] = []
  page.on("request", (request) => { if (request.url().includes("/fonts/")) fonts.push(new URL(request.url()).pathname) })
  await open(page, "/tools/add-watermark", await fixture("bill", 1), 1)
  await page.getByLabel("Watermark text").fill("₹ PAID")
  const output = await runTool(page, "Add watermark")
  expect(output.bytes.length).toBeGreaterThan(1000)
  expect(fonts).toEqual(["/fonts/dejavu/2.37.3/DejaVuSans-Bold.ttf"])

  await page.getByLabel("Watermark text").fill("भुगतान")
  await page.getByRole("button", { name: "Add watermark", exact: true }).click()
  await expect(page.getByText(/Hindi and other Indian scripts can’t be drawn correctly yet/)).toBeVisible()
  await page.getByLabel("Watermark text").fill("合同")
  await page.getByRole("button", { name: "Add watermark", exact: true }).click()
  await expect(page.getByText("“合” can’t be drawn yet. Latin, Greek, Cyrillic and ₹ are supported.")).toBeVisible()
})

test("delete, extract and reverse pages", async ({ page }) => {
  const widths = async (bytes: Buffer) => (await PDFDocument.load(bytes)).getPages().map((item) => item.getWidth())
  await open(page, "/tools/delete-pages", await fixture("deck", 4), 4)
  await page.getByLabel("Pages to delete").fill("2-3")
  expect(await widths((await runTool(page, "Delete pages")).bytes)).toEqual([300, 330])

  await open(page, "/tools/extract-pages", await fixture("deck", 4), 4)
  await page.getByLabel("Pages to keep").fill("4, 1")
  expect(await widths((await runTool(page, "Extract pages")).bytes)).toEqual([330, 300])

  await open(page, "/tools/reverse-pages", await fixture("deck", 3), 3)
  expect(await widths((await runTool(page, "Reverse & download")).bytes)).toEqual([320, 310, 300])
})

test("flatten bakes in form fields; remove annotations strips comments", async ({ page }) => {
  const form = await fixture("form", 1, (document) => {
    const field = document.getForm().createTextField("name")
    field.setText("Asha Rao")
    field.addToPage(document.getPage(0), { x: 20, y: 300, width: 200, height: 24 })
  })
  await open(page, "/tools/flatten-pdf", form, 1)
  const flattened = await PDFDocument.load((await runTool(page, "Flatten & download")).bytes)
  expect(flattened.getForm().getFields()).toHaveLength(0)
  await expect(page.getByText("1 field or annotation flattened")).toBeVisible()

  const noted = await fixture("noted", 1, (document) => {
    const note = document.context.register(document.context.obj({ Type: "Annot", Subtype: "Text", Rect: [10, 10, 30, 30], Contents: "fix this" }))
    document.getPage(0).node.set(PDFName.of("Annots"), document.context.obj([note]))
  })
  await open(page, "/tools/remove-annotations", noted, 1)
  const cleaned = await PDFDocument.load((await runTool(page, "Remove annotations")).bytes)
  expect(cleaned.getPage(0).node.lookup(PDFName.of("Annots"))).toBeUndefined()
  await expect(page.getByText("1 annotation removed")).toBeVisible()
})

test("repair rebuilds a file whose index points to the wrong place", async ({ page }) => {
  const healthy = await (await PDFDocument.load((await fixture("scan", 2)).buffer)).save({ useObjectStreams: false })
  const broken = Buffer.from(Buffer.from(healthy).toString("latin1").replace(/startxref\s+\d+/, "startxref\n10"), "latin1")
  await open(page, "/tools/repair-pdf", { name: "scan.pdf", mimeType: "application/pdf", buffer: broken }, 2)
  const output = await runTool(page, "Repair & download")
  expect(output.name).toBe("scan-repaired.pdf")
  expect((await PDFDocument.load(output.bytes)).getPageCount()).toBe(2)
  await expect(page.getByText(/Problems found and fixed · 2 pages recovered/)).toBeVisible()
})

test("PDF to Text saves the text in reading order", async ({ page }) => {
  await page.goto("/tools/pdf-to-text")
  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  const first = pdf.addPage([400, 500])
  first.drawText("Quarterly notes", { x: 40, y: 440, size: 22, font })
  first.drawText("Sales rose in every region this quarter.", { x: 40, y: 400, size: 11, font })
  pdf.addPage([400, 500]).drawText("Appendix: figures by month.", { x: 40, y: 440, size: 11, font })
  await page.getByLabel("Choose a PDF to convert").setInputFiles({ name: "notes.pdf", mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) })
  await expect(page.getByText("2 pages")).toBeVisible()
  const output = await runTool(page, "Save as text")
  expect(output.name).toBe("notes.txt")
  expect(output.bytes.toString("utf8")).toBe("Quarterly notes\n\nSales rose in every region this quarter.\n\n\fAppendix: figures by month.\n")
})
