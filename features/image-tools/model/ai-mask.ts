/**
 * Remove Objects: the painted mask and the crop around it. Strokes are kept as lines in image pixels, so
 * undo and redo are just lists, and the mask can be drawn at any resolution. Pure functions.
 */

import type { Rect, Size } from "./geometry.ts"

export type Point = [number, number]

/** One drag of the brush: a polyline swept by a round brush of `radius` image pixels. */
export type Stroke = { radius: number; points: Point[] }

export type StrokeHistory = { strokes: Stroke[]; undone: Stroke[] }

export const EMPTY_HISTORY: StrokeHistory = { strokes: [], undone: [] }

export const addStroke = (history: StrokeHistory, stroke: Stroke): StrokeHistory => ({ strokes: [...history.strokes, stroke], undone: [] })

export function undoStroke(history: StrokeHistory): StrokeHistory {
  if (!history.strokes.length) return history
  return { strokes: history.strokes.slice(0, -1), undone: [...history.undone, history.strokes.at(-1)!] }
}

export function redoStroke(history: StrokeHistory): StrokeHistory {
  if (!history.undone.length) return history
  return { strokes: [...history.strokes, history.undone.at(-1)!], undone: history.undone.slice(0, -1) }
}

/** The painted area's bounding box, clamped to the image, or null when nothing painted touches it. */
export function strokeBounds(strokes: Stroke[], size: Size): Rect | null {
  let left = Infinity
  let top = Infinity
  let right = -Infinity
  let bottom = -Infinity
  for (const stroke of strokes) {
    for (const [x, y] of stroke.points) {
      left = Math.min(left, x - stroke.radius)
      top = Math.min(top, y - stroke.radius)
      right = Math.max(right, x + stroke.radius)
      bottom = Math.max(bottom, y + stroke.radius)
    }
  }
  const x0 = Math.max(0, Math.floor(left))
  const y0 = Math.max(0, Math.floor(top))
  const x1 = Math.min(size.width, Math.ceil(right))
  const y1 = Math.min(size.height, Math.ceil(bottom))
  if (!(x1 > x0 && y1 > y0)) return null
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
}

export type InpaintPlan = {
  /** The part of the photo sent to the model: the painted area plus context around it. */
  crop: Rect
  /** What the crop is scaled to for the model (≤ 1: big crops are shrunk, small ones are never enlarged). */
  scale: number
  width: number
  height: number
}

/**
 * MI-GAN fills a hole from what surrounds it, so the crop adds context on every side: half the painted area's
 * longest side, at least `minPadding` px. Crops longer than `maxSide` are scaled down for the model; only the
 * painted pixels are replaced afterwards, so the rest of the photo keeps its full resolution.
 */
export function planInpaint(bounds: Rect, size: Size, { minPadding = 48, maxSide = 1024 } = {}): InpaintPlan {
  const padding = Math.max(minPadding, Math.round(Math.max(bounds.width, bounds.height) / 2))
  const x = Math.max(0, bounds.x - padding)
  const y = Math.max(0, bounds.y - padding)
  const right = Math.min(size.width, bounds.x + bounds.width + padding)
  const bottom = Math.min(size.height, bounds.y + bounds.height + padding)
  const crop = { x, y, width: right - x, height: bottom - y }
  const scale = Math.min(1, maxSide / Math.max(crop.width, crop.height))
  return { crop, scale, width: Math.max(1, Math.round(crop.width * scale)), height: Math.max(1, Math.round(crop.height * scale)) }
}

/** Painted coverage (0–255, painted = 255) → MI-GAN's mask: 0 where to fill, 255 where to keep. */
export function toModelMask(painted: Uint8Array, threshold = 1) {
  const out = new Uint8Array(painted.length)
  for (let index = 0; index < painted.length; index++) out[index] = painted[index] >= threshold ? 0 : 255
  return out
}

/**
 * Replaces the painted pixels of `base` (RGBA) with `filled`, weighted by `weight` (0 keep … 255 replace), so a
 * feathered mask blends the edge instead of leaving a hard seam.
 */
export function blendMasked(base: Uint8ClampedArray, filled: Uint8ClampedArray, weight: Uint8Array) {
  for (let pixel = 0; pixel < weight.length; pixel++) {
    const w = weight[pixel]
    if (!w) continue
    const offset = pixel * 4
    const t = w / 255
    for (let k = 0; k < 3; k++) base[offset + k] = base[offset + k] * (1 - t) + filled[offset + k] * t
  }
  return base
}
