/** Exporting the episode: formats, bitrates, what the engine is asked for, and file names. */

import { CONTAINER } from "../../../lib/media/model/formats.ts"
import type { AudioOutputContainer, MediaJob } from "../../../lib/media/model/types.ts"

import { fileStem, PROJECT_RATE } from "./document.ts"

export type EpisodeFormat = "mp3" | "m4a" | "ogg" | "wav" | "flac"

export const EPISODE_FORMATS: { value: EpisodeFormat; label: string; detail: string }[] = [
  { value: "mp3", label: "MP3", detail: "Plays everywhere; chapters are written into the file. Encoded with ffmpeg (downloads once, about 10 MB)." },
  { value: "m4a", label: "M4A", detail: "AAC: smaller than MP3 at the same quality." },
  { value: "ogg", label: "OGG", detail: "Opus: the smallest for speech." },
  { value: "wav", label: "WAV", detail: "Uncompressed 16-bit, for editing elsewhere." },
  { value: "flac", label: "FLAC", detail: "Lossless and about half the size of WAV. Encoded with ffmpeg." },
]

export const BITRATES = [64_000, 96_000, 128_000, 192_000, 256_000] as const

export type ExportSettings = { format: EpisodeFormat; bitrate: number; channels: 1 | 2 }

export const EXPORT_DEFAULTS: ExportSettings = { format: "mp3", bitrate: 128_000, channels: 2 }

export const isLossless = (format: EpisodeFormat) => format === "wav" || format === "flac"

/** The episode's file name: "my-episode.mp3". */
export const episodeName = (name: string, format: EpisodeFormat) => `${fileStem(name)}.${CONTAINER[format].extension}`

/**
 * The engine job that turns the mixed WAV into the chosen format, or null for WAV itself. The mix is already at
 * the episode's rate and channel count, so this only encodes.
 */
export function encodeJob(settings: ExportSettings): MediaJob | null {
  if (settings.format === "wav") return null
  const container: AudioOutputContainer = settings.format
  const codec = CONTAINER[container].audio[0]
  return {
    kind: "transcode",
    container,
    video: null,
    audio: { codec, ...(isLossless(settings.format) ? {} : { bitrate: settings.bitrate }), channels: settings.channels, sampleRate: PROJECT_RATE },
  }
}

/** About how big the file will be, in bytes; null for FLAC. */
export function estimateBytes(settings: ExportSettings, seconds: number) {
  if (settings.format === "wav") return Math.round(seconds * PROJECT_RATE * settings.channels * 2 + 44)
  if (settings.format === "flac") return null
  return Math.round((seconds * settings.bitrate) / 8)
}

