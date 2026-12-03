import assert from "node:assert/strict"
import { test } from "node:test"

import { addAsset, addLayer, createDocument, createImageLayer, createShapeLayer, createTextLayer, updateLayer, type EditorDocument, type Layer, type TextLayer } from "../../../features/image-editor/model/document.ts"
import {
  alignLayers, distributeLayers, duplicateLayers, groupBox, groupScale, marqueeHits, moveLayers, orderedIds, rectFrom, removeLayers, scaleLayers, toggleId,
} from "../../../features/image-editor/model/selection.ts"
import { bounds } from "../../../features/image-editor/model/transform.ts"

/** Three 100 × 50 rectangles at x 0, 200 and 500 (y 10, 100, 40), plus a text layer. */
function setup() {
  let doc = createDocument(800, 400)
  const place = (x: number, y: number) => {
    const layer = { ...createShapeLayer(doc, "rect"), x, y, width: 100, height: 50 }
    doc = addLayer(doc, layer)
    return layer.id
  }
  const a = place(0, 10)
  const b = place(200, 100)
  const c = place(500, 40)
  const text = { ...createTextLayer(doc, "Hi"), x: 300, y: 300, width: 200, height: 48, fontSize: 40 } as TextLayer
  doc = addLayer(doc, text)
  return { doc, a, b, c, t: text.id }
}

const layer = (doc: EditorDocument, id: string) => doc.layers.find((item) => item.id === id) as Layer
const box = (doc: EditorDocument, id: string) => bounds(layer(doc, id))

test("selection basics: toggling, document order, marquee hits only visible unlocked layers it touches", () => {
  const { doc, a, b, c, t } = setup()
  assert.deepEqual(toggleId([a], b), [a, b])
  assert.deepEqual(toggleId([a, b], a), [b])
  assert.deepEqual(orderedIds(doc, [c, "gone", a]), [a, c])
  assert.deepEqual(rectFrom({ x: 50, y: 80 }, { x: 10, y: 20 }), { x: 10, y: 20, width: 40, height: 60 })
  assert.deepEqual(marqueeHits(doc, rectFrom({ x: 50, y: 0 }, { x: 250, y: 120 })), [a, b])
  // Touching an edge counts; a hidden or locked layer never does.
  assert.deepEqual(marqueeHits(doc, { x: 300, y: 120, width: 300, height: 300 }), [b, t])
  const hidden = updateLayer(updateLayer(doc, a, { visible: false }), b, { locked: true })
  assert.deepEqual(marqueeHits(hidden, { x: -10, y: -10, width: 400, height: 400 }), [t])
})

test("moving several layers moves the unlocked ones by the same amount", () => {
  const { doc, a, b, c } = setup()
  const locked = updateLayer(doc, c, { locked: true })
  const moved = moveLayers(locked, [a, b, c], 15.5, -5)
  assert.deepEqual([layer(moved, a).x, layer(moved, a).y], [15.5, 5])
  assert.deepEqual([layer(moved, b).x, layer(moved, b).y], [215.5, 95])
  assert.deepEqual([layer(moved, c).x, layer(moved, c).y], [500, 40])
  assert.equal(moveLayers(doc, [a], 0, 0), doc)
  assert.equal(moveLayers(locked, [c], 10, 10), locked)
})

test("scaling a group keeps the opposite corner fixed, scales every box and font, keeps line thickness", () => {
  const { a, b, t, ...rest } = setup()
  let doc = rest.doc
  const line = { ...createShapeLayer(doc, "line"), x: 0, y: 200, width: 100, height: 4, strokeWidth: 4 }
  doc = addLayer(doc, line)
  const ids = [a, b, t, line.id]
  const start = groupBox(doc.layers.filter((item) => ids.includes(item.id)))
  assert.deepEqual(start, { x: 0, y: 10, width: 500, height: 338 })
  // Dragging the south-east corner from (500, 348) to (1000, 400): the larger change wins, ×2.
  const scale = groupScale(start, "se", { x: 1000, y: 400 })
  assert.equal(scale, 2)
  const scaled = scaleLayers(doc, ids, start, "se", scale)
  assert.deepEqual(groupBox(scaled.layers.filter((item) => ids.includes(item.id) && item.id !== line.id)), { x: 0, y: 10, width: 1000, height: 676 })
  assert.deepEqual([layer(scaled, b).x, layer(scaled, b).y, layer(scaled, b).width, layer(scaled, b).height], [400, 190, 200, 100])
  assert.equal((layer(scaled, t) as TextLayer).fontSize, 80)
  assert.equal(layer(scaled, line.id).height, 4)
  assert.equal(layer(scaled, line.id).width, 200)
  // From the north-west corner, the south-east one stays.
  const shrunk = scaleLayers(doc, ids, start, "nw", groupScale(start, "nw", { x: 250, y: 179 }))
  const after = groupBox(shrunk.layers.filter((item) => [a, b, t].includes(item.id)))
  assert.ok(Math.abs(after.x + after.width - 500) < 0.02 && Math.abs(after.y + after.height - 348) < 0.02)
  assert.ok(Math.abs(after.width - 250) < 0.02)
  // Never smaller than a few pixels, even dragged past the fixed corner.
  assert.ok(groupScale(start, "se", { x: -1000, y: -1000 }) > 0)
})

test("delete and duplicate act on every selected layer; locked ones are kept, and copies sit above their originals", () => {
  const { a, b, c, ...rest } = setup()
  let doc = rest.doc
  doc = addAsset(doc, "img-x", { name: "x.png", type: "image/png", width: 10, height: 10 })
  const image = createImageLayer(doc, "img-x", doc.assets["img-x"])
  doc = addLayer(doc, image)
  const locked = updateLayer(doc, c, { locked: true })
  const removed = removeLayers(locked, [a, c, image.id])
  assert.deepEqual(removed.layers.map((item) => item.id), [b, c, ...removed.layers.slice(2).map((item) => item.id)])
  assert.equal(removed.layers.some((item) => item.id === a || item.id === image.id), false)
  assert.deepEqual(removed.assets, {})

  const copies = duplicateLayers(doc, [c, a])
  assert.equal(copies.ids.length, 2)
  const order = copies.doc.layers.map((item) => item.id)
  assert.equal(order.indexOf(copies.ids[0]), order.indexOf(a) + 1)
  assert.equal(order.indexOf(copies.ids[1]), order.indexOf(c) + 1)
  assert.deepEqual([layer(copies.doc, copies.ids[0]).x, layer(copies.doc, copies.ids[0]).y], [20, 30])
})

test("align to the selection's edges and centres, or to the canvas for one layer; turned layers align by their bounds", () => {
  const { doc, a, b, c } = setup()
  const ids = [a, b, c]
  const left = alignLayers(doc, ids, "left")
  assert.deepEqual(ids.map((id) => layer(left, id).x), [0, 0, 0])
  const right = alignLayers(doc, ids, "right")
  assert.deepEqual(ids.map((id) => layer(right, id).x), [500, 500, 500])
  const center = alignLayers(doc, ids, "center")
  assert.deepEqual(ids.map((id) => layer(center, id).x), [250, 250, 250])
  const top = alignLayers(doc, ids, "top")
  assert.deepEqual(ids.map((id) => layer(top, id).y), [10, 10, 10])
  const bottom = alignLayers(doc, ids, "bottom")
  assert.deepEqual(ids.map((id) => layer(bottom, id).y), [100, 100, 100])
  const middle = alignLayers(doc, ids, "middle")
  assert.deepEqual(ids.map((id) => layer(middle, id).y), [55, 55, 55])
  // One layer: to the canvas (800 × 400).
  const alone = alignLayers(doc, [b], "right")
  assert.equal(layer(alone, b).x, 700)
  assert.equal(layer(alignLayers(doc, [b], "middle"), b).y, 175)
  // A layer turned 90° is 50 wide as drawn: its bounds line up.
  const turned = updateLayer(doc, b, { rotation: 90 })
  const lined = alignLayers(turned, [a, b], "left")
  assert.ok(Math.abs(box(lined, b).x - 0) < 1e-9)
  // Locked layers stay where they are.
  const locked = alignLayers(updateLayer(doc, c, { locked: true }), ids, "left")
  assert.equal(layer(locked, c).x, 500)
})

test("distribute leaves the outer two and makes the gaps between boxes equal", () => {
  const { doc, a, b, c } = setup()
  // Across: boxes at 0–100, 200–300, 500–600 → the middle one moves to 250–350 (gaps of 150).
  const across = distributeLayers(doc, [c, a, b], "x")
  assert.deepEqual([layer(across, a).x, layer(across, b).x, layer(across, c).x], [0, 250, 500])
  // Down, sorted by centre: a (10–60), c (40–90), b (100–150) → c moves so the gaps are equal.
  const down = distributeLayers(doc, [a, b, c], "y")
  assert.equal(layer(down, a).y, 10)
  assert.equal(layer(down, b).y, 100)
  assert.equal(layer(down, c).y, 55)
  // Fewer than three: nothing changes.
  assert.equal(distributeLayers(doc, [a, b], "x"), doc)
})
