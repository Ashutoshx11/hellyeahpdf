import { DocumentJobError, hasJobIdentity, isPdfJobEvent, sameJob, validatePdfJobRequest, type PdfJobRequest, type PdfJobResult, type PdfProgress } from "../contracts.ts"

function createPdfWorker() {
  if (typeof Worker === "undefined") throw new DocumentJobError("WORKER_UNAVAILABLE", "This browser cannot start a local PDF worker. Try an up-to-date browser.")
  return new Worker(new URL("../../../workers/pdf-transform.worker.ts", import.meta.url), { type: "module", name: "hell-yeah-pdf" })
}

let prefetched = false

/**
 * Loads the worker's code once while the page is idle, then stops that worker, so the first real job doesn't
 * wait for it to download. Jobs still get a fresh worker each; none is left running.
 */
export function prefetchPdfWorker() {
  if (prefetched || typeof window === "undefined" || typeof Worker === "undefined") return
  prefetched = true
  const start = () => {
    let worker: Worker
    try { worker = createPdfWorker() } catch { return }
    const stop = () => { clearTimeout(timer); worker.terminate() }
    const timer = setTimeout(stop, 15_000)
    // An empty message is answered with "invalid-request" once the engine code has loaded and run.
    worker.addEventListener("message", stop, { once: true })
    worker.addEventListener("error", stop, { once: true })
    worker.postMessage(null)
  }
  if (typeof requestIdleCallback === "function") requestIdleCallback(start, { timeout: 3_000 })
  else setTimeout(start, 1_000)
}

// Only tool pages that run PDF jobs import this module, so this warms the worker exactly where it will be used.
prefetchPdfWorker()

type PendingJob = { request: PdfJobRequest; reject: (error: DocumentJobError) => void; cleanup: () => void }

export class PdfWorkerClient {
  private pending: PendingJob | null = null
  private readonly factory: () => Worker
  private readonly timeoutMs: number

  constructor(options: { factory?: () => Worker; timeoutMs?: number } = {}) {
    this.factory = options.factory ?? createPdfWorker
    this.timeoutMs = options.timeoutMs ?? 180_000
  }

  run(value: PdfJobRequest, onProgress: (progress: PdfProgress) => void = () => {}): Promise<PdfJobResult> {
    if (this.pending) return Promise.reject(new DocumentJobError("BUSY", "Finish or cancel the current document job first."))
    let request: PdfJobRequest
    let worker: Worker
    try {
      const validated = validatePdfJobRequest(value)
      request = { ...validated, sources: validated.sources.map(({ id, file }) => ({ id, file })) }
      worker = this.factory()
    } catch (error) {
      return Promise.reject(error instanceof DocumentJobError ? error : new DocumentJobError("WORKER_UNAVAILABLE", "The local PDF worker could not start. Your files are still here; retry or reload this tool."))
    }

    return new Promise((resolve, reject) => {
      const finish = (error?: DocumentJobError, result?: PdfJobResult) => {
        if (this.pending !== pending) return
        this.pending = null
        pending.cleanup()
        if (error) reject(error)
        else resolve(result!)
      }
      const onMessage = (event: MessageEvent<unknown>) => {
        if (this.pending !== pending) return
        const message = event.data
        // Ignore late messages from a different request, even if a worker is replaced.
        if (hasJobIdentity(message) && !sameJob(message, request)) return
        if (!isPdfJobEvent(message)) return finish(new DocumentJobError("WORKER_FAILED", "The local PDF worker returned an unreadable response. Please retry."))
        if (message.kind === "progress") {
          try { onProgress(message) } catch {
            finish(new DocumentJobError("WORKER_FAILED", "The PDF progress display stopped. Your files are unchanged; please retry."))
          }
          return
        }
        if (message.kind === "error") return finish(new DocumentJobError(message.error.code, message.error.message))
        const expectedIds = request.sources.map((source) => source.id)
        const actualIds = message.operation === "pdf.inspect" ? message.inspections.map((item) => item.id)
          : message.operation === "pdf.prepare-filing" ? [...new Set(message.artifacts.flatMap((item) => item.sourceIds))]
            : message.operation === "pdf.read-metadata" ? expectedIds
              : message.artifact.sourceIds
        if (message.operation !== request.operation || expectedIds.length !== actualIds.length || expectedIds.some((id, index) => id !== actualIds[index])) {
          return finish(new DocumentJobError("INVALID_OUTPUT", "The result does not match the selected files. Please retry."))
        }
        finish(undefined, message)
      }
      const onFailure = (event?: Event) => {
        event?.preventDefault()
        finish(new DocumentJobError("WORKER_FAILED", "The local PDF worker stopped. Your files are still selected; try again or use fewer files."))
      }
      const timer = setTimeout(() => finish(new DocumentJobError("TIMEOUT", "This job took too long. Your files are still here; retry or try fewer files.")), this.timeoutMs)
      const pending: PendingJob = {
        request,
        reject,
        cleanup: () => {
          clearTimeout(timer)
          worker.removeEventListener("message", onMessage)
          worker.removeEventListener("error", onFailure)
          worker.removeEventListener("messageerror", onFailure)
          worker.terminate()
        },
      }
      this.pending = pending
      worker.addEventListener("message", onMessage)
      worker.addEventListener("error", onFailure)
      worker.addEventListener("messageerror", onFailure)
      try { worker.postMessage(request) } catch { onFailure() }
    })
  }

  cancel() {
    const pending = this.pending
    if (!pending) return
    this.pending = null
    pending.cleanup()
    pending.reject(new DocumentJobError("CANCELLED", "Cancelled. Your selected files are unchanged."))
  }

  dispose() { this.cancel() }
}
