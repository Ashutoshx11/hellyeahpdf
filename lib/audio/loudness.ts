/**
 * Integrated loudness after ITU-R BS.1770-4 (what EBU R128 and streaming services measure): K-weighting, 400 ms
 * blocks every 100 ms, an absolute gate at -70 LUFS and a relative one 10 LU below the ungated level. Every
 * channel counts with weight 1, which is right for mono and stereo; surround side channels would count +1.5 dB.
 */

type Biquad = { b0: number; b1: number; b2: number; a1: number; a2: number }

/**
 * BS.1770's two filters at any sample rate (the standard publishes coefficients for 48 kHz only), derived the way
 * libebur128 does, which reproduces the published ones exactly at 48 kHz.
 */
export function kWeighting(sampleRate: number): [Biquad, Biquad] {
  return [highShelf(sampleRate), highPass(sampleRate)]
}

/** High shelf, about +4 dB above 1.5 kHz: the head's effect on what reaches the ear. */
function highShelf(sampleRate: number): Biquad {
  const q = 0.7071752369554196
  const k = Math.tan((Math.PI * 1681.974450955533) / sampleRate)
  const vh = 10 ** (3.999843853973347 / 20)
  const vb = vh ** 0.4996667741545416
  const a0 = 1 + k / q + k * k
  return { b0: (vh + (vb * k) / q + k * k) / a0, b1: (2 * (k * k - vh)) / a0, b2: (vh - (vb * k) / q + k * k) / a0, a1: (2 * (k * k - 1)) / a0, a2: (1 - k / q + k * k) / a0 }
}

/** High pass at 38 Hz: rumble barely counts. */
function highPass(sampleRate: number): Biquad {
  const q = 0.5003270373238773
  const k = Math.tan((Math.PI * 38.13547087602444) / sampleRate)
  const a0 = 1 + k / q + k * k
  return { b0: 1, b1: -2, b2: 1, a1: (2 * (k * k - 1)) / a0, a2: (1 - k / q + k * k) / a0 }
}

const toLufs = (power: number) => -0.691 + 10 * Math.log10(power)

export class LoudnessMeter {
  private readonly filters: [Biquad, Biquad]
  /** Per channel: x1, x2, y1, y2 for each of the two filters. */
  private readonly state: Float64Array[]
  private readonly step: number
  /** Sum of K-weighted squares, all channels, per 100 ms. */
  private readonly steps: number[] = []
  private current = 0
  private filled = 0

  private readonly channelCount: number

  constructor(sampleRate: number, channelCount: number) {
    this.channelCount = channelCount
    this.filters = kWeighting(sampleRate)
    this.state = Array.from({ length: channelCount }, () => new Float64Array(8))
    this.step = Math.round(sampleRate / 10)
  }

  push(channels: Float32Array[]) {
    const frames = channels[0]?.length ?? 0
    const [f1, f2] = this.filters
    for (let index = 0; index < frames; index++) {
      let power = 0
      for (let channel = 0; channel < this.channelCount; channel++) {
        const s = this.state[channel]
        const x = channels[channel]?.[index] ?? 0
        const y1 = f1.b0 * x + f1.b1 * s[0] + f1.b2 * s[1] - f1.a1 * s[2] - f1.a2 * s[3]
        s[1] = s[0]; s[0] = x; s[3] = s[2]; s[2] = y1
        const y2 = f2.b0 * y1 + f2.b1 * s[4] + f2.b2 * s[5] - f2.a1 * s[6] - f2.a2 * s[7]
        s[5] = s[4]; s[4] = y1; s[7] = s[6]; s[6] = y2
        power += y2 * y2
      }
      this.current += power
      if (++this.filled === this.step) {
        this.steps.push(this.current)
        this.current = 0
        this.filled = 0
      }
    }
  }

  /** LUFS, or -Infinity when there's too little sound (or audio) to measure. */
  integrated() {
    const blockFrames = this.step * 4
    const blocks: number[] = []
    for (let index = 0; index + 4 <= this.steps.length; index++) {
      blocks.push((this.steps[index] + this.steps[index + 1] + this.steps[index + 2] + this.steps[index + 3]) / blockFrames)
    }
    // Under 400 ms: one block from what there is.
    if (!blocks.length && this.steps.length + this.filled > 0) {
      const frames = this.steps.length * this.step + this.filled
      blocks.push((this.steps.reduce((sum, value) => sum + value, 0) + this.current) / frames)
    }
    const absolute = blocks.filter((power) => power > 0 && toLufs(power) > -70)
    if (!absolute.length) return -Infinity
    const relative = toLufs(absolute.reduce((sum, power) => sum + power, 0) / absolute.length) - 10
    const gated = absolute.filter((power) => toLufs(power) > relative)
    return toLufs(gated.reduce((sum, power) => sum + power, 0) / gated.length)
  }
}

const TRUE_PEAK_TAPS = 12
const TRUE_PEAK_PHASES = 4

/** Windowed-sinc taps that read the signal at 1/4, 2/4 and 3/4 of the way between two samples (BS.1770 Annex 2: 4× oversampling). */
const TRUE_PEAK_FILTERS = Array.from({ length: TRUE_PEAK_PHASES - 1 }, (_, phase) => {
  const fraction = (phase + 1) / TRUE_PEAK_PHASES
  const taps = Array.from({ length: TRUE_PEAK_TAPS }, (_, index) => {
    const t = index - (TRUE_PEAK_TAPS / 2 - 1) - fraction
    const sinc = Math.sin(Math.PI * t) / (Math.PI * t)
    return sinc * 0.5 * (1 + Math.cos((Math.PI * t) / (TRUE_PEAK_TAPS / 2)))
  })
  const sum = taps.reduce((total, tap) => total + tap, 0)
  return Float64Array.from(taps, (tap) => tap / sum)
})
/** No interpolated value can pass this multiple of the largest sample in its window. */
const TRUE_PEAK_GAIN_BOUND = Math.max(...TRUE_PEAK_FILTERS.map((taps) => taps.reduce((total, tap) => total + Math.abs(tap), 0)))

/** How many read-out positions share one quick "can anything here beat the peak?" check. */
const TRUE_PEAK_CHUNK = 64

/** The highest inter-sample (true) peak of audio fed in blocks, linear. Call `finish()` before reading `peak`. */
export class TruePeakMeter {
  peak = 0
  /** The last TRUE_PEAK_TAPS - 1 samples of each channel, carried from one block to the next. */
  private readonly history: Float64Array[]
  private scratch = new Float64Array(0)

  constructor(channelCount: number) {
    this.history = Array.from({ length: channelCount }, () => new Float64Array(TRUE_PEAK_TAPS - 1))
  }

  push(channels: Float32Array[]) {
    const frames = channels[0]?.length ?? 0
    if (frames === 0) return
    const length = TRUE_PEAK_TAPS - 1 + frames
    if (this.scratch.length < length) this.scratch = new Float64Array(length)
    const samples = this.scratch
    for (let channel = 0; channel < this.history.length; channel++) {
      const history = this.history[channel]
      const input = channels[channel]
      samples.set(history)
      if (input) samples.set(input.subarray(0, frames), history.length)
      else samples.fill(0, history.length, length)
      this.scan(samples, frames)
      history.set(samples.subarray(frames, length))
    }
  }

  /** Reads the last samples, which the interpolator holds back. */
  finish() {
    const silence = new Float32Array(TRUE_PEAK_TAPS / 2)
    this.push(this.history.map(() => silence))
  }

  /**
   * Each of `frames` windows of TRUE_PEAK_TAPS samples (starting at 0, 1, 2, …) reads out its sample at
   * TRUE_PEAK_TAPS / 2 - 1 and the three points between it and the next. A run of windows is skipped when even
   * the filters' largest possible gain on its loudest sample can't beat the peak so far, which is most of a mix.
   */
  private scan(samples: Float64Array, frames: number) {
    const centre = TRUE_PEAK_TAPS / 2 - 1
    const [quarter, half, threeQuarters] = TRUE_PEAK_FILTERS
    for (let first = 0; first < frames; first += TRUE_PEAK_CHUNK) {
      const last = Math.min(first + TRUE_PEAK_CHUNK, frames)
      let highest = 0
      for (let index = first; index < last + TRUE_PEAK_TAPS - 1; index++) highest = Math.max(highest, Math.abs(samples[index]))
      if (highest * TRUE_PEAK_GAIN_BOUND <= this.peak) continue
      for (let start = first; start < last; start++) {
        let a = 0, b = 0, c = 0
        for (let index = 0; index < TRUE_PEAK_TAPS; index++) {
          const sample = samples[start + index]
          a += quarter[index] * sample
          b += half[index] * sample
          c += threeQuarters[index] * sample
        }
        this.peak = Math.max(this.peak, Math.abs(samples[start + centre]), Math.abs(a), Math.abs(b), Math.abs(c))
      }
    }
  }
}

/**
 * The level change that brings audio to `target` LUFS without its `peak` (sample or true peak, linear) going over
 * `ceiling` dB. A quiet recording with loud peaks ends up below the target rather than clipped. Silence is left alone.
 */
export function normalisationGain(loudness: number, peak: number, target: number, ceiling = -1) {
  if (!Number.isFinite(loudness) || peak <= 0) return 0
  const wanted = target - loudness
  const headroom = ceiling - 20 * Math.log10(peak)
  const gain = Math.max(-40, Math.min(wanted, headroom, 40))
  return Math.round(gain * 100) / 100
}
