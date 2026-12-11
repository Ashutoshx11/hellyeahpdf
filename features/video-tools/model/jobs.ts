/** What each video tool asks the media engine to do with one file, and the pure decisions behind it. */

import { PRESETS, presetVideoBitrate, scaledSize, sourceVideoBitrate, targetSizeBitrates, type CompressPreset } from "../../../lib/media/model/bitrate.ts"
import { CONTAINER, outputName } from "../../../lib/media/model/formats.ts"
import { canEncodeAudio } from "../../../lib/media/model/paths.ts"
import { clampRange, evenlySpaced, everyInterval, planGif } from "../../../lib/media/model/timing.ts"
import type { FrameFormat, MediaCapabilities, MediaJob, MediaPath, MediaProbe, OutputContainer, TimeRange } from "../../../lib/media/model/types.ts"

export type VideoToolKind = "compress" | "convert" | "gif" | "audio" | "frames" | "trim" | "speed" | "social" | "merge" | "mute" | "reverse" | "loop" | "gif-video"

export type Planned = { job: MediaJob; name: string } | { error: string }

const MiB = 1024 * 1024

/* ------------------------------------------------------------ which engine a format uses here */

/**
 * The engine an output would use in this browser for a typical input, or null when neither can make it. Shown
 * next to the format buttons; each file's actual engine is reported once it's done.
 */
export function formatPath(container: OutputContainer, caps: MediaCapabilities, { withVideo = true } = {}): { path: MediaPath | null; reason: string } {
  const spec = CONTAINER[container]
  const fallback = caps.webassembly ? { path: "ffmpeg" as const } : { path: null }
  if (container === "mp3") return { ...fallback, reason: "No browser encodes MP3, so it’s made with ffmpeg." }
  if (!caps.webcodecs) return { ...fallback, reason: "This browser has no WebCodecs, so ffmpeg does the work." }
  if (withVideo && spec.video.length && !caps.videoEncode.includes(spec.video[0])) return { ...fallback, reason: `This browser can’t encode ${spec.video[0] === "avc" ? "H.264" : "VP9"}, so ffmpeg does it.` }
  if (spec.audio.length && !canEncodeAudio(spec.audio[0], caps)) return { ...fallback, reason: "This browser can’t encode that audio, so ffmpeg does it." }
  if (spec.audio[0] === "aac" && !caps.audioEncode.includes("aac")) return { path: "webcodecs", reason: "This browser has no AAC encoder, so AAC audio is encoded in WebAssembly." }
  return { path: "webcodecs", reason: "" }
}

/** MP4 where H.264 can be made, else WebM; keeps WebM sources as WebM. */
export function compressContainer(probe: MediaProbe, caps: MediaCapabilities): "mp4" | "webm" {
  const vp9 = caps.videoEncode.includes("vp9")
  const avc = caps.videoEncode.includes("avc")
  if (probe.container === "webm" && vp9) return "webm"
  if (avc || !vp9) return "mp4"
  return "webm"
}

/* ------------------------------------------------------------ compress */

export type ResolutionCap = "keep" | "1080" | "720" | "480"

export type CompressOptions = {
  mode: "preset" | "size"
  preset: CompressPreset
  /** Target file size in MB, for mode "size". */
  targetMb: number
  resolution: ResolutionCap
  removeAudio: boolean
}

export const COMPRESS_DEFAULTS: CompressOptions = { mode: "preset", preset: "balanced", targetMb: 10, resolution: "keep", removeAudio: false }

export function compressJob(options: CompressOptions, probe: MediaProbe, caps: MediaCapabilities, fileName: string): Planned {
  if (!probe.video) return { error: "This file has no video track." }
  const container = compressContainer(probe, caps)
  const spec = CONTAINER[container]
  const maxShortSide = options.resolution === "keep" ? undefined : Number(options.resolution)
  const size = scaledSize(probe.video, maxShortSide)
  const hasAudio = Boolean(probe.audio) && !options.removeAudio
  let video: number
  let audio: number
  if (options.mode === "size") {
    const target = options.targetMb * MiB
    if (target >= probe.size) return { error: `This video is already ${(probe.size / MiB).toFixed(1)} MB, under the ${options.targetMb} MB target.` }
    const plan = targetSizeBitrates(target, probe.duration, hasAudio ? PRESETS.balanced.audio : null)
    if ("error" in plan) return { error: plan.error }
    video = plan.video
    audio = plan.audio
  } else {
    video = presetVideoBitrate(options.preset, size, probe.video.fps, sourceVideoBitrate(probe.bitrate, Boolean(probe.audio)))
    audio = PRESETS[options.preset].audio
  }
  return {
    job: {
      kind: "transcode",
      container,
      video: { codec: spec.video[0], bitrate: video, maxShortSide },
      audio: hasAudio ? { codec: spec.audio[0], bitrate: audio } : null,
    },
    name: outputName(fileName, "compressed", spec.extension),
  }
}

/* ------------------------------------------------------------ convert */

export type ConvertOptions = { format: "mp4" | "webm" }

export const CONVERT_DEFAULTS: ConvertOptions = { format: "mp4" }

/**
 * High quality, and streams already in the right codec are copied as they are (a MOV with H.264 becomes an MP4
 * with no loss and in seconds).
 */
export function convertJob(options: ConvertOptions, probe: MediaProbe, fileName: string): Planned {
  if (!probe.video) return { error: "This file has no video track." }
  const spec = CONTAINER[options.format]
  const sameExtension = fileName.toLowerCase().endsWith(`.${spec.extension}`)
  return {
    job: { kind: "transcode", container: options.format, video: { codec: spec.video[0], quality: 0.8, copy: true }, audio: probe.audio ? { codec: spec.audio[0], bitrate: 160_000, copy: true } : null },
    name: outputName(fileName, sameExtension ? "converted" : "", spec.extension),
  }
}

/* ------------------------------------------------------------ mute */

/**
 * The same video without its sound. The picture is copied as it is when it's already in the output's codec (H.264
 * into MP4, VP9 into WebM), which is lossless and takes seconds; WebM stays WebM, everything else becomes MP4.
 */
export function muteJob(probe: MediaProbe, fileName: string): Planned {
  if (!probe.video) return { error: "This file has no video track." }
  if (!probe.audio) return { error: "This video has no sound already." }
  const container: "mp4" | "webm" = probe.container === "webm" ? "webm" : "mp4"
  const spec = CONTAINER[container]
  return {
    job: { kind: "transcode", container, video: { codec: spec.video[0], quality: 0.8, copy: true }, audio: null },
    name: outputName(fileName, "muted", spec.extension),
  }
}

/* ------------------------------------------------------------ GIF */

export type GifToolOptions = { fps: number; width: number; loop: boolean }

export const GIF_DEFAULTS: GifToolOptions = { fps: 12, width: 480, loop: true }
/** A GIF starts as the first few seconds; longer ones get big fast. */
export const GIF_DEFAULT_LENGTH = 5

export function gifRange(range: TimeRange | undefined, duration: number) {
  return clampRange({ start: range?.start ?? 0, end: range?.end ?? Math.min(duration, (range?.start ?? 0) + GIF_DEFAULT_LENGTH) }, duration)
}

export function gifJob(options: GifToolOptions, probe: MediaProbe, range: TimeRange | undefined, fileName: string): Planned {
  if (!probe.video) return { error: "This file has no video track." }
  const { start, end } = gifRange(range, probe.duration)
  const plan = planGif({ start, end, fps: options.fps, width: options.width, loop: options.loop }, { width: probe.video.width, height: probe.video.height, duration: probe.duration })
  if ("error" in plan) return { error: plan.error }
  return { job: { kind: "gif", plan }, name: outputName(fileName, "", "gif") }
}

/* ------------------------------------------------------------ extract audio */

export type AudioFormat = "m4a" | "weba" | "wav" | "mp3"
export type AudioToolOptions = { format: AudioFormat; bitrate: number }

export const AUDIO_DEFAULTS: AudioToolOptions = { format: "m4a", bitrate: 192_000 }

export const AUDIO_FORMAT_LABEL: Record<AudioFormat, string> = { m4a: "M4A (AAC)", weba: "WebM (Opus)", wav: "WAV", mp3: "MP3" }

/** The soundtrack as it is when it's already in the chosen codec (no quality loss), otherwise re-encoded. */
export function audioJob(options: AudioToolOptions, probe: MediaProbe, range: TimeRange | undefined, fileName: string): Planned {
  if (!probe.audio) return { error: "This video has no sound to extract." }
  const spec = CONTAINER[options.format]
  const { start, end } = clampRange(range, probe.duration)
  const whole = start <= 0.001 && end >= probe.duration - 0.001
  const sameExtension = fileName.toLowerCase().endsWith(`.${spec.extension}`)
  return {
    job: { kind: "transcode", container: options.format, video: null, audio: { codec: spec.audio[0], bitrate: options.bitrate, copy: options.format !== "wav" }, range: whole ? undefined : { start, end } },
    name: outputName(fileName, sameExtension || options.format === "weba" ? "audio" : "", spec.extension),
  }
}

/* ------------------------------------------------------------ extract frames */

export type FramesOptions = {
  mode: "interval" | "count" | "single"
  /** Seconds between frames, for "interval". */
  interval: number
  /** How many frames, for "count". */
  count: number
  format: FrameFormat
  /** 1–100, for JPG and WebP. */
  quality: number
}

export const FRAMES_DEFAULTS: FramesOptions = { mode: "interval", interval: 1, count: 10, format: "png", quality: 90 }

/** The source times of the frames to take. `at` is the scrubber's time for a single frame. */
export function frameTimes(options: FramesOptions, duration: number, at = 0) {
  const range = clampRange(undefined, duration)
  if (options.mode === "single") return [Math.min(Math.max(0, at), Math.max(0, duration - 0.01))]
  return options.mode === "count" ? evenlySpaced(options.count, range) : everyInterval(options.interval, range)
}

export function framesJob(options: FramesOptions, probe: MediaProbe, at: number | undefined): Planned {
  if (!probe.video) return { error: "This file has no video track." }
  const timestamps = frameTimes(options, probe.duration, at)
  return { job: { kind: "frames", timestamps, format: options.format, quality: options.quality / 100 }, name: "" }
}

const FRAME_EXTENSION: Record<FrameFormat, string> = { png: "png", jpeg: "jpg", webp: "webp" }

/** "clip.mp4", frame at 75.25 s → "clip-01m15.250s.png": sorts by time and says where it's from. */
export function frameName(fileName: string, time: number, format: FrameFormat) {
  const minutes = Math.floor(time / 60)
  const seconds = (time - minutes * 60).toFixed(3).padStart(6, "0")
  return outputName(fileName, `${String(minutes).padStart(2, "0")}m${seconds}s`, FRAME_EXTENSION[format])
}
