import assert from "node:assert/strict"
import { test } from "node:test"

import type { PdfJobRequest, PdfJobResult } from "../../../lib/document-runtime/contracts.ts"
import { createMergeState, mergeSessionReducer, type MergeState } from "../../../features/merge-pdfs/model/merge-session.ts"

function readyState() {
  return mergeSessionReducer(createMergeState(), { type: "add", sources: ["A", "B"].map((id) => ({ id, file: new File([id], "same.pdf"), pageCount: 1 })) })
}

function request(state: MergeState, operation: "pdf.inspect" | "pdf.merge" = "pdf.merge"): PdfJobRequest {
  return { version: 1, jobId: "job-1", sessionId: "session-1", revision: state.revision, operation, sources: state.sources }
}

function complete(job: PdfJobRequest): PdfJobResult {
  return { ...job, kind: "complete", operation: "pdf.merge", artifact: { blob: new Blob(["pdf"], { type: "application/pdf" }), fileName: "merged.pdf", pageCount: 2, sourceIds: job.sources.map((source) => source.id) } }
}

function mergedState() {
  const state = readyState()
  const job = request(state)
  return mergeSessionReducer(mergeSessionReducer(state, { type: "start", request: job }), { type: "complete", event: complete(job) })
}

test("reorder clears the old download and advances the input revision", () => {
  const state = mergedState()
  assert.ok(state.output)
  const moved = mergeSessionReducer(state, { type: "move", id: "A", direction: 1 })
  assert.deepEqual(moved.sources.map((source) => source.id), ["B", "A"])
  assert.equal(moved.output, null)
  assert.equal(moved.notice, null)
  assert.equal(moved.revision, state.revision + 1)
})

test("adding and removing files invalidate prior output", () => {
  const state = mergedState()
  assert.equal(mergeSessionReducer(state, { type: "remove", id: "A" }).output, null)
  assert.equal(mergeSessionReducer(state, { type: "add", sources: [{ id: "C", file: new File(["C"], "c.pdf"), pageCount: null }] }).output, null)
})

test("file mutations are locked while work runs; cancel preserves originals", () => {
  const state = readyState()
  const job = request(state)
  const running = mergeSessionReducer(state, { type: "start", request: job })
  assert.equal(mergeSessionReducer(running, { type: "remove", id: "A" }), running)
  assert.equal(mergeSessionReducer(running, { type: "move", id: "A", direction: 1 }), running)
  assert.equal(mergeSessionReducer(running, { type: "add", sources: [] }), running)
  const cancelled = mergeSessionReducer(running, { type: "cancel", job })
  assert.equal(cancelled.sources, state.sources)
  assert.equal(cancelled.job, null)
  assert.match(cancelled.notice!, /Cancelled/)
  assert.equal(mergeSessionReducer(cancelled, { type: "complete", event: complete(job) }), cancelled)
})

test("obsolete progress and failures cannot overwrite a newer job", () => {
  const state = readyState()
  const old = request(state)
  const newer = { ...old, jobId: "job-2" }
  const running = mergeSessionReducer(state, { type: "start", request: newer })
  assert.equal(mergeSessionReducer(running, { type: "failure", job: old, error: { code: "WORKER_FAILED", message: "late" } }), running)
  assert.equal(mergeSessionReducer(running, { type: "progress", event: { ...old, kind: "progress", stage: "saving" } }), running)
  assert.equal(mergeSessionReducer(running, { type: "complete", event: complete(old) }), running)
})

test("cancelled inspection keeps files available for reading retry", () => {
  let state = mergeSessionReducer(createMergeState(), { type: "add", sources: [{ id: "A", file: new File(["pdf"], "a.pdf"), pageCount: null }] })
  const job = request(state, "pdf.inspect")
  state = mergeSessionReducer(state, { type: "start", request: job })
  state = mergeSessionReducer(state, { type: "cancel", job })
  assert.equal(state.sources[0].pageCount, null)
  const retry = { ...job, jobId: "retry" }
  state = mergeSessionReducer(state, { type: "start", request: retry })
  state = mergeSessionReducer(state, { type: "complete", event: { ...retry, kind: "complete", operation: "pdf.inspect", inspections: [{ id: "A", status: "ready", pageCount: 2, signatures: 0 }] } })
  assert.equal(state.sources[0].pageCount, 2)
  assert.equal(state.error, null)
})

test("inspection errors stay attached to their source, not another same-named file", () => {
  const initial = readyState()
  const job = request(initial, "pdf.inspect")
  const state = mergeSessionReducer(mergeSessionReducer(initial, { type: "start", request: job }), {
    type: "complete", event: { ...job, kind: "complete", operation: "pdf.inspect", inspections: [
      { id: "A", status: "error", error: { code: "INVALID_PDF", message: "Bad input" } },
      { id: "B", status: "ready", pageCount: 2, signatures: 0 },
    ] },
  })
  assert.equal(state.sources[0].pageCount, null)
  assert.equal(state.sources[0].error?.code, "INVALID_PDF")
  assert.equal(state.sources[1].pageCount, 2)
  assert.equal(state.sources[1].error, undefined)
})

test("an unlocked source keeps its place and identity, and stale output is cleared", () => {
  let state = mergedState()
  state = mergeSessionReducer(state, { type: "add", sources: [{ id: "C", file: new File(["locked"], "locked.pdf"), pageCount: null, error: { code: "PASSWORD_PROTECTED", message: "locked" } }] })
  const revision = state.revision
  const opened = new File(["opened"], "locked.pdf", { type: "application/pdf" })
  state = mergeSessionReducer(state, { type: "unlocked", id: "C", file: opened, pageCount: 4 })
  assert.deepEqual(state.sources.map((source) => [source.id, source.pageCount, source.error ?? null]), [["A", 1, null], ["B", 1, null], ["C", 4, null]])
  assert.equal(state.sources[2].file, opened)
  assert.equal(state.revision, revision + 1)
  assert.equal(state.output, null)
  assert.match(state.notice ?? "", /Unlocked locally/)

  const job = request(state)
  const running = mergeSessionReducer(state, { type: "start", request: job })
  assert.equal(mergeSessionReducer(running, { type: "unlocked", id: "C", file: opened, pageCount: 4 }), running, "ignored while a job runs")
  assert.equal(mergeSessionReducer(state, { type: "unlocked", id: "missing", file: opened, pageCount: 1 }), state)
})

test("files left out of a selection are reported until the list changes or a merge starts", () => {
  const added = mergeSessionReducer(createMergeState(), { type: "add", sources: [{ id: "A", file: new File(["A"], "a.pdf"), pageCount: null }], rejected: "“empty.pdf” is empty." })
  assert.deepEqual(added.sources.map((source) => source.id), ["A"])
  assert.equal(added.rejected, "“empty.pdf” is empty.")
  // Reading the files that were added keeps the message.
  assert.equal(mergeSessionReducer(added, { type: "start", request: request(added, "pdf.inspect") }).rejected, "“empty.pdf” is empty.")
  assert.equal(mergeSessionReducer(added, { type: "start", request: request(added) }).rejected, null)
  assert.equal(mergeSessionReducer(added, { type: "remove", id: "A" }).rejected, null)
})
