/**
 * Snapping while dragging on the timeline: clip edges (and the playhead, and zero) pull a moving clip's start or end,
 * or a trimmed edge, when they're within a few pixels. Alt turns it off; that's the caller's choice.
 */

import { clipEnd, zoomEnd, type VideoProject } from "./document.ts"

/** Pixels within which an edge snaps. */
export const SNAP_PX = 8

/** Every time an edge could snap to: 0, the playhead, and each clip's start and end (except the clips being moved). */
export function snapPoints(doc: VideoProject, playhead: number | null, exclude: Iterable<string> = []) {
  const skip = new Set(exclude)
  const points = new Set<number>([0])
  if (playhead !== null && Number.isFinite(playhead)) points.add(playhead)
  for (const track of doc.tracks) {
    for (const clip of track.clips) {
      if (skip.has(clip.id)) continue
      points.add(clip.start)
      points.add(clipEnd(clip))
    }
  }
  for (const zoom of doc.zooms) {
    if (skip.has(zoom.id)) continue
    points.add(zoom.start)
    points.add(zoomEnd(zoom))
  }
  return [...points].sort((a, b) => a - b)
}

/** The nearest point within `threshold` seconds of `time`, or `time` itself. */
export function snapTime(time: number, points: number[], threshold: number): { time: number; snapped: number | null } {
  let best: number | null = null
  for (const point of points) {
    const distance = Math.abs(point - time)
    if (distance <= threshold && (best === null || distance < Math.abs(best - time))) best = point
  }
  return best === null ? { time, snapped: null } : { time: best, snapped: best }
}

/**
 * Snaps a moving clip: whichever of its start or end is nearer a point wins, and the clip moves so that edge sits on
 * it. Returns the new start and the point it snapped to (for drawing a guide).
 */
export function snapMove(start: number, duration: number, points: number[], threshold: number): { start: number; snapped: number | null } {
  const byStart = snapTime(start, points, threshold)
  const byEnd = snapTime(start + duration, points, threshold)
  const startGap = byStart.snapped === null ? Infinity : Math.abs(byStart.snapped - start)
  const endGap = byEnd.snapped === null ? Infinity : Math.abs(byEnd.snapped - (start + duration))
  if (startGap === Infinity && endGap === Infinity) return { start: Math.max(0, start), snapped: null }
  if (startGap <= endGap) return { start: Math.max(0, byStart.time), snapped: byStart.snapped }
  return { start: Math.max(0, byEnd.time - duration), snapped: byEnd.snapped }
}
