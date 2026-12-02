/**
 * Audiograms: a short video of part of the episode with bars that move with the sound, the episode title and,
 * optionally, captions from the transcript. This is the maths: frame sizes and where everything goes, the bar
 * levels for each frame from the real audio, and which caption shows when. The media engine draws and encodes it
 * (the "audiogram" job in lib/media).
 */

import { wrapText, type Cue } from "../../../lib/speech/model/cues.ts"

export const MAX_AUDIOGRAM_SECONDS = 120
export const AUDIOGRAM_FPS = 30

export type AudiogramSize = "square" | "portrait" | "landscape"

export const AUDIOGRAM_SIZES: Record<AudiogramSize, { width: number; height: number; label: string }> = {
  square: { width: 1080, height: 1080, label: "Square 1080" },
  portrait: { width: 1080, height: 1920, label: "9:16 1080 × 1920" },
  landscape: { width: 1920, height: 1080, label: "16:9 1920 × 1080" },
}

export type AudiogramStyle = "spectrum" | "wave"

export type AudiogramSettings = {
  start: number
  end: number
  size: AudiogramSize
  style: AudiogramStyle
  /** Background colour (#rrggbb); an image, when chosen, covers it. */
  background: string
  /** Bars and title colour. */
  foreground: string
  title: string
  captions: boolean
  container: "mp4" | "webm"
}

export const AUDIOGRAM_DEFAULTS: Omit<AudiogramSettings, "start" | "end" | "title"> = {
  size: "square",
  style: "spectrum",
  background: "#111827",
  foreground: "#f9fafb",
  captions: true,
  container: "mp4",
}

/** A range inside the episode, at most two minutes and at least one second. */
export function clampAudiogramRange(start: number, end: number, duration: number) {
  const total = Math.max(0, duration)
  const from = Math.min(Math.max(0, Number.isFinite(start) ? start : 0), Math.max(0, total - 1))
  const to = Math.min(total, from + MAX_AUDIOGRAM_SECONDS, Math.max(from + Math.min(1, total - from), Number.isFinite(end) ? end : total))
  return { start: Math.round(from * 1000) / 1000, end: Math.round(to * 1000) / 1000 }
}

export const frameCount = (seconds: number, fps = AUDIOGRAM_FPS) => Math.max(1, Math.round(seconds * fps))

/* ------------------------------------------------------------ layout */

export type TextBlock = { lines: string[]; x: number; y: number; size: number; lineHeight: number; weight: number; maxWidth: number }
export type BarsLayout = { count: number; x: number; width: number; centerY: number; maxHeight: number; gap: number; barWidth: number }

export type AudiogramLayout = {
  width: number
  height: number
  title: TextBlock | null
  bars: BarsLayout
  /** Where captions sit; their lines come from captionLines. */
  caption: Omit<TextBlock, "lines"> & { maxChars: number }
}

/** Characters that fit across `width` at `size` px: about 0.55 em per character in the sans fonts used. */
export const charsFor = (width: number, size: number) => Math.max(8, Math.floor(width / (size * 0.55)))

/**
 * Title at the top, bars across the middle, captions below. Sizes follow the frame's shorter side, so the three
 * shapes look alike; portrait frames get more room for captions.
 */
export function audiogramLayout(size: AudiogramSize, title: string, count = 48): AudiogramLayout {
  const { width, height } = AUDIOGRAM_SIZES[size]
  const unit = Math.min(width, height)
  const margin = Math.round(unit * 0.08)
  const inner = width - margin * 2
  const titleSize = Math.round(unit * 0.058)
  const titleLines = title.trim() ? wrapText(title.trim(), charsFor(inner, titleSize)).slice(0, 3) : []
  const lineHeight = Math.round(titleSize * 1.2)
  const titleBlock: TextBlock | null = titleLines.length ? { lines: titleLines, x: width / 2, y: margin + titleSize, size: titleSize, lineHeight, weight: 700, maxWidth: inner } : null
  const barsCenter = Math.round(size === "portrait" ? height * 0.45 : height * 0.5)
  const maxHeight = Math.round(size === "landscape" ? height * 0.32 : unit * 0.3)
  const gap = Math.max(2, Math.round((inner / count) * 0.28))
  const barWidth = Math.max(2, (inner - gap * (count - 1)) / count)
  const captionSize = Math.round(unit * 0.05)
  const captionY = Math.round(size === "portrait" ? height * 0.7 : barsCenter + maxHeight / 2 + unit * 0.12)
  return {
    width,
    height,
    title: titleBlock,
    bars: { count, x: margin, width: inner, centerY: barsCenter, maxHeight, gap, barWidth },
    caption: { x: width / 2, y: captionY, size: captionSize, lineHeight: Math.round(captionSize * 1.25), weight: 600, maxWidth: inner, maxChars: charsFor(inner, captionSize) },
  }
}

/** The caption on screen at `time` (seconds of the episode), wrapped to at most two lines. */
export function captionLines(cues: Cue[], time: number, maxChars: number) {
  const cue = cues.find((item) => item.start <= time && time < item.end)
  return cue ? wrapCaption(cue.text, maxChars) : []
}

/** A caption's text in at most two lines of `maxChars`; what doesn't fit ends in an ellipsis. */
export function wrapCaption(text: string, maxChars: number) {
  const lines = wrapText(text, maxChars)
  return lines.length > 2 ? [lines[0], `${lines.slice(1).join(" ").slice(0, maxChars - 1)}…`] : lines
}

/** The cues inside a range, shifted to start at 0 and clipped to it, for the video's own timeline. */
export function captionsForRange(cues: Cue[], start: number, end: number) {
  return cues
    .filter((cue) => cue.end > start && cue.start < end && cue.text.trim())
    .map((cue) => ({ start: Math.max(0, cue.start - start), end: Math.min(end, cue.end) - start, text: cue.text.trim() }))
}

/* ------------------------------------------------------------ bars */

/** In-place radix-2 FFT; `re` and `im` are the same power-of-two length. */
export function fft(re: Float32Array, im: Float32Array) {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]]
      ;[im[i], im[j]] = [im[j], im[i]]
    }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const angle = (-2 * Math.PI) / size
    const wr = Math.cos(angle)
    const wi = Math.sin(angle)
    for (let start = 0; start < n; start += size) {
      let cr = 1
      let ci = 0
      for (let k = 0; k < size / 2; k++) {
        const a = start + k
        const b = a + size / 2
        const tr = re[b] * cr - im[b] * ci
        const ti = re[b] * ci + im[b] * cr
        re[b] = re[a] - tr
        im[b] = im[a] - ti
        re[a] += tr
        im[a] += ti
        const next = cr * wr - ci * wi
        ci = cr * wi + ci * wr
        cr = next
      }
    }
  }
}

/** FFT bin edges for `count` bands spaced evenly in pitch (log frequency) from `low` to `high` Hz. */
export function bandEdges(count: number, rate: number, size: number, low = 60, high = 8000) {
  const top = Math.min(high, rate / 2)
  const edges: number[] = []
  for (let band = 0; band <= count; band++) {
    const hz = low * (top / low) ** (band / count)
    edges.push(Math.max(1, Math.min(size / 2, Math.round((hz * size) / rate))))
  }
  // Every band at least one bin wide.
  for (let band = 1; band <= count; band++) if (edges[band] <= edges[band - 1]) edges[band] = Math.min(size / 2, edges[band - 1] + 1)
  return edges
}

const FFT_SIZE = 2048
/** dB range drawn: quieter than FLOOR is an empty bar, CEILING a full one. */
const FLOOR = -70
const CEILING = -12
/** How much of the last frame's height a falling bar keeps (rising is immediate). */
const FALL = 0.82

/**
 * Bar heights (0–1) for every frame: `frames` × `count` numbers, frame by frame. `samples` is mono audio at `rate`
 * starting at the range's start. "spectrum" bars are loudness in bands from low to high pitch; "wave" bars are the
 * level of consecutive slices of the 0.6 s around each frame, like a scrolling waveform.
 */
export function barLevels(samples: Float32Array, rate: number, frames: number, count: number, style: AudiogramStyle, fps = AUDIOGRAM_FPS): Float32Array {
  const levels = new Float32Array(frames * count)
  const previous = new Float32Array(count)
  const toLevel = (power: number) => {
    const db = power > 0 ? 10 * Math.log10(power) : -Infinity
    return Math.max(0, Math.min(1, (db - FLOOR) / (CEILING - FLOOR)))
  }
  if (style === "spectrum") {
    const re = new Float32Array(FFT_SIZE)
    const im = new Float32Array(FFT_SIZE)
    const window = Float32Array.from({ length: FFT_SIZE }, (_, index) => 0.5 - 0.5 * Math.cos((2 * Math.PI * index) / (FFT_SIZE - 1)))
    const edges = bandEdges(count, rate, FFT_SIZE)
    // Hann window's coherent gain is 0.5: scale so a full-scale sine reads about 0 dB.
    const norm = 4 / (FFT_SIZE * FFT_SIZE)
    for (let frame = 0; frame < frames; frame++) {
      const center = Math.round((frame / fps) * rate)
      for (let index = 0; index < FFT_SIZE; index++) {
        const at = center - FFT_SIZE / 2 + index
        re[index] = at >= 0 && at < samples.length ? samples[at] * window[index] : 0
        im[index] = 0
      }
      fft(re, im)
      for (let band = 0; band < count; band++) {
        let peak = 0
        for (let bin = edges[band]; bin < Math.max(edges[band] + 1, edges[band + 1]); bin++) peak = Math.max(peak, (re[bin] * re[bin] + im[bin] * im[bin]) * norm)
        const value = Math.max(toLevel(peak), previous[band] * FALL)
        levels[frame * count + band] = value
        previous[band] = value
      }
    }
    return levels
  }
  const span = Math.round(0.6 * rate)
  const slice = Math.max(1, Math.floor(span / count))
  for (let frame = 0; frame < frames; frame++) {
    const from = Math.round((frame / fps) * rate) - Math.floor(span / 2)
    for (let bar = 0; bar < count; bar++) {
      let sum = 0
      for (let index = 0; index < slice; index++) {
        const at = from + bar * slice + index
        if (at >= 0 && at < samples.length) sum += samples[at] * samples[at]
      }
      // RMS × 2 as "power" so a full-scale sine is near the top, as in the spectrum style.
      const value = Math.max(toLevel((sum / slice) * 2), previous[bar] * FALL)
      levels[frame * count + bar] = value
      previous[bar] = value
    }
  }
  return levels
}

/** Bars mirror around the centre line; even silence shows a thin line. */
export const barHeight = (level: number, maxHeight: number) => Math.max(4, Math.round(level * maxHeight))
