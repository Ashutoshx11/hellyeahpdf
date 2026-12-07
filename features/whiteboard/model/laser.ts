/**
 * The laser pointer: a trail that follows the pointer and fades within a second. It's never part of the board, so
 * nothing is saved or undone; on a live board everyone sees each other's trails.
 */

import type { Point } from "./board.ts"

export type TrailPoint = Point & { t: number }

/** How long a point of the trail stays visible. */
export const LASER_FADE_MS = 900
/** A pause longer than this starts a new stroke, so two flicks aren't joined by a line. */
export const LASER_GAP_MS = 250
const MAX_POINTS = 160

/** The trail without the points that have faded out. Returns the same array when nothing changed. */
export function pruneTrail(trail: readonly TrailPoint[], now: number): readonly TrailPoint[] {
  let first = 0
  while (first < trail.length && now - trail[first].t >= LASER_FADE_MS) first++
  return first ? trail.slice(first) : trail
}

/** Adds a point to the end of a trail (dropping faded and surplus points). */
export function extendTrail(trail: readonly TrailPoint[], point: Point, now: number): TrailPoint[] {
  const next = [...pruneTrail(trail, now), { x: point.x, y: point.y, t: now }]
  return next.length > MAX_POINTS ? next.slice(next.length - MAX_POINTS) : next
}

export type LaserPoint = Point & { alpha: number }

/**
 * The strokes to draw, smoothed: points that arrive far apart (another screen's laser comes in bursts) are joined by
 * a curve through their neighbours instead of straight lines. `alpha` falls from 1 at the newest point to 0 as a point
 * fades. A pause longer than LASER_GAP_MS starts a new stroke.
 */
export function trailStrokes(trail: readonly TrailPoint[], now: number, spacing = 4): LaserPoint[][] {
  const strokes: TrailPoint[][] = []
  for (const point of trail) {
    if (now - point.t >= LASER_FADE_MS) continue
    const last = strokes.at(-1)
    if (last && point.t - last[last.length - 1].t <= LASER_GAP_MS) last.push(point)
    else strokes.push([point])
  }
  const fade = (t: number) => Math.min(1, Math.max(0, 1 - (now - t) / LASER_FADE_MS))
  return strokes.filter((stroke) => stroke.length > 1).map((stroke) => {
    const out: LaserPoint[] = [{ x: stroke[0].x, y: stroke[0].y, alpha: fade(stroke[0].t) }]
    for (let index = 1; index < stroke.length; index++) {
      const p0 = stroke[Math.max(0, index - 2)], p1 = stroke[index - 1], p2 = stroke[index], p3 = stroke[Math.min(stroke.length - 1, index + 1)]
      const pieces = Math.min(16, Math.max(1, Math.ceil(Math.hypot(p2.x - p1.x, p2.y - p1.y) / spacing)))
      for (let piece = 1; piece <= pieces; piece++) {
        const u = piece / pieces, u2 = u * u, u3 = u2 * u
        // Catmull-Rom through p1 and p2, steered by their neighbours.
        const at = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * u + (2 * a - 5 * b + 4 * c - d) * u2 + (-a + 3 * b - 3 * c + d) * u3)
        out.push({ x: at(p0.x, p1.x, p2.x, p3.x), y: at(p0.y, p1.y, p2.y, p3.y), alpha: fade(p1.t + (p2.t - p1.t) * u) })
      }
    }
    return out
  })
}
