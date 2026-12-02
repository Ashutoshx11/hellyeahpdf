/**
 * The images a design uses. The original file is kept as a Blob (that's what's saved and exported); the
 * canvas draws a downscaled copy so a 4000×3000 photo stays smooth to move around. Export decodes the
 * original again at full resolution.
 */

import { makeCanvas, type ImageSource } from "./render.ts"

/** The longest side of the copy the canvas draws. Export always uses the original. */
export const PREVIEW_MAX = 2048

export const IMAGE_ACCEPT = "image/png,image/jpeg,image/webp,image/gif,image/bmp,image/avif"
const ACCEPTED = new Set(IMAGE_ACCEPT.split(","))
const BY_EXTENSION: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", bmp: "image/bmp", avif: "image/avif" }

/** The image type to store a file as, or null if the editor can't open it. */
export function imageType(file: { name: string; type: string }) {
  if (ACCEPTED.has(file.type)) return file.type
  if (file.type) return null
  return BY_EXTENSION[file.name.split(".").pop()?.toLowerCase() ?? ""] ?? null
}

type Entry = { blob: Blob; preview: ImageSource | null; failed?: boolean }

export class AssetStore {
  private entries = new Map<string, Entry>()
  private listeners = new Set<() => void>()

  /** Called whenever a preview finishes decoding, so the canvas redraws. */
  subscribe(listener: () => void) {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  blob(id: string) {
    return this.entries.get(id)?.blob
  }

  has(id: string) {
    return this.entries.has(id)
  }

  /** Every stored image (kept for the whole session so undo can bring a deleted layer back). */
  blobs() {
    return new Map([...this.entries].map(([id, entry]) => [id, entry.blob]))
  }

  preview(id: string) {
    return this.entries.get(id)?.preview ?? null
  }

  /** Adds an image and starts making its preview. */
  put(id: string, blob: Blob) {
    if (this.entries.has(id)) return
    const entry: Entry = { blob, preview: null }
    this.entries.set(id, entry)
    void makePreview(blob).then((preview) => {
      if (this.entries.get(id) !== entry) return
      entry.preview = preview
      this.listeners.forEach((listener) => listener())
    }).catch(() => { entry.failed = true })
  }

  clear() {
    this.entries.clear()
  }
}

/** Decodes a file once to learn its size; throws a readable error for files that aren't images. */
export async function measureImage(blob: Blob): Promise<{ width: number; height: number }> {
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(blob)
  } catch {
    throw new Error("This file couldn’t be opened as an image.")
  }
  const size = { width: bitmap.width, height: bitmap.height }
  bitmap.close()
  return size
}

async function makePreview(blob: Blob): Promise<ImageSource> {
  const bitmap = await createImageBitmap(blob)
  const longest = Math.max(bitmap.width, bitmap.height)
  if (longest <= PREVIEW_MAX) return { image: bitmap, width: bitmap.width, height: bitmap.height }
  const factor = PREVIEW_MAX / longest
  const width = Math.max(1, Math.round(bitmap.width * factor))
  const height = Math.max(1, Math.round(bitmap.height * factor))
  const canvas = makeCanvas(width, height)
  const context = canvas.getContext("2d") as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = "high"
  context.drawImage(bitmap, 0, 0, width, height)
  bitmap.close()
  return { image: canvas, width, height }
}
