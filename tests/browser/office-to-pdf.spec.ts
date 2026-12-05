import { readFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { expect, test } from "./support/test"
import { Document, HeadingLevel, Packer, PageBreak, Paragraph, Table, TableCell, TableRow, TextRun } from "docx"
import { PDFDict, PDFDocument, PDFName } from "pdf-lib"
import { pptxFile, xlsxFile } from "./support/office-files"

async function wordFile() {
  const document = new Document({ sections: [{ children: [
    new Paragraph({ text: "Hello from Word", heading: HeadingLevel.HEADING_1 }),
    new Paragraph("Converted by LibreOffice on this device."),
  ] }] })
  return { name: "letter.docx", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", buffer: await Packer.toBuffer(document) }
}

async function pdfText(bytes: Uint8Array) {
  const load = createRequire(join(process.cwd(), "package.json"))
  const pdfjs = await import(pathToFileURL(load.resolve("pdfjs-dist/legacy/build/pdf.mjs")).href)
  const document = await pdfjs.getDocument({ data: bytes.slice(), useWorkerFetch: false, isEvalSupported: false }).promise
  const pageTexts: string[] = []
  for (let number = 1; number <= document.numPages; number += 1) {
    const content = await (await document.getPage(number)).getTextContent()
    pageTexts.push(content.items.map((item: { str?: string }) => item.str ?? "").join(" "))
  }
  return { pages: document.numPages, text: pageTexts[0], pageTexts }
}

/** Every font a PDF uses is embedded, so it looks the same on any device. */
async function fontsEmbedded(bytes: Uint8Array) {
  const document = await PDFDocument.load(bytes)
  const descriptors = document.context.enumerateIndirectObjects().flatMap(([, object]) => object instanceof PDFDict && object.get(PDFName.of("Type")) === PDFName.of("FontDescriptor") ? [object] : [])
  return descriptors.length > 0 && descriptors.every((descriptor) => ["FontFile", "FontFile2", "FontFile3"].some((key) => descriptor.has(PDFName.of(key))))
}

async function reportFile() {
  const cell = (text: string) => new TableCell({ children: [new Paragraph(text)] })
  const document = new Document({ sections: [{ children: [
    new Paragraph({ text: "Annual report", heading: HeadingLevel.HEADING_1 }),
    new Paragraph({ children: [new TextRun({ text: "Set in Liberation Serif.", font: "Liberation Serif", size: 24 })] }),
    new Table({ rows: [new TableRow({ children: [cell("Region"), cell("Units")] }), new TableRow({ children: [cell("North"), cell("120")] })] }),
    new Paragraph({ children: [new PageBreak()] }),
    new Paragraph("This paragraph starts the second page."),
  ] }] })
  return { name: "report.docx", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", buffer: await Packer.toBuffer(document) }
}

test("a Word document becomes a PDF with LibreOffice in the browser", async ({ page }) => {
  // A normal run takes seconds; the budget allows for one engine restart after a hang (75 s + reload + retry).
  test.setTimeout(420_000)
  const errors: string[] = []
  page.on("pageerror", (error) => errors.push(error.message))
  // Arrive the way users do, through an in-app link: the page reloads once to turn on isolation.
  await page.goto("/tools/create-convert-pdf")
  await page.getByRole("link", { name: /Office to PDF/ }).first().click()
  // The check can land mid-reload, which destroys its context; that counts as not isolated yet.
  await expect.poll(() => page.evaluate(() => globalThis.crossOriginIsolated).catch(() => false), { timeout: 30_000 }).toBe(true)

  await page.getByLabel("Choose documents to convert").setInputFiles(await wordFile())
  await page.getByRole("button", { name: "Convert to PDF" }).click()
  await expect(page.locator('[data-office-status="done"]')).toHaveCount(1, { timeout: 360_000 })
  await expect(page.locator('[data-office-status="done"]')).toContainText("1 page")

  const pending = page.waitForEvent("download")
  // The side panel button (the file row has an icon button with the same name).
  await page.getByRole("button", { name: "Download letter.pdf" }).last().click()
  const file = await pending
  const { pages, text } = await pdfText(new Uint8Array(await readFile((await file.path())!)))
  expect(pages).toBe(1)
  expect(text).toContain("Hello from Word")
  expect(text).toContain("Converted by LibreOffice on this device.")
  expect(errors).toEqual([])
})

test("Word, Excel and PowerPoint keep their pages, page breaks, tables and embedded fonts", async ({ page }) => {
  test.setTimeout(480_000)
  await page.goto("/tools/office-to-pdf")
  await expect.poll(() => page.evaluate(() => globalThis.crossOriginIsolated).catch(() => false), { timeout: 30_000 }).toBe(true)
  const sheet = { name: "book.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: await xlsxFile([{ name: "Sales", rows: [["Region", "Units"], ["North", 120], ["South", 95]], breakAfterRow: 2 }, { name: "Notes", rows: [["Second sheet text"]] }]) }
  const deck = { name: "deck.pptx", mimeType: "application/vnd.openxmlformats-officedocument.presentationml.presentation", buffer: await pptxFile([{ title: "Quarterly review", body: "Revenue up twelve percent" }, { title: "Next steps", body: "Hire two engineers" }]) }
  await page.getByLabel("Choose documents to convert").setInputFiles([await reportFile(), sheet, deck])
  await page.getByRole("button", { name: "Convert to PDF" }).click()
  await expect(page.locator('[data-office-status="done"]')).toHaveCount(3, { timeout: 420_000 })

  const converted = async (name: string) => {
    const pending = page.waitForEvent("download")
    await page.getByRole("button", { name: `Download ${name}` }).first().click()
    const bytes = new Uint8Array(await readFile((await (await pending).path())!))
    return { bytes, ...await pdfText(bytes) }
  }
  const report = await converted("report.pdf")
  expect(report.pages).toBe(2)
  expect(report.pageTexts[0]).toContain("Annual report")
  expect(report.pageTexts[0]).toMatch(/Region\s+Units\s+North\s+120/)
  expect(report.pageTexts[1]).toContain("This paragraph starts the second page.")
  expect(await fontsEmbedded(report.bytes)).toBe(true)

  // A manual row break and a second sheet: three pages, in sheet order.
  const book = await converted("book.pdf")
  expect(book.pages).toBe(3)
  expect(book.pageTexts[0]).toMatch(/Region\s+Units\s+North\s+120/)
  expect(book.pageTexts[1]).toMatch(/South\s+95/)
  expect(book.pageTexts[2]).toContain("Second sheet text")

  // One landscape page per slide, at the deck's 16:9 size.
  const slides = await converted("deck.pdf")
  expect(slides.pages).toBe(2)
  expect(slides.pageTexts[0]).toMatch(/Quarterly review\s+Revenue up twelve percent/)
  expect(slides.pageTexts[1]).toMatch(/Next steps\s+Hire two engineers/)
  const size = (await PDFDocument.load(slides.bytes)).getPage(0).getSize()
  expect(Math.round((size.width / size.height) * 100)).toBe(178)
  expect(await fontsEmbedded(slides.bytes)).toBe(true)
})

test("a CSV becomes a table of its cells, headed by the file name", async ({ page }) => {
  test.setTimeout(420_000)
  const consoleErrors: string[] = []
  page.on("console", (message) => { if (message.type() === "error") consoleErrors.push(message.text()) })
  await page.goto("/tools/office-to-pdf")
  await expect.poll(() => page.evaluate(() => globalThis.crossOriginIsolated).catch(() => false), { timeout: 30_000 }).toBe(true)
  // Shorter than 76 lines: the converter's misaligned import options used to skip that many and print a blank page.
  const csv = 'Name,Amount,City\nAsha,"1,250.50",Pune\nRavi,980,Delhi\n'
  await page.getByLabel("Choose documents to convert").setInputFiles({ name: "sales.csv", mimeType: "text/csv", buffer: Buffer.from(csv) })
  await page.getByRole("button", { name: "Convert to PDF" }).click()
  await expect(page.locator('[data-office-status="done"]')).toHaveCount(1, { timeout: 360_000 })

  const pending = page.waitForEvent("download")
  await page.getByRole("button", { name: "Download sales.pdf" }).last().click()
  const { pages, text } = await pdfText(new Uint8Array(await readFile((await (await pending).path())!)))
  expect(pages).toBe(1)
  // One cell per value (a quoted comma stays inside its cell), and the header names the sheet after the file.
  expect(text).toMatch(/Name\s+Amount\s+City\s+Asha\s+1250\.5\s+Pune\s+Ravi\s+980\s+Delhi/)
  expect(text).toMatch(/^sales\b/)
  expect(text).not.toMatch(/\bdoc\b/)
  // LibreOffice's routine warnings stay out of the error console.
  expect(consoleErrors).toEqual([])
})

test("isolation headers are limited to the converter", async ({ request }) => {
  const converter = await request.get("/tools/office-to-pdf")
  expect(converter.headers()["cross-origin-embedder-policy"]).toBe("require-corp")
  expect(converter.headers()["cross-origin-opener-policy"]).toBe("same-origin")
  const invoice = await request.get("/tools/gst-invoice")
  expect(invoice.headers()["cross-origin-embedder-policy"]).toBeUndefined()
  expect(invoice.headers()["cross-origin-opener-policy"]).toBeUndefined()
})
