/**
 * Streaming audio for the editing jobs, on planar Float32 PCM: a time-stretcher that changes speed but keeps pitch
 * (WSOLA), and a converter to the output's channel count and sample rate. Both take audio in pieces and keep only a
 * few tens of milliseconds, so a long clip never has to be in memory at once. Pure, so they're unit tested in Node.
 */

type Planes = Float32Array[]

/** A growable per-channel buffer that drops what's been used. */
class PlaneBuffer {
  data: Float32Array[]
  /** Absolute index of data[c][0]. */
  start = 0
  length = 0

  constructor(channels: number) {
    this.data = Array.from({ length: channels }, () => new Float32Array(4096))
  }

  get end() {
    return this.start + this.length
  }

  push(planes: Planes, frames: number) {
    if (this.length + frames > this.data[0].length) {
      const size = Math.max(this.data[0].length * 2, this.length + frames)
      this.data = this.data.map((old) => {
        const next = new Float32Array(size)
        next.set(old.subarray(0, this.length))
        return next
      })
    }
    this.data.forEach((plane, channel) => plane.set((planes[channel] ?? planes[planes.length - 1]).subarray(0, frames), this.length))
    this.length += frames
  }

  pushSilence(frames: number) {
    this.push(this.data.map(() => new Float32Array(frames)), frames)
  }

  /** Forgets everything before absolute index `index`. */
  drop(index: number) {
    const count = Math.min(this.length, Math.max(0, Math.floor(index - this.start)))
    if (count <= 0) return
    for (const plane of this.data) plane.copyWithin(0, count, this.length)
    this.start += count
    this.length -= count
  }
}

/**
 * WSOLA (waveform-similarity overlap-add). Output is built from 40 ms Hann-windowed frames laid every 20 ms; frame k
 * is read from about k × 20 ms × tempo in the input, nudged up to ±12 ms to where the waveform best continues the
 * previous frame, so the overlap adds up without phase cancellation. Tempo 2 halves the length at the same pitch.
 */
/**
 * A tempo that changes over time (a speed ramp): where in the input output frame `n` is read from, and how many
 * output frames `n` input frames make. Without one the tempo is constant.
 */
export type TempoMap = { inputAt: (outputFrame: number) => number; outputFor: (inputFrames: number) => number }

export class TimeStretcher {
  readonly channels: number
  /** The constant tempo, or with a `map` the fastest it gets (for how far ahead input is read). */
  readonly tempo: number
  private readonly size: number
  private readonly hop: number
  private readonly tolerance: number
  private readonly window: Float32Array
  private readonly input: PlaneBuffer
  /** The channels mixed to mono, for matching waveforms. */
  private readonly mono: PlaneBuffer
  private readonly overlap: Float32Array[]
  private frame = 0
  private previous = 0
  private received = 0
  private produced = 0

  private readonly map: TempoMap | null

  constructor(channels: number, sampleRate: number, tempo: number, map?: TempoMap) {
    this.channels = channels
    this.tempo = tempo
    this.map = map ?? null
    this.size = Math.max(64, Math.round((sampleRate * 0.04) / 2) * 2)
    this.hop = this.size / 2
    this.tolerance = Math.round(sampleRate * 0.012)
    // Periodic Hann: two copies half a frame apart sum to exactly 1.
    this.window = new Float32Array(this.size).map((_, index) => 0.5 - 0.5 * Math.cos((2 * Math.PI * index) / this.size))
    this.input = new PlaneBuffer(channels)
    this.mono = new PlaneBuffer(1)
    this.overlap = Array.from({ length: channels }, () => new Float32Array(this.size))
  }

  /** Adds input; returns the output that's ready. */
  push(planes: Planes): Planes {
    const frames = planes[0]?.length ?? 0
    if (!frames) return this.empty()
    this.received += frames
    if (this.tempo === 1 && !this.map) {
      this.produced += frames
      return Array.from({ length: this.channels }, (_, channel) => (planes[channel] ?? planes[planes.length - 1]).slice())
    }
    this.input.push(planes, frames)
    const mono = new Float32Array(frames)
    for (let channel = 0; channel < this.channels; channel++) {
      const plane = planes[channel] ?? planes[planes.length - 1]
      for (let index = 0; index < frames; index++) mono[index] += plane[index] / this.channels
    }
    this.mono.push([mono], frames)
    return this.run(false)
  }

  /** No more input: returns the rest, so the output is input ÷ tempo long overall. */
  flush(): Planes {
    if (this.tempo === 1 && !this.map) return this.empty()
    const target = Math.round(this.map ? this.map.outputFor(this.received) : this.received / this.tempo)
    // Enough silence after the end for the last frames to be read.
    const pad = this.size + 2 * this.tolerance + Math.ceil(this.hop * this.tempo) + 1
    this.input.pushSilence(pad)
    this.mono.pushSilence(pad)
    const out = this.run(true, target)
    const missing = target - this.produced
    if (missing > 0) {
      // The last half-frame still in the overlap buffer.
      const tail = this.overlap.map((plane) => plane.slice(0, Math.min(missing, this.hop)))
      this.produced += tail[0].length
      return concat([out, tail], this.channels)
    }
    return out
  }

  private empty(): Planes {
    return Array.from({ length: this.channels }, () => new Float32Array(0))
  }

  private run(flushing: boolean, target = Infinity): Planes {
    const pieces: Planes[] = []
    for (;;) {
      if (this.produced + this.hop > target) {
        if (flushing && this.produced < target) {
          // Output stops part-way through a hop.
          const position = this.pick()
          if (position === null) break
          pieces.push(this.add(position, target - this.produced))
        }
        break
      }
      const position = this.pick()
      if (position === null) break
      pieces.push(this.add(position, this.hop))
    }
    // Keep what the next frame could still read.
    const keep = Math.min(Math.floor(this.inputAt(this.frame * this.hop)) - this.tolerance, this.previous + this.hop) - 1
    this.input.drop(keep)
    this.mono.drop(keep)
    return concat(pieces, this.channels)
  }

  /** The input frame output frame `output` comes from. */
  private inputAt(output: number) {
    return this.map ? this.map.inputAt(output) : output * this.tempo
  }

  /** Where frame `this.frame` is read from, or null when there isn't enough input yet. */
  private pick(): number | null {
    const nominal = Math.round(this.inputAt(this.frame * this.hop))
    const from = Math.max(this.input.start, nominal - this.tolerance)
    const to = nominal + this.tolerance
    if (to + this.size > this.input.end) return null
    if (this.frame === 0) return Math.max(this.input.start, nominal)
    // The natural continuation of the previous frame is what the next one should look like.
    const natural = this.previous + this.hop
    if (natural + this.size > this.mono.end) return null
    const mono = this.mono.data[0]
    const base = this.mono.start
    const score = (candidate: number) => {
      let dot = 0
      let energy = 1e-9
      for (let index = 0; index < this.size; index += 4) {
        const value = mono[candidate - base + index]
        dot += value * mono[natural - base + index]
        energy += value * value
      }
      return dot / Math.sqrt(energy)
    }
    let best = Math.min(Math.max(from, nominal), to)
    let bestScore = -Infinity
    // A coarse pass every 4 samples, then the neighbours of the best.
    for (let candidate = from; candidate <= to; candidate += 4) {
      const value = score(candidate)
      if (value > bestScore) { bestScore = value; best = candidate }
    }
    for (let candidate = Math.max(from, best - 3); candidate <= Math.min(to, best + 3); candidate++) {
      const value = score(candidate)
      if (value > bestScore) { bestScore = value; best = candidate }
    }
    return best
  }

  /** Overlap-adds the frame read at `position`; returns the `count` samples that are now final. */
  private add(position: number, count: number): Planes {
    const offset = position - this.input.start
    const first = this.frame === 0
    for (let channel = 0; channel < this.channels; channel++) {
      const source = this.input.data[channel]
      const overlap = this.overlap[channel]
      // Nothing overlaps the first half of the very first frame, so it isn't faded in.
      for (let index = 0; index < this.size; index++) overlap[index] += source[offset + index] * (first && index < this.hop ? 1 : this.window[index])
    }
    const out = this.overlap.map((plane) => plane.slice(0, count))
    for (const plane of this.overlap) {
      plane.copyWithin(0, this.hop)
      plane.fill(0, this.size - this.hop)
    }
    this.previous = position
    this.frame++
    this.produced += count
    return out
  }
}

function concat(pieces: Planes[], channels: number): Planes {
  const total = pieces.reduce((sum, piece) => sum + (piece[0]?.length ?? 0), 0)
  return Array.from({ length: channels }, (_, channel) => {
    const out = new Float32Array(total)
    let at = 0
    for (const piece of pieces) { out.set(piece[channel], at); at += piece[channel].length }
    return out
  })
}

/**
 * Converts planar PCM to another channel count and sample rate as it streams. Mono is copied to both sides;
 * more channels than wanted keep the first ones (front left and right in every common layout). Resampling is
 * cubic (Catmull-Rom) interpolation, which is clean for the 44.1 ↔ 48 kHz steps the tools meet.
 */
export class PcmConverter {
  readonly fromRate: number
  readonly toRate: number
  readonly channels: number
  private readonly ratio: number
  private readonly buffer: PlaneBuffer
  /** Absolute index of the next output sample. */
  private next = 0
  private received = 0

  constructor(fromRate: number, toRate: number, channels: number) {
    this.fromRate = fromRate
    this.toRate = toRate
    this.channels = channels
    this.ratio = fromRate / toRate
    this.buffer = new PlaneBuffer(channels)
    // One sample of history before the start, so the first output has neighbours.
    this.buffer.start = -1
    this.buffer.pushSilence(1)
  }

  /** Maps any channel count onto this converter's. */
  private map(planes: Planes): Planes {
    return Array.from({ length: this.channels }, (_, channel) => planes[Math.min(channel, planes.length - 1)])
  }

  push(planes: Planes): Planes {
    const frames = planes[0]?.length ?? 0
    if (!frames) return Array.from({ length: this.channels }, () => new Float32Array(0))
    const mapped = this.map(planes)
    if (this.fromRate === this.toRate) {
      this.received += frames
      this.next += frames
      return mapped.map((plane) => plane.slice())
    }
    this.received += frames
    this.buffer.push(mapped, frames)
    return this.run(this.buffer.end - 2)
  }

  /** No more input: the rest, so the output is input × toRate ÷ fromRate long overall. */
  flush(): Planes {
    if (this.fromRate === this.toRate) return Array.from({ length: this.channels }, () => new Float32Array(0))
    this.buffer.pushSilence(3)
    const total = Math.round((this.received * this.toRate) / this.fromRate)
    return this.run(Infinity, total)
  }

  /** Output samples whose source position is below `limit` (absolute input index), up to `total` overall. */
  private run(limit: number, total = Infinity): Planes {
    const count = Math.max(0, Math.min(total, Math.floor((limit - 1e-9) / this.ratio) + 1) - this.next)
    const out = Array.from({ length: this.channels }, () => new Float32Array(count))
    const base = this.buffer.start
    for (let index = 0; index < count; index++) {
      const position = (this.next + index) * this.ratio
      const whole = Math.floor(position)
      const t = position - whole
      const at = whole - base
      for (let channel = 0; channel < this.channels; channel++) {
        const data = this.buffer.data[channel]
        const p0 = data[at - 1] ?? 0
        const p1 = data[at] ?? 0
        const p2 = data[at + 1] ?? 0
        const p3 = data[at + 2] ?? 0
        out[channel][index] = p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)))
      }
    }
    this.next += count
    this.buffer.drop(Math.floor(this.next * this.ratio) - 2)
    return out
  }
}
