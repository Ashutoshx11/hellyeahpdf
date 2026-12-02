/**
 * Sample-level helpers shared by the speech tools: mixing channels down, resampling, dry/wet mixing, loudness
 * and running a frame-based denoiser over a whole recording. Plain typed arrays only: tested in Node.
 */

/** Whisper listens at 16 kHz; RNNoise works at 48 kHz. */
export const WHISPER_RATE = 16_000
export const RNNOISE_RATE = 48_000

/** Averages channels into one. A single channel is returned as it is. */
export function downmix(channels: Float32Array[]): Float32Array {
  if (!channels.length) return new Float32Array(0)
  if (channels.length === 1) return channels[0]
  const length = Math.min(...channels.map((channel) => channel.length))
  const out = new Float32Array(length)
  for (const channel of channels) for (let index = 0; index < length; index++) out[index] += channel[index]
  for (let index = 0; index < length; index++) out[index] /= channels.length
  return out
}

/** The number of samples `length` samples at `from` Hz become at `to` Hz. */
export function resampledLength(length: number, from: number, to: number) {
  return Math.max(0, Math.round((length * to) / from))
}

/**
 * Linear-interpolation resampler. Used where OfflineAudioContext isn't available; good enough for speech
 * recognition, and exact when the rates match. Downsampling low-passes first to keep aliasing down.
 */
export function resampleLinear(input: Float32Array, from: number, to: number): Float32Array {
  if (from === to) return input.slice()
  const length = resampledLength(input.length, from, to)
  const out = new Float32Array(length)
  if (!input.length) return out
  const ratio = from / to
  if (ratio > 1) {
    // Triangular low-pass over two output periods, centred on each output sample, so tones above the new
    // Nyquist rate are damped rather than folded back as loud aliases.
    for (let index = 0; index < length; index++) {
      const center = index * ratio
      let sum = 0
      let weight = 0
      for (let at = Math.max(0, Math.ceil(center - ratio)); at < Math.min(input.length, center + ratio); at++) {
        const w = 1 - Math.abs(at - center) / ratio
        sum += input[at] * w
        weight += w
      }
      out[index] = weight ? sum / weight : 0
    }
    return out
  }
  for (let index = 0; index < length; index++) {
    const position = index * ratio
    const left = Math.floor(position)
    const right = Math.min(input.length - 1, left + 1)
    const fraction = position - left
    out[index] = input[left] * (1 - fraction) + input[right] * fraction
  }
  return out
}

/** `amount` 0 is the original, 1 is fully processed; in between blends the two sample by sample. */
export function mixDryWet(dry: Float32Array, wet: Float32Array, amount: number): Float32Array {
  const mix = Math.min(1, Math.max(0, amount))
  const length = Math.min(dry.length, wet.length)
  const out = new Float32Array(length)
  for (let index = 0; index < length; index++) out[index] = dry[index] * (1 - mix) + wet[index] * mix
  return out
}

/** Root-mean-square level of a stretch of samples (0 for none). */
export function rms(samples: Float32Array, from = 0, to = samples.length): number {
  const end = Math.min(to, samples.length)
  if (end <= from) return 0
  let sum = 0
  for (let index = from; index < end; index++) sum += samples[index] * samples[index]
  return Math.sqrt(sum / (end - from))
}

/** Level in decibels relative to full scale. */
export const toDb = (level: number) => (level > 0 ? 20 * Math.log10(level) : -Infinity)

/** Peak absolute sample. */
export function peak(samples: Float32Array) {
  let max = 0
  for (let index = 0; index < samples.length; index++) max = Math.max(max, Math.abs(samples[index]))
  return max
}

/**
 * The background level of a recording: the RMS of its quieter 20 ms stretches (the 10th percentile), where
 * there's usually no speech. Used to show how much noise reduction took away.
 */
export function noiseFloor(samples: Float32Array, rate: number, percentile = 0.1): number {
  const size = Math.max(1, Math.round(rate * 0.02))
  const levels: number[] = []
  for (let from = 0; from + size <= samples.length; from += size) levels.push(rms(samples, from, from + size))
  if (!levels.length) return rms(samples)
  levels.sort((a, b) => a - b)
  return levels[Math.min(levels.length - 1, Math.floor(levels.length * percentile))]
}

export type FrameProcessor = (frame: Float32Array) => void

/**
 * Runs an in-place frame processor (RNNoise takes 480-sample frames scaled to 16-bit range) over a whole
 * signal. The processor's output lags its input by `delay` samples, so the end is padded and the start
 * dropped: the result lines up with the input and has exactly its length.
 */
export function processInFrames(input: Float32Array, frameSize: number, delay: number, process: FrameProcessor, onProgress?: (done: number) => void, scale = 32768): Float32Array {
  const out = new Float32Array(input.length)
  const frame = new Float32Array(frameSize)
  const total = input.length + delay
  const frames = Math.ceil(total / frameSize)
  for (let index = 0; index < frames; index++) {
    const begin = index * frameSize
    frame.fill(0)
    for (let at = 0; at < frameSize; at++) {
      const source = begin + at
      if (source < input.length) frame[at] = input[source] * scale
    }
    process(frame)
    for (let at = 0; at < frameSize; at++) {
      const target = begin + at - delay
      if (target >= 0 && target < out.length) out[target] = frame[at] / scale
    }
    if (onProgress && (index % 200 === 0 || index === frames - 1)) onProgress((index + 1) / frames)
  }
  return out
}
