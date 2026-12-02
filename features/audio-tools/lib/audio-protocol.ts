import type { Placement } from "../../../lib/audio/render.ts"

/** Page → audio worker. Each request gets one reply, in order. */
export type AudioWorkerRequest = { id: number } & (
  | { type: "analyse-start"; sampleRate: number; channels: number; frames: number }
  | { type: "analyse-chunk"; channels: Float32Array[] }
  | { type: "analyse-finish" }
  | { type: "render-start"; frames: number; channels: number; sampleRate: number }
  /** `sourceStart` is the source frame (at the source's own rate) of the first frame given. */
  | { type: "render-add"; channels: Float32Array[]; sampleRate: number; sourceStart: number; placements: Placement[] }
  | { type: "render-finish" }
)

export type AudioWorkerReply = { id: number; ok: true; result?: unknown } | { id: number; ok: false; message: string }
