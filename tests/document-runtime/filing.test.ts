import assert from "node:assert/strict"
import { test } from "node:test"
import { randomBytes } from "node:crypto"
import { readFile } from "node:fs/promises"
import { deflateSync } from "node:zlib"
import { PDFDocument, PDFName, PDFRawStream } from "pdf-lib"

import { DocumentJobError, isPdfJobEvent, validatePdfJobRequest, type PdfSource } from "../../lib/document-runtime/contracts.ts"
import { prepareFiling } from "../../lib/document-runtime/engines/pdf-lib-filing.ts"
import { executePdfJob } from "../../lib/document-runtime/operations/execute-pdf-job.ts"
import { pageOperators, pdfFixture } from "./fixtures.ts"

const defaults = {
  operation: "pdf.prepare-filing", mode: "single", pageRange: "all", maxBytes: 5 * 1024 * 1024,
  splitOversized: true, addPageNumbers: false, labelPosition: "top-right", labels: [],
}

function request(sources: PdfSource[], options: Record<string, unknown> = {}) {
  return { version: 1, jobId: "job-1", sessionId: "session-1", revision: 1, sources, ...defaults, ...options }
}

async function prepare(sources: PdfSource[], options: Record<string, unknown> = {}) {
  const events: unknown[] = []
  const result = await executePdfJob(request(sources, options), (event) => events.push(event))
  assert.ok(isPdfJobEvent(result), "result must satisfy the worker contract")
  assert.ok(events.every(isPdfJobEvent), "progress must satisfy the worker contract")
  if (result.operation !== "pdf.prepare-filing") throw new Error("Wrong result")
  return result
}

const hex = (text: string) => Buffer.from(text).toString("hex").toUpperCase()

async function texts(blob: Blob, labels: string[]) {
  const document = await PDFDocument.load(await blob.arrayBuffer())
  return document.getPages().map((page) => labels.filter((label) => pageOperators(page).includes(hex(label))))
}

test("single filing merges in order, keeps the chosen pages once and numbers them", async () => {
  const first = { id: "A", file: await pdfFixture("reply.pdf", ["A1", "A2"]) }
  const second = { id: "B", file: await pdfFixture("annex.pdf", ["B1"]) }
  const result = await prepare([first, second], { pageRange: "3, 1, 3", addPageNumbers: true })
  assert.equal(result.artifacts.length, 1)
  const [part] = result.artifacts
  assert.equal(part.fileName, "gst-filing-set-prepared.pdf")
  assert.equal(part.pageCount, 2)
  assert.equal(part.withinLimit, true)
  assert.deepEqual(part.sourceIds, ["A", "B"])
  assert.deepEqual(await texts(part.blob, ["A1", "A2", "B1", "1 / 2", "2 / 2"]), [["B1", "1 / 2"], ["A1", "2 / 2"]])
})

test("parts are halved until they fit, and an oversized single page stays visible", async () => {
  const source = { id: "A", file: await pdfFixture("big.pdf", ["P1", "P2", "P3", "P4"]) }
  const onePage = (await prepare([source], { pageRange: "1" })).artifacts[0].blob.size

  const fitted = await prepare([source], { maxBytes: onePage + 400 })
  assert.ok(fitted.artifacts.length > 1)
  assert.deepEqual(fitted.artifacts.map((part) => part.fileName), fitted.artifacts.map((_, index) => `big-part-${index + 1}.pdf`))
  assert.equal(fitted.artifacts.reduce((sum, part) => sum + part.pageCount, 0), 4)
  assert.ok(fitted.artifacts.every((part) => part.withinLimit && part.blob.size <= onePage + 400))

  const tooSmall = await prepare([source], { maxBytes: 100 })
  assert.equal(tooSmall.artifacts.length, 4)
  assert.ok(tooSmall.artifacts.every((part) => part.pageCount === 1 && !part.withinLimit))

  const unsplit = await prepare([source], { maxBytes: 100, splitOversized: false })
  assert.equal(unsplit.artifacts.length, 1)
  assert.equal(unsplit.artifacts[0].withinLimit, false)
})

test("batch prepares each PDF separately and keeps its source", async () => {
  const first = { id: "A", file: await pdfFixture("first.pdf", ["A1"]) }
  const second = { id: "B", file: await pdfFixture("second.pdf", ["B1", "B2"]) }
  const result = await prepare([first, second], { mode: "batch", addPageNumbers: true })
  assert.deepEqual(result.artifacts.map((part) => [part.fileName, part.pageCount, part.sourceIds]), [
    ["first-prepared.pdf", 1, ["A"]],
    ["second-prepared.pdf", 2, ["B"]],
  ])
  assert.deepEqual(await texts(result.artifacts[1].blob, ["1 / 2", "2 / 2"]), [["1 / 2"], ["2 / 2"]])
})

test("annexure labels stamp only their pages and report how many were labelled", async () => {
  const source = { id: "A", file: await pdfFixture("bundle.pdf", ["P1", "P2", "P3"]) }
  const result = await prepare([source], {
    mode: "annexure",
    labels: [{ label: "Annexure a", pages: "1-2" }, { label: "Annexure b", pages: "2" }, { label: " ", pages: "3" }],
  })
  assert.equal(result.labelledPages, 2)
  assert.equal(result.artifacts[0].fileName, "gst-annexures-prepared.pdf")
  assert.deepEqual(await texts(result.artifacts[0].blob, ["ANNEXURE A", "ANNEXURE B"]), [["ANNEXURE A"], ["ANNEXURE A", "ANNEXURE B"], []])
})

test("annexure input problems are clear request errors", async () => {
  const source = { id: "A", file: await pdfFixture("bundle.pdf", ["P1"]) }
  const cases: Array<[unknown[], RegExp]> = [
    [[], /at least one annexure label/],
    [[{ label: "अनुलग्नक", pages: "1" }], /characters the label font cannot print/],
    [[{ label: "Annexure A", pages: "4" }], /between 1 and 1/],
  ]
  for (const [labels, message] of cases) {
    await assert.rejects(prepare([source], { mode: "annexure", labels }),
      (error: unknown) => error instanceof DocumentJobError && error.code === "INVALID_REQUEST" && message.test(error.message))
  }
})

test("filing requests are validated before any PDF is read", () => {
  const source = [{ id: "A", file: new File(["pdf"], "a.pdf") }]
  assert.throws(() => validatePdfJobRequest(request(source, { mode: "everything" })), /filing options/)
  assert.throws(() => validatePdfJobRequest(request(source, { maxBytes: 0 })), /filing options/)
  assert.throws(() => validatePdfJobRequest(request(source, { labels: [{ label: "x".repeat(81), pages: "1" }] })), /80 characters/)
  assert.doesNotThrow(() => validatePdfJobRequest(request(source)))
})

test("filing results must carry PDFs with a limit verdict", () => {
  const identity = { jobId: "J", sessionId: "S", revision: 1, kind: "complete", operation: "pdf.prepare-filing", labelledPages: 0 }
  const part = { blob: new Blob(["pdf"], { type: "application/pdf" }), fileName: "a.pdf", pageCount: 1, sourceIds: ["A"], withinLimit: true }
  assert.equal(isPdfJobEvent({ ...identity, artifacts: [part] }), true)
  assert.equal(isPdfJobEvent({ ...identity, artifacts: [] }), false)
  assert.equal(isPdfJobEvent({ ...identity, artifacts: [{ ...part, withinLimit: undefined }] }), false)
  assert.equal(isPdfJobEvent({ ...identity, artifacts: [{ ...part, blob: new Blob(["zip"], { type: "application/zip" }), fileCount: 1 }] }), false)
})

async function photoPdf(name: string, pages: number) {
  const document = await PDFDocument.create()
  for (let index = 0; index < pages; index += 1) {
    // Random pixels don't compress, so each page really is ~120 KB, like a scan.
    const dict = document.context.obj({ Type: "XObject", Subtype: "Image", Width: 200, Height: 200, BitsPerComponent: 8, ColorSpace: "DeviceRGB", Filter: "FlateDecode" })
    const ref = document.context.register(PDFRawStream.of(dict, deflateSync(randomBytes(200 * 200 * 3))))
    const page = document.addPage([300, 300])
    page.node.setXObject(PDFName.of("Im0"), ref)
    page.pushOperators()
  }
  return new File([new Uint8Array(await document.save())], name, { type: "application/pdf" })
}

test("image compression runs before the size split, so fewer parts are needed", async () => {
  const file = await photoPdf("scan.pdf", 2)
  const jpeg = new Uint8Array(await readFile(new URL("../fixtures/images/photo.jpg", import.meta.url)))
  const codec = {
    async decodeJpeg() { throw new Error("not used") },
    async encodeJpeg() { return jpeg },
  }
  const base = request([{ id: "A", file }], { maxBytes: 150 * 1024 }) as Parameters<typeof prepareFiling>[0]

  const lossless = await prepareFiling(base, () => {}, null)
  assert.equal(lossless.artifacts.length, 2)
  assert.deepEqual(lossless.compression, { images: 0, recompressed: 0 })

  const balanced = await prepareFiling({ ...base, compression: "balanced" }, () => {}, codec)
  assert.equal(balanced.artifacts.length, 1)
  assert.equal(balanced.artifacts[0].withinLimit, true)
  assert.equal(balanced.artifacts[0].pageCount, 2)
  assert.deepEqual(balanced.compression, { images: 2, recompressed: 2 })

  const batch = await prepareFiling({ ...base, mode: "batch", compression: "strong" }, () => {}, codec)
  assert.deepEqual(batch.compression, { images: 2, recompressed: 2 })
  assert.equal(batch.artifacts.length, 1)
})

test("filing compression is validated and reports browsers that can't re-encode", async () => {
  const file = await pdfFixture("a.pdf", ["A"])
  assert.throws(() => validatePdfJobRequest(request([{ id: "A", file }], { compression: "max" })), /filing options/)
  await assert.rejects(executePdfJob(request([{ id: "A", file }], { compression: "balanced" }), () => {}),
    (error: unknown) => error instanceof DocumentJobError && error.code === "WORKER_UNAVAILABLE")
  const lossless = await executePdfJob(request([{ id: "A", file }], { compression: "lossless" }), () => {})
  assert.ok(lossless.operation === "pdf.prepare-filing" && lossless.artifacts.length === 1)
})
