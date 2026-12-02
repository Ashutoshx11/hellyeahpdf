/**
 * Time ↔ pixel maths for the timeline, the ruler's ticks, frame stepping and timecodes. `zoom` is pixels per
 * second of timeline.
 */

export const MIN_ZOOM = 4
export const MAX_ZOOM = 800
export const DEFAULT_ZOOM = 60

export const clampZoom = (zoom: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number.isFinite(zoom) ? zoom : DEFAULT_ZOOM))

export const timeToPx = (time: number, zoom: number) => time * zoom
export const pxToTime = (px: number, zoom: number) => Math.max(0, px / zoom)

/** Zoom that fits `duration` into `width` pixels, leaving a little room after the end. */
export const zoomToFit = (duration: number, width: number) => clampZoom((Math.max(1, width - 40)) / Math.max(1, duration * 1.05))

/** Zooming in or out around a point: the time under `anchorPx` (from the lane's left edge) stays where it is. */
export function zoomAround(zoom: number, nextZoom: number, scrollLeft: number, anchorPx: number) {
  const next = clampZoom(nextZoom)
  const time = (scrollLeft + anchorPx) / zoom
  return { zoom: next, scrollLeft: Math.max(0, time * next - anchorPx) }
}

const STEPS = [1 / 30, 0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800]

/** Labelled ticks at least `minGap` pixels apart, with unlabelled ones between, for times from `from` to `to`. */
export function rulerTicks(from: number, to: number, zoom: number, minGap = 72) {
  const major = STEPS.find((step) => step * zoom >= minGap) ?? STEPS[STEPS.length - 1]
  const minorCount = major * zoom >= 160 ? 10 : major * zoom >= 80 ? 5 : 2
  const minor = major / minorCount
  const ticks: { time: number; major: boolean }[] = []
  const first = Math.max(0, Math.floor(from / minor))
  const last = Math.ceil(to / minor)
  for (let index = first; index <= last && ticks.length < 2000; index++) {
    const time = Math.round(index * minor * 1e6) / 1e6
    ticks.push({ time, major: index % minorCount === 0 })
  }
  return { major, ticks }
}

/** The frame boundary nearest `time`, then `frames` frames on (negative goes back). Never before 0. */
export function stepFrames(time: number, fps: number, frames: number) {
  const frame = Math.round(time * fps)
  return Math.max(0, (frame + frames) / fps)
}

/** "0:05.12" (minutes, seconds, frames) at this frame rate; hours when there are some. */
export function timecode(time: number, fps: number) {
  const totalFrames = Math.max(0, Math.round((Number.isFinite(time) ? time : 0) * fps))
  const frames = totalFrames % fps
  const seconds = Math.floor(totalFrames / fps)
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const rest = seconds % 60
  const tail = `${String(rest).padStart(2, "0")}.${String(frames).padStart(2, "0")}`
  return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${tail}` : `${minutes}:${tail}`
}

/** A ruler label: "1:30", or "0:02.5" when ticks are closer than a second. */
export function rulerLabel(time: number, step: number) {
  const minutes = Math.floor(time / 60)
  const seconds = time - minutes * 60
  if (step >= 1) return `${minutes}:${String(Math.round(seconds)).padStart(2, "0")}`
  const decimals = step >= 0.1 ? 1 : 2
  return `${minutes}:${seconds.toFixed(decimals).padStart(3 + decimals, "0")}`
}
