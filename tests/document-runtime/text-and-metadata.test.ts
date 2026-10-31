import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { dirname, join } from "node:path"
import { test } from "node:test"
import { PDFDict, PDFDocument, PDFName } from "pdf-lib"

import { DocumentJobError, validatePdfJobRequest, type PdfJobRequest, type PdfOperationOptions } from "../../lib/document-runtime/contracts.ts"
import type { FontLoader } from "../../lib/document-runtime/engines/pdf-lib-annotate.ts"
import { textToPdf } from "../../lib/document-runtime/engines/pdf-lib-text.ts"
import { executePdfJob } from "../../lib/document-runtime/operations/execute-pdf-job.ts"

const require = createRequire(import.meta.url)
const dejavuDirectory = dirname(require.resolve("dejavu-fonts-ttf/package.json"))
const nodeFonts: FontLoader = async (bold) => new Uint8Array(await readFile(join(dejavuDirectory, "ttf", bold ? "DejaVuSans-Bold.ttf" : "DejaVuSans.ttf")))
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
