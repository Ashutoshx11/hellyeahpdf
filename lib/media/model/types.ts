/**
 * The media engine's vocabulary: what a file contains, what a job asks for and what comes back. Plain data
 * only, so it crosses the worker boundary as it is and works in Node tests.
 */

import type { AudiogramJob, AudiogramResult } from "./audiogram-types.ts"
import type { MotionRenderJob, MotionRenderResult } from "./motion-render-types.ts"
import type { ConcatJob, ConcatResult, EditJob, EditResult } from "./edit-types.ts"

export type * from "./edit-types.ts"
export type * from "./audiogram-types.ts"
export type * from "./motion-render-types.ts"

/** Which engine ran a job. WebCodecs uses the browser's (often hardware) codecs; ffmpeg is WebAssembly. */
export type MediaPath = "webcodecs" | "ffmpeg"

export const PATH_LABEL: Record<MediaPath, string> = {
  webcodecs: "Hardware (WebCodecs)",
  ffmpeg: "Compatibility (ffmpeg)",
}

/** Containers a job can write. "weba" is audio-only WebM, "m4a" audio-only MP4, "ogg" Opus in Ogg. */
export type OutputContainer = "mp4" | "webm" | "m4a" | "weba" | "wav" | "mp3" | "ogg" | "flac"

export type VideoCodecId = "avc" | "vp9"
export type AudioCodecId = "aac" | "opus" | "mp3" | "pcm-s16" | "flac"

export type VideoStreamInfo = {
  /** Mediabunny's codec name ("avc", "vp9"…) or ffmpeg's ("h264", "mpeg4"…). */
  codec: string
  /** Display size, after rotation. */
  width: number
  height: number
  /** Frames per second, when it could be worked out. */
  fps: number | null
  rotation: number
  /** This browser can decode it with WebCodecs. */
  decodable: boolean
}

export type AudioStreamInfo = {
  codec: string
  channels: number
  sampleRate: number
  decodable: boolean
}

export type MediaProbe = {
  /** "mp4", "mov", "webm", "mkv", "avi"… */
  container: string
  mimeType: string
  /** Seconds. */
  duration: number
  /** Bytes. */
  size: number
  /** Bits per second over the whole file. */
  bitrate: number
  video: VideoStreamInfo | null
  audio: AudioStreamInfo | null
  /** Which engine could read the file. Files Mediabunny can't open are read by ffmpeg. */
  reader: MediaPath
}

/** Seconds into the source. A missing end means the end of the file. */
export type TimeRange = { start?: number; end?: number }

export type VideoSettings = {
  codec: VideoCodecId
  /** Bits per second. Without one the encoder aims for `quality`. */
  bitrate?: number
  /** 0–1, used when there's no bitrate. */
  quality?: number
  /** Scale down so the shorter side is at most this many pixels; never scales up. */
  maxShortSide?: number
  /** Keep the original packets when they're already in this codec and no resize is asked for. */
  copy?: boolean
}

export type AudioSettings = {
  codec: AudioCodecId
  /** Bits per second; ignored for PCM. */
  bitrate?: number
  /** Keep the original packets when they're already in this codec (no quality loss, much faster). */
  copy?: boolean
  /** Resample to this rate (Hz). Any of these three re-encodes. */
  sampleRate?: number
  /** Mix down or up to this many channels (1 mono, 2 stereo). */
  channels?: number
  /** Change the level by this many decibels (loudness normalisation). */
  gain?: number
}

/** Every job a media worker runs. Each takes one file. */
export type MediaJob =
  | { kind: "probe" }
  | {
      kind: "transcode"
      container: OutputContainer
      /** null drops the video track. */
      video: VideoSettings | null
      /** null drops the audio track. */
      audio: AudioSettings | null
      range?: TimeRange
    }
  | { kind: "gif"; plan: GifPlan }
  | { kind: "frames"; timestamps: number[]; format: FrameFormat; quality: number; maxWidth?: number }
  | { kind: "decode-audio"; range?: TimeRange; sampleRate?: number; channels?: number }
  | { kind: "encode-audio"; pcm: PcmAudio; container: AudioOutputContainer; bitrate?: number }
  | EditJob
  | ConcatJob
  | AudiogramJob
  | MotionRenderJob

/** Containers encode-audio writes. */
export type AudioOutputContainer = "wav" | "m4a" | "weba" | "mp3" | "ogg" | "flac"

export type FrameFormat = "png" | "jpeg" | "webp"

/** Decoded audio: one Float32Array per channel, samples in -1…1. */
export type PcmAudio = { sampleRate: number; channels: Float32Array[] }

export type GifPlan = {
  /** Source times, seconds, one per GIF frame. */
  timestamps: number[]
  /** Milliseconds each frame shows; multiples of 10 because GIF counts in hundredths. */
  delays: number[]
  width: number
  height: number
  /** 0 loops forever, -1 plays once (gifenc's convention). */
  repeat: number
  /** Kept for the ffmpeg path, which builds its own timeline. */
  start: number
  end: number
  fps: number
}

export type MediaOutput = { blob: Blob; name?: string; width?: number; height?: number; time?: number }

/** What a job hands back. */
export type MediaResult =
  | { kind: "probe"; probe: MediaProbe; path: MediaPath }
  | { kind: "transcode"; blob: Blob; container: OutputContainer; path: MediaPath; note?: string }
  | { kind: "gif"; blob: Blob; frames: number; width: number; height: number; path: MediaPath }
  | { kind: "frames"; frames: Required<Pick<MediaOutput, "blob" | "width" | "height" | "time">>[]; path: MediaPath }
  | { kind: "decode-audio"; pcm: PcmAudio; path: MediaPath }
  | { kind: "encode-audio"; blob: Blob; path: MediaPath }
  | EditResult
  | ConcatResult
  | AudiogramResult
  | MotionRenderResult

/** Progress from a running job. `value` is 0–1; `stage` says what's happening, in words people use. */
export type MediaProgress = { value: number; stage: MediaStage }

export type MediaStage = "reading" | "loading-engine" | "processing" | "finishing"

export const STAGE_LABEL: Record<MediaStage, string> = {
  reading: "Reading",
  "loading-engine": "Loading engine",
  processing: "Processing",
  finishing: "Finishing",
}

/** What this browser can encode with WebCodecs, checked with isConfigSupported. */
export type MediaCapabilities = {
  webcodecs: boolean
  videoEncode: VideoCodecId[]
  /** Encoders built into the browser. */
  audioEncode: AudioCodecId[]
  /** AAC from Mediabunny's WebAssembly encoder, for browsers without a native one. */
  aacFallback: boolean
  webassembly: boolean
}
