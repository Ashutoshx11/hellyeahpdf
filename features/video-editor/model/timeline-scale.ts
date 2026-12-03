/**
 * Time ↔ pixel maths for the timeline, the ruler's ticks, frame stepping and timecodes. `zoom` is pixels per
 * second of timeline.
 */

import { clampTo, zoomAroundPoint } from "../../../components/media-tools/timeline/scale.ts"

export const MIN_ZOOM = 4
export const MAX_ZOOM = 800
export const DEFAULT_ZOOM = 60

export const clampZoom = (zoom: number) => clampTo(zoom, { min: MIN_ZOOM, max: MAX_ZOOM }, DEFAULT_ZOOM)

export { pxToTime, rulerLabel, rulerTicks, timeToPx } from "../../../components/media-tools/timeline/scale.ts"
export const ZOOM_RANGE = { min: MIN_ZOOM, max: MAX_ZOOM }

/** Zoom that fits `duration` into `width` pixels, leaving a little room after the end. */
export const zoomToFit = (duration: number, width: number) => clampZoom((Math.max(1, width - 40)) / Math.max(1, duration * 1.05))

/** Zooming in or out around a point: the time under `anchorPx` (from the lane's left edge) stays where it is. */
export const zoomAround = (zoom: number, nextZoom: number, scrollLeft: number, anchorPx: number) => zoomAroundPoint(zoom, clampZoom(nextZoom), scrollLeft, anchorPx)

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
