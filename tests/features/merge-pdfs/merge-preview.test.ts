import assert from "node:assert/strict"
import { test } from "node:test"

import { chooseMergePreview, mergePreviewSources, selectedMergePreview } from "../../../features/merge-pdfs/model/merge-preview.ts"
import { createMergeState, mergeSessionReducer, type MergeState } from "../../../features/merge-pdfs/model/merge-session.ts"

function sources() {
  return mergeSessionReducer(createMergeState(), { type: "add", sources: ["A", "B"].map((id) => ({ id, file: new File([id], "same.pdf"), pageCount: 1 })) })
}

function withResult(state: MergeState, jobId = "result-1"): MergeState {
  return { ...state, output: { blob: new Blob([jobId]), jobId, sessionId: "session", revision: state.revision, pageCount: 2, sourceIds: state.sources.map((source) => source.id), fileName: "merged.pdf" } }
}

test("original preview identity comes from source IDs, not duplicate filenames", () => {
  const state = sources()
  assert.equal(selectedMergePreview(state, null)?.blob, state.sources[0].file)
  const choice = chooseMergePreview(state, "B")
  assert.equal(selectedMergePreview(state, choice)?.blob, state.sources[1].file)
  assert.deepEqual(mergePreviewSources(state).map((source) => source.title), ["1. same.pdf", "2. same.pdf"])
})

test("a new merge selects the exact downloadable artifact, not a separately generated PDF", () => {
  const before = sources()
  const originalChoice = chooseMergePreview(before, "B")
  const merged = withResult(before)
  const preview = selectedMergePreview(merged, originalChoice)
  assert.equal(preview?.kind, "result")
  assert.equal(preview?.blob, merged.output!.blob)
  assert.equal(selectedMergePreview(merged, chooseMergePreview(merged, "B"))?.kind, "source")
  const newer = withResult(merged, "result-2")
  assert.equal(selectedMergePreview(newer, chooseMergePreview(merged, "B"))?.key, "result-2")
})

test("source mutations remove obsolete merged previews immediately", () => {
  const state = withResult(sources())
  const choice = chooseMergePreview(state, state.output!.jobId)
  const reordered = mergeSessionReducer(state, { type: "move", id: "A", direction: 1 })
  assert.equal(selectedMergePreview(reordered, choice)?.key, "B")
  assert.equal(mergePreviewSources(reordered).some((item) => item.kind === "result"), false)
  const removed = mergeSessionReducer(state, { type: "remove", id: "A" })
  assert.equal(selectedMergePreview(removed, choice)?.key, "B")
  assert.equal(selectedMergePreview(createMergeState(), choice), null)
  assert.equal(mergePreviewSources({ ...state, revision: state.revision + 1 }).some((item) => item.kind === "result"), false)
})

test("unread and failed PDFs do not open a renderer, and display positions remain accurate", () => {
  const state = sources()
  state.sources[0].pageCount = null
  assert.equal(mergePreviewSources(state).length, 1)
  assert.equal(mergePreviewSources(state)[0].title, "2. same.pdf")
  assert.equal(selectedMergePreview(state, chooseMergePreview(state, "A"))?.key, "B")
})
