import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

import {
  MAX_PIXELS,
  NO_ADJUSTMENTS,
  addAsset,
  addLayer,
  createDocument,
  createImageLayer,
  createShapeLayer,
  createTextLayer,
  duplicateLayer,
  fitScale,
  fitsCanvas,
  moveLayer,
  removeLayer,
  resizeDocument,
  stepLayer,
  updateLayer,
  type EditorDocument,
  type TextLayer,
} from "../../../features/image-editor/model/document.ts"
import { exportName, exportSize, needsFlatten } from "../../../features/image-editor/model/export.ts"
import { adjustPixels, blurPixels, canvasFilter, isNeutral } from "../../../features/image-editor/model/filters.ts"
import { HISTORY_LIMIT, canRedo, canUndo, createHistory, push, redo, replacePresent, undo } from "../../../lib/editing/history.ts"
import { ProjectError, fileStem, parseDocument, parseProject, serializeProject, usedAssets } from "../../../features/image-editor/model/project.ts"
import { DEJAVU_VERSION, NOTO_DEVANAGARI_VERSION, canvasFont, textHeight, wrapText } from "../../../features/image-editor/model/text.ts"
import {
  bounds,
  corners,
  documentToScreen,
  fitView,
  handlesFor,
  hitTest,
  normalizeAngle,
  resizeLayer,
  rotateLayer,
  screenToDocument,
  snapMove,
  toDocument,
  toLocal,
  zoomAt,
} from "../../../features/image-editor/model/transform.ts"

const near = (actual: number, expected: number, epsilon = 1e-6) => assert.ok(Math.abs(actual - expected) <= epsilon, `${actual} ≈ ${expected}`)
const names = (doc: EditorDocument) => doc.layers.map((layer) => layer.name)

function sample() {
  let doc = createDocument(1000, 800)
  doc = addAsset(doc, "asset-a", { name: "photo.jpg", type: "image/jpeg", width: 4000, height: 3000 })
  doc = addLayer(doc, createImageLayer(doc, "asset-a", doc.assets["asset-a"]))
  doc = addLayer(doc, createShapeLayer(doc, "rect"))
  doc = addLayer(doc, createTextLayer(doc, "Hello"))
  return doc
}

test("new documents are clamped, and new layers are centred and named uniquely", () => {
  const doc = createDocument(0, 99_999)
  assert.deepEqual([doc.width, doc.height], [1, 16_384])
  const base = sample()
  assert.deepEqual(names(base), ["photo", "Rectangle", "Text"])
  const image = base.layers[0]
  // 4000×3000 fits 80% of 1000×800: 800×600, centred.
  assert.deepEqual([image.x, image.y, image.width, image.height], [100, 100, 800, 600])
  const second = addLayer(base, createShapeLayer(base, "rect"))
  assert.equal(second.layers.at(-1)!.name, "Rectangle 2")
  const line = createShapeLayer(base, "line")
  assert.equal(line.fill, null)
  assert.ok(line.stroke && line.height === line.strokeWidth)
  const filled = createImageLayer(base, "asset-a", base.assets["asset-a"], { fill: true })
  assert.deepEqual([filled.width, filled.height], [1000, 750])
})

test("layer operations never change the document they're given", () => {
  const doc = sample()
  const frozen = JSON.stringify(doc)
  const [image, rect, text] = doc.layers

  const moved = moveLayer(doc, text.id, 0)
  assert.deepEqual(names(moved), ["Text", "photo", "Rectangle"])
  assert.deepEqual(names(moveLayer(doc, image.id, 99)), ["Rectangle", "Text", "photo"], "clamped to the top")
  assert.equal(moveLayer(doc, image.id, 0), doc, "no change returns the same document")
  assert.deepEqual(names(stepLayer(doc, rect.id, 1)), ["photo", "Text", "Rectangle"])
  assert.deepEqual(names(stepLayer(doc, rect.id, -1)), ["Rectangle", "photo", "Text"])
  assert.equal(stepLayer(doc, text.id, 1), doc)

  const { doc: duplicated, id } = duplicateLayer(doc, rect.id)
  assert.deepEqual(names(duplicated), ["photo", "Rectangle", "Rectangle copy", "Text"])
  const copy = duplicated.layers[2]
  assert.equal(copy.id, id)
  assert.notEqual(copy.id, rect.id)
  assert.deepEqual([copy.x - rect.x, copy.y - rect.y], [20, 20])

  const hidden = updateLayer(doc, rect.id, { visible: false, opacity: 0.5, blend: "multiply" })
  assert.deepEqual([hidden.layers[1].visible, hidden.layers[1].opacity, hidden.layers[1].blend], [false, 0.5, "multiply"])
  assert.equal(updateLayer(doc, rect.id, { opacity: 1 }), doc, "an update that changes nothing is a no-op")
  assert.equal(hidden.layers[0], doc.layers[0], "untouched layers are shared")

  const removed = removeLayer(doc, image.id)
  assert.deepEqual(names(removed), ["Rectangle", "Text"])
  assert.deepEqual(Object.keys(removed.assets), [], "the unused image is dropped")
  const twice = duplicateLayer(doc, image.id).doc
  assert.deepEqual(Object.keys(removeLayer(twice, image.id).assets), ["asset-a"], "an image still in use is kept")

  assert.deepEqual([resizeDocument(doc, 500.4, 300).width, resizeDocument(doc, 500.4, 300).height], [500, 300])
  assert.equal(JSON.stringify(doc), frozen)
})

test("undo and redo, with bursts merged and the history capped", () => {
  let history = createHistory(0)
  history = push(history, 1, { now: 0 })
  history = push(history, 2, { now: 10 })
  assert.equal(history.present, 2)
  history = undo(history)
  assert.equal(history.present, 1)
  assert.ok(canRedo(history))
  history = redo(history)
  assert.equal(history.present, 2)
  history = undo(history)
  history = push(history, 5, { now: 20 })
  assert.equal(canRedo(history), false, "a new edit clears redo")

  // A slider drag: many values, one step.
  let slider = createHistory(100)
  for (let index = 1; index <= 10; index++) slider = push(slider, 100 - index, { key: "opacity", now: index * 50 })
  assert.equal(slider.past.length, 1)
  assert.equal(undo(slider).present, 100)
  // The same key after a pause is a new step.
  slider = push(slider, 50, { key: "opacity", now: 5_000 })
  assert.equal(slider.past.length, 2)
  // Same value is not a step.
  assert.equal(push(slider, 50, { now: 6_000 }), slider)
  // Derived values replace without a step.
  assert.equal(replacePresent(slider, 49).past.length, 2)

  let long = createHistory(0)
  for (let index = 1; index <= HISTORY_LIMIT + 25; index++) long = push(long, index, { now: index * 10_000 })
  assert.equal(long.past.length, HISTORY_LIMIT)
  assert.equal(long.past[0], 25)
  let steps = 0
  while (canUndo(long)) { long = undo(long); steps++ }
  assert.equal(steps, HISTORY_LIMIT)
  assert.equal(push(createHistory(0), 1, { limit: 1 }).past.length, 1)
})

const rect = (overrides: Partial<ReturnType<typeof createShapeLayer>> = {}) => ({ ...createShapeLayer(createDocument(1000, 1000), "rect"), x: 100, y: 100, width: 200, height: 100, ...overrides })

test("transform maths: frames, corners, bounds and hit testing", () => {
  const box = rect({ rotation: 90 })
  const local = toLocal(box, { x: 200, y: 150 })
  near(local.x, 0)
  near(local.y, 0)
  const back = toDocument(box, toLocal(box, { x: 233, y: 177 }))
  near(back.x, 233)
  near(back.y, 177)
  const [topLeft] = corners(box)
  near(topLeft.x, 250)
  near(topLeft.y, 50)
  const outline = bounds(box)
  near(outline.width, 100)
  near(outline.height, 200)

  let doc = createDocument(1000, 1000)
  const bottom = rect({ id: "bottom" })
  const top = rect({ id: "top", x: 150 })
  doc = addLayer(addLayer(doc, bottom), top)
  assert.equal(hitTest(doc, { x: 200, y: 150 })?.id, "top")
  assert.equal(hitTest(updateLayer(doc, "top", { visible: false }), { x: 200, y: 150 })?.id, "bottom")
  assert.equal(hitTest(updateLayer(doc, "top", { locked: true }), { x: 200, y: 150 })?.id, "bottom", "locked layers can't be picked on the canvas")
  assert.equal(hitTest(doc, { x: 5, y: 5 }), undefined)
  assert.deepEqual(handlesFor(createShapeLayer(doc, "line")), ["e", "w"])
  assert.equal(handlesFor(createTextLayer(doc)).includes("n"), false)
})

test("scaling with handles keeps the opposite side fixed, and Shift keeps the ratio", () => {
  const box = rect()
  assert.deepEqual(resizeLayer(box, "se", { x: 400, y: 300 }, false), { x: 100, y: 100, width: 300, height: 200 })
  assert.deepEqual(resizeLayer(box, "e", { x: 500, y: 999 }, false), { x: 100, y: 100, width: 400, height: 100 })
  const kept = resizeLayer(box, "se", { x: 500, y: 210 }, true) as { width: number; height: number; x: number; y: number }
  assert.deepEqual([kept.width, kept.height, kept.x, kept.y], [400, 200, 100, 100])
  const fromNw = resizeLayer(box, "nw", { x: 0, y: 50 }, true) as { width: number; height: number; x: number; y: number }
  assert.deepEqual([fromNw.width, fromNw.height, fromNw.x, fromNw.y], [300, 150, 0, 50])
  const tiny = resizeLayer(box, "w", { x: 9999, y: 0 }, false) as { width: number }
  assert.equal(tiny.width, 4, "never collapses or flips")

  // Rotated 90°: dragging the layer's "east" handle moves down the page, and the west edge stays put.
  const turned = rect({ rotation: 90 })
  const before = corners(turned)
  const grown = { ...turned, ...resizeLayer(turned, "e", { x: 200, y: 350 }, false) }
  near(grown.width, 300)
  const after = corners(grown)
  near(after[0].x, before[0].x)
  near(after[0].y, before[0].y)

  const text = { ...createTextLayer(createDocument(1000, 1000)), x: 0, y: 0, width: 200, height: 60, fontSize: 50 } as TextLayer
  const scaled = resizeLayer(text, "se", { x: 400, y: 0 }, false) as Partial<TextLayer>
  assert.equal(scaled.width, 400)
  assert.equal(scaled.fontSize, 100, "text corners scale the font")
  const wrapped = resizeLayer(text, "e", { x: 300, y: 500 }, false) as Partial<TextLayer>
  assert.deepEqual([wrapped.width, wrapped.height, wrapped.fontSize], [300, 60, undefined], "text sides only re-wrap")
})

test("rotation follows the pointer and snaps to 15° with Shift", () => {
  const box = rect() // centre (200, 150)
  assert.equal(rotateLayer(box, { x: 300, y: 150 }, { x: 200, y: 250 }, false), 90)
  assert.equal(rotateLayer(box, { x: 300, y: 150 }, { x: 300, y: 160 }, true), 0)
  assert.equal(rotateLayer(box, { x: 300, y: 150 }, { x: 300, y: 185 }, true), 15)
  assert.equal(normalizeAngle(270), -90)
  assert.equal(normalizeAngle(-180), 180)
})

test("moving snaps to the canvas centre and edges", () => {
  const doc = { width: 1000, height: 800 }
  const snapped = snapMove({ x: 397, y: 10, width: 200, height: 100, rotation: 0 }, doc, 6)
  assert.deepEqual(snapped, { dx: 3, dy: 0, guides: { x: 500, y: null } })
  const edges = snapMove({ x: -4, y: 703, width: 200, height: 100, rotation: 0 }, doc, 6)
  assert.deepEqual(edges, { dx: 4, dy: -3, guides: { x: 0, y: 800 } })
  assert.deepEqual(snapMove({ x: 250, y: 250, width: 10, height: 10, rotation: 0 }, doc, 6).guides, { x: null, y: null })
})

test("the view fits, zooms around the pointer and maps points both ways", () => {
  const view = fitView({ width: 1064, height: 864 }, { width: 2000, height: 1600 }, 32)
  near(view.zoom, 0.5)
  near(view.panX, 32)
  near(view.panY, 32)
  const pointer = { x: 300, y: 200 }
  const before = screenToDocument(view, pointer)
  const zoomed = zoomAt(view, 2, pointer)
  const after = screenToDocument(zoomed, pointer)
  near(before.x, after.x)
  near(before.y, after.y)
  const round = documentToScreen(zoomed, after)
  near(round.x, 300)
  near(round.y, 200)
})

test("text wraps by words, breaks long words, and keeps line breaks", () => {
  const measure = (text: string) => text.length * 10
  assert.deepEqual(wrapText("one two three four", 90, measure), ["one two", "three", "four"])
  assert.deepEqual(wrapText("abcdefghijkl", 50, measure), ["abcde", "fghij", "kl"])
  assert.deepEqual(wrapText("a\n\nb", 100, measure), ["a", "", "b"])
  assert.deepEqual(wrapText("", 100, measure), [""])
  assert.equal(textHeight({ text: "one two three four", width: 90, fontSize: 20, lineHeight: 1.5 }, measure), 90)
  assert.equal(canvasFont({ font: "caveat", fontSize: 32, fontWeight: 700 }), "700 32px Caveat, cursive")
})

test("adjustments: filter strings and the pixel fallback match the CSS definitions", () => {
  assert.equal(isNeutral(NO_ADJUSTMENTS), true)
  assert.equal(canvasFilter(NO_ADJUSTMENTS, 0), "none")
  assert.equal(canvasFilter({ ...NO_ADJUSTMENTS, brightness: 120, hue: -30, blur: 4 }, 8), "brightness(120%) hue-rotate(-30deg) blur(8px)")

  const pixel = (rgb: number[], adjustments: Partial<typeof NO_ADJUSTMENTS>) => {
    const data = new Uint8ClampedArray([...rgb, 255])
    adjustPixels(data, { ...NO_ADJUSTMENTS, ...adjustments })
    return [...data.slice(0, 3)]
  }
  assert.deepEqual(pixel([100, 150, 200], {}), [100, 150, 200])
  assert.deepEqual(pixel([100, 100, 100], { brightness: 50 }), [50, 50, 50])
  assert.deepEqual(pixel([200, 200, 200], { brightness: 200 }), [255, 255, 255])
  assert.deepEqual(pixel([0, 255, 128], { contrast: 0 }), [128, 128, 128])
  const gray = pixel([255, 0, 0], { grayscale: 100 })
  assert.ok(gray[0] === gray[1] && gray[1] === gray[2] && Math.abs(gray[0] - 54) <= 1, String(gray))
  const desaturated = pixel([255, 0, 0], { saturation: 0 })
  assert.ok(Math.abs(desaturated[0] - desaturated[1]) <= 1)
  const turned = pixel([255, 0, 0], { hue: 120 })
  assert.ok(turned[1] > turned[0] && turned[1] > turned[2], `red turned green: ${turned}`)

  // A blur spreads a single opaque pixel and keeps the total alpha roughly the same.
  const width = 21
  const data = new Uint8ClampedArray(width * width * 4)
  const middle = (10 * width + 10) * 4
  data.set([255, 0, 0, 255], middle)
  blurPixels(data, width, width, 2)
  let total = 0
  for (let index = 3; index < data.length; index += 4) total += data[index]
  assert.ok(data[middle + 3] < 255 && data[middle + 3] > 0)
  assert.ok(Math.abs(total - 255) < 40, `alpha kept: ${total}`)
  assert.equal(data[middle], 255, "colour isn't darkened by transparent neighbours")
})

test("projects round-trip, and damaged ones are refused with a reason", () => {
  const original = sample()
  const text = serializeProject(original)
  assert.deepEqual(parseProject(text), original)
  assert.deepEqual(usedAssets(original), ["asset-a"])

  assert.throws(() => parseProject("{"), ProjectError)
  assert.throws(() => parseProject(JSON.stringify({ format: "other" })), /isn’t an Image Editor project/)
  assert.throws(() => parseProject(JSON.stringify({ format: "hellyeah-image-editor", version: 99, document: {} })), /newer version/)
  assert.throws(() => parseDocument({ width: 0, height: 10 }), /size/)
  const missing = JSON.parse(text)
  missing.document.assets = {}
  assert.throws(() => parseProject(JSON.stringify(missing)), /missing/)

  // Out-of-range and unknown values are clamped or dropped, not trusted.
  const messy = JSON.parse(text)
  Object.assign(messy.document.layers[1], { opacity: 7, blend: "difference", fill: "red", extra: "<script>" })
  Object.assign(messy.document.layers[0].adjustments, { blur: 1e9, hue: "x" })
  const cleaned = parseProject(JSON.stringify(messy))
  const shape = cleaned.layers[1] as Record<string, unknown>
  assert.deepEqual([shape.opacity, shape.blend, shape.fill, shape.extra], [1, "normal", "#3b82f6", undefined])
  const image = cleaned.layers[0]
  assert.ok(image.type === "image" && image.adjustments.blur === 100 && image.adjustments.hue === 0)
})

test("export sizes, names and limits", () => {
  const doc = createDocument(2480, 3508, { name: "Poster: final!", background: { kind: "transparent" } })
  assert.deepEqual(exportSize(doc, 2), { width: 4960, height: 7016, fits: true })
  assert.equal(exportSize(createDocument(9000, 9000), 2).fits, false)
  assert.equal(exportName(doc, { format: "jpeg", scale: 2 }), "Poster-final@2x.jpg")
  assert.equal(exportName(doc, { format: "png", scale: 1 }), "Poster-final.png")
  assert.equal(needsFlatten(doc, "jpeg"), true)
  assert.equal(needsFlatten(doc, "webp"), false)
  assert.equal(fileStem("  "), "design")
})

test("every canvas the editor makes can be exported at 1×", () => {
  // Each side is allowed, but together they're more pixels than a browser draws.
  assert.equal(fitsCanvas(12_000, 11_000), false)
  assert.equal(fitsCanvas(10_000, 12_000), true)
  const huge = createDocument(12_000, 11_000)
  assert.ok(huge.width * huge.height <= MAX_PIXELS)
  assert.ok(Math.abs(huge.width / huge.height - 12 / 11) < 0.001, "shrunk in proportion")
  assert.equal(exportSize(huge, 1).fits, true)
  assert.equal(exportSize(createDocument(16_384, 16_384), 1).fits, true)

  // Resizing keeps the side you didn't touch and shortens the one you did.
  const doc = createDocument(10_000, 11_000)
  const wider = resizeDocument(doc, 12_000, 11_000)
  assert.deepEqual([wider.width, wider.height], [10_909, 11_000])
  const taller = resizeDocument(doc, 10_000, 16_000)
  assert.deepEqual([taller.width, taller.height], [10_000, 12_000])
  assert.equal(exportSize(wider, 1).fits, true)

  // A picture that big is scaled down to fit when a design starts from it.
  const scale = fitScale(20_000, 15_000)
  assert.ok(scale < 1)
  const fromPhoto = createDocument(20_000 * scale, 15_000 * scale)
  assert.ok(fitsCanvas(fromPhoto.width, fromPhoto.height) && fromPhoto.width > 12_000, `${fromPhoto.width} × ${fromPhoto.height}`)
  assert.equal(fitScale(4000, 3000), 1)
  assert.ok(Math.abs(fitScale(30_000, 1000) - 16_384 / 30_000) < 1e-9, "one side too long")
})

test("the shipped font files match the installed font packages", () => {
  const version = (name: string) => JSON.parse(readFileSync(new URL(`../../../node_modules/${name}/package.json`, import.meta.url), "utf8")).version
  assert.equal(DEJAVU_VERSION, version("dejavu-fonts-ttf"))
  assert.equal(NOTO_DEVANAGARI_VERSION, version("@expo-google-fonts/noto-sans-devanagari"))
})
