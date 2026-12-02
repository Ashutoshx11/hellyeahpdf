/**
 * Export settings: container and codecs, size, frame rate, how many frames, the file name, and what this browser
 * needs. The export itself runs in features/video-editor/worker/export.worker.ts.
 */

import { evenSide, FPS_CHOICES, projectDuration, type VideoProject } from "./document.ts"
import { fileStem } from "./project.ts"
import type { MediaCapabilities } from "../../../lib/media/model/types.ts"

export type ExportFormat = "mp4" | "webm"
export type ExportScale = 1 | 0.5

export type ExportSettings = { format: ExportFormat; scale: ExportScale; fps: (typeof FPS_CHOICES)[number] }

export const FORMATS: Record<ExportFormat, { label: string; video: "avc" | "vp9"; audio: "aac" | "opus"; mime: string; detail: string }> = {
  mp4: { label: "MP4", video: "avc", audio: "aac", mime: "video/mp4", detail: "H.264 and AAC" },
  webm: { label: "WebM", video: "vp9", audio: "opus", mime: "video/webm", detail: "VP9 and Opus" },
}

/** Output size: the project's, or half, made even. */
export const exportSize = (doc: Pick<VideoProject, "width" | "height">, scale: ExportScale) => ({ width: evenSide(doc.width * scale), height: evenSide(doc.height * scale) })

/** Frames in the export: the timeline's length at this rate, at least one. */
export const frameCount = (duration: number, fps: number) => Math.max(1, Math.round(duration * fps))

export const exportName = (doc: Pick<VideoProject, "name">, format: ExportFormat) => `${fileStem(doc.name)}.${format}`

/** Bits per second for the picture: about 0.1 bits per pixel per frame, within 1–40 Mbit/s. */
export function videoBitrate(width: number, height: number, fps: number) {
  return Math.round(Math.min(40_000_000, Math.max(1_000_000, width * height * fps * 0.1)))
}

/** Why this browser can't export this format here, or null when it can. Export needs WebCodecs; there's no ffmpeg path for the timeline. */
export function exportBlocker(format: ExportFormat, caps: MediaCapabilities | null): string | null {
  if (!caps) return "Checking what this browser can encode…"
  if (!caps.webcodecs) return "Exporting from the timeline needs WebCodecs, which this browser doesn’t have. Current Chrome, Edge and Safari 17 or later have it."
  const { video, audio, label } = { ...FORMATS[format], label: FORMATS[format].label }
  if (!caps.videoEncode.includes(video)) return `This browser can’t encode ${video === "avc" ? "H.264" : "VP9"} video, so it can’t make ${label}. Try the other format.`
  const encodesAudio = audio === "aac" ? caps.audioEncode.includes("aac") || caps.aacFallback : caps.audioEncode.includes("opus")
  if (!encodesAudio) return `This browser can’t encode ${audio === "aac" ? "AAC" : "Opus"} sound, so it can’t make ${label}. Try the other format.`
  return null
}

/** What an export will be, for the dialog. */
export function describeExport(doc: VideoProject, settings: ExportSettings) {
  const size = exportSize(doc, settings.scale)
  const duration = projectDuration(doc)
  return { ...size, duration, frames: frameCount(duration, settings.fps), name: exportName(doc, settings.format) }
}
