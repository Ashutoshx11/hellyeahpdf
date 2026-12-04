import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { dirname, join } from "node:path"
import { test } from "node:test"
import { PDFArray, PDFBool, PDFDict, PDFDocument, PDFHexString, PDFName, PDFRawStream, decodePDFRawStream, degrees, type PDFPage } from "pdf-lib"

import { DocumentJobError, type PdfJobRequest, type PdfOperationOptions, type TextStamp } from "../../lib/document-runtime/contracts.ts"
import { DEJAVU_VERSION, fillStampText, flattenPdf, stampText } from "../../lib/document-runtime/engines/pdf-lib-annotate.ts"
import { nodeFonts } from "./node-fonts.ts"
import { repairPdf } from "../../lib/document-runtime/engines/qpdf-security.ts"
import { executePdfJob } from "../../lib/document-runtime/operations/execute-pdf-job.ts"
import { nodeQpdf } from "./qpdf-node.ts"
import fontkit from "@pdf-lib/fontkit"

const require = createRequire(import.meta.url)
const dejavuDirectory = dirname(require.resolve("dejavu-fonts-ttf/package.json"))

/** Glyphs in the embedded font file that actually have an outline (a broken subset loses them). */
function drawableGlyphs(document: PDFDocument) {
  const fonts = document.getPage(0).node.Resources()!.lookup(PDFName.of("Font"), PDFDict)
  for (const ref of fonts.values()) {
    const font = document.context.lookup(ref, PDFDict)
    const descendants = font.lookup(PDFName.of("DescendantFonts"))
    if (!(descendants instanceof PDFArray)) continue
    const descriptor = descendants.lookup(0, PDFDict).lookup(PDFName.of("FontDescriptor"), PDFDict)
    const file = descriptor.lookup(PDFName.of("FontFile2"))
    if (!(file instanceof PDFRawStream)) continue
    const embedded = fontkit.create(Buffer.from(decodePDFRawStream(file).decode()))
    // fontkit's typings leave out Path.commands, which every glyph path has.
    return Array.from({ length: embedded.numGlyphs }, (_, id) => embedded.getGlyph(id)).filter((glyph) => (glyph.path as unknown as { commands: unknown[] }).commands.length > 0).length
  }
  return 0
}

async function pdf(pages: number, build?: (document: PDFDocument) => void | Promise<void>) {
  const document = await PDFDocument.create()
  for (let index = 0; index < pages; index += 1) document.addPage([400 + index, 600])
  await build?.(document)
  return new File([new Uint8Array(await document.save())], "doc.pdf", { type: "application/pdf" })
}

async function run(file: File, options: PdfOperationOptions) {
  const request = { version: 1, jobId: "j", sessionId: "s", revision: 0, sources: [{ id: "A", file }], ...options } as PdfJobRequest
  const result = await executePdfJob(request, () => {})
  assert.ok("artifact" in result)
  return { artifact: result.artifact, document: await PDFDocument.load(new Uint8Array(await result.artifact.blob.arrayBuffer())) }
}

/** Every string shown with Tj on the page, and the text matrix it was drawn with. */
function shownText(page: PDFPage) {
  const contents = page.node.Contents()
  const streams = contents instanceof PDFArray ? contents.asArray().map((ref) => page.doc.context.lookup(ref)) : [contents]
  const operators = streams.map((stream) => stream instanceof PDFRawStream ? new TextDecoder("latin1").decode(decodePDFRawStream(stream).decode()) : "").join("\n")
  return [...operators.matchAll(/([-\d. ]+) Tm\s*<([0-9A-F]*)> Tj/g)].map((match) => ({
    matrix: match[1].trim().split(/\s+/).map(Number),
    text: Buffer.from(match[2], "hex").toString("latin1"),
  }))
}

const stamp = (patch: Partial<TextStamp>): TextStamp => ({ text: "x", position: "bottom-center", fontSize: 12, color: "#000000", opacity: 1, rotation: 0, font: "sans", bold: false, ...patch })

test("stamp tokens fill in numbers, padding, totals and the file name", () => {
  const values = { n: 7, page: 3, total: 9, date: "2026-10-31", file: "brief" }
  assert.equal(fillStampText("{n:6} · {page} of {total} · {file} · {date} · {n}", values), "000007 · 3 of 9 · brief · 2026-10-31 · 7")
})

test("page numbers go on the chosen pages, counted from the start number", async () => {
  const { document } = await run(await pdf(4), { operation: "pdf.stamp-text", stamps: [stamp({ text: "Page {n} of {total}" })], pages: "2-4", startNumber: 1 })
  const pages = document.getPages()
  assert.deepEqual(shownText(pages[0]), [])
  assert.deepEqual(pages.slice(1).map((page) => shownText(page)[0].text), ["Page 1 of 4", "Page 2 of 4", "Page 3 of 4"])
  // Bottom centre: level text, centred, near the bottom edge.
  const [a, , , , x, y] = shownText(pages[1])[0].matrix
  assert.equal(a, 1)
  assert.ok(Math.abs(x + (pages[1].getWidth() / 2 - x) * 2 - pages[1].getWidth()) < pages[1].getWidth() / 2)
  assert.ok(y > 20 && y < 40)
})

test("Bates numbers are zero-padded and a header lands on the visible top of a rotated page", async () => {
  const file = await pdf(2, (document) => { document.getPage(1).setRotation(degrees(90)) })
  const { document } = await run(file, { operation: "pdf.stamp-text", stamps: [stamp({ text: "ACME-{n:6}", position: "top-right" })], pages: "all", startNumber: 41 })
  const [first, second] = document.getPages().map((page) => shownText(page)[0])
  assert.deepEqual([first.text, second.text], ["ACME-000041", "ACME-000042"])
  // /Rotate 90 turns the page clockwise for display, so its visible top edge is the page's left side (small x)
  // and level-looking text has to run up the page.
  const [a, b, , , x, y] = second.matrix
  assert.ok(Math.abs(a) < 1e-6 && Math.abs(b - 1) < 1e-6, `expected text turned 90°, got ${second.matrix}`)
  assert.ok(x < 60, `expected the stamp near the visible top, got x=${x}`)
  assert.ok(y > 300, `expected the stamp towards the visible right, got y=${y}`)
})

test("a centred watermark is rotated about the page centre", async () => {
  const { document } = await run(await pdf(1), { operation: "pdf.stamp-text", stamps: [stamp({ text: "DRAFT", position: "center", fontSize: 60, rotation: 45, opacity: 0.2 })], pages: "all", startNumber: 1 })
  const [{ matrix }] = shownText(document.getPage(0))
  assert.ok(Math.abs(matrix[0] - Math.SQRT1_2) < 1e-3 && Math.abs(matrix[1] - Math.SQRT1_2) < 1e-3)
  // The text starts down-left of the centre so that its middle sits on it.
  assert.ok(matrix[4] < 200 && matrix[5] < 300 && Math.hypot(200 - matrix[4], 300 - matrix[5]) < 120)

})

test("₹ and Cyrillic are drawn with an embedded subset of DejaVu Sans; scripts without a font get a clear error", async () => {
  const report = () => {}
  const source = { id: "A", file: await pdf(1) }
  const plain = await stampText(source, [stamp({ text: "Page 1" })], "all", 1, report, nodeFonts)
  const rupee = await stampText(source, [stamp({ text: "₹ 1,250 · Жизнь", bold: true })], "all", 1, report, nodeFonts)
  const fonts = async (blob: Blob) => {
    const document = await PDFDocument.load(new Uint8Array(await blob.arrayBuffer()))
    const resources = document.getPage(0).node.Resources()!.lookup(PDFName.of("Font"), PDFDict)
    return { document, names: resources.values().map((ref) => String(document.context.lookup(ref, PDFDict).lookup(PDFName.of("BaseFont")))) }
  }
  assert.deepEqual((await fonts(plain.blob)).names, ["/Helvetica"])
  const embedded = await fonts(rupee.blob)
  assert.equal(embedded.names.length, 1)
  assert.match(embedded.names[0], /DejaVuSans-Bold/)
  // Every distinct visible character must have an outline in the subset: "₹1,250·Жизнь" has 11.
  assert.ok(drawableGlyphs(embedded.document) >= 11, `only ${drawableGlyphs(embedded.document)} glyphs have outlines`)
  // Only the glyphs used are embedded, so the file stays small.
  assert.ok(rupee.blob.size < 40_000, `subset too large: ${rupee.blob.size}`)

  await assert.rejects(stampText(source, [stamp({ text: "বাংলা" })], "all", 1, report, nodeFonts),
    (error: unknown) => error instanceof DocumentJobError && /Bengali, Tamil, Telugu and other Indian scripts besides Hindi/.test(error.message))
  await assert.rejects(stampText(source, [stamp({ text: "合同" })], "all", 1, report, nodeFonts),
    (error: unknown) => error instanceof DocumentJobError && /“合” can’t be drawn yet/.test(error.message))
})

test("the pinned DejaVu version matches the installed package", async () => {
  const installed = JSON.parse(await readFile(join(dejavuDirectory, "package.json"), "utf8")).version
  assert.equal(DEJAVU_VERSION, installed)
})

test("delete, extract and reverse pages keep exactly the pages asked for", async () => {
  const widths = (document: PDFDocument) => document.getPages().map((page) => page.getWidth())
  assert.deepEqual(widths((await run(await pdf(5), { operation: "pdf.delete-pages", pages: "2, 4-5" })).document), [400, 402])
  assert.deepEqual(widths((await run(await pdf(5), { operation: "pdf.extract-pages", pages: "4, 1-2" })).document), [403, 400, 401])
  assert.deepEqual(widths((await run(await pdf(3), { operation: "pdf.reverse" })).document), [402, 401, 400])
  await assert.rejects(run(await pdf(2), { operation: "pdf.delete-pages", pages: "1-2" }), /delete every page/)
})

test("flatten turns form fields into page content", async () => {
  const file = await pdf(1, (document) => {
    const field = document.getForm().createTextField("name")
    field.setText("Asha")
    field.addToPage(document.getPage(0), { x: 50, y: 500, width: 200, height: 24 })
  })
  const { artifact, document } = await run(file, { operation: "pdf.flatten" })
  assert.equal("changed" in artifact && artifact.changed, 1)
  assert.equal(document.getForm().getFields().length, 0)
  assert.equal(document.getPage(0).node.lookup(PDFName.of("Annots")), undefined)
  await assert.rejects(run(await pdf(1), { operation: "pdf.flatten" }), /no form fields or annotations/)
})

test("flatten drops password fields and hidden fields instead of printing them on the page", async () => {
  const file = await pdf(1, (document) => {
    const form = document.getForm()
    const shown = form.createTextField("name")
    shown.setText("Visible value")
    shown.addToPage(document.getPage(0), { x: 50, y: 500, width: 200, height: 24 })
    const secret = form.createTextField("pin")
    secret.enablePassword()
    secret.setText("hunter2")
    secret.addToPage(document.getPage(0), { x: 50, y: 450, width: 200, height: 24 })
    const hidden = form.createTextField("internal")
    hidden.setText("HIDDEN VALUE")
    hidden.addToPage(document.getPage(0), { x: 50, y: 400, width: 200, height: 24, hidden: true })
  })
  const { artifact, document } = await run(file, { operation: "pdf.flatten" })
  assert.equal(document.getForm().getFields().length, 0)
  const everything = document.context.enumerateIndirectObjects().map(([, object]) => object instanceof PDFRawStream ? Buffer.from(decodePDFRawStream(object).decode()).toString("latin1") : object.toString()).join("\n")
  const hex = (text: string) => Buffer.from(text, "latin1").toString("hex").toUpperCase()
  assert.ok(everything.includes(hex("Visible value")), "the visible field is drawn on the page")
  for (const gone of ["hunter2", "HIDDEN VALUE"]) {
    assert.ok(!everything.includes(gone) && !everything.includes(hex(gone)), `${gone} is nowhere in the file`)
  }
  assert.ok(artifact.blob.size > 0)
})

test("remove annotations keeps links and form fields when asked", async () => {
  const file = await pdf(1, (document) => {
    const page = document.getPage(0)
    const note = document.context.register(document.context.obj({ Type: "Annot", Subtype: "Text", Rect: [10, 10, 30, 30], Contents: "hi" }))
    const link = document.context.register(document.context.obj({ Type: "Annot", Subtype: "Link", Rect: [40, 40, 90, 60] }))
    page.node.set(PDFName.of("Annots"), document.context.obj([note, link]))
  })
  const kept = (await run(file, { operation: "pdf.remove-annotations", keepLinks: true })).document.getPage(0).node.lookup(PDFName.of("Annots"), PDFArray)
  assert.equal(kept.size(), 1)
  assert.equal(kept.lookup(0, PDFDict).lookup(PDFName.of("Subtype")), PDFName.of("Link"))
  const none = (await run(file, { operation: "pdf.remove-annotations", keepLinks: false })).document.getPage(0).node.lookup(PDFName.of("Annots"))
  assert.equal(none, undefined)
})

test("repair rebuilds a PDF whose cross-reference table is broken", async () => {
  // A classic cross-reference table, as most damaged files in the wild have.
  const source = await PDFDocument.load(new Uint8Array(await (await pdf(3)).arrayBuffer()))
  const healthy = new Uint8Array(await source.save({ useObjectStreams: false }))
  // Point startxref at the wrong place: the index can no longer be trusted, so the file has to be rebuilt.
  const text = new TextDecoder("latin1").decode(healthy)
  const broken = new Uint8Array(Buffer.from(text.replace(/startxref\s+\d+/, "startxref\n10"), "latin1"))
  const result = await repairPdf({ id: "A", file: new File([broken], "broken.pdf", { type: "application/pdf" }) }, nodeQpdf)
  assert.equal(result.pageCount, 3)
  assert.equal(result.problemsFound, true)
  assert.equal(result.fileName, "broken-repaired.pdf")

  const clean = await repairPdf({ id: "A", file: new File([healthy], "fine.pdf", { type: "application/pdf" }) }, nodeQpdf)
  assert.equal(clean.problemsFound, false)
  await assert.rejects(repairPdf({ id: "A", file: new File([new Uint8Array(Buffer.from("not a pdf at all"))], "junk.pdf") }, nodeQpdf), /too damaged/)
})

/** Each stamp's start point and angle on the page as a viewer shows it (top-left origin), read by pdf.js. */
async function shownStamps(blob: Blob) {
  const { getDocument, Util } = await import("pdfjs-dist/legacy/build/pdf.mjs")
  const loading = getDocument({ data: new Uint8Array(await blob.arrayBuffer()), standardFontDataUrl: `${dirname(require.resolve("pdfjs-dist/package.json"))}/standard_fonts/` })
  const document = await loading.promise
  const pages = []
  for (let number = 1; number <= document.numPages; number += 1) {
    const page = await document.getPage(number)
    const viewport = page.getViewport({ scale: 1 })
    const items = (await page.getTextContent()).items.flatMap((item) => "str" in item && item.str.trim() ? [item] : [])
    pages.push({
      width: viewport.width, height: viewport.height,
      stamps: items.map((item) => {
        const [a, b, , , x, y] = Util.transform(viewport.transform, item.transform)
        return { text: item.str, x, y, angle: Math.round((Math.atan2(-b, a) * 180) / Math.PI) || 0, size: Math.hypot(a, b), width: item.width }
      }),
    })
  }
  await loading.destroy()
  return pages
}

test("edge stamps land along the visible edges on reversed, offset, cropped and turned pages", async () => {
  const file = await pdf(5, (document) => {
    const [reversed, offset, cropped, turned, both] = document.getPages()
    reversed.node.set(PDFName.of("MediaBox"), document.context.obj([0, 600, 400, 0]))
    offset.node.set(PDFName.of("MediaBox"), document.context.obj([-100, -100, 301, 500]))
    cropped.node.set(PDFName.of("CropBox"), document.context.obj([50, 60, 350, 500]))
    turned.setRotation(degrees(270))
    both.node.set(PDFName.of("CropBox"), document.context.obj([50, 60, 350, 500]))
    both.setRotation(degrees(90))
  })
  const { artifact } = await run(file, { operation: "pdf.stamp-text", stamps: [stamp({ text: "HEAD", position: "top-left" }), stamp({ text: "FOOT", position: "bottom-right" })], pages: "all", startNumber: 1 })
  for (const [index, page] of (await shownStamps(artifact.blob)).entries()) {
    const head = page.stamps.find((item) => item.text === "HEAD")!
    const foot = page.stamps.find((item) => item.text === "FOOT")!
    assert.ok(head && foot, `page ${index + 1} has both stamps`)
    assert.equal(head.angle, 0, `page ${index + 1} header reads level`)
    assert.ok(Math.abs(head.x - 28) < 1 && head.y > 28 && head.y < 45, `page ${index + 1} header at top-left, got ${head.x},${head.y}`)
    assert.ok(Math.abs(foot.x + foot.width - (page.width - 28)) < 1 && Math.abs(foot.y - (page.height - 28)) < 1, `page ${index + 1} footer at bottom-right, got ${foot.x},${foot.y}`)
  }
})

test("on small pages the margin shrinks and text too long for the page is drawn smaller to fit", async () => {
  const file = await pdf(0, (document) => { document.addPage([200, 120]); document.addPage([595, 842]) })
  const long = "Confidential — internal review copy"
  const { artifact } = await run(file, { operation: "pdf.stamp-text", stamps: [stamp({ text: long, position: "bottom-center", fontSize: 14 }), stamp({ text: "DRAFT COPY", position: "center", fontSize: 80, rotation: 45, bold: true })], pages: "all", startNumber: 1 })
  const [small, a4] = await shownStamps(artifact.blob)
  const footer = small.stamps.find((item) => item.text === long)!
  // 10% of the short side (12 pt) instead of 28 pt, and the whole line between the margins.
  assert.ok(footer.size < 14, `footer shrunk, got ${footer.size}`)
  assert.ok(footer.x >= 12 - 1 && footer.x + footer.width <= 200 - 12 + 1, `footer inside the page: ${footer.x}..${footer.x + footer.width}`)
  assert.ok(Math.abs(footer.y - (120 - 12)) < 1)
  const watermark = small.stamps.find((item) => item.text === "DRAFT COPY")!
  assert.ok(watermark.size < 80 && watermark.angle === 45)
  // A4 pages are unchanged: 28 pt margin and the size asked for.
  const a4Footer = a4.stamps.find((item) => item.text === long)!
  assert.ok(Math.abs(a4Footer.size - 14) < 0.01 && Math.abs(a4Footer.y - (842 - 28)) < 1)
  assert.ok(Math.abs(a4.stamps.find((item) => item.text === "DRAFT COPY")!.size - 80) < 0.01)
})


/** What pdf.js reads on page 1 once flattened: each text item and where it starts on the page as shown. */
async function flattenedText(file: File) {
  const result = await flattenPdf({ id: "A", file }, () => {}, nodeFonts)
  const [page] = await shownStamps(result.blob)
  const document = await PDFDocument.load(new Uint8Array(await result.blob.arrayBuffer()))
  return { items: page.stamps, height: page.height, document, changed: result.changed }
}

/** Saves without pdf-lib redrawing any field, the way a viewer that relies on NeedAppearances leaves a file. */
async function asFilled(build: (document: PDFDocument) => void | Promise<void>) {
  const document = await PDFDocument.create()
  document.addPage([400, 600])
  await build(document)
  return new File([new Uint8Array(await document.save({ updateFieldAppearances: false }))], "form.pdf", { type: "application/pdf" })
}

test("flatten draws the value a form holds, not a stale picture, when the form asks viewers to redraw fields", async () => {
  const file = await asFilled((document) => {
    const field = document.getForm().createTextField("name")
    field.setText("Old value")
    field.addToPage(document.getPage(0), { x: 40, y: 500, width: 220, height: 24 })
    document.getForm().updateFieldAppearances()
    // Another app changed the value and set NeedAppearances instead of redrawing the field.
    field.acroField.dict.set(PDFName.of("V"), PDFHexString.fromText("Asha Rao"))
    document.catalog.lookup(PDFName.of("AcroForm"), PDFDict).set(PDFName.of("NeedAppearances"), PDFBool.True)
  })
  const { items, document } = await flattenedText(file)
  assert.deepEqual(items.map((item) => item.text), ["Asha Rao"])
  assert.equal(document.catalog.lookup(PDFName.of("AcroForm")), undefined)
  assert.equal(document.getPage(0).node.lookup(PDFName.of("Annots")), undefined)
})

test("flatten draws a field value in Cyrillic or with ₹ that has no picture yet", async () => {
  const file = await asFilled((document) => {
    const field = document.getForm().createTextField("payee")
    field.addToPage(document.getPage(0), { x: 40, y: 500, width: 260, height: 24 })
    field.acroField.dict.set(PDFName.of("V"), PDFHexString.fromText("Жизнь ₹ 500"))
    document.catalog.lookup(PDFName.of("AcroForm"), PDFDict).set(PDFName.of("NeedAppearances"), PDFBool.True)
  })
  const { items } = await flattenedText(file)
  assert.equal(items.map((item) => item.text).join(""), "Жизнь ₹ 500")
})

test("flatten puts a field where it was shown even when its picture has an offset box, and a ticked box without /AS stays ticked", async () => {
  const file = await asFilled((document) => {
    const { context } = document
    const font = context.obj({ Type: "Font", Subtype: "Type1", BaseFont: "Helvetica" })
    // The picture is drawn in a box that starts at (100, 100), not at the origin.
    const picture = context.register(context.flateStream("BT /F1 12 Tf 104 106 Td (Shown here) Tj ET", { Type: "XObject", Subtype: "Form", BBox: [100, 100, 300, 124], Resources: { Font: { F1: font } } }))
    const widget = context.register(context.obj({ Type: "Annot", Subtype: "Widget", FT: "Tx", T: PDFHexString.fromText("place"), V: PDFHexString.fromText("Shown here"), Rect: [40, 400, 240, 424], F: 4, AP: { N: picture } }))
    const tick = context.register(context.flateStream("BT /F1 12 Tf 2 4 Td (TICKED) Tj ET", { Type: "XObject", Subtype: "Form", BBox: [0, 0, 60, 20], Resources: { Font: { F1: font } } }))
    const off = context.register(context.flateStream("", { Type: "XObject", Subtype: "Form", BBox: [0, 0, 60, 20] }))
    const box = context.register(context.obj({ Type: "Annot", Subtype: "Widget", FT: "Btn", T: PDFHexString.fromText("agree"), V: PDFName.of("Yes"), Rect: [40, 300, 100, 320], F: 4, AP: { N: { Yes: tick, Off: off } } }))
    document.getPage(0).node.set(PDFName.of("Annots"), context.obj([widget, box]))
    document.catalog.set(PDFName.of("AcroForm"), context.obj({ Fields: [widget, box] }))
  })
  const { items, height, changed } = await flattenedText(file)
  assert.equal(changed, 2)
  const shown = items.find((item) => item.text === "Shown here")!
  // The picture's box is mapped onto the field's rectangle: 4 pt in and 6 pt up from (40, 400).
  assert.ok(Math.abs(shown.x - 44) < 0.5 && Math.abs(shown.y - (height - 406)) < 0.5, `field text at ${shown.x},${shown.y}`)
  assert.ok(items.some((item) => item.text === "TICKED"), "the ticked state is drawn")
})

test("annotations written inline in the page's list are kept or flattened like referenced ones", async () => {
  const file = await pdf(1, (document) => {
    const { context } = document
    const note = context.register(context.obj({ Type: "Annot", Subtype: "Text", Rect: [10, 10, 30, 30], Contents: PDFHexString.fromText("hi") }))
    // Some files write annotations straight into /Annots instead of as separate objects.
    const link = context.obj({ Type: "Annot", Subtype: "Link", Rect: [40, 40, 90, 60], A: { S: "URI", URI: PDFHexString.fromText("https://example.com") } })
    document.getPage(0).node.set(PDFName.of("Annots"), context.obj([note, link]))
  })
  const cleaned = (await run(file, { operation: "pdf.remove-annotations", keepLinks: true })).document.getPage(0).node.lookup(PDFName.of("Annots"), PDFArray)
  assert.equal(cleaned.size(), 1)
  assert.equal(cleaned.lookup(0, PDFDict).lookup(PDFName.of("Subtype")), PDFName.of("Link"))
})
