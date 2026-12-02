/**
 * Laying audio out on an output timeline and mixing it there: trims, fades, crossfades between merged clips and
 * at silence cuts, gaps. Sources can arrive in chunks, so a long recording is mixed without ever being in memory
 * whole; each source frame always lands on the same output frame with the same gain.
 */

export type FadeShape = "linear" | "equal-power" | "smooth"

/** Gain at `position` (0 silent → 1 full) through a fade in. Read backwards for a fade out. */
export function fadeCurve(position: number, shape: FadeShape) {
  const t = Math.min(1, Math.max(0, position))
  if (shape === "linear") return t
  // Two equal-power curves crossing keep the summed power constant: no dip in the middle of a crossfade.
  if (shape === "equal-power") return Math.sin((t * Math.PI) / 2)
  return 0.5 - 0.5 * Math.cos(t * Math.PI)
}

/** One piece of one source, placed on the output. All counts are frames (samples per channel). */
export type Placement = {
  source: number
  /** First frame of the source used. */
  from: number
  length: number
  /** Output frame the piece starts at. */
  at: number
  fadeIn: number
  fadeOut: number
  fadeInShape: FadeShape
  fadeOutShape: FadeShape
}

export type Layout = { placements: Placement[]; frames: number }

export type Part = { source: number; from: number; length: number }

export type SequenceOptions = {
  /** Frames each join overlaps by, crossfading (equal power). Capped at half the shorter neighbour. */
  overlap?: number
  /** Frames of silence between parts. Ignored when there's an overlap. */
  gap?: number
  /** Fade in at the very start and out at the very end of the output, in frames. */
  fadeIn?: number
  fadeOut?: number
  /** Curve for the start and end fades. */
  edgeShape?: FadeShape
}

/** Parts one after another. */
export function sequence(parts: Part[], { overlap = 0, gap = 0, fadeIn = 0, fadeOut = 0, edgeShape = "smooth" }: SequenceOptions = {}): Layout {
  const usable = parts.filter((part) => part.length > 0)
  const joins = usable.slice(1).map((part, index) => Math.max(0, Math.min(Math.round(overlap), Math.floor(Math.min(part.length, usable[index].length) / 2))))
  const space = overlap > 0 ? 0 : Math.max(0, Math.round(gap))
  const placements: Placement[] = []
  let cursor = 0
  usable.forEach((part, index) => {
    const before = index > 0 ? joins[index - 1] : 0
    const after = index < usable.length - 1 ? joins[index] : 0
    const first = index === 0
    const last = index === usable.length - 1
    placements.push({
      ...part,
      at: cursor,
      fadeIn: first ? Math.min(Math.round(fadeIn), part.length - after) : before,
      fadeOut: last ? Math.min(Math.round(fadeOut), part.length - before) : after,
      fadeInShape: first ? edgeShape : "equal-power",
      fadeOutShape: last ? edgeShape : "equal-power",
    })
    cursor += part.length - after + (last ? 0 : space)
  })
  const end = placements.at(-1)
  return { placements, frames: end ? end.at + end.length : 0 }
}

/**
 * Adds the frames of `source` (whose first frame is source frame `sourceStart`) that fall inside `placement`
 * into `out`. Mono sources fill every output channel; several channels mixed into mono are averaged.
 */
export function mixInto(out: Float32Array[], source: Float32Array[], sourceStart: number, placement: Placement) {
  const available = source[0]?.length ?? 0
  const first = Math.max(placement.from, sourceStart)
  const last = Math.min(placement.from + placement.length, sourceStart + available)
  if (last <= first) return
  const outLength = out[0]?.length ?? 0
  const downmix = out.length === 1 && source.length > 1
  for (let frame = first; frame < last; frame++) {
    const k = frame - placement.from
    const target = placement.at + k
    if (target < 0 || target >= outLength) continue
    let gain = 1
    if (k < placement.fadeIn) gain *= fadeCurve((k + 0.5) / placement.fadeIn, placement.fadeInShape)
    const remaining = placement.length - k
    if (remaining <= placement.fadeOut) gain *= fadeCurve((remaining - 0.5) / placement.fadeOut, placement.fadeOutShape)
    const index = frame - sourceStart
    if (downmix) {
      let sum = 0
      for (const channel of source) sum += channel[index]
      out[0][target] += (sum / source.length) * gain
    } else {
      for (let channel = 0; channel < out.length; channel++) out[channel][target] += source[Math.min(channel, source.length - 1)][index] * gain
    }
  }
}

/** Mixes whole sources (already in memory) through a layout. */
export function render(sources: Float32Array[][], layout: Layout, channels: number): Float32Array[] {
  const out = Array.from({ length: channels }, () => new Float32Array(layout.frames))
  for (const placement of layout.placements) mixInto(out, sources[placement.source], 0, placement)
  return out
}

/* ------------------------------------------------------------ time ↔ frames */

export const toFrames = (seconds: number, sampleRate: number) => Math.max(0, Math.round(seconds * sampleRate))

/** Spans of seconds in one source as parts, frame-exact. */
export function spansToParts(spans: { start: number; end: number }[], sampleRate: number, source = 0): Part[] {
  return spans.map((span) => {
    const from = toFrames(span.start, sampleRate)
    return { source, from, length: toFrames(span.end, sampleRate) - from }
  })
}

/* ------------------------------------------------------------ sample rates */

/**
 * A channel at another sample rate, by cubic (Catmull-Rom) interpolation. Meant for going up (44.1 → 48 kHz when
 * merging clips of different rates); going down this far would alias, so merges always go to the highest rate.
 */
export function resample(channel: Float32Array, from: number, to: number): Float32Array {
  if (from === to) return channel
  const length = Math.max(1, Math.round((channel.length * to) / from))
  const out = new Float32Array(length)
  const ratio = from / to
  const last = channel.length - 1
  const at = (index: number) => channel[index < 0 ? 0 : index > last ? last : index]
  for (let index = 0; index < length; index++) {
    const position = index * ratio
    const base = Math.floor(position)
    const t = position - base
    const p0 = at(base - 1)
    const p1 = at(base)
    const p2 = at(base + 1)
    const p3 = at(base + 2)
    out[index] = p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)))
  }
  return out
}

/** The rate and channel count a merge is mixed at: the highest of its clips, so nothing is thrown away. */
export function mergeFormat(clips: { sampleRate: number; channels: number }[]) {
  return {
    sampleRate: clips.reduce((rate, clip) => Math.max(rate, clip.sampleRate), 0) || 48_000,
    channels: Math.min(2, clips.reduce((count, clip) => Math.max(count, clip.channels), 0) || 2),
  }
}
