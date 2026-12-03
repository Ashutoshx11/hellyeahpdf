/**
 * Exporting: the document, its media and its fitted music go to the media engine's "motion" job, which draws every
 * frame with the same renderer as the preview and encodes it in a worker. Cancelling disposes the worker.
 */

import { detectMediaCapabilities, MediaEngine, type MediaPath, type MediaProgress } from "@/lib/media"
import { MAX_GIF_SECONDS } from "@/lib/media/model/motion-render-types"
import { frameSize, usedMedia, type LaunchProject, type TypographyProject } from "@/lib/motion/project"
import { documentDuration } from "@/lib/motion/render"

import type { MediaLibrary } from "./media-library"
import { fittedMusic } from "./player"

export type ExportFormat = "mp4" | "webm" | "webm-alpha" | "gif"
export type ExportQuality = 1080 | 720

export type ExportOptions = { format: ExportFormat; quality: ExportQuality; fps: 30 | 60 }

export type ExportSupport = { mp4: "webcodecs" | "ffmpeg" | null; webm: boolean; alpha: boolean; gif: boolean }

/** What this browser can export, checked with real encoder queries. */
export async function exportSupport(): Promise<ExportSupport> {
  const caps = await detectMediaCapabilities()
  let alpha = false
  if (caps.webcodecs && caps.videoEncode.includes("vp9")) {
    try {
      const config = { codec: "vp09.00.10.08", width: 1280, height: 720, bitrate: 4_000_000, framerate: 30, alpha: "keep" } as VideoEncoderConfig
      const result = await VideoEncoder.isConfigSupported(config)
      alpha = Boolean(result.supported) && result.config?.alpha === "keep"
    } catch {
      alpha = false
    }
  }
  const mp4 = caps.videoEncode.includes("avc") ? "webcodecs" : caps.videoEncode.includes("vp9") && caps.webassembly ? "ffmpeg" : null
  return { mp4, webm: caps.videoEncode.includes("vp9"), alpha, gif: caps.webcodecs }
}

export const gifAllowed = (doc: LaunchProject | TypographyProject) => documentDuration(doc) <= MAX_GIF_SECONDS + 0.01

export type ExportResult = { blob: Blob; extension: string; path: MediaPath; width: number; height: number; duration: number }

export async function exportVideo(doc: LaunchProject | TypographyProject, library: MediaLibrary, options: ExportOptions, onProgress: (progress: MediaProgress) => void, signal: AbortSignal): Promise<ExportResult> {
  const gif = options.format === "gif"
  const size = frameSize(doc.aspect, gif ? Math.min(480, options.quality) : options.quality)
  const media = usedMedia(doc).flatMap((id) => {
    const asset = doc.media[id]
    const blob = library.get(id)
    return asset && blob && asset.kind !== "audio" ? [{ id, kind: asset.kind, blob, duration: asset.duration }] : []
  })
  const length = documentDuration(doc)
  const pcm = !gif && doc.kind === "launch" ? await fittedMusic(library, doc.music, length) : null
  const engine = new MediaEngine()
  try {
    const result = await engine.run(null, {
      kind: "motion",
      container: gif ? "gif" : options.format === "mp4" ? "mp4" : "webm",
      alpha: options.format === "webm-alpha",
      width: size.width,
      height: size.height,
      fps: gif ? 15 : options.fps,
      doc,
      media,
      pcm,
    }, { onProgress, signal, transfer: pcm ? pcm.channels.map((channel) => channel.buffer as ArrayBuffer) : [] })
    return { blob: result.blob, extension: gif ? "gif" : options.format === "mp4" ? "mp4" : "webm", path: result.path, width: result.width, height: result.height, duration: result.duration }
  } finally {
    engine.dispose()
  }
}
