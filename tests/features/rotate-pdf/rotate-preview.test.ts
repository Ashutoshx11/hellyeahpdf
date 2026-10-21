import assert from "node:assert/strict"
import { test } from "node:test"

import { chooseRotatePreview, rotatePreviewSources, selectedRotatePreview } from "../../../features/rotate-pdf/model/rotate-preview.ts"
import { createRotateState, rotateSessionReducer, type RotateState } from "../../../features/rotate-pdf/model/rotate-session.ts"

function readyState() {
  return rotateSessionReducer(createRotateState(), { type: "select", source: { id: "A", file: new File(["A"], "scan.pdf"), pageCount: 2 } })
}

function withResult(state: RotateState, jobId = "result-1"): RotateState {
  return { ...state, output: { blob: new Blob([jobId]), jobId, sessionId: "session", revision: state.revision, pageCount: 2, sourceIds: ["A"], fileName: "scan-rotated.pdf" } }
}

test("the original is previewed by file name until a result exists", () => {
  const state = readyState()
  assert.deepEqual(rotatePreviewSources(state).map((source) => [source.key, source.title, source.kind]), [["A", "scan.pdf", "source"]])
  assert.equal(selectedRotatePreview(state, null)?.blob, state.source?.file)
})

test("a finished rotation lists the result first and selects the exact downloadable artifact", () => {
  const before = readyState()
  const originalChoice = chooseRotatePreview(before, "A")
  const rotated = withResult(before)
  assert.deepEqual(rotatePreviewSources(rotated).map((source) => source.title), ["Rotated PDF", "scan.pdf"])
  const preview = selectedRotatePreview(rotated, originalChoice)
  assert.equal(preview?.kind, "result")
  assert.equal(preview?.blob, rotated.output!.blob)
  assert.equal(selectedRotatePreview(rotated, chooseRotatePreview(rotated, "A"))?.kind, "source")
})

test("changing the angle removes the stale result preview", () => {
  const state = withResult(readyState())
  const choice = chooseRotatePreview(state, state.output!.jobId)
  const changed = rotateSessionReducer(state, { type: "angle", angle: 270 })
  assert.equal(rotatePreviewSources(changed).some((source) => source.kind === "result"), false)
  assert.equal(selectedRotatePreview(changed, choice)?.key, "A")
})

test("an unread file has no preview", () => {
  const state = { ...readyState(), source: { id: "A", file: new File(["A"], "scan.pdf"), pageCount: null } }
  assert.deepEqual(rotatePreviewSources(state), [])
  assert.equal(selectedRotatePreview(state, null), null)
})
