/**
 * The per-clip tools' decisions: which pauses in a clip to cut (silence detection on the recording's envelope,
 * the same as Remove Silence), how long a clip noise reduction will take, and how much decoded audio a project may
 * hold in the tab.
 */

import { detectSilence, type SilenceOptions, type Span } from "../../../lib/audio/silence.ts"

import { PROJECT_RATE, type Clip } from "./document.ts"
import type { Envelope } from "./ducking.ts"

export { SILENCE_DEFAULTS, type SilenceOptions } from "../../../lib/audio/silence.ts"

/**
 * The pauses to cut from a clip, in seconds of its recording, found in the part of the recording the clip plays.
 * A pause at the clip's very start or end is cut to the edge, as Remove Silence does for a file.
 */
export function clipSilences(envelope: Envelope, clip: Pick<Clip, "offset" | "duration">, options: SilenceOptions): Span[] {
  const first = Math.max(0, Math.floor(clip.offset / envelope.hop))
  const last = Math.min(envelope.rms.length, Math.ceil((clip.offset + clip.duration) / envelope.hop))
  const part = { rms: envelope.rms.subarray(first, last), hop: envelope.hop }
  const shift = first * envelope.hop
  return detectSilence(part, Math.min(clip.duration, (last - first) * envelope.hop), options)
    .map((span) => ({ start: span.start + shift, end: span.end + shift }))
    .map((span) => ({ start: Math.max(clip.offset, span.start), end: Math.min(clip.offset + clip.duration, span.end) }))
    .filter((span) => span.end - span.start >= 0.02)
}

export const totalSeconds = (spans: Span[]) => spans.reduce((sum, span) => sum + span.end - span.start, 0)

/** RNNoise runs on a clip in memory (mono, 32-bit), so a clip is cleaned up to this long at a time. */
export const MAX_DENOISE_SECONDS = 20 * 60

export function denoiseLimitError(seconds: number) {
  if (seconds <= MAX_DENOISE_SECONDS) return null
  return `Noise reduction works on up to ${MAX_DENOISE_SECONDS / 60} minutes at a time, to stay within the browser’s memory. Split this clip first.`
}

/**
 * Every recording is held decoded (16-bit, 48 kHz) in the editor's worker, so playback and export can start
 * anywhere at once. This much in all: about 1 h 33 min of stereo or 3 h 6 min of mono.
 */
export const PCM_BUDGET = 1024 * 1024 * 1024

export const pcmBytes = (seconds: number, channels: number) => Math.ceil(seconds * PROJECT_RATE) * Math.min(2, Math.max(1, channels)) * 2

export function pcmBudgetError(heldBytes: number, seconds: number, channels: number) {
  if (heldBytes + pcmBytes(seconds, channels) <= PCM_BUDGET) return null
  const left = Math.max(0, PCM_BUDGET - heldBytes)
  const minutes = Math.floor(left / (PROJECT_RATE * 4 * 60))
  return `This recording doesn’t fit: a project holds about ${Math.round(PCM_BUDGET / (PROJECT_RATE * 4 * 60))} minutes of stereo audio (twice that in mono) in the browser’s memory, with room for about ${minutes} more minute${minutes === 1 ? "" : "s"} of stereo. Trim or split long recordings first.`
}
