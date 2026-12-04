// Page-by-page conversions that render or read a PDF with pdf.js in the browser: PDF to Images, PDF to Text
// and Workflow Studio share them, so each runs the same way everywhere.

import type { PageText } from "../preview/contracts.ts"
import { openPdfPreview } from "../preview/pdf-preview.ts"
import { blocksOf, bodyFontSize, plainText } from "../text/layout.ts"
import { withDpi } from "./image-dpi.ts"

export type PageImageFormat = "png" | "jpeg"
export type RenderedPage = { blob: Blob; pageNumber: number; width: number; height: number; capped: boolean }

// Large enough for 300 DPI on A3; bigger pages are scaled down rather than failing to allocate.
const MAXIMUM_PIXELS = 40_000_000

function canvasBlob(canvas: HTMLCanvasElement, format: PageImageFormat) {
  return new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("This browser could not encode the image.")), format === "png" ? "image/png" : "image/jpeg", 0.92))
}

/**
 * Renders the chosen pages (zero-based; every page when left out) at `dpi` as PNG or JPEG.
 * `capped` is set on a page drawn smaller than asked because it would have been too many pixels.
 */
export async function renderPdfPages(file: Blob, options: { format: PageImageFormat; dpi: number; pages?: number[]; signal: AbortSignal; onPage?: (done: number, total: number) => void }): Promise<RenderedPage[]> {
  const task = openPdfPreview(file)
  const cancel = () => task.dispose()
  options.signal.addEventListener("abort", cancel, { once: true })
  try {
    const document = await task.ready
    const pages = options.pages ?? Array.from({ length: document.pageCount }, (_, index) => index)
    const rendered: RenderedPage[] = []
    for (const [index, pageIndex] of pages.entries()) {
      if (options.signal.aborted) throw new DOMException("Cancelled", "AbortError")
      const canvas = window.document.createElement("canvas")
      await document.renderPage({ canvas, pageNumber: pageIndex + 1, width: 1, zoom: options.dpi / 72, pixelRatio: 1, signal: options.signal, maximumPixels: MAXIMUM_PIXELS })
      // The canvas CSS size is the unscaled target; a smaller bitmap means the pixel cap applied.
      const capped = canvas.width + 1 < parseFloat(canvas.style.width)
      // The file records its resolution, so it prints at the page's real size; a capped page records the DPI it got.
      const encoded = new Uint8Array(await (await canvasBlob(canvas, options.format)).arrayBuffer())
      const pageWidthPoints = parseFloat(canvas.style.width) / (options.dpi / 72)
      const dpi = capped && pageWidthPoints > 0 ? (canvas.width / pageWidthPoints) * 72 : options.dpi
      const blob = new Blob([withDpi(encoded, dpi)], { type: options.format === "png" ? "image/png" : "image/jpeg" })
      rendered.push({ blob, pageNumber: pageIndex + 1, width: canvas.width, height: canvas.height, capped })
      canvas.width = 0
      canvas.height = 0
      options.onPage?.(index + 1, pages.length)
    }
    return rendered
  } finally {
    options.signal.removeEventListener("abort", cancel)
    task.dispose()
  }
}

/** Reads the selectable text of every page, in order. */
export async function readPdfPageTexts(file: Blob, options: { signal?: AbortSignal; onPage?: (done: number, total: number) => void } = {}): Promise<PageText[]> {
  const task = openPdfPreview(file)
  const cancel = () => task.dispose()
  options.signal?.addEventListener("abort", cancel, { once: true })
  try {
    const document = await task.ready
    options.onPage?.(0, document.pageCount)
    const pages: PageText[] = []
    for (let number = 1; number <= document.pageCount; number += 1) {
      if (options.signal?.aborted) throw new DOMException("Cancelled", "AbortError")
      pages.push(await document.pageText(number))
      options.onPage?.(number, document.pageCount)
    }
    return pages
  } finally {
    options.signal?.removeEventListener("abort", cancel)
    task.dispose()
  }
}

/** The text in reading order, one paragraph per block, as PDF to Text saves it. */
export function pageTextsToPlainText(pages: PageText[]) {
  const body = bodyFontSize(pages)
  return plainText(pages.map((page) => blocksOf(page, body)))
}

/** How many visible characters the pages carry; scanned PDFs have next to none. */
export function textCharacters(pages: PageText[]) {
  return pages.reduce((sum, page) => sum + page.items.reduce((count, item) => count + item.text.trim().length, 0), 0)
}
