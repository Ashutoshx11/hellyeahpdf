import { readFile } from "node:fs/promises"
import { dirname } from "node:path"
import { deflateSync } from "node:zlib"
import JSZip from "jszip"
import { PDFDocument, PDFName, PDFRawStream, StandardFonts, concatTransformationMatrix, degrees, drawObject, popGraphicsState, pushGraphicsState, type PDFPage, type PDFRef } from "pdf-lib"
import { OPS, getDocument } from "pdfjs-dist/legacy/build/pdf.mjs"
import { expect, test, type Page } from "./support/test"

import { pageOperators } from "../document-runtime/fixtures.ts"
import { RICH_TITLE, bookmarks, fieldNames, links, richPdf } from "../document-runtime/rich-fixtures.ts"

// Page tools run like a user runs them, with the output opened and checked: bookmarks, links, fields, page
// order, rotation, what was removed, compression that still renders, and repair of a cut-off file.

const fonts = `${dirname(require.resolve("pdfjs-dist/package.json"))}/standard_fonts/`
const labels = ["Alpha", "Bravo", "Charlie", "Delta", "Echo"]

async function upload(name: string, file: File | Uint8Array) {
  return { name, mimeType: "application/pdf", buffer: file instanceof File ? Buffer.from(await file.arrayBuffer()) : Buffer.from(file) }
}

async function download(page: Page, action: string) {
  const pending = page.waitForEvent("download")
  await page.getByRole("button", { name: action, exact: true }).click()
  const file = await pending
  return { name: file.suggestedFilename(), bytes: await readFile((await file.path())!) }
}

async function open(page: Page, path: string, files: Awaited<ReturnType<typeof upload>>[], summary: RegExp) {
  await page.goto(path)
  await page.locator('main input[type="file"]').setInputFiles(files)
  await expect(page.getByText(summary).first()).toBeVisible()
}

/** Which label each page draws. */
function drawn(document: PDFDocument, candidates = labels) {
  return document.getPages().map((page) => candidates.find((label) => pageOperators(page).includes(Buffer.from(label).toString("hex").toUpperCase())) ?? "?")
}

const outline = (document: PDFDocument) => bookmarks(document).map((item) => `${item.title}→${item.page + 1}`)

/** Every page parses and draws in pdf.js, and its text comes out. */
async function rendered(bytes: Uint8Array) {
  const loading = getDocument({ data: new Uint8Array(bytes), standardFontDataUrl: fonts })
  const document = await loading.promise
  const pages: Array<{ text: string; images: number }> = []
  for (let number = 1; number <= document.numPages; number += 1) {
    const page = await document.getPage(number)
    const operators = await page.getOperatorList()
    const content = await page.getTextContent()
    pages.push({
      text: content.items.map((item) => ("str" in item ? item.str : "")).join(" "),
      images: operators.fnArray.filter((fn) => fn === OPS.paintImageXObject).length,
    })
  }
  await loading.destroy()
  return pages
}

/** Draws an image XObject over the rectangle. */
function drawImageObject(page: PDFPage, name: string, image: PDFRef, x: number, y: number, width: number, height: number) {
  page.node.setXObject(PDFName.of(name), image)
  page.pushOperators(pushGraphicsState(), concatTransformationMatrix(width, 0, 0, height, x, y), drawObject(name), popGraphicsState())
}

const errors = new WeakMap<Page, string[]>()
test.beforeEach(({ page }) => {
  const list: string[] = []
  errors.set(page, list)
  page.on("pageerror", (error) => list.push(error.message))
})
test.afterEach(async ({ page }) => expect(errors.get(page)).toEqual([]))

test("merge keeps each file's bookmarks, links and form fields", async ({ page }) => {
  await page.goto("/tools/merge-pdfs")
  await page.getByLabel("Choose PDFs to merge").setInputFiles([await upload("first.pdf", await richPdf("first.pdf", labels)), await upload("second.pdf", await richPdf("second.pdf", ["Xray", "Yankee"]))])
  await expect(page.getByRole("button", { name: "Merge & download" })).toBeEnabled()
  const merged = await PDFDocument.load((await download(page, "Merge & download")).bytes)
  expect(drawn(merged, [...labels, "Xray", "Yankee"])).toEqual([...labels, "Xray", "Yankee"])
  expect(outline(merged)).toEqual(["Go Alpha→1", "Go Bravo→2", "Go Charlie→3", "Go Delta→4", "Go Echo→5", "Go Xray→6", "Go Yankee→7"])
  expect(links(merged)[0]).toEqual([4, "https://example.com/"])
  expect(links(merged)[5]).toEqual([6, "https://example.com/"])
  expect(fieldNames(merged)).toEqual(["name", "name_2"])
  expect(merged.getTitle()).toBe(RICH_TITLE)
})

test("split by ranges, organize and delete keep bookmarks and links, and leave other pages out of the file", async ({ page }) => {
  await open(page, "/tools/split-pdf", [await upload("report.pdf", await richPdf("report.pdf", labels))], /1 file · 5 pages/)
  await page.getByRole("button", { name: "Ranges", exact: true }).click()
  await page.getByLabel("Page ranges").fill("1-2, 4-")
  const zip = await JSZip.loadAsync((await download(page, "Split & download")).bytes)
  expect(Object.keys(zip.files)).toEqual(["report-pages-1-2.pdf", "report-pages-4-5.pdf"])
  const head = await PDFDocument.load(await zip.files["report-pages-1-2.pdf"].async("uint8array"))
  expect(drawn(head)).toEqual(["Alpha", "Bravo"])
  expect(outline(head)).toEqual(["Go Alpha→1", "Go Bravo→2"])
  expect(links(head)[0]).toEqual(["https://example.com/"])
  expect(fieldNames(head)).toEqual(["name"])
  const tail = await PDFDocument.load(await zip.files["report-pages-4-5.pdf"].async("uint8array"))
  expect(drawn(tail)).toEqual(["Delta", "Echo"])
  expect(outline(tail)).toEqual(["Go back→2", "Go Delta→1", "Go Echo→2"])

  await open(page, "/tools/organize-pages", [await upload("report.pdf", await richPdf("report.pdf", labels))], /1 file · 5 pages/)
  await page.getByLabel("New page order").fill("5, 1, 3")
  const organized = await PDFDocument.load((await download(page, "Organize & download")).bytes)
  expect(drawn(organized)).toEqual(["Echo", "Alpha", "Charlie"])
  expect(outline(organized)).toEqual(["Go Alpha→2", "Go Charlie→3", "Go Echo→1"])
  expect(links(organized)[1]).toEqual([0, "https://example.com/"])

  await open(page, "/tools/delete-pages", [await upload("report.pdf", await richPdf("report.pdf", labels))], /1 file · 5 pages/)
  await page.getByLabel("Pages to delete").fill("2-")
  const trimmed = await PDFDocument.load((await download(page, "Delete pages")).bytes)
  expect(drawn(trimmed)).toEqual(["Alpha"])
  expect(outline(trimmed)).toEqual(["Go Alpha→1"])
  expect(links(trimmed)[0]).toEqual(["https://example.com/"])
  const pageObjects = trimmed.context.enumerateIndirectObjects().filter(([, object]) => "lookup" in object && (object as { lookup: (key: PDFName) => unknown }).lookup(PDFName.of("Type")) === PDFName.of("Page"))
  expect(pageObjects).toHaveLength(1)
})

test("rotate adds to the turn a page already has", async ({ page }) => {
  await page.goto("/tools/rotate-pdf")
  await page.getByLabel("Choose a PDF to rotate").setInputFiles(await upload("turned.pdf", await richPdf("turned.pdf", labels.slice(0, 3), [90, 0, 270])))
  await page.getByRole("button", { name: "90°", exact: true }).click()
  await expect(page.getByRole("button", { name: "Rotate & download" })).toBeEnabled()
  const rotated = await PDFDocument.load((await download(page, "Rotate & download")).bytes)
  expect(rotated.getPages().map((item) => item.getRotation().angle)).toEqual([180, 90, 0])
  expect(outline(rotated)).toEqual(["Go Alpha→1", "Go Bravo→2", "Go Charlie→3"])
})

test("a booklet of five pages and 2-up sheets put pages in printing order", async ({ page }) => {
  const five = await upload("zine.pdf", await richPdf("zine.pdf", labels))
  await open(page, "/tools/booklet", [five], /1 file · 5 pages/)
  await expect(page.getByText(/2 sheets of paper, printed on both sides\. 3 blank pages are added/)).toBeVisible()
  const sides = await rendered((await download(page, "Make booklet")).bytes)
  expect(sides.map((side) => side.text.split(" ").filter((word) => labels.includes(word)))).toEqual([["Alpha"], ["Bravo"], ["Charlie"], ["Delta", "Echo"]])

  await open(page, "/tools/pages-per-sheet", [five], /1 file · 5 pages/)
  const sheets = await rendered((await download(page, "Create sheets")).bytes)
  expect(sheets.map((sheet) => sheet.text.split(" ").filter((word) => labels.includes(word)))).toEqual([["Alpha", "Bravo"], ["Charlie", "Delta"], ["Echo"]])
})

/** A page of grey, yellowed scanner paper with noise and a shadow down one edge, optionally with lines of handwriting. */
function scanImage(withText: boolean) {
  const width = 600, height = 800
  const rgb = new Uint8Array(width * height * 3)
  let seed = 3
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff
      const grain = ((seed >> 16) % 21) - 10
      const ink = withText && y > 100 && y < 700 && y % 50 < 8 && x > 60 && x < 540 && (x >> 3) % 3 !== 0
      const value = x < 12 ? 70 : ink ? 90 : 208 + grain
      rgb.set([value, value - 2, value - 14], (y * width + x) * 3)
    }
  }
  return deflateSync(rgb)
}

test("remove blank pages finds near-blank scans on grey paper and keeps written ones", async ({ page }) => {
  const document = await PDFDocument.create()
  const font = await document.embedFont(StandardFonts.Helvetica)
  const images = [scanImage(true), scanImage(false)].map((data) => document.context.register(PDFRawStream.of(document.context.obj({ Type: "XObject", Subtype: "Image", Width: 600, Height: 800, BitsPerComponent: 8, ColorSpace: "DeviceRGB", Filter: "FlateDecode" }), data)))
  // Written, near-blank, written, near-blank, then a typed page.
  for (const which of [0, 1, 0, 1]) drawImageObject(document.addPage([595, 794]), "Scan", images[which], 0, 0, 595, 794)
  const typed = document.addPage([595, 794])
  for (let line = 0; line < 3; line += 1) typed.drawText(`Typed last page, line ${line + 1}, with a few more words`, { x: 40, y: 700 - line * 20, size: 14, font })
  await page.goto("/tools/remove-blank-pages")
  await page.getByLabel("Choose a PDF").setInputFiles(await upload("scan.pdf", await document.save()))
  // Normal sensitivity: grey paper, grain and the edge shadow are not ink; a single typed line is.
  await expect(page.getByText("2 blank pages to remove: 2, 4")).toBeVisible()
  const output = await PDFDocument.load((await download(page, "Remove 2 pages")).bytes)
  expect(output.getPageCount()).toBe(3)
  const kept = (await rendered(await output.save())).map((item) => item.images ? "scan" : item.text.trim())
  expect(kept.map((item) => item.slice(0, 15))).toEqual(["scan", "scan", "Typed last page"])
})

test("compress shrinks a photo, keeps a transparent logo's mask exact, and the result still renders", async ({ page }) => {
  await page.goto("/tools/compress-pdf")
  const jpeg = Buffer.from(await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(2400, 1600)
    const context = canvas.getContext("2d")!
    const gradient = context.createLinearGradient(0, 0, 2400, 1600)
    gradient.addColorStop(0, "#2d6a4f"); gradient.addColorStop(1, "#f4a261")
    context.fillStyle = gradient
    context.fillRect(0, 0, 2400, 1600)
    const pixels = context.getImageData(0, 0, 2400, 1600)
    for (let index = 0; index < pixels.data.length; index += 4) pixels.data[index] += (Math.random() - 0.5) * 50
    context.putImageData(pixels, 0, 0)
    const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: "image/jpeg", quality: 0.97 })).arrayBuffer())
    let binary = ""
    for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000))
    return btoa(binary)
  }), "base64")
  const document = await PDFDocument.create()
  const font = await document.embedFont(StandardFonts.Helvetica)
  const sheet = document.addPage([595, 842])
  sheet.drawImage(await document.embedJpg(jpeg), { x: 20, y: 400, width: 555, height: 370 })
  // An 8-bit soft mask: a picture with a see-through circle, as a PNG logo has.
  const size = 400
  const alpha = new Uint8Array(size * size).map((_, index) => Math.hypot((index % size) - 200, Math.floor(index / size) - 200) < 150 ? 255 : 0)
  const mask = document.context.register(PDFRawStream.of(document.context.obj({ Type: "XObject", Subtype: "Image", Width: size, Height: size, BitsPerComponent: 8, ColorSpace: "DeviceGray", Filter: "FlateDecode" }), deflateSync(alpha)))
  const colours = new Uint8Array(size * size * 3).map((_, index) => (index * 37) % 251)
  const logo = document.context.register(PDFRawStream.of(document.context.obj({ Type: "XObject", Subtype: "Image", Width: size, Height: size, BitsPerComponent: 8, ColorSpace: "DeviceRGB", Filter: "FlateDecode", SMask: mask }), deflateSync(colours)))
  drawImageObject(sheet, "Logo", logo, 40, 200, 150, 150)
  sheet.drawText("Invoice 0042 stays readable", { x: 40, y: 120, size: 14, font })
  document.addPage([595, 842]).setRotation(degrees(90))
  const original = Buffer.from(await document.save())
  const maskBytes = Buffer.from((document.context.lookup(mask) as PDFRawStream).contents)

  await page.locator('main input[type="file"]').setInputFiles({ name: "invoice.pdf", mimeType: "application/pdf", buffer: original })
  await expect(page.getByText(/1 file · 2 pages/)).toBeVisible()
  await page.getByRole("button", { name: "Balanced", exact: true }).click()
  const output = await download(page, "Compress & download")
  expect(output.bytes.length).toBeLessThan(original.length * 0.6)
  const compressed = await PDFDocument.load(output.bytes)
  const streams = compressed.context.enumerateIndirectObjects().flatMap(([, object]) => object instanceof PDFRawStream && object.dict.lookup(PDFName.of("Subtype")) === PDFName.of("Image") ? [object] : [])
  const masks = streams.filter((stream) => stream.dict.lookup(PDFName.of("ColorSpace")) === PDFName.of("DeviceGray"))
  expect(masks).toHaveLength(1)
  expect(Buffer.from(masks[0].contents).equals(maskBytes)).toBe(true)
  const pages = await rendered(output.bytes)
  expect(pages).toHaveLength(2)
  expect(pages[0].text).toContain("Invoice 0042 stays readable")
  expect(pages[0].images).toBe(2)
  expect(compressed.getPage(1).getRotation().angle).toBe(90)
})

test("repair takes a cut-off download and recovers the pages that arrived", async ({ page }) => {
  const whole = new Uint8Array(await (await richPdf("statement.pdf", labels)).arrayBuffer())
  const classic = await (await PDFDocument.load(whole)).save({ useObjectStreams: false })
  const cut = classic.subarray(0, Math.floor(classic.length * 0.92))
  await open(page, "/tools/repair-pdf", [await upload("statement.pdf", cut)], /1 file · damaged/)
  await expect(page.getByText("“statement.pdf” can’t be opened as it is. Repair will look for the pages that are still in it.")).toBeVisible()
  const output = await download(page, "Repair & download")
  expect(output.name).toBe("statement-repaired.pdf")
  const repaired = await PDFDocument.load(output.bytes)
  expect(drawn(repaired)).toEqual(labels)
  await expect(page.getByText("Problems found and fixed · 5 pages recovered")).toBeVisible()
})
