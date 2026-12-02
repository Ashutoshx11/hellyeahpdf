/** Time maths: ranges, which frames to take, and how a GIF's frames are timed. */

import type { GifPlan, TimeRange } from "./types.ts"

/** The shortest clip a range can make, in seconds. */
export const MIN_CLIP = 0.1
/** Extract Frames makes at most this many images in one go. */
export const MAX_FRAMES = 300
/** GIFs are capped so a long, wide clip can't take minutes and hundreds of MB. */
export const MAX_GIF_FRAMES = 600
export const MAX_GIF_WIDTH = 1280
export const MIN_GIF_WIDTH = 32

const round3 = (value: number) => Math.round(value * 1000) / 1000

/** A range inside the file: start before end, both within the duration, at least MIN_CLIP long. */
export function clampRange(range: TimeRange | undefined, duration: number): { start: number; end: number } {
  const total = Math.max(0, duration)
  if (total <= MIN_CLIP) return { start: 0, end: total }
  const start = Math.min(Math.max(0, range?.start ?? 0), total - MIN_CLIP)
  const end = Math.min(total, Math.max(start + MIN_CLIP, range?.end ?? total))
  return { start: round3(start), end: round3(end) }
}

/** True when a range covers the whole file, so it needn't be applied at all. */
export const isWholeFile = (range: { start: number; end: number }, duration: number) => range.start <= 0.001 && range.end >= duration - 0.001

/** Every `interval` seconds from the range's start, up to MAX_FRAMES. */
export function everyInterval(interval: number, range: { start: number; end: number }) {
  const step = Math.max(0.04, interval)
  const times: number[] = []
  for (let time = range.start; time < range.end - 1e-6 && times.length < MAX_FRAMES; time = range.start + step * times.length) times.push(round3(time))
  return times
}

/**
 * `count` frames spread evenly, each in the middle of its slice of the range. The middle avoids the very first
 * frame (often black) and the very end, where there may be no frame at all.
 */
export function evenlySpaced(count: number, range: { start: number; end: number }) {
  const total = Math.min(MAX_FRAMES, Math.max(1, Math.floor(count)))
  const length = range.end - range.start
  return Array.from({ length: total }, (_, index) => round3(range.start + (length * (index + 0.5)) / total))
}

/** How many frames each choice would make, for the button label before running. */
export function frameCount(mode: "interval" | "count" | "single", value: number, range: { start: number; end: number }) {
  if (mode === "single") return 1
  return mode === "count" ? Math.min(MAX_FRAMES, Math.max(1, Math.floor(value))) : everyInterval(value, range).length
}

/**
 * Frame delays in milliseconds for `count` frames at `fps`. GIF stores hundredths of a second, so 15 fps
 * (6.67 cs) can't be exact; the rounding error is carried to the next frame (7, 6, 7, 7, 6, 7…) so the GIF
 * keeps real time. Browsers treat delays under 2 cs as 10 cs, so frames never go below 20 ms.
 */
export function gifDelays(count: number, fps: number) {
  const ideal = 100 / fps
  const delays: number[] = []
  let carried = 0
  for (let index = 0; index < count; index++) {
    const exact = ideal + carried
    const rounded = Math.max(2, Math.round(exact))
    carried = exact - rounded
    delays.push(rounded * 10)
  }
  return delays
}

export type GifOptions = { start: number; end: number; fps: number; width: number; loop: boolean }

/** What the GIF tool asks for, turned into exact frames, size and timing. Errors are worded for people. */
export function planGif(options: GifOptions, source: { width: number; height: number; duration: number }): GifPlan | { error: string } {
  const range = clampRange({ start: options.start, end: options.end }, source.duration)
  const fps = Math.min(30, Math.max(1, Math.round(options.fps)))
  const width = Math.round(Math.min(MAX_GIF_WIDTH, source.width, Math.max(MIN_GIF_WIDTH, options.width)))
  const height = Math.max(1, Math.round((width * source.height) / source.width))
  const count = Math.max(1, Math.floor((range.end - range.start) * fps + 1e-6))
  if (count > MAX_GIF_FRAMES) {
    return { error: `That’s ${count} frames; a GIF can have up to ${MAX_GIF_FRAMES}. Choose a shorter part or fewer frames per second.` }
  }
  const timestamps = Array.from({ length: count }, (_, index) => round3(range.start + index / fps))
  return { timestamps, delays: gifDelays(count, fps), width, height, repeat: options.loop ? 0 : -1, start: range.start, end: range.end, fps }
}

/**
 * A rough GIF size before making it: about a third of a byte per pixel per frame for camera footage after
 * LZW. Screen recordings and flat graphics come out much smaller; this is meant as a warning, not a promise.
 */
export function estimateGifBytes(plan: Pick<GifPlan, "width" | "height" | "timestamps">) {
  return Math.round(plan.width * plan.height * plan.timestamps.length * 0.33 + 800)
}
