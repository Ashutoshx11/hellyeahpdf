/** What each audio tool asks the media engine for, and the decisions behind it. Pure, so it's unit tested. */

import { CONTAINER, formatTime, outputName } from "../../../lib/media/model/formats.ts"
import { canEncodeAudio } from "../../../lib/media/model/paths.ts"
import type { AudioOutputContainer, MediaCapabilities, MediaJob, MediaPath, MediaProbe } from "../../../lib/media/model/types.ts"

export type Planned = { job: MediaJob; name: string } | { error: string }

/* ------------------------------------------------------------ formats */

export type AudioFormat = AudioOutputContainer

export const AUDIO_FORMATS: AudioFormat[] = ["mp3", "m4a", "ogg", "weba", "wav", "flac"]

export const AUDIO_FORMAT_LABEL: Record<AudioFormat, string> = { mp3: "MP3", m4a: "M4A (AAC)", ogg: "OGG (Opus)", weba: "WebM (Opus)", wav: "WAV", flac: "FLAC" }

/** Lossless formats take no bitrate. */
export const isLossless = (format: AudioFormat) => format === "wav" || format === "flac"

/** Opus only runs at 48 kHz (and lower rates nobody picks for music), so its sample rate isn't a choice. */
export const fixedRate = (format: AudioFormat) => CONTAINER[format].audio[0] === "opus"

/** The engine a format uses in this browser, or null when neither can make it, with the reason in words. */
export function audioFormatPath(format: AudioFormat, caps: MediaCapabilities): { path: MediaPath | null; reason: string } {
  const codec = CONTAINER[format].audio[0]
  const fallback = caps.webassembly ? { path: "ffmpeg" as const } : { path: null }
  if (format === "mp3") return { ...fallback, reason: "No browser encodes MP3, so it’s made with ffmpeg, which downloads once (about 10 MB)." }
  if (format === "flac") return { ...fallback, reason: "FLAC is encoded with ffmpeg, which downloads once (about 10 MB)." }
  if (!caps.webcodecs && codec !== "pcm-s16") return { ...fallback, reason: "This browser has no WebCodecs, so ffmpeg does the work." }
  if (!canEncodeAudio(codec, caps)) return { ...fallback, reason: "This browser can’t encode that audio, so ffmpeg does it." }
  if (codec === "aac" && !caps.audioEncode.includes("aac")) return { path: "webcodecs", reason: "This browser has no AAC encoder, so AAC is encoded in WebAssembly." }
  return { path: "webcodecs", reason: "" }
}

/** "talk.wav" → "talk.mp3"; a file already in the format gets a suffix so the original isn't overwritten. */
export function audioOutputName(fileName: string, format: AudioFormat, suffix: string) {
  const extension = CONTAINER[format].extension
  const sameExtension = fileName.toLowerCase().endsWith(`.${extension}`)
  return outputName(fileName, suffix || (sameExtension || format === "weba" ? "audio" : ""), extension)
}

/* ------------------------------------------------------------ compress & convert */

export const BITRATE_PRESETS = [64_000, 96_000, 128_000, 192_000, 256_000, 320_000] as const

export type SampleRateChoice = "keep" | "48000" | "44100" | "32000" | "22050" | "16000"
export type ChannelChoice = "keep" | "1" | "2"

export type CompressAudioOptions = {
  format: AudioFormat
  /** Bits per second, a preset or a custom value. */
  bitrate: number
  custom: boolean
  sampleRate: SampleRateChoice
  channels: ChannelChoice
  normalise: boolean
  /** LUFS to aim for when normalising. */
  target: number
}

export const COMPRESS_AUDIO_DEFAULTS: CompressAudioOptions = { format: "mp3", bitrate: 128_000, custom: false, sampleRate: "keep", channels: "keep", normalise: false, target: -16 }

export const LOUDNESS_TARGETS = [
  { value: -16, label: "Podcast (−16 LUFS)" },
  { value: -14, label: "Streaming (−14 LUFS)" },
  { value: -23, label: "Broadcast (−23 LUFS)" },
] as const

/** Custom bitrates the encoders accept: 8 kb/s up to 320 (Opus and AAC go a little higher, MP3 doesn't). */
export const clampBitrate = (bitrate: number) => Math.round(Math.min(320_000, Math.max(8_000, bitrate)) / 1000) * 1000

/**
 * One file: a transcode with no video, the chosen codec and bitrate, and a new rate, channel count or level
 * when asked. `gain` is the level change worked out by measuring first (normalising).
 */
export function compressAudioJob(options: CompressAudioOptions, probe: MediaProbe, fileName: string, gain?: number): Planned {
  if (!probe.audio) return { error: probe.video ? "This video has no sound." : "This file has no audio track." }
  const codec = CONTAINER[options.format].audio[0]
  const sampleRate = options.sampleRate === "keep" || fixedRate(options.format) ? undefined : Number(options.sampleRate)
  const channels = options.channels === "keep" ? undefined : Number(options.channels)
  return {
    job: {
      kind: "transcode",
      container: options.format,
      video: null,
      audio: {
        codec,
        ...(isLossless(options.format) ? {} : { bitrate: clampBitrate(options.bitrate) }),
        ...(sampleRate && sampleRate !== probe.audio.sampleRate ? { sampleRate } : {}),
        ...(channels && channels !== probe.audio.channels ? { channels } : {}),
        ...(gain ? { gain } : {}),
      },
    },
    name: audioOutputName(fileName, options.format, sameFormat(probe, options.format) ? "compressed" : ""),
  }
}

/** Whether the source is already this format (the codec and the container), so a bigger result isn't worth it. */
export function sameFormat(probe: MediaProbe, format: AudioFormat) {
  const codec = probe.audio?.codec ?? ""
  const container = probe.container
  const matches: Record<AudioFormat, boolean> = {
    mp3: codec === "mp3",
    m4a: codec === "aac" && ["mp4", "mov", "m4a"].includes(container) && !probe.video,
    ogg: codec === "opus" && container === "ogg",
    weba: codec === "opus" && container === "webm" && !probe.video,
    wav: container === "wav",
    flac: codec === "flac",
  }
  return matches[format]
}

/** Keep the original when the result came out bigger and nothing about the format changed. */
export function keepsOriginal(probe: MediaProbe, format: AudioFormat, sourceBytes: number, outputBytes: number, options: Pick<CompressAudioOptions, "sampleRate" | "channels" | "normalise">) {
  const reshaped = options.sampleRate !== "keep" || options.channels !== "keep" || options.normalise
  return !reshaped && sameFormat(probe, format) && outputBytes >= sourceBytes
}

/** About how big the result will be: bitrate × length for lossy formats, the PCM size for WAV. Null for FLAC. */
export function estimateAudioBytes(options: CompressAudioOptions, probe: MediaProbe) {
  if (!probe.audio) return null
  const rate = options.sampleRate === "keep" || fixedRate(options.format) ? (fixedRate(options.format) ? 48_000 : probe.audio.sampleRate) : Number(options.sampleRate)
  const channels = options.channels === "keep" ? probe.audio.channels : Number(options.channels)
  if (options.format === "wav") return Math.round(probe.duration * rate * channels * 2 + 44)
  if (options.format === "flac") return null
  return Math.round((probe.duration * clampBitrate(options.bitrate)) / 8)
}

/* ------------------------------------------------------------ memory */

const MiB = 1024 * 1024

/**
 * Trimming, merging and cutting silence hold the output as 32-bit samples in the tab, so its length is capped:
 * about 35 minutes of 48 kHz stereo, 70 of mono. Analysing (the waveform) reads in pieces and has no such cap.
 */
export const PCM_BUDGET = 768 * MiB

export const pcmBytes = (seconds: number, sampleRate: number, channels: number) => Math.ceil(seconds * sampleRate) * channels * 4

export const maxPcmSeconds = (sampleRate: number, channels: number) => PCM_BUDGET / (sampleRate * channels * 4)

/** A message when this much audio is too long to hold at once, or null when it fits. */
export function pcmLimitError(seconds: number, sampleRate: number, channels: number) {
  if (pcmBytes(seconds, sampleRate, channels) <= PCM_BUDGET) return null
  const limit = maxPcmSeconds(sampleRate, channels)
  const layout = channels === 1 ? "mono" : channels === 2 ? "stereo" : `${channels}-channel`
  return `That’s ${formatTime(seconds)} of ${layout} audio at ${(sampleRate / 1000).toFixed(sampleRate % 1000 ? 1 : 0)} kHz, more than a browser tab can hold at once (about ${formatTime(limit)}). Export a shorter part, or split the recording first.`
}

/* ------------------------------------------------------------ chunked reading */

/** Long files are decoded this many seconds at a time, so only one piece is in memory. */
export const CHUNK_SECONDS = 60

/** The back-to-back ranges a file is read in. The engine places each frame by its timestamp, so they join exactly. */
export function chunkRanges(duration: number, chunk = CHUNK_SECONDS) {
  const ranges: { start: number; end: number }[] = []
  for (let start = 0; start < duration; start += chunk) ranges.push({ start, end: Math.min(duration, start + chunk) })
  return ranges.length ? ranges : [{ start: 0, end: duration }]
}
