/**
 * Exports: a still as PNG, JPEG or WebP (or onto the clipboard), the same design at several sizes in one ZIP, and a
 * motion preset as MP4, WebM or GIF. Every frame is drawn by the preview's own renderer at the export size; video is
 * encoded with the media engine's pieces (Mediabunny over WebCodecs, gifenc for GIF). Nothing leaves the device.
 */

import { blobTarget } from "../../../lib/media/worker/webcodecs.ts"
import { encodeGif } from "../../../lib/media/worker/gif.ts"

import { resizeCanvas, type DesignDocument } from "../model/document.ts"
import { clipLength } from "../model/motion.ts"
import { presetById } from "../model/presets.ts"
import { fileStem } from "../model/project.ts"
import { makeCanvas, pixelSize, renderDesign, type Resources } from "./render.ts"

export type StillFormat = "png" | "jpeg" | "webp"
export type MotionFormat = "mp4" | "webm" | "gif"
export type ExportFormat = StillFormat | MotionFormat

export const MIME: Record<ExportFormat, string> = { png: "image/png", jpeg: "image/jpeg", webp: "image/webp", mp4: "video/mp4", webm: "video/webm", gif: "image/gif" }
export const EXTENSION: Record<ExportFormat, string> = { png: "png", jpeg: "jpg", webp: "webp", mp4: "mp4", webm: "webm", gif: "gif" }
export const isMotion = (format: ExportFormat): format is MotionFormat => format === "mp4" || format === "webm" || format === "gif"

/** Largest side an export may have; bigger scales are refused with a reason rather than failing in the canvas. */
export const MAX_EXPORT_SIDE = 8192
export const MAX_VIDEO_SIDE = 2160
export const MAX_GIF_SIDE = 960

export class ExportCancelled extends Error {
  constructor() {
    super("Export cancelled.")
    this.name = "ExportCancelled"
  }
}

async function encode(canvas: HTMLCanvasElement | OffscreenCanvas, format: StillFormat, quality: number) {
  const type = MIME[format]
  const blob = "convertToBlob" in canvas
    ? await canvas.convertToBlob({ type, quality })
    : await new Promise<Blob | null>((resolve) => (canvas as HTMLCanvasElement).toBlob(resolve, type, quality))
  if (!blob) throw new Error("The image couldn’t be saved. Try a smaller size.")
  if (blob.type !== type) throw new Error(`This browser can’t save ${format === "webp" ? "WebP" : format.toUpperCase()} images. Try PNG.`)
  return blob
}

/** The design as one picture at `scale` × its size. */
export async function exportStill(doc: DesignDocument, resources: Resources, format: StillFormat, scale: number, quality = 0.92) {
  const size = pixelSize(doc, scale)
  if (Math.max(size.width, size.height) > MAX_EXPORT_SIDE) throw new Error(`That would be ${size.width} × ${size.height}. Exports can be up to ${MAX_EXPORT_SIDE} px a side: choose a smaller scale.`)
  const canvas = makeCanvas(size.width, size.height)
  renderDesign(canvas, doc, resources, { scale, matte: format === "jpeg" ? "#ffffff" : undefined })
  return encode(canvas, format, quality)
}

/** Copies a PNG of the design to the clipboard. */
export async function copyStill(doc: DesignDocument, resources: Resources, scale: number) {
  if (typeof ClipboardItem === "undefined" || !navigator.clipboard?.write) throw new Error("This browser can’t copy images. Download the PNG instead.")
  // Safari wants the promise handed over within the click, so the item is made before the picture is ready.
  await navigator.clipboard.write([new ClipboardItem({ "image/png": exportStill(doc, resources, "png", scale) })])
}

/** File name for an export: the design's name, its size for batch files, and the extension. */
export function exportName(doc: Pick<DesignDocument, "name" | "width" | "height">, format: ExportFormat, withSize = false) {
  return `${fileStem(doc.name)}${withSize ? `-${doc.width}x${doc.height}` : ""}.${EXTENSION[format]}`
}

/**
 * The design at several canvas sizes (presets), each laid out for its size the way changing the canvas does, in one
 * ZIP. `onProgress` gets 0–1.
 */
export async function exportBatch(doc: DesignDocument, resources: Resources, presets: string[], format: StillFormat, scale: number, quality: number, onProgress: (value: number) => void, signal?: AbortSignal) {
  const { default: JSZip } = await import("jszip")
  const zip = new JSZip()
  for (const [index, id] of presets.entries()) {
    if (signal?.aborted) throw new ExportCancelled()
    const preset = presetById(id)
    if (!preset) continue
    const sized = resizeCanvas(doc, preset.width, preset.height, preset.id)
    zip.file(exportName(sized, format, true), await exportStill(sized, resources, format, scale, quality), { compression: "STORE" })
    onProgress((index + 1) / presets.length)
  }
  return zip.generateAsync({ type: "blob", mimeType: "application/zip" })
}

/** Even pixel sizes (H.264 wants them) no larger than `max` on the longer side. */
export function videoSize(doc: Pick<DesignDocument, "width" | "height">, scale: number, max: number) {
  const fit = Math.min(scale, max / Math.max(doc.width, doc.height))
  const even = (value: number) => Math.max(2, Math.round((value * fit) / 2) * 2)
  return { width: even(doc.width), height: even(doc.height), scale: fit }
}

/**
 * Renders the motion preset frame by frame and encodes it. MP4 is H.264 and WebM VP9 (WebCodecs); GIF is drawn the
 * same way and quantised per frame.
 */
export async function exportMotion(doc: DesignDocument, resources: Resources, format: MotionFormat, scale: number, fps: number, onProgress: (value: number) => void, signal?: AbortSignal): Promise<Blob> {
  const duration = clipLength(doc.motion.preset, doc.motion.duration)
  const frames = Math.max(1, Math.round(duration * fps))
  const size = videoSize(doc, scale, format === "gif" ? MAX_GIF_SIDE : MAX_VIDEO_SIDE)
  const canvas = new OffscreenCanvas(size.width, size.height)
  const draw = (frame: number) => renderDesign(canvas, doc, resources, { scale: size.width / doc.width, time: frame / fps, matte: "#ffffff" })

  if (format === "gif") {
    const delay = Math.max(20, Math.round(100 / fps) * 10)
    const times = Array.from({ length: frames }, (_, frame) => frame / fps)
    async function* canvases() {
      for (let frame = 0; frame < frames; frame++) {
        if (signal?.aborted) throw new ExportCancelled()
        draw(frame)
        yield canvas
        // Lets the page breathe (and the progress bar move) between frames.
        if (frame % 4 === 3) await new Promise((resolve) => setTimeout(resolve, 0))
      }
    }
    const result = await encodeGif({ timestamps: times, delays: times.map(() => delay), width: size.width, height: size.height, repeat: 0, start: 0, end: duration, fps }, canvases(), onProgress)
    return result.blob
  }

  if (typeof VideoEncoder === "undefined") throw new Error("This browser can’t encode video (it has no WebCodecs). Try GIF, or Chrome, Edge or Firefox.")
  const { CanvasSource, Mp4OutputFormat, Output, QUALITY_HIGH, WebMOutputFormat, canEncodeVideo } = await import("mediabunny")
  const codec = format === "mp4" ? "avc" : "vp9"
  if (!(await canEncodeVideo(codec, { width: size.width, height: size.height }))) throw new Error(`This browser can’t encode ${format === "mp4" ? "H.264 (MP4)" : "VP9 (WebM)"} at ${size.width} × ${size.height}. Try ${format === "mp4" ? "WebM" : "MP4"} or GIF.`)
  const { target, blob } = blobTarget()
  const output = new Output({ format: format === "mp4" ? new Mp4OutputFormat({ fastStart: false }) : new WebMOutputFormat(), target })
  const source = new CanvasSource(canvas, { codec, bitrate: QUALITY_HIGH })
  output.addVideoTrack(source, { frameRate: fps })
  await output.start()
  try {
    for (let frame = 0; frame < frames; frame++) {
      if (signal?.aborted) throw new ExportCancelled()
      draw(frame)
      await source.add(frame / fps, 1 / fps)
      onProgress((frame + 1) / frames)
    }
    await output.finalize()
  } catch (error) {
    await output.cancel().catch(() => undefined)
    throw error
  }
  return blob(MIME[format])
}
