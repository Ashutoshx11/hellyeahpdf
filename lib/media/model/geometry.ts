/**
 * Picture geometry for the editing jobs: crop boxes, aspect presets, turning, fitting and focus crops, and the
 * plan that says exactly where each frame is drawn. Pure, so the WebCodecs renderer, the ffmpeg filter graph and
 * the tools' previews all use the same numbers.
 */

import type { FrameLayout, FramePad, QuarterTurn, Rect } from "./edit-types.ts"

export type Size = { width: number; height: number }

/** The smallest crop the tools allow, in pixels. */
export const MIN_CROP = 16

/** Even and at least 2: H.264 and VP9 need even frame sizes. Rounds down so a size never grows past its source. */
export const evenDown = (value: number) => Math.max(2, Math.floor(value / 2) * 2)

export type AspectPreset = "free" | "1:1" | "9:16" | "16:9" | "4:5"

/** Width ÷ height for each preset; null is free. */
export const ASPECT_RATIO: Record<AspectPreset, number | null> = { free: null, "1:1": 1, "9:16": 9 / 16, "16:9": 16 / 9, "4:5": 4 / 5 }

export const ASPECT_PRESETS: { value: AspectPreset; label: string }[] = [
  { value: "free", label: "Free" }, { value: "1:1", label: "1:1" }, { value: "9:16", label: "9:16" }, { value: "16:9", label: "16:9" }, { value: "4:5", label: "4:5" },
]

export const fullRect = (size: Size): Rect => ({ x: 0, y: 0, width: size.width, height: size.height })

export const isFullRect = (rect: Rect | undefined, size: Size) => !rect || (rect.x === 0 && rect.y === 0 && rect.width === size.width && rect.height === size.height)

/** Whole pixels, inside the picture, at least MIN_CROP (or the picture) on each side. */
export function clampRect(rect: Rect, size: Size): Rect {
  const width = Math.round(Math.min(size.width, Math.max(Math.min(MIN_CROP, size.width), rect.width)))
  const height = Math.round(Math.min(size.height, Math.max(Math.min(MIN_CROP, size.height), rect.height)))
  const x = Math.round(Math.min(size.width - width, Math.max(0, rect.x)))
  const y = Math.round(Math.min(size.height - height, Math.max(0, rect.y)))
  return { x, y, width, height }
}

/** The largest rectangle of this shape (width ÷ height) that fits in `size`, centred. */
export function largestRect(ratio: number, size: Size): Rect {
  const width = Math.min(size.width, size.height * ratio)
  const height = width / ratio
  return clampRect({ x: (size.width - width) / 2, y: (size.height - height) / 2, width, height }, size)
}

/** Reshapes a crop to a ratio around its centre, as large as its area allows and still inside the picture. */
export function applyAspect(rect: Rect, ratio: number | null, size: Size): Rect {
  if (!ratio) return clampRect(rect, size)
  const cx = rect.x + rect.width / 2
  const cy = rect.y + rect.height / 2
  let width = Math.sqrt(rect.width * rect.height * ratio)
  let height = width / ratio
  // Too big for the picture: shrink to the largest that fits, then keep the centre where it can be.
  const scale = Math.min(1, size.width / width, size.height / height)
  width *= scale
  height *= scale
  return clampRect({ x: cx - width / 2, y: cy - height / 2, width, height }, size)
}

export type DragHandle = "move" | "nw" | "ne" | "sw" | "se"

/**
 * A crop after dragging a corner (or the whole box) by dx, dy picture pixels from where the drag began. The
 * opposite corner stays put; with a ratio, the box keeps its shape (width leads).
 */
export function dragRect(start: Rect, handle: DragHandle, dx: number, dy: number, ratio: number | null, size: Size): Rect {
  if (handle === "move") return clampRect({ ...start, x: start.x + dx, y: start.y + dy }, size)
  const west = handle === "nw" || handle === "sw"
  const north = handle === "nw" || handle === "ne"
  // The fixed corner, and how far the box may reach from it.
  const fx = west ? start.x + start.width : start.x
  const fy = north ? start.y + start.height : start.y
  const roomX = west ? fx : size.width - fx
  const roomY = north ? fy : size.height - fy
  let width = Math.min(roomX, Math.max(MIN_CROP, start.width + (west ? -dx : dx)))
  let height = Math.min(roomY, Math.max(MIN_CROP, start.height + (north ? -dy : dy)))
  if (ratio) {
    height = width / ratio
    if (height > roomY) {
      height = roomY
      width = height * ratio
    }
  }
  return clampRect({ x: west ? fx - width : fx, y: north ? fy - height : fy, width, height }, size)
}

/** The size after turning: a quarter turn swaps the sides. */
export const turnedSize = (size: Size, turn: QuarterTurn = 0): Size => (turn % 180 ? { width: size.height, height: size.width } : { ...size })

/** Where a picture of `source` size lands in `box`, keeping its shape: whole inside (contain) or filling (cover). */
export function fitRect(source: Size, box: Size, mode: "contain" | "cover"): Rect {
  const scale = mode === "contain" ? Math.min(box.width / source.width, box.height / source.height) : Math.max(box.width / source.width, box.height / source.height)
  const width = source.width * scale
  const height = source.height * scale
  return { x: (box.width - width) / 2, y: (box.height - height) / 2, width, height }
}

/**
 * The part of a picture that fills a frame of this shape, slid across by `focus` like CSS object-position: 0 keeps
 * the left (top) edge, 1 the right (bottom), 0.5 centres. Exact (not rounded) so previews line up.
 */
export function focusCrop(source: Size, ratio: number, focus: { x: number; y: number } = { x: 0.5, y: 0.5 }): Rect {
  const width = Math.min(source.width, source.height * ratio)
  const height = Math.min(source.height, width / ratio)
  const clamp = (value: number) => Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0.5))
  return { x: (source.width - width) * clamp(focus.x), y: (source.height - height) * clamp(focus.y), width, height }
}

/** The focus that puts a crop of this size at (x, y): the inverse of focusCrop, for dragging. */
export function focusFor(source: Size, crop: Rect): { x: number; y: number } {
  const free = (room: number, at: number) => (room > 0.5 ? Math.min(1, Math.max(0, at / room)) : 0.5)
  return { x: free(source.width - crop.width, crop.x), y: free(source.height - crop.height, crop.y) }
}

/** Everything a renderer needs to draw one frame. Rectangles in pixels; `source` is in the upright picture. */
export type FramePlan = {
  width: number
  height: number
  /** The part of the upright picture to draw. */
  source: Rect
  rotate: QuarterTurn
  flipH: boolean
  flipV: boolean
  /** Where the turned picture lands in the frame. */
  dest: Rect
  /** What fills the frame first, when the picture doesn't cover it. */
  background: FramePad | null
}

const round2 = (value: number) => Math.round(value * 100) / 100

/** Turns a layout into exact draw instructions for a picture of `size` (upright). */
export function planFrame(size: Size, layout: FrameLayout): FramePlan {
  const rotate = layout.rotate ?? 0
  const width = evenDown(layout.width)
  const height = evenDown(layout.height)
  let source = layout.crop ? clampRect(layout.crop, size) : fullRect(size)
  let dest: Rect = { x: 0, y: 0, width, height }
  if (layout.fit === "cover") {
    // The frame's shape, seen from the picture before it's turned.
    const ratio = rotate % 180 ? height / width : width / height
    const part = focusCrop({ width: source.width, height: source.height }, ratio, layout.focus)
    source = { x: source.x + part.x, y: source.y + part.y, width: part.width, height: part.height }
  } else if (layout.fit === "contain") {
    dest = fitRect(turnedSize(source, rotate), { width, height }, "contain")
  }
  const covers = dest.width >= width - 0.5 && dest.height >= height - 0.5
  return {
    width,
    height,
    source: { x: round2(source.x), y: round2(source.y), width: round2(source.width), height: round2(source.height) },
    rotate,
    flipH: Boolean(layout.flipH),
    flipV: Boolean(layout.flipV),
    dest: { x: round2(dest.x), y: round2(dest.y), width: round2(dest.width), height: round2(dest.height) },
    background: covers ? null : layout.pad ?? { kind: "color", color: "#000000" },
  }
}

/** True when a layout leaves the picture exactly as it is (so packets could be copied). */
export function isIdentityLayout(layout: FrameLayout | undefined, size: Size) {
  if (!layout) return true
  return isFullRect(layout.crop, size) && !layout.rotate && !layout.flipH && !layout.flipV && layout.width === size.width && layout.height === size.height
}

/** A "#rrggbb" colour, or black for anything else, so it's safe in a filter graph or a canvas. */
export function safeColor(color: string | undefined) {
  return color && /^#[0-9a-f]{6}$/i.test(color) ? color.toLowerCase() : "#000000"
}
