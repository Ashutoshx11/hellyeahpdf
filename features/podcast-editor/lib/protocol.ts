import type { AudiogramStyle } from "../model/audiogram"
import type { MixPlan } from "../model/mix"

/** What the worker learns about a recording while storing it. Arrays are transferred to the page. */
export type AssetAnalysis = {
  /** Frames at 48 kHz. */
  frames: number
  channels: number
  /** Waveform: lowest and highest sample per 10 ms. */
  peaks: { min: Float32Array; max: Float32Array }
  /** RMS per 10 ms, for ducking and silence detection. */
  envelope: { rms: Float32Array; hop: number }
  loudness: number
  peak: number
}

/** How `mix` hands back its frames. */
export type MixOutput =
  /** Planar float, one array per channel (playback, audiograms). */
  | "f32"
  /** Interleaved 16-bit little-endian bytes (WAV data). */
  | "s16"
  /** Mono 16-bit bytes at 16 kHz, what Whisper listens to. */
  | "s16-16k"
  /** Nothing back: only the loudness meter is fed. */
  | "none"

/** Page → podcast worker. Each request gets one reply, in order. */
export type PodcastRequest = { id: number } & (
  | { type: "asset-begin"; asset: string; channels: number; sampleRate: number; frames: number }
  | { type: "asset-chunk"; asset: string; channels: Float32Array[] }
  | { type: "asset-end"; asset: string }
  | { type: "asset-drop"; asset: string }
  /** Mono 48 kHz float samples of a recording, frames `from` to `to`. */
  /** Frames of the recording, mixed to mono. */
  | { type: "extract"; asset: string; from: number; to: number }
  | { type: "plan"; key: string; plan: MixPlan }
  | { type: "mix"; key: string; start: number; frames: number; channels: number; output: MixOutput; meter?: boolean }
  | { type: "meter-begin"; channels: number }
  | { type: "meter-end" }
  | { type: "audiogram"; key: string; start: number; frames: number; fps: number; count: number; style: AudiogramStyle }
)

export type PodcastReply = { id: number; ok: true; result?: unknown } | { id: number; ok: false; message: string }

export type MeterResult = { loudness: number; peak: number }

export type AudiogramMix = { pcm: { sampleRate: number; channels: Float32Array[] }; levels: Float32Array }
