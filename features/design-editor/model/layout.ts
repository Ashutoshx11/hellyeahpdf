/**
 * Where things go on the canvas: the hero (one to three framed screenshots, or a code card) inside the padding, in
 * a row, a fan or a stack, with its tilt, size and nudge; hit testing for layers and their handles. Plain numbers
 * only, so the renderer, the stage and the tests agree.
 */

import { frameGeometry, screenSize, type FrameGeometry, type FrameId } from "../../../lib/graphics/device-frames.ts"
import { clamp, projectedCorners, type Size, type Tilt } from "../../../lib/graphics/perspective.ts"

import type { Arrangement, HeroLook, Layer, Point, Rect } from "./document.ts"

/** What a motion preset does to the hero at one moment (model/motion.ts). */
export type Pose = { opacity: number; dx: number; dy: number; scale: number; tilt: Tilt }
export const REST: Pose = { opacity: 1, dx: 0, dy: 0, scale: 1, tilt: { x: 0, y: 0, z: 0 } }

export type HeroItem = {
  geometry: FrameGeometry
  tilt: Tilt
  /** The projected footprint in the frame's own units. */
  bounds: Rect
  /** Where that footprint lands on the canvas. */
  rect: Rect
  /** Canvas units per frame unit. */
  scale: number
}

/** Each item's tilt: the same for all in a row or stack, turned toward the middle in a fan. */
export function tiltsFor(count: number, tilt: Tilt, arrangement: Arrangement): Tilt[] {
  if (arrangement !== "fan" || count < 2) return Array.from({ length: count }, () => tilt)
  const turn = Math.max(14, Math.abs(tilt.y))
  return Array.from({ length: count }, (_, index) => {
    const side = count === 2 ? (index === 0 ? 1 : -1) : index === 1 ? 0 : index === 0 ? 1 : -1
    return { ...tilt, y: side === 0 ? tilt.y : side * turn }
  })
}

/** One row, all at one height, centred inside the padding. */
export function layoutRow(canvas: Size, padding: number, gap: number, footprints: Size[]): Rect[] {
  if (!footprints.length) return []
  const short = Math.min(canvas.width, canvas.height)
  const pad = (short * clamp(padding, 0, 45)) / 100
  const space = footprints.length > 1 ? (short * clamp(gap, 0, 30)) / 100 : 0
  const inner = { width: Math.max(1, canvas.width - pad * 2), height: Math.max(1, canvas.height - pad * 2) }
  const ratios = footprints.map((size) => size.width / Math.max(1e-6, size.height))
  const total = ratios.reduce((sum, ratio) => sum + ratio, 0)
  const gaps = space * (footprints.length - 1)
  const height = Math.max(1, Math.min(inner.height, (inner.width - gaps) / total))
  let x = (canvas.width - (total * height + gaps)) / 2
  const y = (canvas.height - height) / 2
  return ratios.map((ratio) => {
    const rect = { x, y, width: ratio * height, height }
    x += rect.width + space
    return rect
  })
}

/** A cascade: each item a step down and to the right of the one before, all fitting inside the padding. */
export function layoutStack(canvas: Size, padding: number, footprints: Size[]): Rect[] {
  if (!footprints.length) return []
  const n = footprints.length
  const step = 0.16
  const grow = 1 + step * (n - 1)
  const cellRatio = Math.max(...footprints.map((size) => size.width / Math.max(1e-6, size.height)))
  const [outer] = layoutRow(canvas, padding, 0, [{ width: cellRatio * grow, height: grow }])
  const cell = { width: outer.width / grow, height: outer.height / grow }
  return footprints.map((size, index) => {
    const fit = Math.min(cell.width / size.width, cell.height / size.height)
    const width = size.width * fit
    const height = size.height * fit
    return { x: outer.x + index * cell.width * step + (cell.width - width) / 2, y: outer.y + index * cell.height * step + (cell.height - height) / 2, width, height }
  })
}

/**
 * Lays out the hero. `sizes` are the pictures' sizes (a screenshot's crop, or a code card's natural size); a code
 * card always sits in a plain card frame. `pose` is the motion at this moment (the rest pose when still).
 */
export function placeHero(look: HeroLook, sizes: Size[], canvas: Size, pose: Pose = REST, frameOverride?: FrameId): HeroItem[] {
  if (!sizes.length) return []
  const frame = frameOverride ?? look.frame
  const geometries = sizes.map((size) => frameGeometry(frame, screenSize(frame, size), look.radius, look.border))
  const base = { x: look.tilt.x + pose.tilt.x, y: look.tilt.y + pose.tilt.y, z: look.tilt.z + pose.tilt.z }
  const tilts = tiltsFor(sizes.length, base, look.arrangement)
  const projected = geometries.map((geometry, index) => projectedCorners(geometry.size, tilts[index]))
  const footprints = projected.map((item) => item.bounds)
  const rects = look.arrangement === "stack" ? layoutStack(canvas, look.padding, footprints) : layoutRow(canvas, look.padding, look.gap, footprints)
  const scale = (clamp(look.scale, 20, 300) / 100) * pose.scale
  const cx = canvas.width / 2
  const cy = canvas.height / 2
  const shiftX = (canvas.width * (look.offsetX + pose.dx)) / 100
  const shiftY = (canvas.height * (look.offsetY + pose.dy)) / 100
  return geometries.map((geometry, index) => {
    const r = rects[index]
    const rect = { x: cx + (r.x - cx) * scale + shiftX, y: cy + (r.y - cy) * scale + shiftY, width: r.width * scale, height: r.height * scale }
    return { geometry, tilt: tilts[index], bounds: projected[index].bounds, rect, scale: rect.width / projected[index].bounds.width }
  })
}

/** The box around every hero item, or null when there is none. */
export function heroBounds(items: HeroItem[]): Rect | null {
  if (!items.length) return null
  const x = Math.min(...items.map((item) => item.rect.x))
  const y = Math.min(...items.map((item) => item.rect.y))
  const right = Math.max(...items.map((item) => item.rect.x + item.rect.width))
  const bottom = Math.max(...items.map((item) => item.rect.y + item.rect.height))
  return { x, y, width: right - x, height: bottom - y }
}

/* --------------------------------------------------------------- layers */

export type Handle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w"
export const HANDLES: Handle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"]

const radians = (degrees: number) => (degrees * Math.PI) / 180

/** A point in a layer's own unrotated frame (origin at its top left). */
export function toLocal(layer: Pick<Layer, "x" | "y" | "width" | "height" | "rotation">, point: Point): Point {
  const cx = layer.x + layer.width / 2
  const cy = layer.y + layer.height / 2
  const angle = -radians(layer.rotation)
  const dx = point.x - cx
  const dy = point.y - cy
  return { x: dx * Math.cos(angle) - dy * Math.sin(angle) + layer.width / 2, y: dx * Math.sin(angle) + dy * Math.cos(angle) + layer.height / 2 }
}

/** Distance from a point to the curve of an arrow, sampled. */
function arrowDistance(layer: Extract<Layer, { type: "arrow" }>, point: Point, control: Point) {
  let best = Infinity
  for (let step = 0; step <= 24; step++) {
    const t = step / 24
    const x = (1 - t) ** 2 * layer.from.x + 2 * (1 - t) * t * control.x + t ** 2 * layer.to.x
    const y = (1 - t) ** 2 * layer.from.y + 2 * (1 - t) * t * control.y + t ** 2 * layer.to.y
    best = Math.min(best, Math.hypot(point.x - x, point.y - y))
  }
  return best
}

export function hitsLayer(layer: Layer, point: Point, tolerance = 0, control?: Point): boolean {
  if (layer.hidden) return false
  if (layer.type === "arrow" && control) return arrowDistance(layer, point, control) <= Math.max(layer.strokeWidth * 2, tolerance)
  const local = toLocal(layer, point)
  return local.x >= -tolerance && local.y >= -tolerance && local.x <= layer.width + tolerance && local.y <= layer.height + tolerance
}

/** Resizes a layer from a handle, keeping the opposite side (or corner) put. Unrotated boxes only change x/y/w/h. */
export function resizeBox(start: Pick<Layer, "x" | "y" | "width" | "height" | "rotation">, handle: Handle, pointer: Point, keepAspect: boolean, min = 8): Rect {
  const local = toLocal(start, pointer)
  let left = 0
  let top = 0
  let right = start.width
  let bottom = start.height
  if (handle.includes("w")) left = Math.min(local.x, right - min)
  if (handle.includes("e")) right = Math.max(local.x, left + min)
  if (handle.includes("n")) top = Math.min(local.y, bottom - min)
  if (handle.includes("s")) bottom = Math.max(local.y, top + min)
  if (keepAspect && handle.length === 2) {
    const ratio = start.width / start.height
    const width = right - left
    const height = bottom - top
    if (width / height > ratio) {
      const next = height * ratio
      if (handle.includes("w")) left = right - next
      else right = left + next
    } else {
      const next = width / ratio
      if (handle.includes("n")) top = bottom - next
      else bottom = top + next
    }
  }
  // Back to document space: the box's new centre, rotated about the old centre.
  const angle = radians(start.rotation)
  const lx = (left + right) / 2 - start.width / 2
  const ly = (top + bottom) / 2 - start.height / 2
  const cx = start.x + start.width / 2 + lx * Math.cos(angle) - ly * Math.sin(angle)
  const cy = start.y + start.height / 2 + lx * Math.sin(angle) + ly * Math.cos(angle)
  const width = right - left
  const height = bottom - top
  return { x: cx - width / 2, y: cy - height / 2, width, height }
}

/** Snaps a moving box to the canvas's centre lines and edges; returns the shift and which guides show. */
export function snapToCanvas(box: Rect, canvas: Size, threshold: number): { dx: number; dy: number; guides: { x: number | null; y: number | null } } {
  const xs = [{ at: canvas.width / 2, from: box.x + box.width / 2 }, { at: 0, from: box.x }, { at: canvas.width, from: box.x + box.width }]
  const ys = [{ at: canvas.height / 2, from: box.y + box.height / 2 }, { at: 0, from: box.y }, { at: canvas.height, from: box.y + box.height }]
  const bestX = xs.map((item) => ({ ...item, d: item.at - item.from })).sort((a, b) => Math.abs(a.d) - Math.abs(b.d))[0]
  const bestY = ys.map((item) => ({ ...item, d: item.at - item.from })).sort((a, b) => Math.abs(a.d) - Math.abs(b.d))[0]
  const snapX = Math.abs(bestX.d) <= threshold
  const snapY = Math.abs(bestY.d) <= threshold
  return { dx: snapX ? bestX.d : 0, dy: snapY ? bestY.d : 0, guides: { x: snapX ? bestX.at : null, y: snapY ? bestY.at : null } }
}
