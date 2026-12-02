import assert from "node:assert/strict"
import { test } from "node:test"
import { randomBytes } from "node:crypto"
import { readFile } from "node:fs/promises"
import { deflateSync } from "node:zlib"
import { PDFDocument, PDFName, PDFRawStream } from "pdf-lib"

import { DocumentJobError, isPdfJobEvent, validatePdfJobRequest, type PdfSource } from "../../lib/document-runtime/contracts.ts"
import { COMPRESSION_PRESETS, type ImageCodec } from "../../lib/document-runtime/engines/pdf-lib-compress.ts"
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
  assert.deepEqual(result.artifacts.map((part) => [part.fileName, part.pageCount, part.sourceIds, part.firstPage]), [
    ["first-prepared.pdf", 1, ["A"], 1],
    ["second-prepared.pdf", 2, ["B"], 1],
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
  const part = { blob: new Blob(["pdf"], { type: "application/pdf" }), fileName: "a.pdf", pageCount: 1, sourceIds: ["A"], withinLimit: true, firstPage: 1 }
  assert.equal(isPdfJobEvent({ ...identity, artifacts: [part] }), true)
  assert.equal(isPdfJobEvent({ ...identity, artifacts: [{ ...part, firstPage: 0 }] }), false)
  assert.equal(isPdfJobEvent({ ...identity, artifacts: [part], compression: { images: 1, recompressed: 1, quality: 0.5, maxDimension: 1500 } }), true)
  assert.equal(isPdfJobEvent({ ...identity, artifacts: [part], compression: { images: 1 } }), false)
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
  assert.deepEqual(balanced.compression, { images: 2, recompressed: 2, ...COMPRESSION_PRESETS.balanced })

  const batch = await prepareFiling({ ...base, mode: "batch", compression: "strong" }, () => {}, codec)
  assert.deepEqual(batch.compression, { images: 2, recompressed: 2, ...COMPRESSION_PRESETS.strong })
  assert.equal(batch.artifacts.length, 1)
})

test("filing compression is validated and reports browsers that can't re-encode", async () => {
  const file = await pdfFixture("a.pdf", ["A"])
  assert.throws(() => validatePdfJobRequest(request([{ id: "A", file }], { compression: "max" })), /filing options/)
  assert.doesNotThrow(() => validatePdfJobRequest(request([{ id: "A", file }], { compression: "fit" })))
  await assert.rejects(executePdfJob(request([{ id: "A", file }], { compression: "balanced" }), () => {}),
    (error: unknown) => error instanceof DocumentJobError && error.code === "WORKER_UNAVAILABLE")
  const lossless = await executePdfJob(request([{ id: "A", file }], { compression: "lossless" }), () => {})
  assert.ok(lossless.operation === "pdf.prepare-filing" && lossless.artifacts.length === 1)
  const fits = await prepare([{ id: "A", file }], { compression: "fit" })
  assert.deepEqual(fits.artifacts.map((artifact) => artifact.withinLimit), [true])
  await assert.rejects(executePdfJob(request([{ id: "P", file: await photoPdf("p.pdf", 2) }], { compression: "fit", maxBytes: 100_000 }), () => {}),
    (error: unknown) => error instanceof DocumentJobError && error.code === "WORKER_UNAVAILABLE")
})

/** Encoded size depends only on pixel count and quality, so every rung's bytes are predictable. */
const sizedCodec: ImageCodec = {
  async decodeJpeg() { throw new Error("no JPEGs here") },
  async encodeJpeg(_image, width, height, quality) { return new Uint8Array(Math.round(width * height * quality * 0.1)) },
}

/** `true` pages carry a 1600 px random-pixel scan; `false` pages are text only. */
async function scanPdf(name: string, scans: boolean[]) {
  const document = await PDFDocument.create()
  for (const [index, scan] of scans.entries()) {
    const page = document.addPage([300, 300])
    page.drawText(`Page ${index + 1}`)
    if (!scan) continue
    const dict = document.context.obj({ Type: "XObject", Subtype: "Image", Width: 1600, Height: 1600, BitsPerComponent: 8, ColorSpace: "DeviceGray", Filter: "FlateDecode" })
    page.node.setXObject(PDFName.of("Im0"), document.context.register(PDFRawStream.of(dict, deflateSync(randomBytes(1600 * 1600)))))
  }
  const bytes = new Uint8Array(await document.save())
  return { file: new File([bytes], name, { type: "application/pdf" }), document: await PDFDocument.load(bytes) }
}

const imageStreams = async (blob: Blob) => (await PDFDocument.load(await blob.arrayBuffer())).context.enumerateIndirectObjects()
  .filter(([, object]) => object instanceof PDFRawStream && object.dict.lookup(PDFName.of("Subtype")) === PDFName.of("Image"))
  .map(([, object]) => (object as PDFRawStream).contents)

test("fit leaves a filing that already fits exactly as lossless would", async () => {
  const { file, document } = await scanPdf("small.pdf", [true, false])
  const base = request([{ id: "A", file }]) as Parameters<typeof prepareFiling>[0]
  const fit = await prepareFiling({ ...base, compression: "fit" }, () => {}, sizedCodec)
  const lossless = await prepareFiling(base, () => {}, null)
  assert.deepEqual(fit.artifacts.map((part) => [part.fileName, part.pageCount, part.withinLimit, part.firstPage]), [["small-prepared.pdf", 2, true, 1]])
  assert.equal(fit.artifacts[0].blob.size, lossless.artifacts[0].blob.size)
  const original = (document.context.enumerateIndirectObjects().find(([, object]) => object instanceof PDFRawStream && object.dict.has(PDFName.of("Width")))![1] as PDFRawStream).contents
  assert.deepEqual(await imageStreams(lossless.artifacts[0].blob), [original])
})

test("fit splits into the fewest parts the floor allows, each within the limit", async () => {
  const { file } = await scanPdf("scans.pdf", [true, true, true, true])
  const base = request([{ id: "A", file }], { compression: "fit" }) as Parameters<typeof prepareFiling>[0]
  const onePageAtFloor = (await prepareFiling({ ...base, pageRange: "1", maxBytes: 1, splitOversized: false }, () => {}, sizedCodec)).artifacts[0].blob.size
  const maxBytes = Math.round(onePageAtFloor * 2.5)

  const result = await prepareFiling({ ...base, maxBytes }, () => {}, sizedCodec)
  assert.deepEqual(result.artifacts.map((part) => [part.fileName, part.pageCount, part.firstPage, part.withinLimit]), [
    ["scans-part-1.pdf", 2, 1, true],
    ["scans-part-2.pdf", 2, 3, true],
  ])
  assert.ok(result.artifacts.every((part) => part.blob.size <= maxBytes))
  assert.deepEqual([result.compression.images, result.compression.recompressed], [4, 4])
})

test("fit names the one page that can't reach the limit even at the floor", async (t) => {
  // The saved file carries its modification time, so sizes are compared at one frozen moment.
  t.mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 0, 1) })
  const { file } = await scanPdf("mixed.pdf", [false, true, false])
  const base = request([{ id: "A", file }], { compression: "fit" }) as Parameters<typeof prepareFiling>[0]
  const heavyAtFloor = (await prepareFiling({ ...base, pageRange: "2", maxBytes: 1, splitOversized: false }, () => {}, sizedCodec)).artifacts[0].blob.size

  const result = await prepareFiling({ ...base, maxBytes: Math.round(heavyAtFloor / 2) }, () => {}, sizedCodec)
  assert.deepEqual(result.artifacts.map((part) => [part.pageCount, part.firstPage, part.withinLimit]), [[1, 1, true], [1, 2, false], [1, 3, true]])
  assert.equal(result.artifacts[1].blob.size, heavyAtFloor)
})
