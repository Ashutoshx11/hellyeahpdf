/** Renders the design at full resolution and encodes it. Uses the same renderer as the canvas on screen. */

import type { EditorDocument } from "../model/document.ts"
import { EXPORT_MIME, exportSize, needsFlatten, type ExportFormat, type ExportOptions } from "../model/export.ts"
import { usedAssets } from "../model/project.ts"
import { loadFonts } from "./fonts.ts"
import { makeCanvas, renderDocument, type Context2D, type ImageSource } from "./render.ts"

let formats: Promise<Set<ExportFormat>> | null = null

/** PNG and JPG always; WebP only where the browser really encodes it (Safari quietly returns PNG). */
export function encodableFormats() {
  formats ??= (async () => {
    const found = new Set<ExportFormat>(["png", "jpeg"])
    try {
      // A canvas needs a context before it can be encoded.
      const canvas = makeCanvas(2, 2)
      ;(canvas.getContext("2d") as Context2D | null)?.fillRect(0, 0, 1, 1)
      const blob = await encode(canvas, "image/webp", 0.8)
      if (blob.type === "image/webp") found.add("webp")
    } catch { /* not supported */ }
    return found
  })()
  return formats
}

function encode(canvas: OffscreenCanvas | HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  if ("convertToBlob" in canvas) return canvas.convertToBlob({ type, quality })
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("The browser couldn’t encode the image."))), type, quality))
}

export async function exportImage(doc: EditorDocument, blobs: Map<string, Blob>, options: ExportOptions): Promise<Blob> {
  const size = exportSize(doc, options.scale)
  if (!size.fits) throw new Error(`${size.width} × ${size.height} px is larger than browsers can draw. Try 1×.`)
  await loadFonts(doc)
  const bitmaps = new Map<string, ImageSource>()
  try {
    for (const id of usedAssets(doc)) {
      const blob = blobs.get(id)
      if (!blob) throw new Error("An image in this design is missing.")
      const bitmap = await createImageBitmap(blob)
      bitmaps.set(id, { image: bitmap, width: bitmap.width, height: bitmap.height })
    }
    const canvas = makeCanvas(size.width, size.height)
    const context = canvas.getContext("2d") as Context2D | null
    if (!context) throw new Error(`${size.width} × ${size.height} px is larger than this browser can draw. Try 1×.`)
    if (needsFlatten(doc, options.format)) {
      context.fillStyle = "#ffffff"
      context.fillRect(0, 0, size.width, size.height)
    }
    context.scale(options.scale, options.scale)
    if (needsFlatten(doc, options.format)) {
      // Layers blend with each other on a transparent sheet, exactly as on screen, then go onto white.
      const layer = makeCanvas(size.width, size.height)
      const layerContext = layer.getContext("2d") as Context2D
      layerContext.scale(options.scale, options.scale)
      renderDocument(layerContext, doc, (item) => bitmaps.get(item.assetId) ?? null)
      context.setTransform(1, 0, 0, 1, 0, 0)
      context.drawImage(layer, 0, 0)
    } else {
      renderDocument(context, doc, (item) => bitmaps.get(item.assetId) ?? null)
    }
    const type = EXPORT_MIME[options.format]
    const blob = await encode(canvas, type, options.format === "png" ? undefined : options.quality / 100)
    if (blob.type !== type) throw new Error("This browser can’t save that format. Try PNG.")
    return blob
  } finally {
    for (const { image } of bitmaps.values()) (image as ImageBitmap).close?.()
  }
}
