/**
 * Camera moves for edited video: zoom regions (a camera that zooms into a point of the frame and back out, panning
 * straight across when two zooms are close together) and transform keyframes (a picture's position and scale over
 * time, as in a Ken Burns move). Pure maths, shared by the preview and the export so both draw the same frame.
 *
 * The easing curves (`cubicBezier`, `easeSpring`) and the log-space zoom (`scaleLerp`) are adapted from OpenScreen
 * (https://github.com/siddharthvaddem/openscreen, src/lib/zoomMath/mathUtils.ts), Copyright (c) Siddharth Vaddem and
 * OpenScreen contributors, MIT License; see NOTICE.md.
 *
 * Times are seconds; focus points are fractions of the frame (0,0 top left, 1,1 bottom right).
 */

export type Easing = "linear" | "ease" | "smooth" | "spring"
export const EASINGS: readonly Easing[] = ["linear", "ease", "smooth", "spring"]

export const MIN_ZOOM_DEPTH = 1.1
export const MAX_ZOOM_DEPTH = 4
export const MAX_ZOOM_EASE = 5
/** Two zooms at most this far apart are chained: the camera pans from one to the next instead of zooming out and in. */
export const CHAIN_GAP = 1

export type FocusPoint = { x: number; y: number }

export type ZoomRegion = {
  id: string
  start: number
  duration: number
  /** How far in: 1.1–4. */
  depth: number
  /** The point the camera zooms into. */
  focus: FocusPoint
  /** Seconds the camera takes to zoom in after `start`, and to zoom out before the end. */
  easeIn: number
  easeOut: number
  easing: Easing
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value))

/* ------------------------------------------------------------ easing */

function sampleBezier(a1: number, a2: number, t: number) {
  const u = 1 - t
  return 3 * a1 * u * u * t + 3 * a2 * u * t * t + t * t * t
}

function sampleBezierSlope(a1: number, a2: number, t: number) {
  const u = 1 - t
  return 3 * a1 * u * u + 6 * (a2 - a1) * u * t + 3 * (1 - a2) * t * t
}

/** CSS-style cubic-bezier(x1, y1, x2, y2) at progress t: Newton steps, then bisection if they stall. */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number, t: number) {
  const target = clamp01(t)
  let solved = target
  for (let i = 0; i < 8; i++) {
    const error = sampleBezier(x1, x2, solved) - target
    const slope = sampleBezierSlope(x1, x2, solved)
    if (Math.abs(error) < 1e-6 || Math.abs(slope) < 1e-6) break
    solved -= error / slope
  }
  let lower = 0
  let upper = 1
  solved = clamp01(solved)
  for (let i = 0; i < 20; i++) {
    const x = sampleBezier(x1, x2, solved)
    if (Math.abs(x - target) < 1e-6) break
    if (x < target) lower = solved
    else upper = solved
    solved = (lower + upper) / 2
  }
  return sampleBezier(y1, y2, solved)
}

const SPRING_OMEGA_T = 7
const SPRING_END = 1 - (1 + SPRING_OMEGA_T) * Math.exp(-SPRING_OMEGA_T)

/** A critically damped spring's rise, scaled to land on 1 at the end: it leaves quickly and settles softly. */
export function easeSpring(t: number) {
  const x = SPRING_OMEGA_T * clamp01(t)
  return (1 - (1 + x) * Math.exp(-x)) / SPRING_END
}

/** Progress 0–1 through a move, eased. 0 and 1 map to themselves. */
export function ease(easing: Easing, t: number) {
  const x = clamp01(t)
  switch (easing) {
    case "linear": return x
    case "ease": return cubicBezier(0.25, 0.1, 0.25, 1, x)
    case "smooth": return x * x * x * (x * (x * 6 - 15) + 10)
    case "spring": return easeSpring(x)
  }
}

/** Zoom between scales a and b in log space, the way a zoom is perceived (2× → 4× feels like 1× → 2×). */
export function scaleLerp(a: number, b: number, t: number) {
  const from = Math.max(a, 1e-3)
  return from * (Math.max(b, 1e-3) / from) ** t
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t

/* ------------------------------------------------------------ zoom regions */

/** Where the camera looks: its zoom, and the frame point (fractions) it would like in the middle. */
export type CameraState = { scale: number; x: number; y: number }
export const NO_ZOOM: CameraState = { scale: 1, x: 0.5, y: 0.5 }

const regionState = (region: ZoomRegion): CameraState => ({ scale: region.depth, x: region.focus.x, y: region.focus.y })

function mix(a: CameraState, b: CameraState, t: number): CameraState {
  return { scale: scaleLerp(a.scale, b.scale, t), x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) }
}

const regionEnd = (region: ZoomRegion) => region.start + region.duration

/** Whether `next` follows `region` closely enough for the camera to pan across instead of zooming out and back in. */
export const chained = (region: ZoomRegion, next: ZoomRegion | undefined) => !!next && next.start - regionEnd(region) <= CHAIN_GAP + 1e-9

/**
 * The camera at time t. Inside a region it eases in from the whole frame over `easeIn` seconds, holds, and eases back
 * out over `easeOut`. Between two chained regions it pans and rezooms from one to the other over a window running from
 * the first one's zoom-out to the second one's zoom-in (the gap between them included), with the second one's easing.
 * `regions` must be sorted by start and not overlap.
 */
export function cameraAt(regions: readonly ZoomRegion[], t: number): CameraState {
  for (let index = 0; index < regions.length; index++) {
    const region = regions[index]
    const end = regionEnd(region)
    const next = regions[index + 1]
    const linked = chained(region, next)
    // The pan to a chained region covers the gap between them.
    if (linked && t >= end && t < next.start) return panBetween(region, next, t)
    if (t < region.start || t >= end) continue
    const previous = regions[index - 1]
    const fromPrevious = previous && chained(previous, region)
    if (t < region.start + region.easeIn) {
      if (fromPrevious) return panBetween(previous, region, t)
      return mix(NO_ZOOM, regionState(region), ease(region.easing, region.easeIn > 0 ? (t - region.start) / region.easeIn : 1))
    }
    if (t >= end - region.easeOut) {
      if (linked) return panBetween(region, next, t)
      return mix(NO_ZOOM, regionState(region), ease(region.easing, region.easeOut > 0 ? (end - t) / region.easeOut : 1))
    }
    return regionState(region)
  }
  return NO_ZOOM
}

function panBetween(from: ZoomRegion, to: ZoomRegion, t: number) {
  const begin = regionEnd(from) - from.easeOut
  const finish = to.start + to.easeIn
  const p = finish - begin > 1e-9 ? (t - begin) / (finish - begin) : 1
  return mix(regionState(from), regionState(to), ease(to.easing, p))
}

/**
 * The camera as a transform of the frame: a point p (project pixels) is drawn at p × scale + (x, y). The point it
 * looks at is kept far enough from the edges that the zoomed picture always covers the frame.
 */
export function cameraTransform(state: CameraState, width: number, height: number) {
  const scale = Math.max(1, state.scale)
  const margin = 1 / (2 * scale)
  const cx = Math.min(1 - margin, Math.max(margin, state.x)) * width
  const cy = Math.min(1 - margin, Math.max(margin, state.y)) * height
  return { scale, x: width / 2 - cx * scale, y: height / 2 - cy * scale }
}

export const isIdentity = (camera: { scale: number; x: number; y: number }) => Math.abs(camera.scale - 1) < 1e-6 && Math.abs(camera.x) < 1e-6 && Math.abs(camera.y) < 1e-6

/* ------------------------------------------------------------ transform keyframes */

/** A picture's move at a moment: added to its position (project pixels) and multiplying its scale. */
export type MotionKey = {
  /** Seconds into the clip. */
  time: number
  x: number
  y: number
  scale: number
  /** Multiplies the clip's opacity (0 to 1); a key without one leaves it alone. */
  opacity?: number
  /** Multiplies the clip's volume (0 to 1); a key without one leaves it alone. */
  volume?: number
  /** How the move eases into this key from the one before. */
  easing: Easing
}

export const NO_MOTION = { x: 0, y: 0, scale: 1 }

/**
 * The move at `time` seconds into a clip. Before the first key it holds the first, after the last the last; between
 * two keys it eases with the later key's curve (the scale in log space). `keys` must be sorted by time.
 */
export function motionAt(keys: readonly MotionKey[], time: number): { x: number; y: number; scale: number } {
  if (!keys.length) return NO_MOTION
  if (time <= keys[0].time) return { x: keys[0].x, y: keys[0].y, scale: keys[0].scale }
  const last = keys[keys.length - 1]
  if (time >= last.time) return { x: last.x, y: last.y, scale: last.scale }
  let index = 1
  while (keys[index].time <= time) index++
  const a = keys[index - 1]
  const b = keys[index]
  const p = ease(b.easing, b.time - a.time > 1e-9 ? (time - a.time) / (b.time - a.time) : 1)
  return { x: lerp(a.x, b.x, p), y: lerp(a.y, b.y, p), scale: scaleLerp(a.scale, b.scale, p) }
}

/** Opacity and volume multipliers at `time` seconds into a clip, eased like the move. Keys that set neither give 1. */
export function levelsAt(keys: readonly MotionKey[], time: number): { opacity: number; volume: number } {
  const level = (get: (key: MotionKey) => number | undefined) => {
    const set = keys.filter((key) => get(key) !== undefined)
    if (!set.length) return 1
    if (time <= set[0].time) return get(set[0])!
    const last = set[set.length - 1]
    if (time >= last.time) return get(last)!
    let index = 1
    while (set[index].time <= time) index++
    const a = set[index - 1]
    const b = set[index]
    return lerp(get(a)!, get(b)!, ease(b.easing, b.time - a.time > 1e-9 ? (time - a.time) / (b.time - a.time) : 1))
  }
  return { opacity: level((key) => key.opacity), volume: level((key) => key.volume) }
}

export type KenBurns = "zoom-in" | "zoom-out" | "pan-left" | "pan-right"

/**
 * Keyframes for a Ken Burns move over a clip `duration` long. `travel` is how far a pan may move the picture (project
 * pixels) before its edge shows: the room a 1.2× picture has beyond the frame on each side.
 */
export function kenBurnsKeys(preset: KenBurns, duration: number, travel: number): MotionKey[] {
  const end = Math.max(0, duration)
  const key = (time: number, x: number, scale: number): MotionKey => ({ time, x, y: 0, scale, easing: "linear" })
  switch (preset) {
    case "zoom-in": return [key(0, 0, 1), key(end, 0, 1.2)]
    case "zoom-out": return [key(0, 0, 1.2), key(end, 0, 1)]
    // The camera pans left, so the picture slides right.
    case "pan-left": return [key(0, -travel, 1.2), key(end, travel, 1.2)]
    case "pan-right": return [key(0, travel, 1.2), key(end, -travel, 1.2)]
  }
}
