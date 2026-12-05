// Renders pages small in the browser to see what is on them; the measuring itself is in blank-pages.ts.

import { openPdfPreview } from "../preview/pdf-preview.ts"
import { inkCoverage } from "./blank-pages.ts"

export type PageScan = { coverage: number; thumbnail: string }

/**
 * Renders every page about 300 px wide, measures its ink and keeps a small picture of it to show.
 * Thumbnails are object URLs; revoke them when they are no longer shown.
 */
export async function scanPages(file: Blob, options: { signal: AbortSignal; onPage?: (done: number, total: number) => void }): Promise<PageScan[]> {
  const task = openPdfPreview(file)
  const cancel = () => task.dispose()
  options.signal.addEventListener("abort", cancel, { once: true })
  const scans: PageScan[] = []
  try {
    const document = await task.ready
    for (let pageNumber = 1; pageNumber <= document.pageCount; pageNumber += 1) {
      if (options.signal.aborted) throw new DOMException("Cancelled", "AbortError")
      const canvas = window.document.createElement("canvas")
      await document.renderPage({ canvas, pageNumber, width: 300, maximumHeight: 300, pixelRatio: 1, signal: options.signal })
      const pixels = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height).data
      const thumbnail = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"))
      scans.push({ coverage: inkCoverage(pixels, canvas.width), thumbnail: thumbnail ? URL.createObjectURL(thumbnail) : "" })
      canvas.width = 0
      canvas.height = 0
      options.onPage?.(pageNumber, document.pageCount)
    }
    return scans
  } catch (error) {
    scans.forEach((scan) => URL.revokeObjectURL(scan.thumbnail))
    throw error
  } finally {
    options.signal.removeEventListener("abort", cancel)
    task.dispose()
  }
}
