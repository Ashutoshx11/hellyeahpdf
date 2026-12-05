import assert from "node:assert/strict"
import { test } from "node:test"

import {
  boxForCrop, cleanCrop, cropCanvas, cropLayer, cropOf, dragCropHandle, fullFrame, imageHandle, imagePoint, isFullCrop, layersBounds, moveCrop,
} from "../../../features/image-editor/model/crop.ts"
import { DOCUMENT_VERSION, addAsset, addLayer, createDocument, createImageLayer, createShapeLayer, duplicateLayer, updateLayer, type ImageLayer } from "../../../features/image-editor/model/document.ts"
import { HISTORY_LIMIT, createHistory, push, redo, undo } from "../../../lib/editing/history.ts"
import { PROJECT_VERSIONS, parseProject, serializeProject } from "../../../features/image-editor/model/project.ts"
import { toDocument } from "../../../features/image-editor/model/transform.ts"

const asset = { name: "photo.png", type: "image/png", width: 400, height: 200 }

/** A 400 × 200 image shown at half size (200 × 100) with its top-left corner at (100, 50). */
function setup(extra: Partial<ImageLayer> = {}) {
  let doc = addAsset(createDocument(600, 400), "img-a", asset)
  const layer = { ...createImageLayer(doc, "img-a", asset), x: 100, y: 50, width: 200, height: 100, ...extra } as ImageLayer
  doc = addLayer(doc, layer)
  return { doc, layer }
}

/** Boxes are kept to a thousandth of a pixel. */
const near = (actual: number, expected: number, label = "") => assert.ok(Math.abs(actual - expected) < 0.005, `${label} ${actual} ≠ ${expected}`)

test("crops are whole image pixels inside the image, at least one pixel; the whole image is no crop", () => {
  assert.deepEqual(cleanCrop({ x: -5, y: 10.4, width: 1000, height: 0 }, asset), { x: 0, y: 10, width: 400, height: 1 })
  assert.deepEqual(cleanCrop({ x: 450, y: 300 }, asset), { x: 399, y: 199, width: 1, height: 1 })
  assert.deepEqual(cleanCrop({ x: 100, width: Number.NaN }, asset), { x: 100, y: 0, width: 300, height: 200 })
  assert.equal(isFullCrop(cleanCrop({}, asset), asset), true)
  assert.deepEqual(cropOf(setup().layer, asset), { x: 0, y: 0, width: 400, height: 200 })
})

test("cropping keeps the part that stays in place, at the layer's scale", () => {
  const { layer } = setup()
  // The right half of the image: it was drawn at x 200–300.
  const patch = cropLayer(layer, asset, { x: 200, width: 200 })
  assert.deepEqual(patch, { x: 200, y: 50, width: 100, height: 100, crop: { x: 200, y: 0, width: 200, height: 200 } })
  const cropped = { ...layer, ...patch } as ImageLayer
  // The uncropped frame is where the layer was.
  const frame = fullFrame(cropped, asset)
  for (const [key, value] of Object.entries({ x: 100, y: 50, width: 200, height: 100 })) near(frame[key as "x"], value, key)
  // Back to the whole image: no crop is stored.
  const reset = cropLayer(cropped, asset, { x: 0, width: 400 })
  assert.deepEqual(reset, { x: 100, y: 50, width: 200, height: 100, crop: undefined })
})

test("cropping a turned and flipped layer keeps the kept part's corners where they were on the canvas", () => {
  for (const flips of [{ flipX: false, flipY: false }, { flipX: true, flipY: false }, { flipX: false, flipY: true }, { flipX: true, flipY: true }]) {
    const { layer } = setup({ rotation: 30, ...flips })
    const crop = { x: 40, y: 20, width: 120, height: 60 }
    const cropped = { ...layer, ...cropLayer(layer, asset, crop) } as ImageLayer
    // Image pixel (40, 20) is drawn at the same canvas point before and after.
    const frame = fullFrame(layer, asset)
    const before = imagePoint(frame, asset, layer, imageCorner(layer, 40, 20))
    near(before.x, 40, "round trip x")
    near(before.y, 20, "round trip y")
    const after = imageCorner(cropped, 40, 20, crop)
    const was = imageCorner(layer, 40, 20)
    near(after.x, was.x, `x ${JSON.stringify(flips)}`)
    near(after.y, was.y, `y ${JSON.stringify(flips)}`)
    // And the frame is unchanged by cropping.
    const again = fullFrame(cropped, asset)
    for (const key of ["x", "y", "width", "height", "rotation"] as const) near(again[key], frame[key], key)
  }
})

/** Where image pixel (px, py) is drawn on the canvas by this layer (showing `crop`). */
function imageCorner(layer: ImageLayer, px: number, py: number, crop = { x: 0, y: 0, width: asset.width, height: asset.height }) {
  const sx = layer.width / crop.width
  const sy = layer.height / crop.height
  let x = (px - crop.x) * sx - layer.width / 2
  let y = (py - crop.y) * sy - layer.height / 2
  if (layer.flipX) x = -x
  if (layer.flipY) y = -y
  return toDocument(layer, { x, y })
}

test("boxForCrop is fullFrame's inverse", () => {
  const { layer } = setup({ rotation: -45, flipX: true })
  const frame = fullFrame(layer, asset)
  const crop = { x: 10, y: 30, width: 90, height: 70 }
  const box = boxForCrop(frame, asset, crop, layer)
  const back = fullFrame({ ...layer, ...box, crop }, asset)
  for (const key of ["x", "y", "width", "height"] as const) assert.ok(Math.abs(back[key] - frame[key]) < 0.01, key)
})

test("crop handles move one edge or corner, stop at the image and a pixel short of the other side; Shift keeps the shape", () => {
  const start = { x: 100, y: 50, width: 200, height: 100 }
  assert.deepEqual(dragCropHandle(start, "w", { x: 20.4, y: 999 }, asset), { x: 20, y: 50, width: 280, height: 100 })
  assert.deepEqual(dragCropHandle(start, "w", { x: -50, y: 0 }, asset), { x: 0, y: 50, width: 300, height: 100 })
  assert.deepEqual(dragCropHandle(start, "w", { x: 500, y: 0 }, asset), { x: 299, y: 50, width: 1, height: 100 })
  assert.deepEqual(dragCropHandle(start, "se", { x: 350, y: 180 }, asset), { x: 100, y: 50, width: 250, height: 130 })
  assert.deepEqual(dragCropHandle(start, "se", { x: 999, y: 999 }, asset), { x: 100, y: 50, width: 300, height: 150 })
  assert.deepEqual(dragCropHandle(start, "n", { x: 0, y: 10 }, asset), { x: 100, y: 10, width: 200, height: 140 })
  // Shift on a corner: 2:1 kept, the smaller change wins.
  assert.deepEqual(dragCropHandle(start, "se", { x: 350, y: 200 }, asset, true), { x: 100, y: 50, width: 250, height: 125 })
  assert.deepEqual(dragCropHandle(start, "nw", { x: 200, y: 0 }, asset, true), { x: 200, y: 100, width: 100, height: 50 })
})

test("a flipped layer's handles act on the mirrored edge of the image", () => {
  assert.equal(imageHandle("w", { flipX: true, flipY: false }), "e")
  assert.equal(imageHandle("nw", { flipX: true, flipY: false }), "ne")
  assert.equal(imageHandle("nw", { flipX: false, flipY: true }), "sw")
  assert.equal(imageHandle("se", { flipX: true, flipY: true }), "nw")
  assert.equal(imageHandle("n", { flipX: true, flipY: false }), "n")
})

test("moving a crop keeps its size and stays inside the image", () => {
  const start = { x: 100, y: 50, width: 200, height: 100 }
  assert.deepEqual(moveCrop(start, 30.6, -10, asset), { x: 131, y: 40, width: 200, height: 100 })
  assert.deepEqual(moveCrop(start, 500, 500, asset), { x: 200, y: 100, width: 200, height: 100 })
  assert.deepEqual(moveCrop(start, -500, -500, asset), { x: 0, y: 0, width: 200, height: 100 })
})

test("the canvas crops to a layer's bounds or fits around the visible layers, moving every layer by whole pixels", () => {
  const start = setup()
  const layer = start.layer
  let doc = start.doc
  const shape = { ...createShapeLayer(doc, "rect"), x: 350.5, y: 300, width: 100, height: 40 }
  doc = addLayer(doc, shape)
  assert.deepEqual(layersBounds(doc, [layer.id]), { x: 100, y: 50, width: 200, height: 100 })
  assert.deepEqual(layersBounds(doc), { x: 100, y: 50, width: 350.5, height: 290 })

  const toLayer = cropCanvas(doc, layersBounds(doc, [layer.id])!)
  assert.deepEqual([toLayer.width, toLayer.height], [200, 100])
  assert.deepEqual([toLayer.layers[0].x, toLayer.layers[0].y], [0, 0])
  // The other layer keeps its place relative to the first.
  assert.deepEqual([toLayer.layers[1].x, toLayer.layers[1].y], [250.5, 250])

  // Rounded outwards: 100…450.5 becomes 100…451.
  const fitted = cropCanvas(doc, layersBounds(doc)!)
  assert.deepEqual([fitted.width, fitted.height], [351, 290])
  // Hidden layers don't count when fitting.
  const hidden = updateLayer(doc, shape.id, { visible: false })
  assert.deepEqual(cropCanvas(hidden, layersBounds(hidden)!).width, 200)
  assert.equal(layersBounds(updateLayer(hidden, layer.id, { visible: false })), null)
  // Growing past the pixels a browser can draw cuts the bottom off, so the design can still be exported.
  const grown = cropCanvas(doc, { x: 0, y: 0, width: 12_000, height: 12_000 })
  assert.deepEqual([grown.width, grown.height], [12_000, 10_000])
  // A rotated layer's bounds are its turned corners.
  const turned = updateLayer(doc, layer.id, { rotation: 90 })
  const box = layersBounds(turned, [layer.id])!
  near(box.width, 100)
  near(box.height, 200)
  // Nothing to change: the same document comes back.
  assert.equal(cropCanvas(doc, { x: 0, y: 0, width: 600, height: 400 }), doc)
})

test("crops are undone and redone like any edit, and duplicates keep them", () => {
  const { doc, layer } = setup()
  let history = createHistory(doc)
  history = push(history, updateLayer(history.present, layer.id, cropLayer(layer, asset, { x: 200, width: 200 })))
  assert.deepEqual((history.present.layers[0] as ImageLayer).crop, { x: 200, y: 0, width: 200, height: 200 })
  history = undo(history)
  assert.equal((history.present.layers[0] as ImageLayer).crop, undefined)
  assert.equal(history.present.layers[0].width, 200)
  history = redo(history)
  assert.equal(history.present.layers[0].width, 100)
  const copy = duplicateLayer(history.present, layer.id)
  assert.deepEqual((copy.doc.layers[1] as ImageLayer).crop, { x: 200, y: 0, width: 200, height: 200 })
  assert.ok(HISTORY_LIMIT > 0)
})

test("projects: version 2 keeps crops; version 1 files open with no crops; damaged crops are cleaned; newer formats are refused", () => {
  assert.equal(DOCUMENT_VERSION, 2)
  assert.deepEqual(PROJECT_VERSIONS, [1, 2])
  const { doc, layer } = setup()
  const cropped = updateLayer(doc, layer.id, cropLayer(layer, asset, { x: 200, y: 20, width: 150, height: 100 }))
  const text = serializeProject(cropped)
  assert.equal(JSON.parse(text).version, 2)
  assert.deepEqual(parseProject(text), cropped)

  // A version 1 file, as the editor wrote it before crops.
  const v1 = JSON.parse(serializeProject(doc))
  v1.version = 1
  v1.document.version = 1
  const opened = parseProject(JSON.stringify(v1))
  assert.equal(opened.version, 2)
  assert.deepEqual(opened, doc)

  // Crops are clamped into the image; a whole-image crop or one on a shape is dropped.
  const messy = JSON.parse(text)
  messy.document.layers[0].crop = { x: -20, y: 150.6, width: 9999, height: "x" }
  assert.deepEqual((parseProject(JSON.stringify(messy)).layers[0] as ImageLayer).crop, { x: 0, y: 151, width: 400, height: 49 })
  messy.document.layers[0].crop = { x: 0, y: 0, width: 400, height: 200 }
  assert.equal("crop" in parseProject(JSON.stringify(messy)).layers[0], false)
  messy.document.layers[0].crop = "nope"
  assert.equal("crop" in parseProject(JSON.stringify(messy)).layers[0], false)

  assert.throws(() => parseProject(JSON.stringify({ ...v1, version: 3 })), /newer version of the editor \(format 3\)/)
  assert.throws(() => parseProject(JSON.stringify({ ...v1, version: 0 })), /isn’t one this editor knows/)
  assert.throws(() => parseProject(JSON.stringify({ ...v1, version: "2" })), /isn’t one this editor knows/)
})
