/** Reads an image's pixels for tracing: decoded upright, checked against the size limits, scaled to the cap. */

import { sniffFormat } from "../model/formats.ts"
import { tooLargeMessage, tooSmallMessage, traceSize } from "../model/trace.ts"
import { UserFacingError } from "./one-shot-worker.ts"
import { decode, type Surface } from "./process.ts"

export type TracePixels = { width: number; height: number; data: Uint8ClampedArray; source: { width: number; height: number } }

export async function readPixels(file: Blob, surface: Surface): Promise<TracePixels> {
  const bitmap = await decode(file, sniffFormat(new Uint8Array(await file.slice(0, 512).arrayBuffer())))
  try {
    const source = { width: bitmap.width, height: bitmap.height }
    const small = tooSmallMessage(source)
    if (small) throw new UserFacingError(small)
    const size = traceSize(source)
    if (!size) throw new UserFacingError(tooLargeMessage(source))
    const canvas = surface.create(size.width, size.height)
    try {
      const context = canvas.getContext("2d", { willReadFrequently: true }) as OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null
      if (!context) throw new UserFacingError("The browser ran out of memory for this image. Close other tabs and try again.")
      context.imageSmoothingEnabled = true
      context.imageSmoothingQuality = "high"
      context.drawImage(bitmap, 0, 0, size.width, size.height)
      const { data } = context.getImageData(0, 0, size.width, size.height)
      return { width: size.width, height: size.height, data, source }
    } finally {
      canvas.width = 0
      canvas.height = 0
    }
  } finally {
    bitmap.close()
  }
}
