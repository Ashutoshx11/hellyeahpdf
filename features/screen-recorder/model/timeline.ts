/**
 * Source time ↔ program time. The finished video plays the trimmed recording with the cuts left out, each part at
 * its speed. `segments()` lists those parts in order; the preview, the export, the zooms' easing and the captions
 * all map times through it, so they agree.
 */

import { applyRamps, rampProgramAt, rampSourceAt } from "./ramps.ts"
import { clamp, makeId, MAX_SPEED, MIN_REGION, MIN_SPEED, type Range, type ScreenProject, type SpeedRegion } from "./project.ts"
import { clipBounds, clipCuts } from "./takes.ts"

/** `toSpeed`: a speed ramp (model/ramps.ts), where the rate eases in a straight line from `speed` to `toSpeed`. */
export type Segment = { sourceStart: number; sourceEnd: number; speed: number; programStart: number; programEnd: number; toSpeed?: number }

const EPSILON = 1e-6

/** Ranges sorted and merged where they touch or overlap. */
export function mergeRanges<T extends { start: number; end: number }>(ranges: T[]): { start: number; end: number }[] {
  const sorted = ranges.filter((range) => range.end > range.start).map((range) => ({ start: range.start, end: range.end })).sort((a, b) => a.start - b.start)
  const merged: { start: number; end: number }[] = []
  for (const range of sorted) {
    const last = merged.at(-1)
    if (last && range.start <= last.end + EPSILON) last.end = Math.max(last.end, range.end)
    else merged.push({ ...range })
  }
  return merged
}

/** The parts of the recording that play: the trim minus the cuts (and the trimmed ends of takes, model/takes.ts). */
export function keptRanges(doc: Pick<ScreenProject, "trim" | "cuts" | "clips">): { start: number; end: number }[] {
  const { start, end } = doc.trim
  const kept: { start: number; end: number }[] = []
  let at = start
  for (const cut of mergeRanges([...doc.cuts, ...clipCuts(doc)])) {
    if (cut.end <= at) continue
    if (cut.start >= end) break
    if (cut.start > at) kept.push({ start: at, end: Math.min(cut.start, end) })
    at = Math.max(at, cut.end)
  }
  if (end > at + EPSILON) kept.push({ start: at, end })
  return kept.filter((range) => range.end - range.start > EPSILON)
}

/**
 * The parts of the timeline that never play because they're trimmed off: before and after the trim, and the
 * trimmed ends of takes. Cuts aren't included; the timeline draws them as items of their own.
 */
export function trimmedRanges(doc: Pick<ScreenProject, "trim" | "clips">, length: number): { start: number; end: number }[] {
  return mergeRanges([{ start: 0, end: doc.trim.start }, { start: doc.trim.end, end: length }, ...clipCuts(doc)])
}

/** True when none of `range` plays: it's wholly in trimmed or cut parts, so a zoom or note there does nothing. */
export function playsNone(doc: Pick<ScreenProject, "trim" | "cuts" | "clips">, range: { start: number; end: number }) {
  return !keptRanges(doc).some((kept) => kept.start < range.end - EPSILON && kept.end > range.start + EPSILON)
}

/** The speed at a source time (1 outside every speed region). */
export function speedAt(doc: Pick<ScreenProject, "speeds">, time: number) {
  return doc.speeds.find((region) => time >= region.start - EPSILON && time < region.end - EPSILON)?.speed ?? 1
}

/** Every part of the finished video, in order: kept ranges split where the speed changes and where one clip ends and the next begins. */
export function segments(doc: Pick<ScreenProject, "trim" | "cuts" | "speeds" | "clips">): Segment[] {
  const result: Segment[] = []
  let program = 0
  const joins = clipBounds(doc)
  const bounds = [...doc.speeds.flatMap((region) => [region.start, region.end]), ...joins]
  for (const range of keptRanges(doc)) {
    const cuts = [range.start, ...bounds.filter((time) => time > range.start + EPSILON && time < range.end - EPSILON).sort((a, b) => a - b), range.end]
    for (let index = 0; index < cuts.length - 1; index++) {
      const sourceStart = cuts[index]
      const sourceEnd = cuts[index + 1]
      if (sourceEnd - sourceStart <= EPSILON) continue
      const speed = speedAt(doc, (sourceStart + sourceEnd) / 2)
      const length = (sourceEnd - sourceStart) / speed
      result.push({ sourceStart, sourceEnd, speed, programStart: program, programEnd: program + length })
      program += length
    }
  }
  return applyRamps(result, doc, joins)
}

export const programDuration = (segs: Segment[]) => segs.at(-1)?.programEnd ?? 0

/** Where a source time lands in the finished video. A time inside a cut lands where the cut is (the next part's start). */
export function sourceToProgram(segs: Segment[], time: number) {
  for (const segment of segs) {
    if (time < segment.sourceStart) return segment.programStart
    if (time <= segment.sourceEnd) {
      if (segment.toSpeed !== undefined) return segment.programStart + rampProgramAt(segment.sourceEnd - segment.sourceStart, segment.speed, segment.toSpeed, time - segment.sourceStart)
      return segment.programStart + (time - segment.sourceStart) / segment.speed
    }
  }
  return programDuration(segs)
}

/** The source time shown at a time of the finished video. */
export function programToSource(segs: Segment[], time: number) {
  if (!segs.length) return 0
  for (const segment of segs) {
    if (time < segment.programEnd - EPSILON) {
      const into = Math.max(0, time - segment.programStart)
      if (segment.toSpeed !== undefined) return segment.sourceStart + rampSourceAt(segment.sourceEnd - segment.sourceStart, segment.speed, segment.toSpeed, into)
      return segment.sourceStart + into * segment.speed
    }
  }
  return segs[segs.length - 1].sourceEnd
}

/** The segment playing at a source time, or the next one when the time is in a cut (null after the end). */
export function segmentFrom(segs: Segment[], time: number): Segment | null {
  return segs.find((segment) => time < segment.sourceEnd - EPSILON) ?? null
}

/** Whether a source time is left out of the finished video (cut or trimmed away). */
export function isCut(doc: Pick<ScreenProject, "trim" | "cuts" | "clips">, time: number) {
  if (time < doc.trim.start - EPSILON || time > doc.trim.end + EPSILON) return true
  return [...doc.cuts, ...clipCuts(doc)].some((cut) => time > cut.start + EPSILON && time < cut.end - EPSILON)
}

/* ---------------------------------------------------------------- editing */

/** Adds a cut, merged with any it touches. */
export function addCut(cuts: Range[], start: number, end: number): Range[] {
  if (end - start < 0.01) return cuts
  const touching = cuts.filter((cut) => cut.end >= start - EPSILON && cut.start <= end + EPSILON)
  const rest = cuts.filter((cut) => !touching.includes(cut))
  const merged = { id: touching[0]?.id ?? makeId(), start: Math.min(start, ...touching.map((cut) => cut.start)), end: Math.max(end, ...touching.map((cut) => cut.end)) }
  return [...rest, merged].sort((a, b) => a.start - b.start)
}

/** Puts a stretch back: every cut loses the part between `start` and `end` (a cut can split in two). */
export function removeFromRanges<T extends Range>(ranges: T[], start: number, end: number): T[] {
  const result: T[] = []
  for (const range of ranges) {
    if (range.end <= start + EPSILON || range.start >= end - EPSILON) { result.push(range); continue }
    if (range.start < start - 0.01) result.push({ ...range, end: start })
    if (range.end > end + 0.01) result.push({ ...range, id: range.start < start - 0.01 ? makeId() : range.id, start: end })
  }
  return result.sort((a, b) => a.start - b.start)
}

/** Sets the speed of a stretch: other speed regions give way, and 1× simply clears it. */
export function setSpeed(speeds: SpeedRegion[], start: number, end: number, speed: number, id = makeId(), ramp?: number): SpeedRegion[] {
  const value = clamp(speed, MIN_SPEED, MAX_SPEED)
  const rest = removeFromRanges(speeds, start, end)
  if (Math.abs(value - 1) < EPSILON || end - start < MIN_REGION) return rest
  return [...rest, { id, start, end, speed: value, ...(ramp ? { ramp } : {}) }].sort((a, b) => a.start - b.start)
}

/**
 * Moves or resizes one range within `[min, max]`, keeping at least MIN_REGION long, and stopping at its
 * neighbours when `solid` (ranges in a lane that can't overlap, like speed regions).
 */
export function placeRange<T extends Range>(ranges: T[], id: string, start: number, end: number, { min, max, solid = false }: { min: number; max: number; solid?: boolean }): T[] {
  const target = ranges.find((range) => range.id === id)
  if (!target) return ranges
  let lower = min
  let upper = max
  if (solid) {
    for (const other of ranges) {
      if (other.id === id) continue
      if (other.end <= target.start + EPSILON) lower = Math.max(lower, other.end)
      if (other.start >= target.end - EPSILON) upper = Math.min(upper, other.start)
    }
  }
  const moving = Math.abs((end - start) - (target.end - target.start)) < EPSILON
  let from = start
  let to = end
  if (moving) {
    const length = Math.min(to - from, upper - lower)
    from = clamp(from, lower, upper - length)
    to = from + length
  } else {
    from = clamp(from, lower, upper)
    to = clamp(to, lower, upper)
    if (to - from < MIN_REGION) {
      if (start !== target.start) from = Math.max(lower, to - MIN_REGION)
      else to = Math.min(upper, from + MIN_REGION)
    }
  }
  return ranges.map((range) => (range.id === id ? { ...range, start: from, end: to } : range))
}

/** A free stretch of `length` seconds at or after `time` in a lane, or null when the lane is full there. */
export function freeSlot(ranges: Range[], time: number, length: number, max: number): { start: number; end: number } | null {
  let start = time
  for (const range of [...ranges].sort((a, b) => a.start - b.start)) {
    if (range.end <= start + EPSILON) continue
    if (range.start >= start + Math.min(length, MIN_REGION * 5)) break
    start = range.end
  }
  const next = ranges.filter((range) => range.start >= start - EPSILON).sort((a, b) => a.start - b.start)[0]
  const end = Math.min(max, next ? next.start : Infinity, start + length)
  return end - start >= MIN_REGION ? { start, end } : null
}
