/** What an export makes: format, size and file name. */

import { MAX_PIXELS, MAX_SIDE, type EditorDocument } from "./document.ts"
import { fileStem } from "./project.ts"

export type ExportFormat = "png" | "jpeg" | "webp"
export type ExportScale = 1 | 2
export type ExportOptions = { format: ExportFormat; scale: ExportScale; /** 0–100, for JPG and WebP. */ quality: number }

export const EXPORT_MIME: Record<ExportFormat, string> = { png: "image/png", jpeg: "image/jpeg", webp: "image/webp" }
export const EXPORT_EXTENSION: Record<ExportFormat, string> = { png: "png", jpeg: "jpg", webp: "webp" }

/** Browsers refuse bigger canvases (Chrome's limit is 16,384 px a side and about 268 million pixels). */
export const MAX_EXPORT_SIDE = MAX_SIDE
export const MAX_EXPORT_PIXELS = MAX_PIXELS

export function exportSize(doc: Pick<EditorDocument, "width" | "height">, scale: ExportScale) {
  const width = doc.width * scale
  const height = doc.height * scale
  const fits = width <= MAX_EXPORT_SIDE && height <= MAX_EXPORT_SIDE && width * height <= MAX_EXPORT_PIXELS
  return { width, height, fits }
}

export function exportName(doc: Pick<EditorDocument, "name">, options: Pick<ExportOptions, "format" | "scale">) {
  return `${fileStem(doc.name)}${options.scale === 2 ? "@2x" : ""}.${EXPORT_EXTENSION[options.format]}`
}

/** JPG has no transparency, so a transparent design is flattened onto white. */
export function needsFlatten(doc: Pick<EditorDocument, "background">, format: ExportFormat) {
  return format === "jpeg" && doc.background.kind === "transparent"
}
