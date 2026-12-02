/** Trim & Merge: where each clip's kept part lands in the output, and how long the output is. */

import type { AudioFormat } from "./jobs.ts"
import { mergeFormat, sequence, toFrames, type Layout } from "../../../lib/audio/render.ts"

export type JoinMode = "none" | "crossfade" | "gap"

export type MergeOptions = {
  join: JoinMode
  /** Crossfade or gap length, seconds. */
  joinSeconds: number
  /** Fade in at the start and out at the end of the whole output, seconds. */
  fadeIn: number
  fadeOut: number
  format: AudioFormat
  bitrate: number
}

export const MERGE_DEFAULTS: MergeOptions = { join: "none", joinSeconds: 1, fadeIn: 0, fadeOut: 0, format: "m4a", bitrate: 192_000 }

export type MergeClip = { sampleRate: number; channels: number; duration: number; range?: { start?: number; end?: number } }

/** A clip's kept part, seconds: its range clamped to the file, the whole file without one. */
export function clipSpan(clip: Pick<MergeClip, "duration" | "range">) {
  const start = Math.min(Math.max(0, clip.range?.start ?? 0), clip.duration)
  const end = Math.min(clip.duration, Math.max(start, clip.range?.end ?? clip.duration))
  return { start, end }
}

export type MergePlan = { sampleRate: number; channels: number; layout: Layout; seconds: number }

/**
 * The output's rate and channels (the highest of the clips), and each clip's placement. Parts are numbered by
 * clip and start at the clip's own frame (at the output rate), which is what the renderer reads them by.
 */
export function planMerge(clips: MergeClip[], options: Omit<MergeOptions, "format" | "bitrate">): MergePlan {
  const { sampleRate, channels } = mergeFormat(clips)
  const parts = clips.map((clip, source) => {
    const { start, end } = clipSpan(clip)
    const from = toFrames(start, sampleRate)
    return { source, from, length: toFrames(end, sampleRate) - from }
  })
  const layout = sequence(parts, {
    overlap: options.join === "crossfade" ? toFrames(options.joinSeconds, sampleRate) : 0,
    gap: options.join === "gap" ? toFrames(options.joinSeconds, sampleRate) : 0,
    fadeIn: toFrames(options.fadeIn, sampleRate),
    fadeOut: toFrames(options.fadeOut, sampleRate),
  })
  return { sampleRate, channels, layout, seconds: layout.frames / sampleRate }
}
