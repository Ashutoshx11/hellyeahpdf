/**
 * Background music: one audio file under the whole video, with a volume, a fade in and out, looping to fit, and
 * ducking (the music gets quieter while someone speaks). Plain maths shared by the preview and the export, so both
 * apply the same gain at the same moment.
 *
 * Ducking reads the voice's level from the same peak data the waveform uses (min/max per 10 ms): the microphone of
 * each take, or the take's own sound when it has no microphone. Because the whole edit is known in advance, the
 * music starts going down `attack` seconds before the voice starts, so the first word isn't masked, and comes back
 * up over `release` seconds once the voice has been quiet for HOLD seconds.
 */

import type { Ducking, Music, MusicFile, Source } from "./pieces.ts"
import type { ScreenProject } from "./project.ts"
import { clipAt, clipsOf, isTake, placeClips, placedSources, type Placed, type TakeClip } from "./takes.ts"

export type { Ducking, Music, MusicFile } from "./pieces.ts"

export const DEFAULT_DUCKING: Ducking = { on: true, amount: 14, attack: 0.25, release: 0.6 }
export const MAX_FADE = 10
export const MAX_DUCK = 30
/** Steps per second of the ducking curve. */
export const VOICE_RATE = 50
/** A voice louder than this (peak, about −30 dBFS) counts as speaking. */
export const VOICE_THRESHOLD = 0.032
/** Seconds the voice must be quiet before the music comes back up (gaps between words don't pump it). */
export const HOLD = 0.35

export function makeMusic(file: MusicFile): Music {
  return { file, volume: 0.6, fadeIn: 1, fadeOut: 2, loop: true, duck: DEFAULT_DUCKING }
}

/** Seconds into the music file at a program time, or null when it has finished (not looping). */
export function musicPosition(music: Music, program: number): number | null {
  if (program < 0) return null
  const length = music.file.duration
  if (length <= 0) return null
  if (music.loop) return program % length
  return program < length ? program : null
}

/** The fade in at the start of the video and out at its end (and at the music's own end when it doesn't loop). */
export function fadeGain(music: Music, program: number, total: number) {
  const end = music.loop ? total : Math.min(total, music.file.duration)
  let gain = 1
  if (music.fadeIn > 0) gain = Math.min(gain, program / music.fadeIn)
  if (music.fadeOut > 0) gain = Math.min(gain, (end - program) / music.fadeOut)
  return Math.max(0, Math.min(1, gain))
}

type Peaks = { min: Float32Array; max: Float32Array; perSecond: number }
type Seg = { sourceStart: number; sourceEnd: number; speed: number; programStart: number; programEnd: number }

/** A take's voice: its microphone, or its own sound when it has none (offsets on the project's time axis). */
export function voiceOf(placed: Placed<TakeClip>): Source | null {
  const [screen, ...rest] = placedSources(placed)
  return rest.find((source) => source.kind === "mic") ?? (screen.hasAudio ? screen : null)
}

/** Every take's voice. */
export const voiceSources = (doc: ScreenProject) => placeClips(clipsOf(doc)).flatMap((item) => (isTake(item) ? [voiceOf(item)].filter((source) => source !== null) : []))

/** The voice's level (peak, 0–1) at VOICE_RATE steps through the finished video. */
export function voiceLevels(doc: ScreenProject, segs: Seg[], peaks: Record<string, Peaks | undefined>, total: number): Float32Array {
  const steps = Math.max(1, Math.ceil(total * VOICE_RATE))
  const levels = new Float32Array(steps)
  const placed = placeClips(clipsOf(doc))
  const voices = new Map(placed.map((item) => [item.clip.id, isTake(item) ? voiceOf(item) : null]))
  let index = 0
  for (const segment of segs) {
    for (; index < steps; index++) {
      const program = index / VOICE_RATE
      if (program >= segment.programEnd) break
      if (program < segment.programStart) continue
      const from = segment.sourceStart + (program - segment.programStart) * segment.speed
      const to = from + segment.speed / VOICE_RATE
      const clip = clipAt(placed, (segment.sourceStart + segment.sourceEnd) / 2)
      const voice = clip ? voices.get(clip.clip.id) : null
      const data = voice ? peaks[voice.id] : undefined
      if (!voice || !data) continue
      const first = Math.max(0, Math.floor((from - voice.offset) * data.perSecond))
      const last = Math.min(data.max.length, Math.max(first + 1, Math.ceil((to - voice.offset) * data.perSecond)))
      let level = 0
      for (let bucket = first; bucket < last; bucket++) level = Math.max(level, data.max[bucket], -data.min[bucket])
      levels[index] = level
    }
  }
  return levels
}

/**
 * The music's ducking gain (linear, 0–1) at VOICE_RATE steps: down by `amount` dB while the voice speaks (looking
 * ahead by `attack` so it's already down when the voice starts, holding through short gaps), back up over `release`.
 * The level moves in dB at a constant rate, so the duck is smooth and the same in the preview and the export.
 */
export function duckGains(levels: Float32Array, duck: Ducking, rate = VOICE_RATE): Float32Array {
  const gains = new Float32Array(levels.length).fill(1)
  if (!duck.on || duck.amount <= 0) return gains
  const ahead = Math.max(0, Math.round(duck.attack * rate))
  const hold = Math.round(HOLD * rate)
  // Speaking at a step: the voice is loud within `ahead` steps after it or `hold` steps before it.
  const loud = levels.map((level) => (level >= VOICE_THRESHOLD ? 1 : 0))
  const prefix = new Int32Array(loud.length + 1)
  for (let index = 0; index < loud.length; index++) prefix[index + 1] = prefix[index] + loud[index]
  const any = (from: number, to: number) => prefix[Math.min(loud.length, Math.max(0, to))] - prefix[Math.min(loud.length, Math.max(0, from))] > 0
  const down = duck.amount / Math.max(1 / rate, duck.attack) / rate
  const up = duck.amount / Math.max(1 / rate, duck.release) / rate
  let db = 0
  for (let index = 0; index < levels.length; index++) {
    const speaking = any(index, index + ahead + 1) || any(index - hold, index + 1)
    const target = speaking ? -duck.amount : 0
    db = target < db ? Math.max(target, db - down) : Math.min(target, db + up)
    gains[index] = 10 ** (db / 20)
  }
  return gains
}

/** A curve's value at a program time, linearly between its steps. */
export function curveAt(curve: Float32Array, program: number, rate = VOICE_RATE) {
  if (!curve.length) return 1
  const at = Math.max(0, program * rate)
  const index = Math.floor(at)
  if (index >= curve.length - 1) return curve[curve.length - 1]
  const t = at - index
  return curve[index] * (1 - t) + curve[index + 1] * t
}

/** Everything the music's level depends on, worked out once per edit. */
export type MusicPlan = { music: Music; total: number; duck: Float32Array }

export function planMusic(doc: ScreenProject, segs: Seg[], peaks: Record<string, Peaks | undefined>, total: number): MusicPlan | null {
  const music = doc.music
  if (!music) return null
  const duck = music.duck.on ? duckGains(voiceLevels(doc, segs, peaks, total), music.duck) : new Float32Array(0)
  return { music, total, duck }
}

/** The music's gain at a program time: volume × fades × ducking. */
export function musicGain(plan: MusicPlan, program: number) {
  if (musicPosition(plan.music, program) === null) return 0
  return plan.music.volume * fadeGain(plan.music, program, plan.total) * (plan.duck.length ? curveAt(plan.duck, program) : 1)
}
