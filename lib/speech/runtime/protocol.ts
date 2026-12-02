/** Messages between the speech pages and the Whisper worker. */

import type { WhisperChunk } from "../model/cues.ts"
import type { SpeechDevice, SpeechTask, WhisperModelId } from "../model/whisper.ts"

export type TranscribeRequest = {
  model: WhisperModelId
  device: SpeechDevice
  /** 16 kHz mono samples. Transferred, so the page's copy is emptied. */
  audio: Float32Array
  /** "auto" detects it from the first 30 seconds. */
  language: string
  task: SpeechTask
}

export type TranscribeResult = {
  chunks: WhisperChunk[]
  /** The language used: chosen, or detected. */
  language: string
  detected: boolean
  device: SpeechDevice
}

export type WhisperEvent =
  /** Bytes of one model file arrived (from the network, or from this browser's cache). */
  | { type: "download"; file: string; loaded: number; total: number; cached?: boolean }
  | { type: "stage"; stage: "loading" | "detecting" | "transcribing" }
  | { type: "language"; code: string }
  /** One 30-second window finished; `text` is what it heard. */
  | { type: "window"; done: number; total: number; text: string }

export type WhisperReply =
  | { type: "event"; event: WhisperEvent }
  | { type: "done"; result: TranscribeResult }
  | { type: "error"; message: string; device?: SpeechDevice }
