import { createPdfJsPreview, prefetchPdfJs } from "../engines/pdfjs-renderer.ts"
import type { PreviewLoadTask } from "./contracts.ts"
import { PreviewTaskQueue, previewCancelled } from "./task-queue.ts"

// Only pages that show PDF previews import this module; warm PDF.js for them while they are idle.
prefetchPdfJs()

// Only one source-thumbnail document may be opened at a time, in addition to the viewer.
const sourceThumbnails = new PreviewTaskQueue(1)

export function openPdfPreview(blob: Blob): PreviewLoadTask {
  return createPdfJsPreview(blob)
}

export function renderSourceThumbnail(blob: Blob, canvas: HTMLCanvasElement, signal: AbortSignal) {
  return sourceThumbnails.run(async () => {
    if (signal.aborted) throw previewCancelled()
    const task = openPdfPreview(blob)
    const cancel = () => task.dispose()
    signal.addEventListener("abort", cancel, { once: true })
    try {
      const document = await task.ready
      if (signal.aborted) throw previewCancelled()
      await document.renderPage({ canvas, pageNumber: 1, width: 60, maximumHeight: 80, pixelRatio: 1, signal, thumbnail: true })
    } finally {
      signal.removeEventListener("abort", cancel)
      task.dispose()
    }
  }, signal)
}

export function previewErrorMessage(error: unknown) {
  if (error instanceof Error && error.name === "PasswordException") return "This PDF needs a password. Unlock it first, then preview it."
  if (error instanceof Error && error.name === "InvalidPDFException") return "This PDF could not be previewed. Try another file; your selected originals are unchanged."
  return error instanceof Error && error.message ? error.message : "The preview could not load. Retry, or use the download instead."
}
