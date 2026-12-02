// Text recognition (OCR) with Tesseract compiled to WebAssembly (tesseract.js, Apache-2.0), the engine
// BentoPDF uses. It runs in its own worker; the engine and language data come from this site
// (scripts/sync-tesseract-assets.mjs) and the language data is then kept in the browser's IndexedDB.

import type { OcrLine, OcrPage } from "../contracts.ts"
import { openPdfPreview } from "../preview/pdf-preview.ts"
import { hasText } from "./ocr-text.ts"

export { ocrPageText } from "./ocr-text.ts"

// Must match the pinned tesseract.js version that scripts/sync-tesseract-assets.mjs copies to /public.
export const TESSERACT_VERSION = "7.0.0"

export type OcrLanguage = "eng" | "hin"
export const OCR_LANGUAGES: Array<{ value: OcrLanguage[]; label: string }> = [
  { value: ["eng"], label: "English" },
  { value: ["eng", "hin"], label: "English + Hindi" },
]

export type OcrProgress = { page: number; pages: number; stage: "loading" | "rendering" | "reading"; fraction: number }
export type OcrOptions = { languages: OcrLanguage[]; dpi: number; pages?: number[]; skipPagesWithText?: boolean; signal: AbortSignal; onProgress?: (progress: OcrProgress) => void }

/**
 * Recognises the text on a PDF's pages: each page is rendered at `dpi`, read by Tesseract, and returned as
 * lines of words with their boxes in pixels of that rendering. Pages that already have text can be skipped.
 */
export async function recognizePdf(file: Blob, options: OcrOptions): Promise<{ pages: OcrPage[]; skipped: number[] }> {
  const { createWorker, OEM } = await import("tesseract.js")
  const base = new URL(`/tesseract/${TESSERACT_VERSION}`, window.location.origin).href
  let current = { page: 0, pages: 0 }
  const report = (stage: OcrProgress["stage"], fraction: number) => options.onProgress?.({ ...current, stage, fraction })
  const { signal } = options
  if (signal.aborted) throw new DOMException("Cancelled", "AbortError")
  report("loading", 0)
  let worker: Awaited<ReturnType<typeof createWorker>> | undefined
  let task: ReturnType<typeof openPdfPreview> | undefined
  let cancelLoading: (reason: DOMException) => void
  const cancelled = new Promise<never>((_, reject) => { cancelLoading = reject })
  const abort = () => { cancelLoading(new DOMException("Cancelled", "AbortError")); void worker?.terminate(); task?.dispose() }
  signal.addEventListener("abort", abort, { once: true })
  try {
    const loading = createWorker(options.languages, OEM.LSTM_ONLY, {
      workerPath: `${base}/worker.min.js`,
      corePath: `${base}/core`,
      langPath: `${base}/lang`,
      gzip: true,
      logger: (message) => { if (message.status === "recognizing text") report("reading", message.progress) },
    })
    // Cancelling mid-load rejects at once; the engine that finishes loading afterwards is shut down here.
    loading.then((late) => { if (signal.aborted) void late.terminate() }, () => undefined)
    worker = await Promise.race([loading, cancelled])
    task = openPdfPreview(file)
    const document = await task.ready
    const wanted = options.pages ?? Array.from({ length: document.pageCount }, (_, index) => index)
    const pages: OcrPage[] = []
    const skipped: number[] = []
    for (const [index, pageIndex] of wanted.entries()) {
      if (signal.aborted) throw new DOMException("Cancelled", "AbortError")
      current = { page: index + 1, pages: wanted.length }
      const text = options.skipPagesWithText ? await document.pageText(pageIndex + 1) : null
      if (text && hasText(text)) { skipped.push(pageIndex); continue }
      report("rendering", 0)
      const canvas = window.document.createElement("canvas")
      await document.renderPage({ canvas, pageNumber: pageIndex + 1, width: 1, zoom: options.dpi / 72, pixelRatio: 1, signal, maximumPixels: 40_000_000 })
      const { data } = await worker.recognize(canvas, {}, { blocks: true, text: false })
      const lines: OcrLine[] = (data.blocks ?? []).flatMap((block) => block.paragraphs.flatMap((paragraph) => paragraph.lines)).map((line) => ({
        baseline: line.baseline ? (line.baseline.y0 + line.baseline.y1) / 2 : line.bbox.y1,
        words: line.words.filter((word) => word.text.trim()).map((word) => ({ text: word.text, box: [word.bbox.x0, word.bbox.y0, word.bbox.x1, word.bbox.y1] as [number, number, number, number] })),
      })).filter((line) => line.words.length)
      pages.push({ pageIndex, imageWidth: canvas.width, imageHeight: canvas.height, lines })
      canvas.width = 0
      canvas.height = 0
    }
    return { pages, skipped }
  } finally {
    signal.removeEventListener("abort", abort)
    task?.dispose()
    await worker?.terminate().catch(() => undefined)
  }
}
