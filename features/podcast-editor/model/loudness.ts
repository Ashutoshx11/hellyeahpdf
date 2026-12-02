/**
 * Loudness targets for the whole episode. The measurement is integrated loudness after ITU-R BS.1770-4
 * (K-weighted, gated: lib/audio/loudness.ts), taken on the mix as it will be exported, in its channel layout.
 * The level is limited so the highest *sample* stays at or under -1 dBFS; true peak (inter-sample) isn't measured.
 */

import { normalisationGain } from "../../../lib/audio/loudness.ts"

export type LoudnessTarget = "podcast" | "streaming"

/**
 * Podcast: -16 LUFS for stereo and -19 for mono, the usual podcast standard (a mono file plays on both speakers,
 * so it sounds about 3 dB louder than it measures). Streaming: -14 LUFS either way.
 */
export function targetLufs(target: LoudnessTarget, channels: 1 | 2) {
  if (target === "streaming") return -14
  return channels === 1 ? -19 : -16
}

export const TARGET_LABEL: Record<LoudnessTarget, string> = { podcast: "Podcast", streaming: "Streaming (−14 LUFS)" }

/** The sample-peak ceiling the gain respects, dBFS. */
export const PEAK_CEILING = -1

/**
 * The master gain that brings a mix measured at `measured` LUFS (with the master at `current` dB, and its highest
 * sample at `peak`, linear) to `target`. Worked out from the mix as measured, so measuring again after applying it
 * gives the same answer.
 */
export function masterGainFor(measured: number, peak: number, current: number, target: number) {
  if (!Number.isFinite(measured) || peak <= 0) return current
  // The measurement included the current master gain; take it back out first.
  const unityLoudness = measured - current
  const unityPeak = peak / 10 ** (current / 20)
  return normalisationGain(unityLoudness, unityPeak, target, PEAK_CEILING)
}

/** "-16.0 LUFS". */
export const formatLufs = (value: number | null) => (value === null || !Number.isFinite(value) ? "silence" : `${value.toFixed(1).replace("-", "−")} LUFS`)
