import assert from "node:assert/strict"
import { test } from "node:test"

import { listOf, plural } from "../../lib/text/count.ts"
import { DEFAULT_PAGE_TOOL_OPTIONS, outputDetail } from "../../features/page-management/model/page-tool-request.ts"
import { createMergeState, mergeSessionReducer } from "../../features/merge-pdfs/model/merge-session.ts"

test("counts read naturally for one and for many", () => {
  assert.equal(plural(1, "page"), "1 page")
  assert.equal(plural(0, "page"), "0 pages")
  assert.equal(plural(3, "copy", "copies"), "3 copies")
  assert.equal(listOf(["a"]), "a")
  assert.equal(listOf(["a", "b", "c"]), "a, b and c")
})

test("a one-page result says 1 page, not 1 pages", () => {
  const artifact = { blob: new Blob(["pdf"]), fileName: "out.pdf", pageCount: 1, sourceIds: ["a"] }
  for (const tool of ["organize-pages", "alternate-mix", "flip-mirror"] as const) {
    assert.doesNotMatch(outputDetail(tool, DEFAULT_PAGE_TOOL_OPTIONS, artifact, []), /\b1 pages\b/, tool)
  }
  const started = mergeSessionReducer(createMergeState(), { type: "add", sources: [{ id: "a", file: new File(["a"], "a.pdf"), pageCount: 1 }] })
  const job = { version: 1 as const, jobId: "j", sessionId: "s", revision: started.revision, operation: "pdf.merge" as const, sources: started.sources }
  const merged = mergeSessionReducer(mergeSessionReducer(started, { type: "start", request: job }), { type: "complete", event: { ...job, kind: "complete", operation: "pdf.merge", artifact } })
  assert.equal(merged.notice, "1 page merged in the displayed order.")
})
