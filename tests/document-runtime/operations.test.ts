import assert from "node:assert/strict"
import { test } from "node:test"
import { PDFDocument } from "pdf-lib"

import { DocumentJobError, PDF_LIMITS, isPdfJobEvent, validatePdfJobRequest, validatePdfSources, type PdfJobRequest, type PdfOperation, type PdfProgress, type RotationAngle } from "../../lib/document-runtime/contracts.ts"
import { executePdfJob } from "../../lib/document-runtime/operations/execute-pdf-job.ts"
import { pageOperators, pdfFixture } from "./fixtures.ts"

function request(sources: PdfJobRequest["sources"], operation: Exclude<PdfOperation, "pdf.rotate"> = "pdf.merge"): PdfJobRequest {
  return { version: 1, jobId: "job-1", sessionId: "session-1", revision: 1, operation, sources }
}

function rotateRequest(sources: PdfJobRequest["sources"], angle: unknown): PdfJobRequest {
  return { version: 1, jobId: "job-1", sessionId: "session-1", revision: 1, operation: "pdf.rotate", sources, angle } as PdfJobRequest
}

async function rotated(file: File, angle: RotationAngle, events: PdfProgress[] = []) {
  const result = await executePdfJob(rotateRequest([{ id: "A", file }], angle), (event) => { if (event.kind === "progress") events.push(event) })
  if (result.operation !== "pdf.rotate") throw new Error("Wrong result")
  return { artifact: result.artifact, output: await PDFDocument.load(await result.artifact.blob.arrayBuffer()) }
}

test("merge preserves requested page order, actual text content, size and rotation", async () => {
  const sources = [
    { id: "A", file: await pdfFixture("same.pdf", ["ALPHA-1", "ALPHA-2"], 240) },
    { id: "B", file: await pdfFixture("same.pdf", ["BETA-1"], 320, 90) },
  ]
  const events: PdfProgress[] = []
  const result = await executePdfJob(request(sources), (event) => { if (event.kind === "progress") events.push(event) })
  assert.equal(result.operation, "pdf.merge")
  if (result.operation !== "pdf.merge") throw new Error("Wrong result")
  assert.deepEqual(result.artifact.sourceIds, ["A", "B"])
  const output = await PDFDocument.load(await result.artifact.blob.arrayBuffer())
  assert.equal(output.getPageCount(), 3)
  assert.deepEqual(output.getPages().map((page) => page.getWidth()), [240, 250, 320])
  assert.deepEqual(output.getPages().map((page) => page.getRotation().angle), [0, 0, 90])
  for (const [index, label] of ["ALPHA-1", "ALPHA-2", "BETA-1"].entries()) {
    assert.ok(pageOperators(output.getPage(index)).includes(Buffer.from(label).toString("hex").toUpperCase()))
  }
  assert.equal(events.at(-1)?.stage, "validating")
  assert.ok(events.every(isPdfJobEvent))
})

test("a second merge uses the new order, including same-named sources", async () => {
  const first = { id: "A", file: await pdfFixture("invoice.pdf", ["FIRST"], 220) }
  const second = { id: "B", file: await pdfFixture("invoice.pdf", ["SECOND"], 350) }
  for (const sources of [[first, second], [second, first]]) {
    const result = await executePdfJob(request(sources), () => {})
    if (result.operation !== "pdf.merge") throw new Error("Wrong result")
    const output = await PDFDocument.load(await result.artifact.blob.arrayBuffer())
    assert.deepEqual(output.getPages().map((page) => page.getWidth()), sources[0].id === "A" ? [220, 350] : [350, 220])
    assert.deepEqual(result.artifact.sourceIds, sources.map((source) => source.id))
  }
})

test("inspection returns partial success without discarding originals", async () => {
  const good = { id: "good", file: await pdfFixture("good.pdf", ["GOOD"]) }
  const bad = { id: "bad", file: new File(["not a PDF"], "bad.pdf", { type: "application/pdf" }) }
  const result = await executePdfJob(request([good, bad], "pdf.inspect"), () => {})
  if (result.operation !== "pdf.inspect") throw new Error("Wrong result")
  assert.deepEqual(result.inspections[0], { id: "good", status: "ready", pageCount: 1 })
  assert.equal(result.inspections[1].status, "error")
  if (result.inspections[1].status === "error") assert.equal(result.inspections[1].error.code, "INVALID_PDF")
  assert.equal(await bad.file.text(), "not a PDF")
})

test("a malformed source fails merge with an actionable error", async () => {
  const sources = [
    { id: "good", file: await pdfFixture("good.pdf", ["GOOD"]) },
    { id: "bad", file: new File(["bad"], "broken.pdf", { type: "application/pdf" }) },
  ]
  await assert.rejects(executePdfJob(request(sources), () => {}), (error: unknown) => error instanceof DocumentJobError && error.code === "INVALID_PDF" && error.message.includes("broken.pdf"))
})

test("validate count, type, empty file and duplicate identities before parsing", () => {
  const source = { id: "A", file: new File(["pdf"], "a.pdf") }
  assert.throws(() => validatePdfJobRequest(request([source])), /at least 2/)
  assert.throws(() => validatePdfSources([source, source]), /selected files/)
  assert.throws(() => validatePdfSources([{ id: "empty", file: new File([], "empty.pdf") }]), /empty/)
  assert.throws(() => validatePdfSources([{ id: "text", file: new File(["x"], "x.txt") }]), /Only PDF/)
  assert.throws(() => validatePdfSources(Array.from({ length: 31 }, (_, index) => ({ ...source, id: String(index) }))), /30 PDFs/)
  assert.doesNotThrow(() => validatePdfSources([source, { ...source, id: "B" }]))
})

test("validate aggregate and individual sizes without allocating giant fixtures", () => {
  class SizedFile extends File {
    declaredSize: number
    constructor(size: number) { super(["pdf"], "size.pdf"); this.declaredSize = size }
    get size() { return this.declaredSize }
  }
  assert.throws(() => validatePdfSources([{ id: "A", file: new SizedFile(PDF_LIMITS.maximumFileBytes + 1) }]), /250 MB/)
  assert.throws(() => validatePdfSources([0, 1, 2].map((id) => ({ id: String(id), file: new SizedFile(200 * 1024 * 1024) }))), /500 MB/)
})

test("reject unknown protocol versions and malformed progress/results", () => {
  assert.throws(() => validatePdfJobRequest({ version: 2, jobId: "A", sessionId: "S", revision: 1, operation: "pdf.inspect", sources: [] }), /not supported/)
  assert.throws(() => validatePdfJobRequest(null), /not supported/)
  const identity = { jobId: "J", sessionId: "S", revision: 1 }
  assert.equal(isPdfJobEvent({ ...identity, kind: "progress", stage: "reading", completed: 3, total: 2 }), false)
  assert.equal(isPdfJobEvent({ ...identity, kind: "complete", operation: "pdf.merge", artifact: { blob: new Blob([]) } }), false)
})

test("rotate adds the angle to each page, keeping size, text and naming", async () => {
  const events: PdfProgress[] = []
  const { artifact, output } = await rotated(await pdfFixture("scan.pdf", ["ONE", "TWO"], 240, [0, 90]), 90, events)
  assert.deepEqual(output.getPages().map((page) => page.getRotation().angle), [90, 180])
  assert.equal(output.getPageCount(), 2)
  assert.deepEqual(output.getPages().map((page) => page.getWidth()), [240, 250])
  for (const [index, label] of ["ONE", "TWO"].entries()) {
    assert.ok(pageOperators(output.getPage(index)).includes(Buffer.from(label).toString("hex").toUpperCase()))
  }
  assert.equal(artifact.fileName, "scan-rotated.pdf")
  assert.equal(artifact.pageCount, 2)
  assert.deepEqual(artifact.sourceIds, ["A"])
  assert.equal(events.at(-1)?.stage, "validating")
  assert.ok(events.some((event) => event.stage === "rotating" && event.completed === 2 && event.total === 2))
  assert.ok(events.every(isPdfJobEvent))
})

test("rotate wraps around 360 degrees", async () => {
  assert.deepEqual((await rotated(await pdfFixture("a.pdf", ["A"], 240, 180), 270)).output.getPages().map((page) => page.getRotation().angle), [90])
  assert.deepEqual((await rotated(await pdfFixture("a.pdf", ["A"]), 180)).output.getPages().map((page) => page.getRotation().angle), [180])
})

test("rotate keeps document metadata", async () => {
  const { output } = await rotated(await pdfFixture("report.pdf", ["A"], 240, 0, "Quarterly report"), 90)
  assert.equal(output.getTitle(), "Quarterly report")
})

test("rotate rejects unsupported requests and malformed PDFs", async () => {
  const file = await pdfFixture("a.pdf", ["A"])
  const sources = [{ id: "A", file }, { id: "B", file }]
  const hasCode = (code: string, message: RegExp) => (error: unknown) => error instanceof DocumentJobError && error.code === code && message.test(error.message)
  await assert.rejects(executePdfJob(rotateRequest(sources, 90), () => {}), hasCode("INVALID_REQUEST", /one PDF at a time/))
  await assert.rejects(executePdfJob(rotateRequest(sources.slice(0, 1), 45), () => {}), hasCode("INVALID_REQUEST", /90°/))
  await assert.rejects(executePdfJob(rotateRequest(sources.slice(0, 1), undefined), () => {}), hasCode("INVALID_REQUEST", /90°/))
  const broken = [{ id: "A", file: new File(["bad"], "broken.pdf", { type: "application/pdf" }) }]
  await assert.rejects(executePdfJob(rotateRequest(broken, 90), () => {}), hasCode("INVALID_PDF", /broken\.pdf/))
})

test("rotate completion events need a non-empty PDF artifact", () => {
  const identity = { jobId: "J", sessionId: "S", revision: 1 }
  const artifact = (blob: Blob) => ({ blob, fileName: "a-rotated.pdf", pageCount: 1, sourceIds: ["A"] })
  assert.equal(isPdfJobEvent({ ...identity, kind: "complete", operation: "pdf.rotate", artifact: artifact(new Blob(["pdf"], { type: "application/pdf" })) }), true)
  assert.equal(isPdfJobEvent({ ...identity, kind: "complete", operation: "pdf.rotate", artifact: artifact(new Blob([], { type: "application/pdf" })) }), false)
})
