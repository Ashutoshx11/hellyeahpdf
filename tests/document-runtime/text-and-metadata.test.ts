import assert from "node:assert/strict"
import { test } from "node:test"
import { PDFDict, PDFDocument, PDFName, PDFRawStream, PDFString, decodePDFRawStream } from "pdf-lib"

import { DocumentJobError, validatePdfJobRequest, type PdfJobRequest, type PdfOperationOptions } from "../../lib/document-runtime/contracts.ts"
import { nodeFonts } from "./node-fonts.ts"
import { pageOperators } from "./fixtures.ts"
import { textToPdf } from "../../lib/document-runtime/engines/pdf-lib-text.ts"
import { executePdfJob } from "../../lib/document-runtime/operations/execute-pdf-job.ts"

const report = () => {}
const textOptions = { fontSize: 11, pageSize: "a4" as const, font: "sans" as const, title: "Meeting notes" }

async function job(file: File, options: PdfOperationOptions) {
  return executePdfJob({ version: 1, jobId: "j", sessionId: "s", revision: 0, sources: [{ id: "A", file }], ...options } as PdfJobRequest, report)
}

async function sample(build?: (document: PDFDocument) => void) {
  const document = await PDFDocument.create()
  document.addPage()
  build?.(document)
  return new File([new Uint8Array(await document.save())], "contract.pdf", { type: "application/pdf" })
}

test("text becomes pages: long text wraps and flows on, a form feed starts a new page", async () => {
  const paragraph = "The quick brown fox jumps over the lazy dog. ".repeat(40)
  const lines = Array.from({ length: 120 }, (_, index) => `Line ${index + 1}`).join("\n")
  const result = await textToPdf({ ...textOptions, text: `${paragraph}\n\n${lines}\fAppendix` }, report, nodeFonts)
  const document = await PDFDocument.load(new Uint8Array(await result.blob.arrayBuffer()))
  // 120 short lines need more than one page at 11 pt; the appendix gets a page of its own.
  assert.ok(document.getPageCount() >= 4, `got ${document.getPageCount()} pages`)
  assert.equal(document.getTitle(), "Meeting notes")
  assert.equal(result.fileName, "meeting-notes.pdf")
})

test("text with ₹ embeds DejaVu Sans; empty text is refused before any work", async () => {
  const result = await textToPdf({ ...textOptions, text: "Invoice 204\nTotal: ₹ 4,500\nСпасибо" }, report, nodeFonts)
  const document = await PDFDocument.load(new Uint8Array(await result.blob.arrayBuffer()))
  const fonts = document.getPage(0).node.Resources()!.lookup(PDFName.of("Font"), PDFDict)
  const names = fonts.values().map((ref) => String(document.context.lookup(ref, PDFDict).lookup(PDFName.of("BaseFont"))))
  // The whole document switches to DejaVu, not just the line with ₹.
  assert.ok(names.length > 0 && names.every((name) => name.includes("DejaVuSans")), names.join(", "))
  await assert.rejects(textToPdf({ ...textOptions, text: "  \n " }, report, nodeFonts), /Type or add some text/)
  assert.throws(() => validatePdfJobRequest({ version: 1, jobId: "j", sessionId: "s", revision: 0, sources: [{ id: "A", file: new File(["x"], "a.pdf") }], operation: "pdf.from-text", text: "hi", ...textOptions }),
    (error: unknown) => error instanceof DocumentJobError && /takes text, not files/.test(error.message))
})

test("metadata is read, rewritten in any language, and can be removed entirely", async () => {
  const file = await sample((document) => {
    document.setTitle("Old title")
    document.setAuthor("Someone")
    document.setKeywords(["draft"])
  })
  const read = await job(file, { operation: "pdf.read-metadata" })
  assert.ok("metadata" in read)
  assert.deepEqual([read.metadata.title, read.metadata.author, read.metadata.keywords], ["Old title", "Someone", "draft"])

  const written = await job(file, { operation: "pdf.set-metadata", clear: false, metadata: { title: "अनुबंध 2026", author: "Asha Rao", subject: "", keywords: "lease, signed", creator: "", producer: "" } })
  assert.ok("artifact" in written)
  const updated = await PDFDocument.load(new Uint8Array(await written.artifact.blob.arrayBuffer()), { updateMetadata: false })
  assert.equal(updated.getTitle(), "अनुबंध 2026")
  assert.equal(updated.getAuthor(), "Asha Rao")
  assert.equal(updated.getKeywords(), "lease, signed")
  assert.equal(updated.getSubject(), undefined)
  assert.equal(updated.getProducer(), undefined)

  const cleared = await job(file, { operation: "pdf.set-metadata", clear: true, metadata: { title: "", author: "", subject: "", keywords: "", creator: "", producer: "" } })
  assert.ok("artifact" in cleared)
  const bare = await PDFDocument.load(new Uint8Array(await cleared.artifact.blob.arrayBuffer()), { updateMetadata: false })
  assert.deepEqual([bare.getTitle(), bare.getAuthor(), bare.getProducer(), bare.getCreationDate()], [undefined, undefined, undefined, undefined])
  assert.equal(bare.catalog.get(PDFName.of("Metadata")), undefined)
  assert.equal(cleared.artifact.fileName, "contract-no-metadata.pdf")
})

test("removed metadata is really gone from the file, not just unlinked", async () => {
  const fixture = await PDFDocument.create({ updateMetadata: false })
  fixture.addPage()
  fixture.setTitle("Draft")
  // A literal string, an XMP stream and app data, all saved uncompressed so the author is plain text.
  ;(fixture.context.lookup(fixture.context.trailerInfo.Info) as PDFDict).set(PDFName.of("Author"), PDFString.of("Secret Author"))
  fixture.catalog.set(PDFName.of("Metadata"), fixture.context.register(fixture.context.stream("<x:xmpmeta><dc:creator>Secret Author</dc:creator></x:xmpmeta>", { Type: "Metadata", Subtype: "XML" })))
  fixture.catalog.set(PDFName.of("PieceInfo"), fixture.context.obj({ Illustrator: { Private: PDFString.of("App private data") } }))
  const file = new File([new Uint8Array(await fixture.save({ useObjectStreams: false }))], "contract.pdf", { type: "application/pdf" })
  const original = new Uint8Array(await file.arrayBuffer())
  const text = (bytes: Uint8Array) => Buffer.from(bytes).toString("latin1")
  assert.match(text(original), /Secret Author/)

  for (const clear of [true, false]) {
    const result = await job(file, { operation: "pdf.set-metadata", clear, metadata: { title: "Kept", author: "", subject: "", keywords: "", creator: "", producer: "" } })
    assert.ok("artifact" in result)
    const bytes = new Uint8Array(await result.artifact.blob.arrayBuffer())
    // Decompress everything so nothing hides inside a stream.
    const loaded = await PDFDocument.load(bytes, { updateMetadata: false })
    const everything = loaded.context.enumerateIndirectObjects().map(([, object]) => object instanceof PDFRawStream ? text(decodePDFRawStream(object).decode()) + object.dict.toString() : object.toString()).join("\n")
    assert.doesNotMatch(everything, /Secret Author/, `clear=${clear}`)
    // Editing the fields leaves app data alone; removing everything takes it too.
    assert.equal(/App private data/.test(everything), !clear)
    assert.equal(loaded.catalog.get(PDFName.of("PieceInfo")) === undefined, clear)
    if (clear) assert.equal(loaded.context.trailerInfo.ID, undefined)
    assert.equal(loaded.getPageCount(), 1)
  }
})

const xmpPacket = (body: string) => `<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">${body}</rdf:RDF></x:xmpmeta><?xpacket end="w"?>`

test("fields only kept in XMP metadata are read, in element and attribute form and under any prefix", async () => {
  const document = await PDFDocument.create({ updateMetadata: false })
  document.addPage()
  {
    const xmp = xmpPacket(`<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:p="http://ns.adobe.com/pdf/1.3/" xmlns:xmp="http://ns.adobe.com/xap/1.0/" p:Producer="Scanner &amp; Co" xmp:CreatorTool="ScanApp 4">
      <dc:title><rdf:Alt><rdf:li xml:lang="ru">Отчёт</rdf:li><rdf:li xml:lang="x-default">Отчёт 2026</rdf:li></rdf:Alt></dc:title>
      <dc:creator><rdf:Seq><rdf:li>राम</rdf:li><rdf:li>Asha</rdf:li></rdf:Seq></dc:creator>
      <dc:description><rdf:Alt><rdf:li xml:lang="x-default">Q3 &lt;draft&gt;</rdf:li></rdf:Alt></dc:description>
      <p:Keywords>tax, 2026</p:Keywords></rdf:Description>`)
    document.catalog.set(PDFName.of("Metadata"), document.context.register(document.context.flateStream(new TextEncoder().encode(xmp), { Type: "Metadata", Subtype: "XML" })))
    // The information dictionary has only a title, which wins over the XMP one.
    document.setTitle("Info title")
  }
  const file = new File([new Uint8Array(await document.save())], "scan.pdf", { type: "application/pdf" })
  const read = await job(file, { operation: "pdf.read-metadata" })
  assert.ok("metadata" in read)
  assert.deepEqual(read.metadata, { title: "Info title", author: "राम; Asha", subject: "Q3 <draft>", keywords: "tax, 2026", creator: "ScanApp 4", producer: "Scanner & Co" })
})

test("saved details are written to the XMP metadata too, in any language, and read the same in pdf.js", async () => {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs")
  const file = await sample((document) => {
    // A PDF/A file: its conformance claim must survive the rewrite.
    const xmp = xmpPacket(`<rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/" xmlns:dc="http://purl.org/dc/elements/1.1/"><pdfaid:part>2</pdfaid:part><pdfaid:conformance>B</pdfaid:conformance><dc:title><rdf:Alt><rdf:li xml:lang="x-default">Old</rdf:li></rdf:Alt></dc:title></rdf:Description>`)
    document.catalog.set(PDFName.of("Metadata"), document.context.register(document.context.stream(xmp, { Type: "Metadata", Subtype: "XML" })))
  })
  const metadata = { title: "अनुबंध <2026> & \"final\"", author: "Ада Лавлейс", subject: "Lease", keywords: "lease, signed", creator: "Writer", producer: "HellYeah" }
  const written = await job(file, { operation: "pdf.set-metadata", clear: false, metadata })
  assert.ok("artifact" in written)
  const bytes = new Uint8Array(await written.artifact.blob.arrayBuffer())

  // Read back through this tool: what was typed, field for field.
  const again = await job(new File([bytes], "contract.pdf"), { operation: "pdf.read-metadata" })
  assert.ok("metadata" in again)
  assert.deepEqual(again.metadata, metadata)

  // pdf.js reads the XMP packet itself.
  const loading = getDocument({ data: bytes.slice() })
  const { info, metadata: xmp } = await (await loading.promise).getMetadata()
  assert.equal((info as Record<string, unknown>).Title, metadata.title)
  assert.ok(xmp, "an XMP packet is present")
  assert.equal(xmp.get("dc:title"), metadata.title)
  assert.deepEqual(xmp.get("dc:creator"), ["Ада Лавлейс"])
  assert.equal(xmp.get("dc:description"), "Lease")
  assert.equal(xmp.get("pdf:keywords"), "lease, signed")
  assert.equal(xmp.get("xmp:creatortool"), "Writer")
  assert.equal(xmp.get("pdfaid:part"), "2")
  assert.equal(xmp.get("pdfaid:conformance"), "B")
  await loading.destroy()
})

test("Markdown: headings are larger, list markers become bullets, markup isn't printed", async () => {
  const { markdownRows, stripInline } = await import("../../lib/document-runtime/engines/pdf-lib-text.ts")
  const rows = markdownRows("# Title\n\nSome **bold** and `code` with a [link](https://x.y).\n- first\n  - nested\n1. one\n> quoted\n---\n```\n# not a heading\n```", { font: "sans", size: 11 })
  const visible = rows.filter((row) => row.text || row.rule)
  assert.deepEqual(visible.map((row) => row.rule ? "<rule>" : row.text), ["Title", "Some bold and code with a link.", "• first", "• nested", "1. one", "quoted", "<rule>", "# not a heading"])
  assert.equal(visible[0].size, 22)
  assert.equal(visible[0].bold, true)
  assert.ok(visible[3].indent > visible[2].indent, "nested items are indented")
  assert.equal(visible[7].font, "mono")
  assert.equal(stripInline("snake_case_name and *em* and __strong__"), "snake_case_name and em and strong")

  const result = await textToPdf({ ...textOptions, markdown: true, text: "# Report\n\n- Alpha item\n- Beta item" }, report, nodeFonts)
  const document = await PDFDocument.load(new Uint8Array(await result.blob.arrayBuffer()))
  const operators = pageOperators(document.getPage(0))
  assert.ok(!operators.includes(Buffer.from("# Report").toString("hex").toUpperCase()), "the # isn't printed")
  assert.match(operators, /22 Tf/)
  assert.throws(() => validatePdfJobRequest({ version: 1, jobId: "j", sessionId: "s", revision: 0, sources: [], operation: "pdf.from-text", text: "hi", ...textOptions, markdown: "yes" }), /Choose a font/)
})
