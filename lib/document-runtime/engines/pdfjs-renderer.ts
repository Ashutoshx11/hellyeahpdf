import pdfjsPackage from "pdfjs-dist/package.json"
import type { PDFDocumentLoadingTask, PDFWorker, RenderTask } from "pdfjs-dist"

import { pageWordsFromRuns, type PageRun } from "../compare/words.ts"
import type { PageText, PageWords, PreviewLoadTask, PreviewRenderOptions } from "../preview/contracts.ts"
import { canvasSize } from "../preview/preview-math.ts"
import { PreviewTaskQueue, previewCancelled, withPreviewAbort } from "../preview/task-queue.ts"

let library: Promise<typeof import("pdfjs-dist")> | undefined
const packageVersion = pdfjsPackage.version
const assetBase = `/pdfjs/${packageVersion}/`

function loadLibrary() {
  // No browser APIs or PDF.js evaluation during server rendering.
  if (!library) library = import("pdfjs-dist").catch((error) => { library = undefined; throw error })
  return library
}

let prefetched = false

/**
 * While the page is idle, loads PDF.js and downloads its worker script into the browser cache, so the first
 * preview after a file is added doesn't wait for them. Nothing is started; failures are left to the real preview.
 */
export function prefetchPdfJs() {
  if (prefetched || typeof window === "undefined") return
  prefetched = true
  const start = () => {
    void loadLibrary().catch(() => {})
    void fetch(`${assetBase}pdf.worker.min.mjs`).then((response) => response.arrayBuffer()).catch(() => {})
  }
  if (typeof requestIdleCallback === "function") requestIdleCallback(start, { timeout: 3_000 })
  else setTimeout(start, 1_000)
}

export function createPdfJsPreview(blob: Blob): PreviewLoadTask {
  const lifetime = new AbortController()
  const queue = new PreviewTaskQueue(1)
  let loading: PDFDocumentLoadingTask | undefined
  let pdfWorker: PDFWorker | undefined
  let worker: Worker | undefined
  let objectUrl: string | undefined
  let disposed = false
  let loadingTimer: ReturnType<typeof setTimeout> | undefined
  let fail!: (error: Error) => void
  const failure = new Promise<never>((_, reject) => { fail = reject })
  // A worker can fail between render requests; retain that failure for the next request.
  void failure.catch(() => {})

  function dispose() {
    if (disposed) return
    disposed = true
    lifetime.abort()
    fail(previewCancelled())
    clearTimeout(loadingTimer)
    // Do not await a response from a crashed worker before hard-terminating it.
    if (loading) void loading.destroy().catch(() => {})
    pdfWorker?.destroy()
    worker?.terminate()
    if (objectUrl) URL.revokeObjectURL(objectUrl)
  }

  const ready = (async () => {
    try {
      const api = await loadLibrary()
      if (disposed) throw previewCancelled()
      if (api.version !== packageVersion) throw new Error("The preview engine and local assets do not match. Reload and try again.")
      objectUrl = URL.createObjectURL(blob)
      // A real, dedicated local worker. No silent fake-worker fallback on the UI thread.
      worker = new Worker(`${assetBase}pdf.worker.min.mjs`, { type: "module", name: "hell-yeah-pdf-preview" })
      worker.addEventListener("error", (event) => { event.preventDefault(); fail(new Error("The PDF preview worker could not run. Retry the preview; merging is still available.")) })
      worker.addEventListener("messageerror", () => fail(new Error("The PDF preview stopped unexpectedly. Please retry.")))
      pdfWorker = api.PDFWorker.create({ port: worker })
      loading = api.getDocument({
        url: objectUrl, worker: pdfWorker,
        cMapUrl: `${assetBase}cmaps/`, cMapPacked: true,
        standardFontDataUrl: `${assetBase}standard_fonts/`,
        wasmUrl: `${assetBase}wasm/`, iccUrl: `${assetBase}iccs/`,
        useWorkerFetch: true, enableXfa: false, canvasMaxAreaInBytes: 16 * 1024 * 1024,
      })
      loadingTimer = setTimeout(() => fail(new Error("Preview loading took too long. Retry, or download the PDF instead.")), 30_000)
      const document = await Promise.race([loading.promise, failure])
      clearTimeout(loadingTimer)
      if (disposed) throw previewCancelled()

      async function renderPage(options: PreviewRenderOptions) {
        return queue.run(async () => {
          if (disposed || options.signal.aborted) throw previewCancelled()
          const pageTimer = setTimeout(() => fail(new Error("The PDF preview stopped responding. Retry the preview, or download the PDF instead.")), 30_000)
          const page = await withPreviewAbort(Promise.race([document.getPage(options.pageNumber), failure]), options.signal)
            .finally(() => clearTimeout(pageTimer))
          if (disposed || options.signal.aborted) { page.cleanup(); throw previewCancelled() }
          const base = page.getViewport({ scale: 1 })
          const scale = options.zoom && options.zoom !== "fit" ? options.zoom
            : Math.min(options.width / base.width, options.maximumHeight ? options.maximumHeight / base.height : Infinity)
          const viewport = page.getViewport({ scale })
          const bitmap = canvasSize(viewport.width, viewport.height, options.pixelRatio ?? 1, options.maximumPixels)
          const { canvas } = options
          canvas.width = bitmap.width
          canvas.height = bitmap.height
          canvas.style.width = `${viewport.width}px`
          canvas.style.height = `${viewport.height}px`
          const context = canvas.getContext("2d", { alpha: false })
          if (!context) throw new Error("This browser could not draw the PDF preview.")
          let render: RenderTask | undefined
          let timedOut = false
          const cancel = () => render?.cancel()
          options.signal.addEventListener("abort", cancel, { once: true })
          lifetime.signal.addEventListener("abort", cancel, { once: true })
          const timer = setTimeout(() => { timedOut = true; cancel() }, 30_000)
          try {
            render = page.render({ canvas, canvasContext: context, viewport, transform: [bitmap.ratio, 0, 0, bitmap.ratio, 0, 0], background: "white" })
            await Promise.race([render.promise, failure])
            if (disposed || options.signal.aborted) throw previewCancelled()
          } catch (error) {
            if (timedOut) throw new Error("This page took too long to render. Try another page or retry the preview.")
            throw error
          } finally {
            clearTimeout(timer)
            options.signal.removeEventListener("abort", cancel)
            lifetime.signal.removeEventListener("abort", cancel)
            page.cleanup()
          }
        }, options.signal, options.thumbnail ? 1 : 0)
      }
      async function pageText(pageNumber: number): Promise<PageText> {
        if (disposed) throw previewCancelled()
        const page = await Promise.race([document.getPage(pageNumber), failure])
        try {
          // Positions are given as the page is shown (after /Rotate and a mediabox not at 0,0), with y
          // measured up from the bottom, so reading order follows what the reader sees.
          const viewport = page.getViewport({ scale: 1 })
          const { width, height } = viewport
          const content = await Promise.race([page.getTextContent(), failure])
          const items = content.items.flatMap((item) => {
            if (!("str" in item)) return []
            const [a, b, , , x, y] = item.transform
            const [shownX, shownY] = viewport.convertToViewportPoint(x, y) as [number, number]
            // The text matrix scale is the font size, also when the text is rotated.
            return [{ text: item.str, x: shownX, y: height - shownY, width: item.width, fontSize: Math.hypot(a, b), endsLine: item.hasEOL }]
          })
          return { width, height, items }
        } finally {
          page.cleanup()
        }
      }
      async function pageWords(pageNumber: number): Promise<PageWords> {
        if (disposed) throw previewCancelled()
        const page = await Promise.race([document.getPage(pageNumber), failure])
        try {
          const viewport = page.getViewport({ scale: 1 })
          const content = await Promise.race([page.getTextContent(), failure])
          const toShown = (x: number, y: number) => viewport.convertToViewportPoint(x, y) as [number, number]
          // Measuring in the run's font family (sans-serif, serif or monospace, as pdf.js reports it) places
          // words far better than counting characters.
          const measurer = new OffscreenCanvas(1, 1).getContext("2d")
          const runs = content.items.flatMap((item) => "str" in item ? [item] : [])
          const fonts = new Map<PageRun, string>(runs.map((item) => [item, content.styles[item.fontName]?.fontFamily ?? "sans-serif"]))
          const words = pageWordsFromRuns(runs, pageNumber, toShown, (run) => measurer ? (text) => {
            measurer.font = `100px ${fonts.get(run)}`
            return measurer.measureText(text).width
          } : undefined)
          return { width: viewport.width, height: viewport.height, words }
        } finally {
          page.cleanup()
        }
      }
      async function pageSize(pageNumber: number) {
        if (disposed) throw previewCancelled()
        const page = await Promise.race([document.getPage(pageNumber), failure])
        const { width, height } = page.getViewport({ scale: 1 })
        return { width, height }
      }
      return { pageCount: document.numPages, renderPage, pageText, pageWords, pageSize }
    } catch (error) {
      dispose()
      throw error
    }
  })()
  return { ready, dispose }
}
