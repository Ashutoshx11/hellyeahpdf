/** Finding the pauses in a recording from its RMS envelope, and what's left once they're cut. */

import type { Envelope } from "./analysis.ts"

export type SilenceOptions = {
  /** Windows quieter than this (dBFS, RMS) count as silent. */
  thresholdDb: number
  /** Only pauses at least this long (seconds) are cut. */
  minSilence: number
  /** Seconds of each pause kept next to the sound on both sides, so words don't start or stop abruptly. */
  padding: number
}

export const SILENCE_DEFAULTS: SilenceOptions = { thresholdDb: -40, minSilence: 0.5, padding: 0.1 }

/** A stretch of seconds. For silence, the part that would be cut (padding already left out). */
export type Span = { start: number; end: number }

export const dbToGain = (db: number) => 10 ** (db / 20)
export const gainToDb = (gain: number) => (gain > 0 ? 20 * Math.log10(gain) : -Infinity)

/**
 * The silent stretches worth cutting, in seconds, in order. A pause at the very start or end of the file is cut
 * right to the edge; elsewhere `padding` stays on each side.
 */
export function detectSilence(envelope: Envelope, duration: number, options: SilenceOptions): Span[] {
  const { rms, hop } = envelope
  const threshold = dbToGain(options.thresholdDb)
  const regions: Span[] = []
  let runStart = -1
  const close = (endWindow: number) => {
    const start = runStart * hop
    const end = Math.min(duration, endWindow * hop)
    runStart = -1
    if (end - start < options.minSilence) return
    const cutStart = start <= 0 ? 0 : start + options.padding
    const cutEnd = end >= duration - hop / 2 ? duration : end - options.padding
    // Anything under 20 ms isn't worth a cut (and leaves no room for the crossfade).
    if (cutEnd - cutStart >= 0.02) regions.push({ start: round(cutStart), end: round(cutEnd) })
  }
  for (let window = 0; window < rms.length; window++) {
    const silent = rms[window] < threshold
    if (silent && runStart < 0) runStart = window
    else if (!silent && runStart >= 0) close(window)
  }
  if (runStart >= 0) close(rms.length)
  return regions
}

const round = (seconds: number) => Math.round(seconds * 10_000) / 10_000

/** The parts kept: everything outside the regions being cut. */
export function keptSpans(duration: number, cuts: Span[]): Span[] {
  const sorted = [...cuts].sort((a, b) => a.start - b.start)
  const kept: Span[] = []
  let cursor = 0
  for (const cut of sorted) {
    if (cut.start > cursor) kept.push({ start: cursor, end: Math.min(cut.start, duration) })
    cursor = Math.max(cursor, cut.end)
  }
  if (cursor < duration) kept.push({ start: cursor, end: duration })
  return kept.filter((span) => span.end - span.start > 0)
}

/** A stable id for a detected region, so turning one off survives re-rendering (not a change of settings). */
export const spanKey = (span: Span) => `${span.start.toFixed(3)}-${span.end.toFixed(3)}`
