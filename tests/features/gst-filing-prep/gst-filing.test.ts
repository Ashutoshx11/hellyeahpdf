import assert from "node:assert/strict"
import { test } from "node:test"

import { filingOutputs } from "../../../features/gst-filing-prep/model/gst-filing.ts"
import type { FilingArtifact } from "../../../lib/document-runtime/contracts.ts"

function part(size: number, pageCount: number, firstPage: number, withinLimit: boolean): FilingArtifact {
  return { blob: new Blob([new Uint8Array(size)], { type: "application/pdf" }), fileName: "part.pdf", pageCount, sourceIds: ["A"], withinLimit, firstPage }
}

test("fit results name the page that can't reach the limit", () => {
  const parts = [part(4_000_000, 3, 1, true), part(6_500_000, 1, 4, false), part(7_000_000, 5, 5, false)]
  assert.deepEqual(filingOutputs("single", parts, 0, "fit").map((output) => output.detail), [
    "Ready for portal upload",
    "Page 4 is 6.2 MB even at the lowest readable quality. Rescan it at a lower resolution, or in black and white.",
    "Over the limit. Turn on “Split oversized result”.",
  ])
})

test("fixed levels keep their wording, and annexures keep the label count", () => {
  const parts = [part(6_500_000, 1, 2, false), part(7_000_000, 4, 1, false)]
  assert.deepEqual(filingOutputs("single", parts, 0, "balanced").map((output) => output.detail), ["Single page exceeds the selected portal limit", "Exceeds the selected portal limit"])
  assert.equal(filingOutputs("annexure", [parts[0]], 2, "fit")[0].detail, "2 labelled pages · page 2 is 6.2 MB even at the lowest readable quality. Rescan it at a lower resolution, or in black and white.")
})
