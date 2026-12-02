/**
 * The mix: which samples of which recording land where on the episode, at what gain, and the code that adds them
 * up. Playback and every export run `mixBlock` over the same plan (in the editor's worker), so what you hear is
 * what you export, sample for sample.
 *
 * Per clip: clip gain × track volume, its fades, and an equal-power crossfade wherever it overlaps the next clip on
 * its track. Music and sound-effect tracks follow the ducking curve when it's on. Muted tracks (and, when anything
 * is soloed, tracks that aren't) are left out. The master gain applies last; the sum is clamped to full scale.
 */

import { fadeCurve, type FadeShape } from "../../../lib/audio/render.ts"

import { audibleTrackIds, clipEnd, clipsOn, dbToGain, PROJECT_RATE, timelineEnd, type PodcastDocument } from "./document.ts"
import { DUCK_HOP, duckGains, gainAt, sidechainLevels, type Envelope } from "./ducking.ts"

export type MixClip = {
  assetId: string
  /** Output frame the clip starts at. */
  at: number
  /** First frame of the recording used. */
  from: number
  length: number
  /** Linear: clip gain × track volume. */
  gain: number
  fadeIn: number
  fadeOut: number
  fadeInShape: FadeShape
  fadeOutShape: FadeShape
  /** Follows the ducking curve. */
  ducked: boolean
}

export type MixPlan = {
  sampleRate: number
  frames: number
  clips: MixClip[]
  /** The ducking curve, a gain per window of `hop` frames; null when nothing is ducked. */
  duck: { hop: number; gains: Float32Array } | null
  /** Linear master gain. */
  master: number
}

const frames = (seconds: number, rate: number) => Math.round(seconds * rate)

/**
 * The plan for a document. `envelopes` gives each recording's 10 ms RMS envelope (for ducking); recordings not
 * analysed yet don't hold the music down.
 */
export function planMix(doc: PodcastDocument, envelopes: (assetId: string) => Envelope | undefined = () => undefined, rate = PROJECT_RATE): MixPlan {
  const audible = audibleTrackIds(doc)
  const clips: MixClip[] = []
  for (const track of doc.tracks) {
    if (!audible.has(track.id)) continue
    const ordered = clipsOn(doc, track.id)
    const trackGain = dbToGain(track.volume)
    ordered.forEach((clip, index) => {
      const at = frames(clip.start, rate)
      const length = frames(clipEnd(clip), rate) - at
      if (length <= 0) return
      let fadeIn = frames(clip.fadeIn, rate)
      let fadeOut = frames(clip.fadeOut, rate)
      let fadeInShape: FadeShape = "smooth"
      let fadeOutShape: FadeShape = "smooth"
      // An overlap with the previous or next clip (one that ends after this one) is an equal-power crossfade.
      const previous = ordered.slice(0, index).reduce<typeof clip | undefined>((latest, item) => (!latest || clipEnd(item) > clipEnd(latest) ? item : latest), undefined)
      if (previous && clipEnd(previous) > clip.start && clipEnd(previous) < clipEnd(clip)) {
        const overlap = frames(clipEnd(previous), rate) - at
        if (overlap >= fadeIn) {
          fadeIn = overlap
          fadeInShape = "equal-power"
        }
      }
      const next = ordered[index + 1]
      if (next && next.start < clipEnd(clip) && clipEnd(next) > clipEnd(clip)) {
        const overlap = at + length - frames(next.start, rate)
        if (overlap >= fadeOut) {
          fadeOut = overlap
          fadeOutShape = "equal-power"
        }
      }
      fadeIn = Math.min(fadeIn, length)
      fadeOut = Math.min(fadeOut, length)
      clips.push({
        assetId: clip.assetId,
        at,
        from: frames(clip.offset, rate),
        length,
        gain: trackGain * dbToGain(clip.gain),
        fadeIn,
        fadeOut,
        fadeInShape,
        fadeOutShape,
        ducked: track.kind !== "voice",
      })
    })
  }
  const total = frames(timelineEnd(doc), rate)
  let duck: MixPlan["duck"] = null
  if (doc.ducking.enabled && doc.ducking.amount > 0 && clips.some((clip) => clip.ducked)) {
    const windows = Math.ceil(total / frames(DUCK_HOP, rate)) + 1
    duck = { hop: frames(DUCK_HOP, rate), gains: duckGains(sidechainLevels(doc, envelopes, windows), doc.ducking) }
  }
  return { sampleRate: rate, frames: total, clips, duck, master: dbToGain(doc.master.gain) }
}

/** Decoded samples of one recording at the plan's rate. 16-bit storage halves the memory a long episode needs. */
export type Source = { channels: (Float32Array | Int16Array)[]; scale: number }

/**
 * Mixes `count` frames from `start` into `channels` output channels (1 or 2). Mono recordings go to both sides;
 * stereo ones mixed to mono are averaged. Frames past the end are silence.
 */
export function mixBlock(plan: MixPlan, sources: (assetId: string) => Source | undefined, start: number, count: number, channels: number): Float32Array[] {
  const out = Array.from({ length: channels }, () => new Float32Array(count))
  const end = start + count
  for (const clip of plan.clips) {
    const first = Math.max(start, clip.at)
    const last = Math.min(end, clip.at + clip.length)
    if (last <= first) continue
    const source = sources(clip.assetId)
    if (!source) continue
    const available = source.channels[0]?.length ?? 0
    const sourceChannels = source.channels.length
    const downmix = channels === 1 && sourceChannels > 1
    for (let frame = first; frame < last; frame++) {
      const k = frame - clip.at
      const index = clip.from + k
      if (index < 0 || index >= available) continue
      let gain = clip.gain * source.scale
      if (k < clip.fadeIn) gain *= fadeCurve((k + 0.5) / clip.fadeIn, clip.fadeInShape)
      const remaining = clip.length - k
      if (remaining <= clip.fadeOut) gain *= fadeCurve((remaining - 0.5) / clip.fadeOut, clip.fadeOutShape)
      if (clip.ducked && plan.duck) gain *= gainAt(plan.duck.gains, plan.duck.hop, frame)
      const target = frame - start
      if (downmix) {
        let sum = 0
        for (let channel = 0; channel < sourceChannels; channel++) sum += source.channels[channel][index]
        out[0][target] += (sum / sourceChannels) * gain
      } else {
        for (let channel = 0; channel < channels; channel++) out[channel][target] += source.channels[Math.min(channel, sourceChannels - 1)][index] * gain
      }
    }
  }
  for (const channel of out) {
    for (let index = 0; index < count; index++) {
      const value = channel[index] * plan.master
      channel[index] = value > 1 ? 1 : value < -1 ? -1 : value
    }
  }
  return out
}

/** Planar float samples to interleaved 16-bit little-endian bytes (a WAV's data), with rounding. */
export function toPcm16(channels: Float32Array[]): Uint8Array<ArrayBuffer> {
  const count = channels[0]?.length ?? 0
  const bytes = new Uint8Array(count * channels.length * 2)
  const view = new DataView(bytes.buffer)
  let offset = 0
  for (let index = 0; index < count; index++) {
    for (const channel of channels) {
      const value = Math.max(-1, Math.min(1, channel[index]))
      view.setInt16(offset, value < 0 ? Math.round(value * 32768) : Math.round(value * 32767), true)
      offset += 2
    }
  }
  return bytes
}

/** The 44-byte header of a 16-bit PCM WAV with `frames` frames, for writing the data after it in pieces. */
export function wavHeader(frames: number, channels: number, sampleRate: number): Uint8Array<ArrayBuffer> {
  const data = frames * channels * 2
  const header = new Uint8Array(44)
  const view = new DataView(header.buffer)
  const ascii = (offset: number, text: string) => { for (let index = 0; index < text.length; index++) header[offset + index] = text.charCodeAt(index) }
  ascii(0, "RIFF")
  view.setUint32(4, 36 + data, true)
  ascii(8, "WAVE")
  ascii(12, "fmt ")
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, channels, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * channels * 2, true)
  view.setUint16(32, channels * 2, true)
  view.setUint16(34, 16, true)
  ascii(36, "data")
  view.setUint32(40, data, true)
  return header
}

/** WAV keeps sizes in 32 bits: about 6 hours of 48 kHz stereo 16-bit. Longer episodes need another format. */
export const MAX_WAV_BYTES = 0xffff_ffff - 44
