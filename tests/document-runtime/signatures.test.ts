import assert from "node:assert/strict"
import { test } from "node:test"
import { PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, type PDFRef } from "pdf-lib"

import { countSignatures } from "../../lib/document-runtime/engines/pdf-lib-signatures.ts"
import { executePdfJob } from "../../lib/document-runtime/operations/execute-pdf-job.ts"

type Build = (helpers: { context: PDFDocument["context"]; signed(type?: string): PDFRef; widget(entries: Record<string, unknown>): PDFRef }) => PDFRef[]

async function pdfWith(build?: Build) {
  const document = await PDFDocument.create()
  const page = document.addPage([300, 300])
  if (build) {
    const { context } = document
    const signed = (type = "Sig") => context.register(context.obj({
      Type: type, Filter: "Adobe.PPKLite", SubFilter: type === "Sig" ? "adbe.pkcs7.detached" : "ETSI.RFC3161",
      ByteRange: [0, 10, 20, 30], Contents: PDFHexString.of("00".repeat(16)),
    }))
    const widget = (entries: Record<string, unknown>) => context.register(context.obj({ Type: "Annot", Subtype: "Widget", Rect: [0, 0, 0, 0], ...entries }))
    const fields = build({ context, signed, widget })
    page.node.set(PDFName.of("Annots"), context.obj(fields))
    document.catalog.set(PDFName.of("AcroForm"), context.obj({ Fields: fields, SigFlags: PDFNumber.of(3) }))
  }
  return document
}

test("a plain PDF has no signatures", async () => {
  assert.equal(countSignatures(await pdfWith()), 0)
})

test("a signed signature field counts, an empty one does not", async () => {
  assert.equal(countSignatures(await pdfWith(({ signed, widget }) => [widget({ FT: "Sig", T: "a", V: signed() })])), 1)
  assert.equal(countSignatures(await pdfWith(({ widget }) => [widget({ FT: "Sig", T: "a" })])), 0)
})

test("fields nested under a parent with an inherited type count", async () => {
  const document = await pdfWith(({ context, signed, widget }) => {
    const parent = context.register(context.obj({ FT: "Sig", T: "group" }))
    const kid = widget({ T: "b", V: signed(), Parent: parent })
    ;(context.lookup(parent) as PDFDict).set(PDFName.of("Kids"), context.obj([kid]))
    return [widget({ FT: "Sig", T: "a", V: signed() }), parent]
  })
  assert.equal(countSignatures(document), 2)
})

test("a document timestamp counts as a signature", async () => {
  assert.equal(countSignatures(await pdfWith(({ signed, widget }) => [widget({ FT: "Sig", T: "ts", V: signed("DocTimeStamp") })])), 1)
})

test("a non-signature field with a value does not count", async () => {
  assert.equal(countSignatures(await pdfWith(({ signed, widget }) => [widget({ FT: "Tx", T: "t", V: signed() })])), 0)
})

test("the inspect job reports signatures next to the page count", async () => {
  const signedPdf = await pdfWith(({ signed, widget }) => [widget({ FT: "Sig", T: "a", V: signed() })])
  const file = (bytes: Uint8Array, name: string) => new File([new Uint8Array(bytes)], name, { type: "application/pdf" })
  const result = await executePdfJob({
    version: 1, jobId: "J", sessionId: "S", revision: 0, operation: "pdf.inspect",
    sources: [{ id: "A", file: file(await signedPdf.save(), "a.pdf") }, { id: "B", file: file(await (await pdfWith()).save(), "b.pdf") }],
  }, () => {})
  assert.ok(result.operation === "pdf.inspect")
  assert.deepEqual(result.inspections, [
    { id: "A", status: "ready", pageCount: 1, signatures: 1 },
    { id: "B", status: "ready", pageCount: 1, signatures: 0 },
  ])
})
