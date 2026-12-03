/**
 * Zoom maths: the depth presets, the easing curves, how far in the camera is at any moment, and where it looks.
 *
 * Ported and adapted from OpenScreen (MIT, © Siddharth Vaddem and OpenScreen contributors):
 * src/lib/ai-edition/timeline/zoom-scale.ts (the depth table), src/lib/zoomMath/mathUtils.ts (cubicBezier,
 * easeSpring, scaleLerp), src/lib/zoomMath/constants.ts (transition length, chained zooms) and
 * src/lib/zoomMath/zoomTransform.ts (the focus travelling to the centre while the scale grows in log space).
 * Here transitions are measured on the finished video's clock (program time), so a sped-up part doesn't rush them.
 */

import { clamp, MAX_RAMP, MAX_ZOOM, MIN_ZOOM, type ScreenProject, type ZoomEasing, type ZoomRegion } from "./project.ts"
import { sourceToProgram, type Segment } from "./timeline.ts"

/** The depths offered, shallowest first (OpenScreen's table). */
export const ZOOM_DEPTHS = [1.25, 1.5, 1.8, 2.2, 3.5, 5] as const
export const DEFAULT_ZOOM_SCALE = 1.8
/** Two zooms closer than this (program seconds) are chained: the camera pans from one to the next instead of pulling out. */
export const CHAIN_GAP = 1.5

/** How long a zoom takes to go in or out by default: longer for a deeper zoom (0.7 s at 1.25×, 0.9 s at 1.8×). */
export const defaultRamp = (scale: number) => Math.round((0.6 + 0.55 * Math.log(Math.max(1, scale))) * 100) / 100

function sampleBezier(a1: number, a2: number, t: number) {
  const u = 1 - t
  return 3 * a1 * u * u * t + 3 * a2 * u * t * t + t * t * t
}

function sampleBezierSlope(a1: number, a2: number, t: number) {
  const u = 1 - t
  return 3 * a1 * u * u + 6 * (a2 - a1) * u * t + 3 * (1 - a2) * t * t
}

/** CSS-style cubic-bezier(x1, y1, x2, y2) at `t`: Newton steps, then bisection when they don't converge. */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number, t: number) {
  const target = clamp(t, 0, 1)
  let solved = target
  for (let step = 0; step < 8; step++) {
    const error = sampleBezier(x1, x2, solved) - target
    const slope = sampleBezierSlope(x1, x2, solved)
    if (Math.abs(error) < 1e-6 || Math.abs(slope) < 1e-6) break
    solved -= error / slope
  }
  let lower = 0
  let upper = 1
  solved = clamp(solved, 0, 1)
  for (let step = 0; step < 10; step++) {
    const value = sampleBezier(x1, x2, solved)
    if (Math.abs(value - target) < 1e-6) break
    if (value < target) lower = solved
    else upper = solved
    solved = (lower + upper) / 2
  }
  return sampleBezier(y1, y2, solved)
}

const SPRING = 7
const SPRING_END = 1 - (1 + SPRING) * Math.exp(-SPRING)

/** A critically damped spring that lands exactly on 1: leaves gently, settles without overshoot. */
export function easeSpring(t: number) {
  const x = SPRING * clamp(t, 0, 1)
  return (1 - (1 + x) * Math.exp(-x)) / SPRING_END
}

export const EASINGS: Record<ZoomEasing, (t: number) => number> = {
  smooth: easeSpring,
  snappy: (t) => cubicBezier(0.16, 1, 0.3, 1, t),
  linear: (t) => clamp(t, 0, 1),
}

export const EASING_LABEL: Record<ZoomEasing, string> = { smooth: "Smooth", snappy: "Snappy", linear: "Linear" }

/** Scale between `a` and `b`, in log space, the way a zoom is perceived. */
export function scaleLerp(a: number, b: number, t: number) {
  const from = Math.max(a, 1e-3)
  return from * (Math.max(b, 1e-3) / from) ** t
}

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t

/** The camera at a moment: how far in (1 = the whole frame), and the point of the recording it looks at (0–1). */
export type Camera = { scale: number; x: number; y: number }
export const WIDE: Camera = { scale: 1, x: 0.5, y: 0.5 }

type Timed = { region: ZoomRegion; start: number; end: number }

/** Zooms on the program clock, in order. Zooms entirely inside a cut disappear. */
export function programZooms(doc: Pick<ScreenProject, "zooms">, segs: Segment[]): Timed[] {
  return doc.zooms
    .map((region) => ({ region, start: sourceToProgram(segs, region.start), end: sourceToProgram(segs, region.end) }))
    .filter((zoom) => zoom.end > zoom.start)
    .sort((a, b) => a.start - b.start)
}

/**
 * The camera at program time `t`. Inside a zoom it's fully in; around one it eases in (before) or out (after) over
 * the zoom's ramp; between two zooms close together it pans and rescales from one to the other.
 */
export function cameraAt(zooms: Timed[], t: number): Camera {
  let best: Camera = WIDE
  let strength = 0
  for (let index = 0; index < zooms.length; index++) {
    const { region, start, end } = zooms[index]
    const target: Camera = { scale: clamp(region.scale, MIN_ZOOM, MAX_ZOOM), x: region.x, y: region.y }
    const ease = EASINGS[region.easing]
    const ramp = clamp(region.ramp, 0.05, MAX_RAMP)
    if (t >= start && t <= end) return target
    const next = zooms[index + 1]
    if (t > end && next && next.start > t && next.start - end <= CHAIN_GAP) {
      const k = EASINGS.smooth((t - end) / (next.start - end))
      return { scale: scaleLerp(target.scale, next.region.scale, k), x: lerp(target.x, next.region.x, k), y: lerp(target.y, next.region.y, k) }
    }
    let amount = 0
    if (t < start && t > start - ramp) amount = ease((t - (start - ramp)) / ramp)
    else if (t > end && t < end + ramp) amount = 1 - ease((t - end) / ramp)
    if (amount > strength) {
      strength = amount
      best = { scale: scaleLerp(1, target.scale, amount), x: lerp(0.5, target.x, amount), y: lerp(0.5, target.y, amount) }
    }
  }
  return best
}

export type Rect = { x: number; y: number; width: number; height: number }

/**
 * The transform that applies a camera to the recording drawn at `frame` on a `width`×`height` canvas: a point p
 * goes to p·scale + (tx, ty). The point looked at travels to the centre as the zoom grows, and is held back so the
 * view stays inside the recording when the recording is big enough to fill it.
 */
export function cameraTransform(camera: Camera, frame: Rect, width: number, height: number) {
  const scale = camera.scale
  if (scale <= 1.0001) return { scale: 1, tx: 0, ty: 0 }
  const half = (size: number) => size / (2 * scale)
  const look = (point: number, start: number, size: number, view: number) => {
    const at = start + point * size
    // Keep the view (view/scale wide) inside the recording when it fits; centre on the recording when it doesn't.
    return size >= view / scale ? clamp(at, start + half(view), start + size - half(view)) : start + size / 2
  }
  // cameraAt() already moves the point looked at from the middle to the target as the zoom eases in, so here it
  // simply goes to the centre of the frame.
  const fx = look(camera.x, frame.x, frame.width, width)
  const fy = look(camera.y, frame.y, frame.height, height)
  return { scale, tx: width / 2 - fx * scale, ty: height / 2 - fy * scale }
}

/** The depth preset nearest a scale (for the inspector's buttons). */
export const nearestDepth = (scale: number) => ZOOM_DEPTHS.reduce((best, depth) => (Math.abs(depth - scale) < Math.abs(best - scale) ? depth : best), ZOOM_DEPTHS[0])
