/**
 * Where a photo sits inside a frame (a passport photo, a collage cell). Pure functions, shared by the
 * on-screen editors, the renderer and the tests, so what is shown is exactly what is saved.
 *
 * A placement is a zoom and the point of the photo that sits at the frame's centre:
 * - zoom 1 is "cover": the photo just fills the frame, cutting the overflow;
 * - `cx`, `cy` are that centre point as fractions of the photo (0.5, 0.5 is the photo's middle).
 */

import type { Rect, Size } from "./geometry.ts"

export type Placement = { zoom: number; cx: number; cy: number }

export const CENTERED: Placement = { zoom: 1, cx: 0.5, cy: 0.5 }

export type PlacementLimits = {
  minZoom: number
  maxZoom: number
  /** The photo must always fill the frame (collage cells). Off, it can move and shrink to show the background. */
  cover: boolean
}

export const COVER_LIMITS: PlacementLimits = { minZoom: 1, maxZoom: 5, cover: true }

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

/** Scale from photo pixels to frame units at zoom 1. */
export function coverScale(photo: Size, frame: Size) {
  return Math.max(frame.width / photo.width, frame.height / photo.height)
}

/** Keeps a placement inside its limits; with `cover` the photo's edges never come inside the frame. */
export function clampPlacement(placement: Placement, photo: Size, frame: Size, limits: PlacementLimits): Placement {
  const zoom = clamp(Number.isFinite(placement.zoom) ? placement.zoom : 1, limits.minZoom, limits.maxZoom)
  const scale = coverScale(photo, frame) * zoom
  if (!limits.cover) return { zoom, cx: clamp(placement.cx, 0, 1), cy: clamp(placement.cy, 0, 1) }
  // Half the frame, as a fraction of the photo: the centre can't come closer than this to an edge.
  const halfX = frame.width / (2 * photo.width * scale)
  const halfY = frame.height / (2 * photo.height * scale)
  return { zoom, cx: halfX >= 0.5 ? 0.5 : clamp(placement.cx, halfX, 1 - halfX), cy: halfY >= 0.5 ? 0.5 : clamp(placement.cy, halfY, 1 - halfY) }
}

/** The photo's rectangle in frame units (it may reach outside the frame, which is then cut off). */
export function placedRect(photo: Size, frame: Size, placement: Placement): Rect {
  const scale = coverScale(photo, frame) * placement.zoom
  const width = photo.width * scale
  const height = photo.height * scale
  return { x: frame.width / 2 - placement.cx * width, y: frame.height / 2 - placement.cy * height, width, height }
}

/** Moves the photo by a drag of (dx, dy) frame units. */
export function panPlacement(placement: Placement, dx: number, dy: number, photo: Size, frame: Size, limits: PlacementLimits): Placement {
  const scale = coverScale(photo, frame) * placement.zoom
  return clampPlacement({ ...placement, cx: placement.cx - dx / (photo.width * scale), cy: placement.cy - dy / (photo.height * scale) }, photo, frame, limits)
}

/** Zooms by a factor, keeping the frame's centre on the same point of the photo. */
export function zoomPlacement(placement: Placement, factor: number, photo: Size, frame: Size, limits: PlacementLimits): Placement {
  return clampPlacement({ ...placement, zoom: placement.zoom * factor }, photo, frame, limits)
}
