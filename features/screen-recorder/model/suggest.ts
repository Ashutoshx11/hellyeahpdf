/**
 * "Suggest zooms": zooms planned from where the picture changes. The export worker samples the recording a few
 * times a second, compares each small greyscale frame with the one before (frame differencing) and reports how
 * much changed and where. This turns that into zooms. It knows nothing about the cursor or clicks (a browser
 * can't record another app's cursor), so it zooms on activity: typing, a menu opening, a panel updating.
 *
 * The shot rules (open and close on the whole screen, merge nearby moments into one zoom, hold long enough to
 * read, never yo-yo) follow OpenScreen's auto-zoom planner (MIT, © Siddharth Vaddem and OpenScreen contributors,
 * src/lib/ai-edition/timeline/zoom-suggestions.ts), which works from recorded clicks instead.
 */

import { clamp, makeId, type ZoomRegion } from "./project.ts"
import { defaultRamp, ZOOM_DEPTHS } from "./zoom.ts"

/** One comparison of two sampled frames: the share of the frame that changed and the box around the change (0–1). */
export type ActivitySample = { time: number; changed: number; x: number; y: number; width: number; height: number }

/** Changes smaller than this share of the frame are noise (a blinking caret, a clock). */
export const MIN_CHANGE = 0.0015
/** Changes bigger than this are a new screen or a scroll: worth showing whole, not zooming into. */
export const MAX_CHANGE = 0.35
/** Moments closer than this (seconds) and near each other share one zoom. */
export const MERGE_GAP = 2.5
/** How far apart (fraction of the frame) two moments may be and still share a zoom. */
export const MERGE_DISTANCE = 0.3
export const OPENING_WIDE = 1
export const CLOSING_WIDE = 0.8
export const LEAD = 0.4
export const TAIL = 1.4
export const MIN_HOLD = 1.6
export const MIN_WIDE_BETWEEN = 1.2
/** Margin kept around what a zoom frames, as a share of the frame. */
export const FIT_MARGIN = 0.12

type Shot = { first: number; last: number; left: number; top: number; right: number; bottom: number; weight: number; cx: number; cy: number }

export type Suggestion = Pick<ZoomRegion, "start" | "end" | "scale" | "x" | "y">

/** Plans zooms from activity samples, avoiding zooms already on the timeline. */
export function suggestZooms(samples: ActivitySample[], { start, end, existing = [] }: { start: number; end: number; existing?: { start: number; end: number }[] }): Suggestion[] {
  const moments = samples.filter((sample) => sample.time >= start + OPENING_WIDE - LEAD && sample.time <= end - CLOSING_WIDE && sample.changed >= MIN_CHANGE && sample.changed <= MAX_CHANGE)
  // A big change (a new screen) ends any shot in progress.
  const breaks = samples.filter((sample) => sample.changed > MAX_CHANGE).map((sample) => sample.time)
  const shots: Shot[] = []
  for (const moment of moments) {
    const cx = moment.x + moment.width / 2
    const cy = moment.y + moment.height / 2
    const shot = shots.at(-1)
    const near = shot && moment.time - shot.last <= MERGE_GAP && Math.hypot(cx - shot.cx, cy - shot.cy) <= MERGE_DISTANCE && !breaks.some((time) => time > shot.last && time < moment.time)
    if (shot && near) {
      const weight = shot.weight + moment.changed
      shot.cx = (shot.cx * shot.weight + cx * moment.changed) / weight
      shot.cy = (shot.cy * shot.weight + cy * moment.changed) / weight
      shot.weight = weight
      shot.last = moment.time
      shot.left = Math.min(shot.left, moment.x)
      shot.top = Math.min(shot.top, moment.y)
      shot.right = Math.max(shot.right, moment.x + moment.width)
      shot.bottom = Math.max(shot.bottom, moment.y + moment.height)
    } else {
      shots.push({ first: moment.time, last: moment.time, left: moment.x, top: moment.y, right: moment.x + moment.width, bottom: moment.y + moment.height, weight: moment.changed, cx, cy })
    }
  }

  const planned: Suggestion[] = []
  const taken = [...existing]
  for (const shot of shots) {
    let from = Math.max(start + OPENING_WIDE, shot.first - LEAD)
    let to = Math.min(end - CLOSING_WIDE, Math.max(shot.last + TAIL, from + MIN_HOLD))
    if (to - from < MIN_HOLD * 0.75) continue
    // The deepest preset (up to 2.2×) that still shows everything that changed, with a margin.
    const span = Math.max(shot.right - shot.left, shot.bottom - shot.top) + FIT_MARGIN * 2
    const fits = ZOOM_DEPTHS.filter((depth) => depth <= 2.2 && 1 / depth >= span)
    const scale = fits.at(-1) ?? ZOOM_DEPTHS[0]
    const ramp = defaultRamp(scale)
    // Keep clear of other zooms, ramps and a little wide shot between included.
    const clash = taken.find((other) => from < other.end + ramp + MIN_WIDE_BETWEEN && to > other.start - ramp - MIN_WIDE_BETWEEN)
    if (clash) {
      if (clash.start >= from) to = Math.min(to, clash.start - ramp * 2 - MIN_WIDE_BETWEEN)
      else from = Math.max(from, clash.end + ramp * 2 + MIN_WIDE_BETWEEN)
      if (to - from < MIN_HOLD * 0.75 || taken.some((other) => from < other.end && to > other.start)) continue
    }
    const suggestion = { start: round(from), end: round(to), scale, x: round(clamp((shot.left + shot.right) / 2, 0, 1)), y: round(clamp((shot.top + shot.bottom) / 2, 0, 1)) }
    planned.push(suggestion)
    taken.push(suggestion)
  }
  return planned
}

const round = (value: number) => Math.round(value * 1000) / 1000

export const toZoomRegion = (suggestion: Suggestion): ZoomRegion => ({ id: makeId(), ...suggestion, easing: "smooth", ramp: defaultRamp(suggestion.scale) })

/**
 * Compares two greyscale frames of the same size: the share of pixels that changed by more than `threshold`, and
 * the box around them, trimmed of the 5% most outlying changed pixels on each side so one stray pixel doesn't
 * stretch it.
 */
export function diffFrames(previous: Uint8Array, current: Uint8Array, width: number, height: number, threshold = 24): Omit<ActivitySample, "time"> {
  const xs = new Uint32Array(width)
  const ys = new Uint32Array(height)
  let count = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = y * width + x
      if (Math.abs(current[index] - previous[index]) > threshold) { xs[x]++; ys[y]++; count++ }
    }
  }
  if (!count) return { changed: 0, x: 0, y: 0, width: 0, height: 0 }
  const edge = (counts: Uint32Array, fromEnd: boolean) => {
    const skip = Math.floor(count * 0.05)
    let seen = 0
    for (let step = 0; step < counts.length; step++) {
      const index = fromEnd ? counts.length - 1 - step : step
      seen += counts[index]
      if (seen > skip) return index
    }
    return fromEnd ? counts.length - 1 : 0
  }
  const left = edge(xs, false)
  const right = edge(xs, true)
  const top = edge(ys, false)
  const bottom = edge(ys, true)
  return { changed: count / (width * height), x: left / width, y: top / height, width: (right - left + 1) / width, height: (bottom - top + 1) / height }
}

/** Rec. 601 luma of RGBA pixels. */
export function toGrey(rgba: Uint8ClampedArray | Uint8Array, into = new Uint8Array(rgba.length / 4)) {
  for (let index = 0, at = 0; index < into.length; index++, at += 4) into[index] = (rgba[at] * 77 + rgba[at + 1] * 150 + rgba[at + 2] * 29) >> 8
  return into
}
