/**
 * Ducking: the music goes down while someone speaks. The voice tracks are the sidechain: their level is read
 * from each recording's 10 ms RMS envelope (worked out once, on import), scaled by the clip and track gains, and
 * summed in power. Where it's over the threshold the music should be `amount` dB down.
 *
 * Because the whole episode is known in advance the gain curve is worked out once, as a gain per 10 ms window,
 * and playback and export read the same curve: what you hear is what you export, from any point. The curve
 *   - goes down linearly over `attack` seconds *before* speech starts (a look-ahead), so a voice never starts
 *     over full music;
 *   - stays down through pauses shorter than `hold`, so the music doesn't pump between words;
 *   - comes back up linearly over `release` seconds after speech stops.
 */

import { audibleTrackIds, clipEnd, dbToGain, type Ducking, type PodcastDocument } from "./document.ts"

/** The analysis windows: 10 ms, as the import's envelope. */
export const DUCK_HOP = 0.01

export type Envelope = { rms: Float32Array; hop: number }

/** Clip fades aren't counted: a fading voice still holds the music down until it's gone. */
export function sidechainLevels(doc: PodcastDocument, envelopes: (assetId: string) => Envelope | undefined, windows: number, hop = DUCK_HOP): Float32Array {
  const power = new Float32Array(windows)
  const audible = audibleTrackIds(doc)
  const voices = new Map(doc.tracks.filter((track) => track.kind === "voice" && audible.has(track.id)).map((track) => [track.id, dbToGain(track.volume)]))
  for (const clip of doc.clips) {
    const trackGain = voices.get(clip.trackId)
    const envelope = envelopes(clip.assetId)
    if (trackGain === undefined || !envelope) continue
    const gain = trackGain * dbToGain(clip.gain)
    const first = Math.max(0, Math.floor(clip.start / hop))
    const last = Math.min(windows, Math.ceil(clipEnd(clip) / hop))
    for (let window = first; window < last; window++) {
      const source = Math.floor((clip.offset + (window * hop - clip.start)) / envelope.hop)
      const level = envelope.rms[Math.max(0, Math.min(envelope.rms.length - 1, source))] * gain
      power[window] += level * level
    }
  }
  for (let window = 0; window < windows; window++) power[window] = Math.sqrt(power[window])
  return power
}

/** The music's gain per window (linear, 1 = untouched) from the sidechain levels. */
export function duckGains(levels: Float32Array, ducking: Ducking, hop = DUCK_HOP): Float32Array {
  const count = levels.length
  const gains = new Float32Array(count).fill(1)
  if (!ducking.enabled || ducking.amount <= 0 || !count) return gains
  const threshold = dbToGain(ducking.threshold)
  const active = new Uint8Array(count)
  for (let window = 0; window < count; window++) active[window] = levels[window] >= threshold ? 1 : 0
  // Short pauses between words stay "speaking".
  const holdWindows = Math.round(ducking.hold / hop)
  let lastActive = -1
  for (let window = 0; window < count; window++) {
    if (!active[window]) continue
    if (lastActive >= 0 && window - lastActive - 1 <= holdWindows) active.fill(1, lastActive + 1, window)
    lastActive = window
  }
  // Target level in dB, then limit how fast it may change: going down before speech (looking ahead, walking
  // backwards in time) and coming back up after it.
  const db = new Float32Array(count)
  for (let window = 0; window < count; window++) db[window] = active[window] ? -ducking.amount : 0
  const down = ducking.attack > 0 ? (ducking.amount * hop) / ducking.attack : Infinity
  const up = ducking.release > 0 ? (ducking.amount * hop) / ducking.release : Infinity
  for (let window = count - 2; window >= 0; window--) db[window] = Math.min(db[window], db[window + 1] + down)
  for (let window = 1; window < count; window++) db[window] = Math.min(db[window], db[window - 1] + up)
  for (let window = 0; window < count; window++) gains[window] = dbToGain(db[window])
  return gains
}

/** Gain at an output frame, interpolated between windows. */
export function gainAt(gains: Float32Array, hopFrames: number, frame: number) {
  const position = frame / hopFrames
  const index = Math.floor(position)
  if (index >= gains.length - 1) return gains[gains.length - 1] ?? 1
  if (index < 0) return gains[0] ?? 1
  const t = position - index
  return gains[index] + (gains[index + 1] - gains[index]) * t
}
