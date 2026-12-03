// The engines a workflow runs on in the browser: the same PDF worker, image worker, page scanner, OCR and
// pdf.js readers the tool pages use. Everything stays on this device.

import { blankPages } from "@/lib/document-runtime/analysis/blank-pages"
import { scanPages } from "@/lib/document-runtime/analysis/scan-pages"
import { pageTextsToPlainText, readPdfPageTexts, renderPdfPages } from "@/lib/document-runtime/convert/pdf-pages"
import { PdfWorkerClient } from "@/lib/document-runtime/jobs/worker-client"
import { recognizePdf } from "@/lib/document-runtime/ocr/recognize"
import { ImageEngine } from "@/features/image-tools/lib/engine"

import type { Executors } from "../model/run"

export type BrowserExecutors = Executors & {
  /** The PDF worker, also used to unlock PDFs as they're added. */
  pdfClient: () => PdfWorkerClient
  /** Stops the job in progress (the next one starts fresh workers). */
  cancel: () => void
  dispose: () => void
}

export function browserExecutors(): BrowserExecutors {
  let pdf: PdfWorkerClient | null = null
  let image: ImageEngine | null = null
  const pdfClient = () => (pdf ??= new PdfWorkerClient())
  return {
    pdfClient,
    pdf: (request, onProgress) => pdfClient().run(request, (progress) => { if (progress.total) onProgress((progress.completed ?? 0) / progress.total) }),
    image: (file, job) => (image ??= new ImageEngine()).run(file, job),
    blankPages: async (file, sensitivity, signal, onProgress) => {
      const scans = await scanPages(file, { signal, onPage: (done, total) => onProgress(done / total) })
      for (const scan of scans) if (scan.thumbnail) URL.revokeObjectURL(scan.thumbnail)
      return { blank: blankPages(scans.map((scan) => scan.coverage), sensitivity), pageCount: scans.length }
    },
    recognize: async (file, { onProgress, ...options }) => {
      const result = await recognizePdf(file, { ...options, onProgress: (progress) => onProgress(progress.pages ? (progress.page - 1 + progress.fraction) / progress.pages : 0) })
      return result.pages
    },
    renderPages: (file, { onProgress, ...options }) => renderPdfPages(file, { ...options, onPage: (done, total) => onProgress(done / total) }),
    readText: async (file, signal) => pageTextsToPlainText(await readPdfPageTexts(file, { signal })),
    cancel: () => {
      pdf?.cancel()
      image?.dispose()
    },
    dispose: () => {
      pdf?.dispose()
      image?.dispose()
      pdf = null
      image = null
    },
  }
}
