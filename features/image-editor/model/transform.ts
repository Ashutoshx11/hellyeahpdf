/**
 * Geometry for moving, scaling and rotating layers, snapping, hit testing and the view (zoom and pan).
 * Pure functions on plain numbers, so every drag the canvas does is covered by unit tests.
 */

import { clamp, type EditorDocument, type Layer, type LayerPatch } from "./document.ts"

export type Point = { x: number; y: number }
export type Rect = { x: number; y: number; width: number; height: number }
export type Handle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w"

/** The smallest box a drag can make, in document pixels. */
export const MIN_LAYER = 4

const rad = (degrees: number) => (degrees * Math.PI) / 180

export function center(layer: Pick<Layer, "x" | "y" | "width" | "height">): Point {
  return { x: layer.x + layer.width / 2, y: layer.y + layer.height / 2 }
}

/** From the layer's own frame (origin at its centre, not rotated) to document coordinates. */
export function toDocument(layer: Pick<Layer, "x" | "y" | "width" | "height" | "rotation">, local: Point): Point {
  const c = center(layer)
  const cos = Math.cos(rad(layer.rotation))
  const sin = Math.sin(rad(layer.rotation))
  return { x: c.x + local.x * cos - local.y * sin, y: c.y + local.x * sin + local.y * cos }
}

export function toLocal(layer: Pick<Layer, "x" | "y" | "width" | "height" | "rotation">, point: Point): Point {
  const c = center(layer)
  const cos = Math.cos(rad(layer.rotation))
  const sin = Math.sin(rad(layer.rotation))
  const dx = point.x - c.x
  const dy = point.y - c.y
  return { x: dx * cos + dy * sin, y: -dx * sin + dy * cos }
}

/** Corners in document coordinates: top-left, top-right, bottom-right, bottom-left (before rotation). */
export function corners(layer: Pick<Layer, "x" | "y" | "width" | "height" | "rotation">): Point[] {
  const w = layer.width / 2
  const h = layer.height / 2
  return [{ x: -w, y: -h }, { x: w, y: -h }, { x: w, y: h }, { x: -w, y: h }].map((point) => toDocument(layer, point))
}

/** The axis-aligned box around a (possibly rotated) layer. */
export function bounds(layer: Pick<Layer, "x" | "y" | "width" | "height" | "rotation">): Rect {
  const points = corners(layer)
  const xs = points.map((point) => point.x)
  const ys = points.map((point) => point.y)
  const x = Math.min(...xs)
  const y = Math.min(...ys)
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y }
}

/** Where each handle sits in the layer's frame. */
export function handlePoint(layer: Pick<Layer, "width" | "height">, handle: Handle): Point {
  const x = handle.includes("w") ? -layer.width / 2 : handle.includes("e") ? layer.width / 2 : 0
  const y = handle.startsWith("n") ? -layer.height / 2 : handle.startsWith("s") ? layer.height / 2 : 0
  return { x, y }
}

/** Text grows with its words, so it has no top or bottom handles; a line only has its two ends. */
export function handlesFor(layer: Layer): Handle[] {
  if (layer.type === "text") return ["nw", "ne", "se", "sw", "e", "w"]
  if (layer.type === "shape" && layer.shape === "line") return ["e", "w"]
  return ["nw", "n", "ne", "e", "se", "s", "sw", "w"]
}

/**
 * Scales a layer by dragging `handle` to `pointer` (document coordinates), keeping the opposite side or corner
 * fixed, in the layer's own rotated frame. `keepAspect` (Shift) keeps the width-to-height ratio. Text scales
 * its font with the corners and re-wraps with the sides.
 */
export function resizeLayer(start: Layer, handle: Handle, pointer: Point, keepAspect: boolean): LayerPatch {
  const p = toLocal(start, pointer)
  let left = -start.width / 2
  let right = start.width / 2
  let top = -start.height / 2
  let bottom = start.height / 2
  const isCorner = handle.length === 2
  const textCorner = start.type === "text" && isCorner
  const aspect = keepAspect || textCorner

  if (handle.includes("w")) left = Math.min(p.x, right - MIN_LAYER)
  if (handle.includes("e")) right = Math.max(p.x, left + MIN_LAYER)
  if (handle.startsWith("n")) top = Math.min(p.y, bottom - MIN_LAYER)
  if (handle.startsWith("s")) bottom = Math.max(p.y, top + MIN_LAYER)

  if (aspect) {
    const ratio = start.width / start.height
    if (isCorner) {
      const scale = Math.max((right - left) / start.width, (bottom - top) / start.height)
      const width = start.width * scale
      const height = start.height * scale
      if (handle.includes("w")) left = right - width
      else right = left + width
      if (handle.startsWith("n")) top = bottom - height
      else bottom = top + height
    } else if (handle === "e" || handle === "w") {
      const height = (right - left) / ratio
      top = -height / 2
      bottom = height / 2
    } else {
      const width = (bottom - top) * ratio
      left = -width / 2
      right = width / 2
    }
  }

  const width = right - left
  let height = bottom - top
  if (start.type === "text" && !isCorner) height = start.height
  if (start.type === "shape" && start.shape === "line") height = start.height
  const middle = toDocument(start, { x: (left + right) / 2, y: start.type === "text" && !isCorner ? 0 : (top + bottom) / 2 })
  const box = { x: middle.x - width / 2, y: middle.y - height / 2, width, height }
  if (textCorner && start.type === "text") return { ...box, fontSize: Math.max(1, start.fontSize * (width / start.width)) }
  return box
}

/** The angle from the centre to a point, in degrees. */
export function angleTo(origin: Point, point: Point) {
  return (Math.atan2(point.y - origin.y, point.x - origin.x) * 180) / Math.PI
}

/** Keeps an angle in (−180, 180]. */
export function normalizeAngle(degrees: number) {
  const turned = ((((degrees + 180) % 360) + 360) % 360) - 180
  return turned === -180 ? 180 : turned
}

/** Rotation after dragging the rotate handle from `from` to `to`; `snap` (Shift) steps by 15°. */
export function rotateLayer(start: Layer, from: Point, to: Point, snap: boolean): number {
  const c = center(start)
  const angle = start.rotation + angleTo(c, to) - angleTo(c, from)
  const result = snap ? Math.round(angle / 15) * 15 : angle
  return Math.round(normalizeAngle(result) * 100) / 100
}

/** Whether a document point is on the layer. Lines are easier to hit than their stroke. */
export function hitsLayer(layer: Layer, point: Point, tolerance = 0): boolean {
  const local = toLocal(layer, point)
  const thin = layer.type === "shape" && layer.shape === "line"
  const halfHeight = thin ? Math.max(layer.height / 2, tolerance) : layer.height / 2 + tolerance
  return Math.abs(local.x) <= layer.width / 2 + tolerance && Math.abs(local.y) <= halfHeight
}

/** The topmost visible, unlocked layer under a point. */
export function hitTest(doc: EditorDocument, point: Point, tolerance = 0): Layer | undefined {
  for (let index = doc.layers.length - 1; index >= 0; index--) {
    const layer = doc.layers[index]
    if (layer.visible && !layer.locked && hitsLayer(layer, point, tolerance)) return layer
  }
  return undefined
}

export type Guides = { x: number | null; y: number | null }

/**
 * Snaps a moving layer's edges or centre to the canvas edges and centre. `threshold` is in document pixels
 * (the canvas passes a few screen pixels divided by the zoom). Returns how far to shift and the guide lines.
 */
export function snapMove(layer: Pick<Layer, "x" | "y" | "width" | "height" | "rotation">, doc: Pick<EditorDocument, "width" | "height">, threshold: number): { dx: number; dy: number; guides: Guides } {
  const box = bounds(layer)
  const pick = (edges: number[], targets: number[]) => {
    let best: { shift: number; at: number } | null = null
    for (const target of targets) {
      for (const edge of edges) {
        const shift = target - edge
        if (Math.abs(shift) <= threshold && (!best || Math.abs(shift) < Math.abs(best.shift))) best = { shift, at: target }
      }
    }
    return best
  }
  const x = pick([box.x, box.x + box.width / 2, box.x + box.width], [0, doc.width / 2, doc.width])
  const y = pick([box.y, box.y + box.height / 2, box.y + box.height], [0, doc.height / 2, doc.height])
  return { dx: x?.shift ?? 0, dy: y?.shift ?? 0, guides: { x: x?.at ?? null, y: y?.at ?? null } }
}

// ── The view: how the document sits in the canvas area. `pan` is where the document's origin is on screen. ──

export type View = { zoom: number; panX: number; panY: number }
export const MIN_ZOOM = 0.02
export const MAX_ZOOM = 32

/** The zoom and pan that show the whole document centred, with `padding` screen pixels around it. */
export function fitView(container: { width: number; height: number }, doc: Pick<EditorDocument, "width" | "height">, padding = 32): View {
  const zoom = clamp(Math.min((container.width - padding * 2) / doc.width, (container.height - padding * 2) / doc.height), MIN_ZOOM, MAX_ZOOM)
  return { zoom, panX: (container.width - doc.width * zoom) / 2, panY: (container.height - doc.height * zoom) / 2 }
}

/** Zooms keeping the document point under `screen` where it is. */
export function zoomAt(view: View, zoom: number, screen: Point): View {
  const next = clamp(zoom, MIN_ZOOM, MAX_ZOOM)
  const docX = (screen.x - view.panX) / view.zoom
  const docY = (screen.y - view.panY) / view.zoom
  return { zoom: next, panX: screen.x - docX * next, panY: screen.y - docY * next }
}

export const screenToDocument = (view: View, screen: Point): Point => ({ x: (screen.x - view.panX) / view.zoom, y: (screen.y - view.panY) / view.zoom })
export const documentToScreen = (view: View, point: Point): Point => ({ x: point.x * view.zoom + view.panX, y: point.y * view.zoom + view.panY })
