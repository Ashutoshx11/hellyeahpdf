/**
 * The 3D camera: how the screen is turned at any moment, and the set of angles the layout must leave room for.
 *
 * Adapted from OpenScreen (MIT, © Siddharth Vaddem and OpenScreen contributors), docs/3d-effects-v2.md: two fixed
 * angles, "screen turned left" and "screen turned right" (seen from a little above, a slight roll), and an orbit in
 * which the eye circles the screen: up to 22° left or right, resting 4° above, up to 12° higher or lower. OpenScreen
 * poses its orbit by the cursor or by the zoom's focus point (its manual focus mode); this tool doesn't track the
 * cursor, so the orbit is posed by the zoom's focus point, or, over the whole video, drifts slowly on its own.
 * As in OpenScreen the layout is sized for the whole orbit, so the screen doesn't breathe as the eye moves.
 *
 * Angles use lib/graphics/perspective.ts's convention: positive y sends the right edge away, positive x the top.
 */

import { FLAT, type Tilt } from "../../../lib/graphics/perspective.ts"
import type { Look } from "./look.ts"
import { clamp, MAX_RAMP } from "./project.ts"
import { CHAIN_GAP, EASINGS, programZooms, type Camera } from "./zoom.ts"

export const FIXED_ANGLES: Record<"left" | "right", Tilt> = {
  left: { x: -10, y: -18, z: -2 },
  right: { x: -10, y: 18, z: 2 },
}

/** OpenScreen's orbit: azimuth at the edges, resting elevation, elevation at the top and bottom (degrees). */
export const ORBIT = { azimuth: 22, rest: 4, elevation: 12 }
/** Seconds for one slow sweep of the orbit over the whole video. */
export const ORBIT_PERIOD = 14

/** The angle that puts the eye on the orbit for a focus point (0–1 across and down the recording). */
export function orbitTilt(fx: number, fy: number): Tilt {
  const azimuth = (clamp(fx, 0, 1) - 0.5) * 2 * ORBIT.azimuth
  const elevation = ORBIT.rest + (0.5 - clamp(fy, 0, 1)) * 2 * ORBIT.elevation
  // Eye to the right: the right side comes toward us. Eye above: the top comes toward us.
  return { x: -elevation, y: -azimuth, z: 0 }
}

/** The slow orbit's focus point at program time `t`: a wide, gentle figure that never stops. */
export function driftPoint(t: number) {
  const phase = (2 * Math.PI * t) / ORBIT_PERIOD
  return { x: 0.5 + 0.42 * Math.sin(phase), y: 0.5 + 0.3 * Math.sin(phase * 0.62 + 1.1) }
}

const scaleTilt = (tilt: Tilt, by: number): Tilt => ({ x: tilt.x * by, y: tilt.y * by, z: tilt.z * by })

/**
 * How far into a zoom the video is at program time `t`, 0–1: 1 inside a zoom and between chained zooms, easing
 * over each zoom's ramp like the camera itself (model/zoom.ts cameraAt).
 */
export function zoomWeight(zooms: ReturnType<typeof programZooms>, t: number): number {
  let best = 0
  for (let index = 0; index < zooms.length; index++) {
    const { region, start, end } = zooms[index]
    if (t >= start && t <= end) return 1
    const next = zooms[index + 1]
    if (t > end && next && next.start > t && next.start - end <= CHAIN_GAP) return 1
    const ramp = clamp(region.ramp, 0.05, MAX_RAMP)
    const ease = EASINGS[region.easing]
    if (t < start && t > start - ramp) best = Math.max(best, ease((t - (start - ramp)) / ramp))
    else if (t > end && t < end + ramp) best = Math.max(best, 1 - ease((t - end) / ramp))
  }
  return best
}

/** How much of the 3D layout applies: always all of it over the whole video, the zoom's weight otherwise. */
export const layoutWeight = (look: Look, weight: number) => (look.camera3d.scope === "video" ? 1 : clamp(weight, 0, 1))

/** The screen's angle at program time `t`, with the camera (its focus point) and zoom weight at that time. */
export function tiltAt(look: Look, t: number, camera: Pick<Camera, "x" | "y">, weight: number): Tilt {
  const { preset, scope, strength } = look.camera3d
  if (preset === "off" || strength <= 0) return FLAT
  const amount = (clamp(strength, 0, 100) / 100) * (scope === "video" ? 1 : clamp(weight, 0, 1))
  if (amount <= 0) return FLAT
  if (preset !== "orbit") return scaleTilt(FIXED_ANGLES[preset], amount)
  const focus = scope === "video" ? driftPoint(t) : camera
  return scaleTilt(orbitTilt(focus.x, focus.y), amount)
}

/** Every angle the screen can take with this look, so the layout can be sized once for all of them. */
export function tiltEnvelope(look: Look): Tilt[] {
  const { preset, strength } = look.camera3d
  if (preset === "off" || strength <= 0) return [FLAT]
  const by = clamp(strength, 0, 100) / 100
  if (preset !== "orbit") return [scaleTilt(FIXED_ANGLES[preset], by)]
  const steps = [0, 0.5, 1]
  return steps.flatMap((fx) => steps.map((fy) => scaleTilt(orbitTilt(fx, fy), by)))
}
