/**
 * Speed ramps: instead of jumping from one speed to the next, the playback rate eases from one to the other over a
 * stretch of the recording. A speed region with `ramp` seconds eases in at its start and out at its end; where two
 * speeds meet, the longer of their ramps is used, centred on the join (and shortened so it never takes more than
 * half of either side).
 *
 * Inside a ramp the rate changes in a straight line over source time: v(x) = a + (b − a)·x / L for x in [0, L].
 * Program time is the integral of 1 / v, which has a closed form both ways, so the preview, the export's frames and
 * its sound all map times exactly:
 *
 *   τ(x) = L / (b − a) · ln(v(x) / a)          x(τ) = L·a·(e^{τ(b − a)/L} − 1) / (b − a)
 *
 * and the whole ramp lasts L·ln(b / a) / (b − a) (L / a when a = b).
 */

import type { ScreenProject, SpeedRegion } from "./project.ts"

/** A part of the finished video, as model/timeline.ts's `Segment` (named here so the two files don't import each other). */
type Segment = { sourceStart: number; sourceEnd: number; speed: number; programStart: number; programEnd: number; toSpeed?: number }

/** Longest ramp a speed region can have, seconds. */
export const MAX_SPEED_RAMP = 2
const EPSILON = 1e-6

const flat = (a: number, b: number) => Math.abs(b - a) < 1e-9

/** Seconds of program time a ramp of `length` source seconds from speed `a` to `b` lasts. */
export function rampDuration(length: number, a: number, b: number) {
  if (length <= 0) return 0
  return flat(a, b) ? length / a : (length * Math.log(b / a)) / (b - a)
}

/** Program seconds after the ramp starts at which source offset `x` plays. */
export function rampProgramAt(length: number, a: number, b: number, x: number) {
  if (length <= 0) return 0
  if (flat(a, b)) return x / a
  return (length / (b - a)) * Math.log((a + ((b - a) * x) / length) / a)
}

/** Source offset into the ramp shown `t` program seconds after it starts. */
export function rampSourceAt(length: number, a: number, b: number, t: number) {
  if (length <= 0) return 0
  if (flat(a, b)) return t * a
  return (length * a * Math.expm1((t * (b - a)) / length)) / (b - a)
}

/** The playback rate at source time `time` inside `segment` (constant unless it is a ramp). */
export function segmentSpeedAt(segment: Segment, time: number) {
  if (segment.toSpeed === undefined) return segment.speed
  const length = segment.sourceEnd - segment.sourceStart
  const x = Math.min(length, Math.max(0, time - segment.sourceStart))
  return length > 0 ? segment.speed + ((segment.toSpeed - segment.speed) * x) / length : segment.speed
}

/** Whether any speed region asks for a ramp. */
export const hasRamps = (speeds: SpeedRegion[]) => speeds.some((region) => (region.ramp ?? 0) > EPSILON)

const regionAt = (speeds: SpeedRegion[], time: number) => speeds.find((region) => time >= region.start - EPSILON && time < region.end - EPSILON) ?? null

/**
 * Turns the constant-speed segments into ramped ones: at every join inside one kept part (not across a cut) where
 * the speed changes and a ramp is asked for, a ramp segment replaces the last part of one and the first part of the
 * next. Program times are worked out again from the start. `breaks`: source times no ramp crosses (where one take
 * ends and the next begins, model/takes.ts), so every segment stays inside one take.
 */
export function applyRamps(segs: Segment[], doc: Pick<ScreenProject, "speeds">, breaks: number[] = []): Segment[] {
  if (!hasRamps(doc.speeds) || segs.length < 2) return segs
  // How much ramp each join gets (0 = a jump), by join index (between segs[i] and segs[i + 1]).
  const joins = segs.slice(0, -1).map((segment, index) => {
    const next = segs[index + 1]
    if (Math.abs(segment.sourceEnd - next.sourceStart) > EPSILON || flat(segment.speed, next.speed)) return 0
    if (breaks.some((time) => Math.abs(time - segment.sourceEnd) <= EPSILON)) return 0
    const before = regionAt(doc.speeds, (segment.sourceStart + segment.sourceEnd) / 2)
    const after = regionAt(doc.speeds, (next.sourceStart + next.sourceEnd) / 2)
    const wanted = Math.max(before?.ramp ?? 0, after?.ramp ?? 0)
    const room = Math.min(segment.sourceEnd - segment.sourceStart, next.sourceEnd - next.sourceStart)
    return Math.max(0, Math.min(wanted, room, MAX_SPEED_RAMP))
  })
  if (joins.every((length) => length <= EPSILON)) return segs

  const pieces: { sourceStart: number; sourceEnd: number; speed: number; toSpeed?: number }[] = []
  segs.forEach((segment, index) => {
    const head = index > 0 ? joins[index - 1] / 2 : 0
    const tail = index < joins.length ? joins[index] / 2 : 0
    const start = segment.sourceStart + head
    const end = segment.sourceEnd - tail
    if (end - start > EPSILON) pieces.push({ sourceStart: start, sourceEnd: end, speed: segment.speed })
    if (tail > EPSILON) pieces.push({ sourceStart: segment.sourceEnd - tail, sourceEnd: segment.sourceEnd + tail, speed: segment.speed, toSpeed: segs[index + 1].speed })
  })
  let program = 0
  return pieces.map((piece) => {
    const length = piece.sourceEnd - piece.sourceStart
    const duration = piece.toSpeed === undefined ? length / piece.speed : rampDuration(length, piece.speed, piece.toSpeed)
    const segment: Segment = { ...piece, programStart: program, programEnd: program + duration }
    program += duration
    return segment
  })
}
