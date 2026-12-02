/**
 * What Noise Reduction saves: the channels it keeps and the formats it writes through the media engine's
 * encode-audio job. Plain data and maths, tested in Node.
 */

import { CONTAINER } from "../../media/model/formats.ts"
import type { AudioOutputContainer } from "../../media/model/types.ts"

export type DenoiseFormat = Extract<AudioOutputContainer, "wav" | "m4a" | "ogg" | "mp3" | "flac">

export const DENOISE_FORMATS: DenoiseFormat[] = ["wav", "flac", "m4a", "mp3", "ogg"]

export const DENOISE_FORMAT_LABEL: Record<DenoiseFormat, string> = { wav: "WAV", flac: "FLAC", m4a: "M4A (AAC)", mp3: "MP3", ogg: "OGG (Opus)" }

/** The format choice: one of the formats, or "source" for the original file's format when it's one of them. */
export type DenoiseFormatChoice = DenoiseFormat | "source"

/** Up to this many seconds of mono, or half as many of stereo: two copies (original and cleaned) stay near 460 MB. */
export const DENOISE_MAX_SECONDS = 20 * 60

export const denoiseMaxSeconds = (channels: number) => (channels > 1 ? DENOISE_MAX_SECONDS / 2 : DENOISE_MAX_SECONDS)

const SQRT1_2 = Math.SQRT1_2

/**
 * The channels kept: mono and stereo as they are; more are mixed to stereo with the Web Audio speaker rules
 * (quad: each side's front and back averaged; 5.1: centre and surrounds added at −3 dB, the LFE dropped);
 * any other layout is mixed to mono.
 */
export function keptChannels(channels: Float32Array[]): Float32Array[] {
  if (channels.length <= 2) return channels
  const length = channels[0].length
  const left = new Float32Array(length)
  const right = new Float32Array(length)
  if (channels.length === 4) {
    const [l, r, sl, sr] = channels
    for (let index = 0; index < length; index++) {
      left[index] = 0.5 * (l[index] + sl[index])
      right[index] = 0.5 * (r[index] + sr[index])
    }
    return [left, right]
  }
  if (channels.length === 6) {
    const [l, r, c, , sl, sr] = channels
    for (let index = 0; index < length; index++) {
      left[index] = l[index] + SQRT1_2 * (c[index] + sl[index])
      right[index] = r[index] + SQRT1_2 * (c[index] + sr[index])
    }
    return [left, right]
  }
  const mono = new Float32Array(length)
  for (const channel of channels) for (let index = 0; index < length; index++) mono[index] += channel[index] / channels.length
  return [mono]
}

/** The format a file is already in, when Noise Reduction can write it; null otherwise. */
export function sourceFormat(name: string, type = ""): DenoiseFormat | null {
  const extension = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? ""
  if (extension === "wav" || /audio\/(x-)?wav|audio\/wave/.test(type)) return "wav"
  if (extension === "flac" || /audio\/(x-)?flac/.test(type)) return "flac"
  if (extension === "mp3" || type === "audio/mpeg") return "mp3"
  if (["m4a", "aac", "mp4"].includes(extension) || /audio\/(mp4|aac|x-m4a)/.test(type)) return "m4a"
  if (["ogg", "oga", "opus"].includes(extension) || /audio\/(ogg|opus)/.test(type)) return "ogg"
  return null
}

/** The format a choice means for this file: the source's own when it's one we write, else WAV. */
export const resolveFormat = (choice: DenoiseFormatChoice, name: string, type = ""): DenoiseFormat => (choice === "source" ? (sourceFormat(name, type) ?? "wav") : choice)

/** Bits per second for the lossy formats: transparent for speech, a little more for stereo. Lossless takes none. */
export function denoiseBitrate(format: DenoiseFormat, channels: number): number | undefined {
  const stereo = channels > 1
  if (format === "m4a") return stereo ? 192_000 : 128_000
  if (format === "mp3") return stereo ? 192_000 : 128_000
  if (format === "ogg") return stereo ? 128_000 : 96_000
  return undefined
}

/** "talk.mp3" → "talk-clean.mp3" */
export function denoisedName(source: string, format: DenoiseFormat) {
  const stem = source.replace(/\.[^./\\]+$/, "") || "recording"
  return `${stem}-clean.${CONTAINER[format].extension}`
}
