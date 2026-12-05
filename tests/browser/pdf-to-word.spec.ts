import { readFile } from "node:fs/promises"
import { expect, test } from "./support/test"
import JSZip from "jszip"
import { PDFDocument, StandardFonts } from "pdf-lib"

async function report() {
  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  const first = pdf.addPage([595, 842])
  const title = "Quarterly Report"
  first.drawText(title, { x: (595 - font.widthOfTextAtSize(title, 26)) / 2, y: 780, size: 26, font })
  first.drawText("Revenue grew steadily across every", { x: 60, y: 720, size: 11, font })
  first.drawText("region this quarter.", { x: 60, y: 706, size: 11, font })
  pdf.addPage([595, 842]).drawText("Appendix notes", { x: 60, y: 780, size: 11, font })
  return { name: "report.pdf", mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) }
}

test("a PDF's text becomes an editable Word document", async ({ page }) => {
  const errors: string[] = []
  page.on("pageerror", (error) => errors.push(error.message))
  await page.goto("/tools/pdf-to-word")
  await page.getByLabel("Choose a PDF to convert").setInputFiles(await report())
  await expect(page.getByText("2 pages", { exact: true })).toBeVisible()
  const pending = page.waitForEvent("download")
  await page.getByRole("button", { name: "Convert to Word" }).click()
  const file = await pending
  expect(file.suggestedFilename()).toBe("report.docx")
  const xml = await (await JSZip.loadAsync(await readFile((await file.path())!))).file("word/document.xml")!.async("string")
  expect(xml.indexOf("Quarterly Report")).toBeGreaterThan(xml.indexOf("Heading1"))
  expect(xml).toContain("Heading1")
  expect(xml).toContain("Revenue grew steadily across every region this quarter.")
  expect(xml.indexOf("<w:pageBreakBefore/>")).toBeGreaterThan(xml.indexOf("region this quarter"))
  expect(xml.indexOf("<w:pageBreakBefore/>")).toBeLessThan(xml.indexOf("Appendix notes"))
  await expect(page.getByText("3 paragraphs written to report.docx")).toBeVisible()
  expect(errors).toEqual([])
})

test("a scanned PDF without text is explained instead of producing an empty file", async ({ page }) => {
  const pdf = await PDFDocument.create()
  pdf.addPage([595, 842])
  await page.goto("/tools/pdf-to-word")
  await page.getByLabel("Choose a PDF to convert").setInputFiles({ name: "scan.pdf", mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) })
  await page.getByRole("button", { name: "Convert to Word" }).click()
  await expect(page.getByRole("main").getByRole("alert")).toContainText("no selectable text (it looks scanned)")
})

test("PDF to Text saves a real PDF with only a word on it instead of calling it scanned", async ({ page }) => {
  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  pdf.addPage([595, 842])
  pdf.addPage([595, 842]).drawText("Approved", { x: 60, y: 780, size: 11, font })
  await page.goto("/tools/pdf-to-text")
  await page.getByLabel("Choose a PDF to convert").setInputFiles({ name: "stamp.pdf", mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) })
  await expect(page.getByText("2 pages", { exact: true })).toBeVisible()
  const pending = page.waitForEvent("download")
  await page.getByRole("button", { name: "Save as text" }).click()
  const file = await pending
  expect(file.suggestedFilename()).toBe("stamp.txt")
  expect(await readFile((await file.path())!, "utf8")).toContain("Approved")
})
