import assert from "node:assert/strict"
import { test } from "node:test"

import { typicalPageZoom } from "../../../features/edit-pdf/model/opening-view.ts"

test("one extremely wide page doesn't set the zoom for the rest", () => {
  // A4, A4 landscape, legal, a small square and a 14400 pt banner in a 1000 px viewer.
  assert.equal(typicalPageZoom([595, 842, 612, 200, 14400], 1000), 1)
  assert.equal(typicalPageZoom([595, 14400, 595], 400), 400 / 595)
})

test("documents whose widest page still fits at the minimum zoom keep the editor's own fit", () => {
  assert.equal(typicalPageZoom([595, 2384], 1000), null)
  assert.equal(typicalPageZoom([595, 595], 1000), null)
  assert.equal(typicalPageZoom([], 1000), null)
})
