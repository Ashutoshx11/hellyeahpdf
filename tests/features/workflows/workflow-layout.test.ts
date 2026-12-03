import assert from "node:assert/strict"
import { test } from "node:test"

import { TEMPLATES } from "../../../lib/workflow/catalog.ts"
import { starterGraph } from "../../../features/workflows/model/graph.ts"
import { COLUMN_PITCH, flowOrder, planGrid, viewOf } from "../../../features/workflows/model/layout.ts"
import { fromTemplate } from "../../../features/workflows/model/storage.ts"

const READABLE = 11 / 13
const heightsOf = (ids: string[]) => Object.fromEntries(ids.map((id) => [id, 100]))

test("nodes are laid out in reading order, each after the nodes that feed it", () => {
  const graph = starterGraph()
  const reversed = { ...graph, nodes: [...graph.nodes].reverse() }
  assert.deepEqual(flowOrder(reversed), ["input", "merge", "compress", "output"])
})

test("a fresh workflow opens in the widest grid that is readable on the canvas", () => {
  const graph = starterGraph()
  const heights = heightsOf(graph.nodes.map((node) => node.id))
  // A wide canvas: one row.
  assert.equal(planGrid(graph, heights, { width: 1150, height: 780 }, READABLE)?.columns, 4)
  // A laptop canvas: rows of two (never three and one).
  assert.equal(planGrid(graph, heights, { width: 960, height: 690 }, READABLE)?.columns, 2)
  // A phone: one column, every node readable.
  const phone = planGrid(graph, heights, { width: 373, height: 700 }, READABLE)!
  assert.equal(phone.columns, 1)
  assert.ok(phone.zoom >= READABLE)
  assert.deepEqual(Object.values(phone.positions).map((position) => position.x), [0, 0, 0, 0])
  // Too small for any grid at a readable size: the closest one, shown from its start.
  const short = planGrid(graph, heights, { width: 373, height: 300 }, READABLE)!
  assert.equal(short.fits, false)
  assert.equal(short.columns, 1)
  assert.deepEqual(viewOf(short.box, { width: 373, height: 300 }, READABLE), { zoom: READABLE, x: 56 + (373 - 56 - 24 - 236 * READABLE) / 2, y: 24 })
})

test("five nodes go in balanced rows", () => {
  const graph = fromTemplate(TEMPLATES.find((template) => template.id === "scan-cleanup")!)
  const plan = planGrid(graph, heightsOf(graph.nodes.map((node) => node.id)), { width: 1100, height: 400 }, READABLE)!
  assert.equal(plan.columns, 3)
  assert.equal(Math.max(...Object.values(plan.positions).map((position) => position.x)), 2 * COLUMN_PITCH)
})
