/**
 * The "motion" job: a Launch Video or Animated Typography document drawn frame by frame with the shared renderer
 * (lib/motion/render.ts) on an OffscreenCanvas and encoded, with its music, as MP4 (H.264/AAC), WebM (VP9/Opus,
 * optionally with alpha) or GIF. When the browser can't encode H.264, the MP4 is made from a VP9 render by ffmpeg.
 */

import type { LaunchProject, MediaKind, TypographyProject } from "../../motion/project.ts"

// Written out rather than imported: types.ts imports this file, and the two mustn't import each other.
type PcmAudio = { sampleRate: number; channels: Float32Array[] }

/** Longest motion export, seconds; GIFs are shorter. */
export const MAX_MOTION_SECONDS = 180
export const MAX_GIF_SECONDS = 20

export type MotionRenderJob = {
  kind: "motion"
  container: "mp4" | "webm" | "gif"
  /** WebM only: keep the transparent background (VP9 with alpha). */
  alpha?: boolean
  width: number
  height: number
  fps: number
  doc: LaunchProject | TypographyProject
  /** The document's media by id: pictures, clips. */
  media: { id: string; kind: MediaKind; blob: Blob; duration: number }[]
  /** The music, already fitted and mixed to the video's length. */
  pcm?: PcmAudio | null
  videoBitrate?: number
}

export type MotionRenderResult = {
  kind: "motion"
  blob: Blob
  container: "mp4" | "webm" | "gif"
  path: "webcodecs" | "ffmpeg"
  width: number
  height: number
  duration: number
  frames: number
  alpha: boolean
}
