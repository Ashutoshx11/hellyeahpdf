import assert from "node:assert/strict"
import { test } from "node:test"
import { PDFDocument, PDFHexString, PDFName, PDFRawStream, PDFString } from "pdf-lib"

import { DocumentJobError, validatePdfJobRequest } from "../../lib/document-runtime/contracts.ts"
import { REDACTED, scrubText } from "../../lib/document-runtime/engines/pdf-lib-scrub.ts"
import { executePdfJob } from "../../lib/document-runtime/operations/execute-pdf-job.ts"

/** A PDF that leaks the same name in every place redaction of the page content would miss. */
async function leakyPdf() {
  const document = await PDFDocument.create()
  document.setTitle("Invoice for Asha Traders")
  document.setSubject("ASHA TRADERS dispute")
  const page = document.addPage([300, 300])
  const { context } = document

  const note = context.register(context.obj({ Type: "Annot", Subtype: "Text", Rect: [10, 10, 30, 30], Contents: PDFString.of("Call Asha Traders back"), T: PDFString.of("Reviewer") }))
  const field = context.register(context.obj({ Type: "Annot", Subtype: "Widget", FT: "Tx", Rect: [40, 40, 200, 60], T: PDFString.of("buyer"), V: PDFHexString.fromText("Asha Traders") }))
  const signature = context.register(context.obj({ Type: "Sig", Filter: "Adobe.PPKLite", Contents: PDFHexString.of("0A0B0C"), Name: PDFString.of("Asha Traders") }))
  page.node.set(PDFName.of("Annots"), context.obj([note, field]))
  document.catalog.set(PDFName.of("AcroForm"), context.obj({ Fields: [field], SigRef: signature }))

  const outline = context.register(context.obj({ Title: PDFHexString.fromText("Asha Traders — page 1"), Dest: [page.ref, PDFName.of("Fit")] }))
  document.catalog.set(PDFName.of("Outlines"), context.obj({ Type: "Outlines", First: outline, Last: outline, Count: 1 }))

  const xmp = new TextEncoder().encode('<x:xmpmeta><dc:title>Asha Traders &amp; Co</dc:title></x:xmpmeta>')
  document.catalog.set(PDFName.of("Metadata"), context.register(PDFRawStream.of(context.obj({ Type: "Metadata", Subtype: "XML" }), xmp)))

  return { file: new File([new Uint8Array(await document.save())], "invoice.pdf", { type: "application/pdf" }), signature }
}

test("scrubText replaces every term case-insensitively, longest first", () => {
  assert.equal(scrubText("Asha Traders and ASHA, asha traders & co", ["asha", "Asha Traders & Co"]), `${REDACTED} Traders and ${REDACTED}, ${REDACTED}`)
  assert.equal(scrubText("a.b (c)", ["a.b", "(c)"]), `${REDACTED} ${REDACTED}`, "regex characters are literal")
  assert.equal(scrubText("unchanged", ["", "  "]), "unchanged")
})

test("redacted words are removed from metadata, comments, form values, bookmarks and XMP", async () => {
  const { file, signature } = await leakyPdf()
  const result = await executePdfJob({ version: 1, jobId: "J", sessionId: "S", revision: 0, operation: "pdf.scrub-text", terms: ["Asha Traders"], sources: [{ id: "A", file }] }, () => {})
  assert.ok(result.operation === "pdf.scrub-text")
  assert.equal(result.artifact.fileName, "invoice-edited.pdf")
  const bytes = new Uint8Array(await result.artifact.blob.arrayBuffer())
  const output = await PDFDocument.load(bytes)

  assert.equal(output.getTitle(), `Invoice for ${REDACTED}`)
  assert.equal(output.getSubject(), `${REDACTED} dispute`)
  const [note, field] = output.getPage(0).node.Annots()!.asArray().map((ref) => output.context.lookup(ref) as unknown as { get: (name: PDFName) => PDFString | PDFHexString })
  assert.equal(note.get(PDFName.of("Contents")).decodeText(), `Call ${REDACTED} back`)
  assert.equal(note.get(PDFName.of("T")).decodeText(), "Reviewer", "unrelated text is untouched")
  assert.equal(field.get(PDFName.of("V")).decodeText(), REDACTED)

  const outlines = output.catalog.lookup(PDFName.of("Outlines")) as unknown as { lookup: (name: PDFName) => { lookup: (name: PDFName) => PDFString | PDFHexString } }
  assert.equal(outlines.lookup(PDFName.of("First")).lookup(PDFName.of("Title")).decodeText(), `${REDACTED} — page 1`)

  const xmp = output.catalog.lookup(PDFName.of("Metadata")) as PDFRawStream
  assert.equal(new TextDecoder().decode(xmp.contents), `<x:xmpmeta><dc:title>${REDACTED} &amp; Co</dc:title></x:xmpmeta>`)

  // Signature dictionaries are left byte-exact, since changing them would break the signature.
  const sig = output.context.lookup(signature) as unknown as { get: (name: PDFName) => PDFString | PDFHexString }
  assert.equal(sig.get(PDFName.of("Name")).decodeText(), "Asha Traders")
  assert.equal(sig.get(PDFName.of("Contents")).asString(), "0A0B0C")
})

test("scrub requests are validated", () => {
  const file = new File(["%PDF"], "a.pdf")
  const request = (terms: unknown) => ({ version: 1, jobId: "J", sessionId: "S", revision: 0, operation: "pdf.scrub-text", terms, sources: [{ id: "A", file }] })
  assert.throws(() => validatePdfJobRequest(request("Asha")), (error: unknown) => error instanceof DocumentJobError && error.code === "INVALID_REQUEST")
  assert.throws(() => validatePdfJobRequest(request(Array.from({ length: 501 }, () => "x"))), /not valid/)
  assert.doesNotThrow(() => validatePdfJobRequest(request(["Asha"])))
})
