import { sniffFormat, type SniffedFormat } from "../model/formats.ts"
import type { Size } from "../model/geometry.ts"

/** An image's real format and its upright size, read when it's added so limits can be shown before running. */
export async function readImageInfo(file: Blob): Promise<{ format: SniffedFormat; size?: Size }> {
  const format = sniffFormat(new Uint8Array(await file.slice(0, 512).arrayBuffer()))
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" })
    const size = { width: bitmap.width, height: bitmap.height }
    bitmap.close()
    return { format, size }
  } catch {
    // The worker says why it can't be opened, in the row, when it runs.
    return { format }
  }
}
