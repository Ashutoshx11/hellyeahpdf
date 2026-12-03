/**
 * Several layers at once: picking them with a marquee, then moving, scaling, deleting, duplicating, aligning and
 * distributing them together. Locked layers can be selected but never move, scale or get deleted. Pure functions
 * on the document, unit tested.
 */

import { addLayer, newId, uniqueName, type EditorDocument, type Layer } from "./document.ts"
import { bounds, type Handle, type Point, type Rect } from "./transform.ts"

/** Ids in the document's order, bottom to top, without ones it doesn't have. */
export function orderedIds(doc: EditorDocument, ids: string[]) {
  const wanted = new Set(ids)
  return doc.layers.filter((layer) => wanted.has(layer.id)).map((layer) => layer.id)
}

/** Adds an id, or takes it out if it's already there (Shift-click). */
export function toggleId(ids: string[], id: string) {
  return ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id]
}

/** A rectangle from two corners in any order. */
export function rectFrom(a: Point, b: Point): Rect {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) }
}

const overlaps = (a: Rect, b: Rect) => a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height

/** Visible, unlocked layers whose box (as turned) the marquee touches. */
export function marqueeHits(doc: EditorDocument, marquee: Rect): string[] {
  return doc.layers.filter((layer) => layer.visible && !layer.locked && overlaps(bounds(layer), marquee)).map((layer) => layer.id)
}

const movable = (doc: EditorDocument, ids: string[]) => new Set(doc.layers.filter((layer) => ids.includes(layer.id) && !layer.locked).map((layer) => layer.id))
const round = (value: number) => Math.round(value * 100) / 100

/** Moves the unlocked layers among `ids` by (dx, dy). */
export function moveLayers(doc: EditorDocument, ids: string[], dx: number, dy: number): EditorDocument {
  const moving = movable(doc, ids)
  if (!moving.size || (!dx && !dy)) return doc
  return { ...doc, layers: doc.layers.map((layer) => (moving.has(layer.id) ? { ...layer, x: round(layer.x + dx), y: round(layer.y + dy) } : layer)) }
}

/** Removes the unlocked layers among `ids` (and images nothing uses any more). */
export function removeLayers(doc: EditorDocument, ids: string[]): EditorDocument {
  const gone = movable(doc, ids)
  if (!gone.size) return doc
  const layers = doc.layers.filter((layer) => !gone.has(layer.id))
  const used = new Set(layers.flatMap((layer) => (layer.type === "image" ? [layer.assetId] : [])))
  return { ...doc, layers, assets: Object.fromEntries(Object.entries(doc.assets).filter(([id]) => used.has(id))) }
}

/** A copy of each layer just above its original, nudged by `offset`; the copies' ids, to select them. */
export function duplicateLayers(doc: EditorDocument, ids: string[], offset = 20): { doc: EditorDocument; ids: string[] } {
  let next = doc
  const copies: string[] = []
  for (const id of orderedIds(doc, ids)) {
    const layer = next.layers.find((item) => item.id === id)!
    const copy = { ...layer, id: newId(), name: uniqueName(next, `${layer.name} copy`), x: layer.x + offset, y: layer.y + offset, locked: false } as Layer
    if (copy.type === "image") copy.adjustments = { ...copy.adjustments }
    next = addLayer(next, copy, id)
    copies.push(copy.id)
  }
  return { doc: next, ids: copies }
}

/** The four corners of a group's box; groups scale from the corners and keep their proportions. */
export const GROUP_HANDLES: Handle[] = ["nw", "ne", "se", "sw"]

/** The corner of `box` a handle sits on, and the opposite one, which stays put. */
function anchors(box: Rect, handle: Handle) {
  const x = handle.includes("w") ? box.x : box.x + box.width
  const y = handle.startsWith("n") ? box.y : box.y + box.height
  const fixed = { x: handle.includes("w") ? box.x + box.width : box.x, y: handle.startsWith("n") ? box.y + box.height : box.y }
  return { corner: { x, y }, fixed }
}

/** How much a group grows when its `handle` corner is dragged to `pointer`: the larger of the two ways, at least a little. */
export function groupScale(box: Rect, handle: Handle, pointer: Point, minSide = 4) {
  const { corner, fixed } = anchors(box, handle)
  const sx = (pointer.x - fixed.x) / (corner.x - fixed.x || 1)
  const sy = (pointer.y - fixed.y) / (corner.y - fixed.y || 1)
  const smallest = Math.max(minSide / Math.max(1e-9, box.width), minSide / Math.max(1e-9, box.height))
  return Math.max(smallest, sx, sy)
}

/**
 * Scales the unlocked layers among `ids` by `scale` about the corner opposite `handle` of their group box:
 * every layer's centre moves, its box grows by the same factor, text grows its font, and a line keeps its
 * thickness.
 */
export function scaleLayers(doc: EditorDocument, ids: string[], box: Rect, handle: Handle, scale: number): EditorDocument {
  const moving = movable(doc, ids)
  if (!moving.size || scale === 1) return doc
  const { fixed } = anchors(box, handle)
  return {
    ...doc,
    layers: doc.layers.map((layer) => {
      if (!moving.has(layer.id)) return layer
      const cx = fixed.x + (layer.x + layer.width / 2 - fixed.x) * scale
      const cy = fixed.y + (layer.y + layer.height / 2 - fixed.y) * scale
      const width = layer.width * scale
      const line = layer.type === "shape" && layer.shape === "line"
      const height = line ? layer.height : layer.height * scale
      const next = { ...layer, x: round(cx - width / 2), y: round(cy - height / 2), width: round(width), height: round(height) } as Layer
      if (next.type === "text") next.fontSize = Math.max(1, round(next.fontSize * scale))
      return next
    }),
  }
}

export type Alignment = "left" | "center" | "right" | "top" | "middle" | "bottom"

/**
 * Lines the unlocked layers among `ids` up along an edge or centre of their selection's box (of the canvas when
 * just one is selected). Turned layers line up by the box around them.
 */
export function alignLayers(doc: EditorDocument, ids: string[], to: Alignment): EditorDocument {
  const chosen = doc.layers.filter((layer) => ids.includes(layer.id))
  if (!chosen.length) return doc
  const target = chosen.length === 1 ? { x: 0, y: 0, width: doc.width, height: doc.height } : groupBox(chosen)
  let next = doc
  for (const layer of chosen) {
    const box = bounds(layer)
    const dx = to === "left" ? target.x - box.x : to === "center" ? target.x + target.width / 2 - (box.x + box.width / 2) : to === "right" ? target.x + target.width - (box.x + box.width) : 0
    const dy = to === "top" ? target.y - box.y : to === "middle" ? target.y + target.height / 2 - (box.y + box.height / 2) : to === "bottom" ? target.y + target.height - (box.y + box.height) : 0
    next = moveLayers(next, [layer.id], dx, dy)
  }
  return next
}

/**
 * Spaces three or more layers evenly across (`x`) or down (`y`): the outermost two stay, and the gaps between
 * the boxes around the layers in between become equal.
 */
export function distributeLayers(doc: EditorDocument, ids: string[], axis: "x" | "y"): EditorDocument {
  const chosen = doc.layers.filter((layer) => ids.includes(layer.id))
  if (chosen.length < 3) return doc
  const start = axis === "x" ? "x" : "y"
  const size = axis === "x" ? "width" : "height"
  const items = chosen.map((layer) => ({ layer, box: bounds(layer) })).sort((a, b) => a.box[start] + a.box[size] / 2 - (b.box[start] + b.box[size] / 2))
  const first = items[0].box
  const last = items.at(-1)!.box
  const span = last[start] + last[size] - first[start]
  const gap = (span - items.reduce((sum, item) => sum + item.box[size], 0)) / (items.length - 1)
  let next = doc
  let at = first[start] + first[size] + gap
  for (const item of items.slice(1, -1)) {
    const shift = at - item.box[start]
    next = moveLayers(next, [item.layer.id], axis === "x" ? shift : 0, axis === "y" ? shift : 0)
    at += item.box[size] + gap
  }
  return next
}

/** The box around these layers as turned. */
export function groupBox(layers: Layer[]): Rect {
  const boxes = layers.map((layer) => bounds(layer))
  const x = Math.min(...boxes.map((box) => box.x))
  const y = Math.min(...boxes.map((box) => box.y))
  return { x, y, width: Math.max(...boxes.map((box) => box.x + box.width)) - x, height: Math.max(...boxes.map((box) => box.y + box.height)) - y }
}
