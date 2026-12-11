/**
 * The video-editing jobs: one file cut, cropped, turned, flipped, framed and retimed ("edit"), or several joined
 * into one ("concat"). Plain data, like the rest of the vocabulary in types.ts, which adds these to MediaJob and
 * MediaResult.
 */

import type { CaptionOverlay } from "./captions.ts"

// Written out rather than imported: types.ts imports this file, and the two mustn't import each other.
type MediaPath = "webcodecs" | "ffmpeg"
type TimeRange = { start?: number; end?: number }

/** A rectangle in pixels of the upright picture (after the file's own rotation), as the player shows it. */
export type Rect = { x: number; y: number; width: number; height: number }

/** Clockwise quarter turns. */
export type QuarterTurn = 0 | 90 | 180 | 270

/** What goes behind a picture that doesn't fill the frame. */
export type FramePad = { kind: "color"; color: string } | { kind: "blur" }

/**
 * How each picture is laid into the output frame, in this order: take `crop` of the upright picture, turn it,
 * flip it (as seen after turning), then fit it into `width`×`height`.
 */
export type FrameLayout = {
  crop?: Rect
  rotate?: QuarterTurn
  flipH?: boolean
  flipV?: boolean
  /** Output frame size; made even, which H.264 and VP9 need. */
  width: number
  height: number
  /** fill stretches, contain pads (letterbox), cover crops to fill around `focus`. */
  fit: "fill" | "contain" | "cover"
  /** For cover: 0–1 across and down, like CSS object-position (0 keeps the left edge, 0.5 centres). */
  focus?: { x: number; y: number }
  /** For contain. Black when absent. */
  pad?: FramePad
}

/** Edits are written as MP4 (H.264/AAC) or WebM (VP9/Opus). */
export type EditVideoSettings = { codec: "avc" | "vp9"; bitrate?: number; quality?: number }
export type EditAudioSettings = { codec: "aac" | "opus"; bitrate?: number }

/**
 * One file, edited. "keyframe" cuts copy the original packets (fast, no quality loss) and so can only start on a
 * keyframe; they're only possible with no picture changes and no speed change. "exact" re-encodes.
 */
export type EditJob = {
  kind: "edit"
  container: "mp4" | "webm"
  video: EditVideoSettings
  /** null drops the sound (or mutes a speed change). */
  audio: EditAudioSettings | null
  range?: TimeRange
  /** Absent keeps the picture as it is. */
  layout?: FrameLayout
  /** 0.25–4; the sound keeps its pitch (time-stretched). */
  speed?: number
  /** Output frames per second; the source's (up to 60) when absent. */
  fps?: number
  cut: "exact" | "keyframe"
  /** Drawn over every frame (captions burned in). Needs an exact cut on the WebCodecs path. */
  overlay?: CaptionOverlay
  /** Plays backwards, picture and sound. Needs an exact cut. */
  reverse?: boolean
}

export type ConcatClip = { file: Blob & { name?: string }; range?: TimeRange }

/** Several files joined in order, each laid into the same frame size and frame rate. Clips without sound get silence. */
export type ConcatJob = {
  kind: "concat"
  clips: ConcatClip[]
  container: "mp4" | "webm"
  video: EditVideoSettings
  /** null makes a silent video. */
  audio: EditAudioSettings | null
  width: number
  height: number
  fit: "contain" | "cover"
  pad?: FramePad
  fps: number
}

export type EditResult = {
  kind: "edit"
  blob: Blob
  container: "mp4" | "webm"
  path: MediaPath
  width: number
  height: number
  /** Seconds of output. */
  duration: number
  cut: "exact" | "keyframe"
  /** Where a keyframe cut really started in the source, which can be before the asked start. */
  start: number
}

export type ConcatResult = {
  kind: "concat"
  blob: Blob
  container: "mp4" | "webm"
  path: MediaPath
  width: number
  height: number
  duration: number
  fps: number
  hasAudio: boolean
}
