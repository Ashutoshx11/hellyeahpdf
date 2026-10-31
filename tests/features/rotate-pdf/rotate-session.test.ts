import assert from "node:assert/strict"
import { test } from "node:test"

import type { PdfJobRequest, PdfJobResult } from "../../../lib/document-runtime/contracts.ts"
import { createRotateState, rotateSessionReducer, type RotateState } from "../../../features/rotate-pdf/model/rotate-session.ts"

function readyState() {
  return rotateSessionReducer(createRotateState(), { type: "select", source: { id: "A", file: new File(["A"], "scan.pdf"), pageCount: 3 } })
}

function request(state: RotateState, operation: "pdf.inspect" | "pdf.rotate" = "pdf.rotate", jobId = "job-1"): PdfJobRequest {
  const base = { version: 1 as const, jobId, sessionId: "session-1", revision: state.revision, sources: [state.source!] }
  return operation === "pdf.rotate" ? { ...base, operation, rotation: state.angle } : { ...base, operation }
}

function complete(job: PdfJobRequest, pageCount = 3): PdfJobResult {
  return { jobId: job.jobId, sessionId: job.sessionId, revision: job.revision, kind: "complete", operation: "pdf.rotate", artifact: { blob: new Blob(["pdf"], { type: "application/pdf" }), fileName: "scan-rotated.pdf", pageCount, sourceIds: ["A"] } }
}

function rotatedState() {
  const state = readyState()
  const job = request(state)
  return rotateSessionReducer(rotateSessionReducer(state, { type: "start", request: job }), { type: "complete", event: complete(job) })
}

test("rotation completion stores the artifact and reports the angle and page count", () => {
  const state = rotatedState()
  assert.equal(state.output?.fileName, "scan-rotated.pdf")
  assert.equal(state.output?.revision, state.revision)
  assert.equal(state.notice, "3 pages rotated 90° clockwise.")
  assert.equal(state.job, null)
  const single = readyState()
  const job = request(rotateSessionReducer(single, { type: "angle", angle: 270 }))
  const done = rotateSessionReducer(rotateSessionReducer(rotateSessionReducer(single, { type: "angle", angle: 270 }), { type: "start", request: job }), { type: "complete", event: complete(job, 1) })
  assert.equal(done.notice, "1 page rotated 270° clockwise.")
})

test("changing the angle clears the old output and advances the revision", () => {
  const state = rotatedState()
  const changed = rotateSessionReducer(state, { type: "angle", angle: 180 })
  assert.equal(changed.angle, 180)
  assert.equal(changed.output, null)
  assert.equal(changed.notice, null)
  assert.equal(changed.revision, state.revision + 1)
})

test("choosing the same angle keeps the result and revision", () => {
  const state = rotatedState()
  assert.equal(rotateSessionReducer(state, { type: "angle", angle: 90 }), state)
})

test("replacing or clearing the file invalidates prior output", () => {
  const state = rotatedState()
  const replaced = rotateSessionReducer(state, { type: "select", source: { id: "B", file: new File(["B"], "other.pdf"), pageCount: null } })
  assert.equal(replaced.source?.id, "B")
  assert.equal(replaced.output, null)
  assert.equal(replaced.revision, state.revision + 1)
  const cleared = rotateSessionReducer(state, { type: "clear" })
  assert.equal(cleared.source, null)
  assert.equal(cleared.output, null)
})

test("file and angle changes are locked while work runs; cancel keeps the file", () => {
  const state = readyState()
  const job = request(state)
  const running = rotateSessionReducer(state, { type: "start", request: job })
  assert.equal(rotateSessionReducer(running, { type: "angle", angle: 180 }), running)
  assert.equal(rotateSessionReducer(running, { type: "clear" }), running)
  assert.equal(rotateSessionReducer(running, { type: "select", source: { id: "B", file: new File(["B"], "b.pdf"), pageCount: null } }), running)
  const cancelled = rotateSessionReducer(running, { type: "cancel", job })
  assert.equal(cancelled.source, state.source)
  assert.equal(cancelled.job, null)
  assert.equal(cancelled.notice, "Cancelled. Your file is still selected. Retry reading or rotate when ready.")
  assert.equal(rotateSessionReducer(cancelled, { type: "complete", event: complete(job) }), cancelled)
})

test("stale starts, progress, failures and completions are ignored", () => {
  const state = readyState()
  const old = request(state)
  const stale = rotateSessionReducer(state, { type: "angle", angle: 180 })
  assert.equal(rotateSessionReducer(stale, { type: "start", request: old }), stale)
  const newer = request(state, "pdf.rotate", "job-2")
  const running = rotateSessionReducer(state, { type: "start", request: newer })
  assert.equal(rotateSessionReducer(running, { type: "failure", job: old, error: { code: "WORKER_FAILED", message: "late" } }), running)
  assert.equal(rotateSessionReducer(running, { type: "progress", event: { ...old, kind: "progress", stage: "saving" } }), running)
  assert.equal(rotateSessionReducer(running, { type: "complete", event: complete(old) }), running)
})

test("a cancelled inspection can be retried and then reads the page count", () => {
  let state = rotateSessionReducer(createRotateState(), { type: "select", source: { id: "A", file: new File(["pdf"], "a.pdf"), pageCount: null } })
  const job = request(state, "pdf.inspect")
  state = rotateSessionReducer(rotateSessionReducer(state, { type: "start", request: job }), { type: "cancel", job })
  assert.equal(state.source?.pageCount, null)
  const retry = request(state, "pdf.inspect", "retry")
  state = rotateSessionReducer(rotateSessionReducer(state, { type: "start", request: retry }), { type: "complete", event: { ...retry, kind: "complete", operation: "pdf.inspect", inspections: [{ id: "A", status: "ready", pageCount: 2, signatures: 0 }] } })
  assert.equal(state.source?.pageCount, 2)
  assert.equal(state.error, null)
  assert.equal(state.notice, "PDF read locally. Choose an angle, then rotate.")
})

test("an inspection error stays on the source and asks for another file", () => {
  const initial = rotateSessionReducer(createRotateState(), { type: "select", source: { id: "A", file: new File(["pdf"], "a.pdf"), pageCount: null } })
  const job = request(initial, "pdf.inspect")
  const state = rotateSessionReducer(rotateSessionReducer(initial, { type: "start", request: job }), {
    type: "complete", event: { ...job, kind: "complete", operation: "pdf.inspect", inspections: [{ id: "A", status: "error", error: { code: "INVALID_PDF", message: "Bad input" } }] },
  })
  assert.equal(state.source?.pageCount, null)
  assert.equal(state.source?.error?.code, "INVALID_PDF")
  assert.equal(state.error, "This PDF needs attention. Choose another file or retry reading.")
})
