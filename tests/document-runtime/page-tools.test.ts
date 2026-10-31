import assert from "node:assert/strict"
import { test } from "node:test"
import JSZip from "jszip"
import { PDFDocument } from "pdf-lib"

import { DocumentJobError, isPdfJobEvent, validatePdfJobRequest, type PdfOperationOptions, type PdfSource } from "../../lib/document-runtime/contracts.ts"
import { executePdfJob } from "../../lib/document-runtime/operations/execute-pdf-job.ts"
import { pageOperators, pdfFixture } from "./fixtures.ts"

function request(sources: PdfSource[], options: Record<string, unknown>) {
  return { version: 1, jobId: "job-1", sessionId: "session-1", revision: 1, sources, ...options }
}

async function run(sources: PdfSource[], options: PdfOperationOptions) {
  const events: unknown[] = []
  const result = await executePdfJob(request(sources, options), (event) => events.push(event))
  assert.ok(isPdfJobEvent(result), "result must satisfy the worker contract")
  assert.ok(events.every(isPdfJobEvent), "progress must satisfy the worker contract")
  if (result.operation === "pdf.inspect") throw new Error("Wrong result")
  return result.artifact
}

async function pdf(blob: Blob) {
  return PDFDocument.load(await blob.arrayBuffer())
}

function labels(document: PDFDocument, candidates: string[]) {
  return document.getPages().map((page) => {
    const operators = pageOperators(page)
    return candidates.find((label) => operators.includes(Buffer.from(label).toString("hex").toUpperCase())) ?? "?"
  })
}

const pages = ["P1", "P2", "P3", "P4", "P5"]

test("split every page returns a ZIP with one PDF per page", async () => {
  const source = { id: "A", file: await pdfFixture("report.pdf", pages.slice(0, 3)) }
  const artifact = await run([source], { operation: "pdf.split", mode: "every", ranges: "" })
  assert.equal(artifact.blob.type, "application/zip")
  assert.equal(artifact.fileName, "report-split.zip")
  assert.ok("fileCount" in artifact && artifact.fileCount === 3)
  const zip = await JSZip.loadAsync(await artifact.blob.arrayBuffer())
  assert.deepEqual(Object.keys(zip.files), ["report-pages-1.pdf", "report-pages-2.pdf", "report-pages-3.pdf"])
  const second = await PDFDocument.load(await zip.files["report-pages-2.pdf"].async("uint8array"))
  assert.deepEqual(labels(second, pages), ["P2"])
})

test("split with one range returns that PDF directly, in the requested order", async () => {
  const source = { id: "A", file: await pdfFixture("report.pdf", pages) }
  const artifact = await run([source], { operation: "pdf.split", mode: "ranges", ranges: "4-2" })
  assert.equal(artifact.blob.type, "application/pdf")
  assert.equal(artifact.fileName, "report-pages-4-3-2.pdf")
  assert.deepEqual(labels(await pdf(artifact.blob), pages), ["P4", "P3", "P2"])
})

test("bad page ranges are actionable request errors, not worker crashes", async () => {
  const source = { id: "A", file: await pdfFixture("report.pdf", pages.slice(0, 2)) }
  for (const [ranges, message] of [["", /Enter a page range/], ["1-9", /between 1 and 2/], ["x", /not a valid page/]] as const) {
    await assert.rejects(run([source], { operation: "pdf.split", mode: "ranges", ranges }),
      (error: unknown) => error instanceof DocumentJobError && error.code === "INVALID_REQUEST" && message.test(error.message))
  }
})

test("organize reorders, removes and duplicates pages", async () => {
  const source = { id: "A", file: await pdfFixture("deck.pdf", pages.slice(0, 3)) }
  const artifact = await run([source], { operation: "pdf.organize", order: "3, 1, 1" })
  assert.equal(artifact.fileName, "deck-organized.pdf")
  assert.deepEqual(labels(await pdf(artifact.blob), pages), ["P3", "P1", "P1"])
})

test("alternate interleaves pages and can reverse the second PDF", async () => {
  const fronts = { id: "F", file: await pdfFixture("fronts.pdf", ["F1", "F2"]) }
  const backs = { id: "B", file: await pdfFixture("backs.pdf", ["B1", "B2", "B3"]) }
  const all = ["F1", "F2", "B1", "B2", "B3"]
  const forward = await run([fronts, backs], { operation: "pdf.alternate", reverseSecond: false })
  assert.deepEqual(labels(await pdf(forward.blob), all), ["F1", "B1", "F2", "B2", "B3"])
  const reversed = await run([fronts, backs], { operation: "pdf.alternate", reverseSecond: true })
  assert.deepEqual(labels(await pdf(reversed.blob), all), ["F1", "B3", "F2", "B2", "B1"])
  assert.deepEqual(reversed.sourceIds, ["F", "B"])
})

test("layout tools keep page counts and output sizes", async () => {
  const source = { id: "A", file: await pdfFixture("scan.pdf", pages, 240) }

  const twoUp = await run([source], { operation: "pdf.pages-per-sheet", perSheet: 2 })
  assert.equal(twoUp.fileName, "scan-2-up.pdf")
  assert.equal((await pdf(twoUp.blob)).getPageCount(), 3)
  assert.equal((await pdf((await run([source], { operation: "pdf.pages-per-sheet", perSheet: 4 })).blob)).getPageCount(), 2)

  const flipped = await run([source], { operation: "pdf.flip", direction: "vertical" })
  assert.equal(flipped.fileName, "scan-vertical-flip.pdf")
  assert.deepEqual((await pdf(flipped.blob)).getPages().map((page) => page.getWidth()), [240, 250, 260, 270, 280])

  const cropped = await pdf((await run([source], { operation: "pdf.crop", marginMm: 10, pageSize: "original" })).blob)
  assert.ok(Math.abs(cropped.getPage(0).getWidth() - (240 - 20 * 2.83465)) < 0.01)
  const letter = await pdf((await run([source], { operation: "pdf.crop", marginMm: 0, pageSize: "letter" })).blob)
  assert.deepEqual([letter.getPage(0).getWidth(), letter.getPage(0).getHeight()], [612, 792])

  await assert.rejects(run([source], { operation: "pdf.crop", marginMm: 200, pageSize: "original" }), /crop margin is larger/)
})

test("ZIP packaging keeps same-named originals and names extracted pages", async () => {
  const first = { id: "A", file: await pdfFixture("invoice.pdf", ["FIRST"]) }
  const second = { id: "B", file: await pdfFixture("invoice.pdf", ["SECOND", "THIRD"]) }

  const originals = await run([first, second], { operation: "pdf.zip", mode: "originals" })
  const zip = await JSZip.loadAsync(await originals.blob.arrayBuffer())
  assert.deepEqual(Object.keys(zip.files), ["invoice.pdf", "invoice-2.pdf"])
  assert.deepEqual(new Uint8Array(await zip.files["invoice-2.pdf"].async("uint8array")), new Uint8Array(await second.file.arrayBuffer()))

  const split = await run([first, second], { operation: "pdf.zip", mode: "pages" })
  assert.ok("fileCount" in split && split.fileCount === 3)
  assert.deepEqual(Object.keys((await JSZip.loadAsync(await split.blob.arrayBuffer())).files), ["invoice-page-1.pdf", "invoice-page-1-2.pdf", "invoice-page-2.pdf"])
})

test("optimize keeps every page", async () => {
  const source = { id: "A", file: await pdfFixture("big.pdf", pages) }
  const artifact = await run([source], { operation: "pdf.optimize" })
  assert.equal(artifact.fileName, "big-compressed.pdf")
  assert.deepEqual(labels(await pdf(artifact.blob), pages), pages)
})

test("requests with the wrong options or file count are rejected before parsing", async () => {
  const file = await pdfFixture("a.pdf", ["A"])
  const one = [{ id: "A", file }]
  const two = [...one, { id: "B", file }]
  assert.throws(() => validatePdfJobRequest(request(two, { operation: "pdf.split", mode: "every", ranges: "" })), /one PDF/)
  assert.throws(() => validatePdfJobRequest(request(one, { operation: "pdf.alternate", reverseSecond: false })), /exactly two/)
  assert.throws(() => validatePdfJobRequest(request(one, { operation: "pdf.split", mode: "odd", ranges: "" })), /how to split/)
  assert.throws(() => validatePdfJobRequest(request(one, { operation: "pdf.pages-per-sheet", perSheet: 3 })), /2 or 4/)
  assert.throws(() => validatePdfJobRequest(request(one, { operation: "pdf.crop", marginMm: -1, pageSize: "a4" })), /crop margin/)
  assert.throws(() => validatePdfJobRequest(request(one, { operation: "pdf.zip", mode: "all" })), /ZIP/)
  assert.throws(() => validatePdfJobRequest(request(one, { operation: "pdf.organize", order: "1".repeat(5_000) })), /page order/)
})

test("only split and ZIP results may carry a ZIP artifact", () => {
  const identity = { jobId: "J", sessionId: "S", revision: 1, kind: "complete" }
  const zip = { blob: new Blob(["zip"], { type: "application/zip" }), fileName: "x.zip", fileCount: 2, sourceIds: ["A"] }
  assert.equal(isPdfJobEvent({ ...identity, operation: "pdf.split", artifact: zip }), true)
  assert.equal(isPdfJobEvent({ ...identity, operation: "pdf.merge", artifact: zip }), false)
  assert.equal(isPdfJobEvent({ ...identity, operation: "pdf.flip", artifact: zip }), false)
})
