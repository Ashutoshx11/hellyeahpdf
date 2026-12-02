/**
 * Burning captions into a video: the media engine's edit job that re-encodes the whole video with the cues drawn
 * on every frame, at the same size and length. Plain data, tested in Node.
 */

import { MIN_VIDEO_BITRATE, presetVideoBitrate, sourceVideoBitrate } from "../../media/model/bitrate.ts"
import { captionCues, cleanCaptionStyle, type CaptionStyle } from "../../media/model/captions.ts"
import type { EditJob } from "../../media/model/edit-types.ts"
import type { MediaProbe } from "../../media/model/types.ts"
import { wrapText, type Cue } from "./cues.ts"

export type BurnFormat = "mp4" | "webm"

const AUDIO_BITRATE = 160_000

/**
 * The edit job for these cues. Each cue's text is wrapped at `maxChars` (as in the preview and the SRT/WebVTT
 * files); the renderer wraps again only if a line is still wider than the frame. The picture is re-encoded at a
 * high bitrate, capped at the source's, and the sound is re-encoded alongside.
 */
export function burnJob(cues: Cue[], maxChars: number, style: CaptionStyle, format: BurnFormat, probe: MediaProbe): EditJob {
  const video = probe.video
  if (!video) throw new Error("This file has no video track.")
  const source = sourceVideoBitrate(probe.bitrate, Boolean(probe.audio))
  const high = presetVideoBitrate("high", { width: video.width, height: video.height }, video.fps)
  const bitrate = source > 0 ? Math.max(MIN_VIDEO_BITRATE, Math.min(high, source)) : high
  return {
    kind: "edit",
    container: format,
    video: { codec: format === "mp4" ? "avc" : "vp9", bitrate },
    audio: probe.audio ? { codec: format === "mp4" ? "aac" : "opus", bitrate: AUDIO_BITRATE } : null,
    cut: "exact",
    overlay: {
      kind: "captions",
      cues: captionCues(cues.map((cue) => ({ start: cue.start, end: cue.end, text: wrapText(cue.text, maxChars).join("\n") }))),
      style: cleanCaptionStyle(style),
    },
  }
}

/** "talk.final.mov" → "talk.final-captioned.mp4" */
export const burnedName = (source: string, format: BurnFormat) => `${source.replace(/\.[^./\\]+$/, "") || "video"}-captioned.${format}`
