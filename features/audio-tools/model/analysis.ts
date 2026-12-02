/**
 * One pass over decoded audio, fed in chunks so a long file never has to be in memory at once: waveform peaks
 * for drawing, a short-window RMS envelope for finding silence, and the loudness meter for normalising.
 */

import { LoudnessMeter } from "./loudness.ts"

/** Lowest and highest sample in each bucket, across channels, for drawing a waveform. */
export type Peaks = { min: Float32Array; max: Float32Array }

/** Root-mean-square level per window of `hop` seconds, linear (0–1), averaged in power across channels. */
export type Envelope = { rms: Float32Array; hop: number }

export type Analysis = {
  peaks: Peaks
  envelope: Envelope
  /** Integrated loudness, LUFS (EBU R128 / ITU-R BS.1770); -Infinity for silence. */
  loudness: number
  /** Highest absolute sample, 0–1 (or above for clipped float audio). */
  peak: number
  /** Frames actually seen. */
  frames: number
  sampleRate: number
}

/** Windows of 10 ms: fine enough to place a cut, small enough for hours of audio (360 000 numbers an hour). */
export const ENVELOPE_HOP = 0.01

/** Peaks per file: plenty for a wide waveform, a few kilobytes to keep. */
export const PEAK_BUCKETS = 4000

export class AudioAnalyser {
  private readonly bucketOf: (frame: number) => number
  private readonly min: Float32Array
  private readonly max: Float32Array
  private readonly windowFrames: number
  private readonly rms: Float32Array
  private readonly meter: LoudnessMeter
  private windowSum = 0
  private windowCount = 0
  private window = 0
  private seen = 0
  private highest = 0
  readonly sampleRate: number

  /** `expectedFrames` comes from the probed duration; frames beyond it land in the last bucket and window. */
  constructor(sampleRate: number, channelCount: number, expectedFrames: number, buckets = PEAK_BUCKETS, hop = ENVELOPE_HOP) {
    this.sampleRate = sampleRate
    const total = Math.max(1, expectedFrames)
    const count = Math.max(1, Math.min(buckets, total))
    this.bucketOf = (frame) => Math.min(count - 1, Math.floor((frame * count) / total))
    this.min = new Float32Array(count)
    this.max = new Float32Array(count)
    this.windowFrames = Math.max(1, Math.round(hop * sampleRate))
    this.rms = new Float32Array(Math.max(1, Math.ceil(total / this.windowFrames)))
    this.meter = new LoudnessMeter(sampleRate, channelCount)
  }

  /** The next frames, in order: one array per channel, all the same length. */
  push(channels: Float32Array[]) {
    const frames = channels[0]?.length ?? 0
    const count = channels.length
    for (let index = 0; index < frames; index++) {
      const frame = this.seen + index
      let low = Infinity
      let high = -Infinity
      let power = 0
      for (let channel = 0; channel < count; channel++) {
        const value = channels[channel][index]
        if (value < low) low = value
        if (value > high) high = value
        power += value * value
      }
      const bucket = this.bucketOf(frame)
      if (low < this.min[bucket]) this.min[bucket] = low
      if (high > this.max[bucket]) this.max[bucket] = high
      const absolute = Math.max(-low, high)
      if (absolute > this.highest) this.highest = absolute
      this.windowSum += power / count
      if (++this.windowCount === this.windowFrames) this.closeWindow()
    }
    this.meter.push(channels)
    this.seen += frames
  }

  private closeWindow() {
    if (this.window < this.rms.length) this.rms[this.window] = Math.sqrt(this.windowSum / this.windowCount)
    else this.rms[this.rms.length - 1] = Math.max(this.rms[this.rms.length - 1], Math.sqrt(this.windowSum / this.windowCount))
    this.window++
    this.windowSum = 0
    this.windowCount = 0
  }

  finish(): Analysis {
    if (this.windowCount) this.closeWindow()
    const frames = this.seen
    // A shorter decode than the probe promised leaves trailing windows at zero, which is what they are.
    return {
      peaks: { min: this.min, max: this.max },
      envelope: { rms: this.rms.subarray(0, Math.max(1, Math.min(this.rms.length, Math.ceil(frames / this.windowFrames)))).slice(), hop: this.windowFrames / this.sampleRate },
      loudness: this.meter.integrated(),
      peak: this.highest,
      frames,
      sampleRate: this.sampleRate,
    }
  }
}

/** The whole thing at once, for audio already in memory. */
export function analyse(channels: Float32Array[], sampleRate: number, buckets = PEAK_BUCKETS) {
  const analyser = new AudioAnalyser(sampleRate, channels.length, channels[0]?.length ?? 0, buckets)
  analyser.push(channels)
  return analyser.finish()
}

/**
 * Peaks re-bucketed to `columns` (one per pixel), for drawing. Taking the extremes of each group keeps short
 * spikes visible however far the view is zoomed out.
 */
export function peaksForWidth(peaks: Peaks, columns: number): Peaks {
  const source = peaks.min.length
  const count = Math.max(1, Math.floor(columns))
  const min = new Float32Array(count)
  const max = new Float32Array(count)
  for (let column = 0; column < count; column++) {
    const from = Math.floor((column * source) / count)
    const to = Math.max(from + 1, Math.floor(((column + 1) * source) / count))
    let low = 0
    let high = 0
    for (let index = from; index < Math.min(to, source); index++) {
      if (peaks.min[index] < low) low = peaks.min[index]
      if (peaks.max[index] > high) high = peaks.max[index]
    }
    min[column] = low
    max[column] = high
  }
  return { min, max }
}
