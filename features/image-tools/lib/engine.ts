/**
 * The page's side of the image engine. Jobs run one at a time in a worker on an OffscreenCanvas; browsers
 * without one run them on the page instead. Nothing here touches browser APIs until it's called.
 */

import { MIME, OUTPUT_FORMATS, sniffFormat, type OutputFormat } from "../model/formats.ts"
import type { ImageJob, JobResult, Stage } from "../model/jobs.ts"
import { pageSurface, processImage } from "./process.ts"
import type { WorkerReply, WorkerRequest } from "./protocol.ts"

export class CancelledError extends Error {
  constructor() {
    super("Cancelled")
    this.name = "CancelledError"
  }
}

/** OffscreenCanvas with a 2D context and convertToBlob, in a worker. */
export function canUseWorker() {
  return typeof Worker !== "undefined" && typeof OffscreenCanvas !== "undefined" && typeof OffscreenCanvas.prototype.convertToBlob === "function"
}

let encoders: Promise<Set<OutputFormat>> | null = null

/**
 * Which formats this browser can really save. JPEG and PNG always; WebP and AVIF only when the encoder hands
 * back that format (browsers without one quietly return PNG).
 */
export function detectEncoders(): Promise<Set<OutputFormat>> {
  encoders ??= (async () => {
    const found = new Set<OutputFormat>(["jpeg", "png"])
    for (const format of OUTPUT_FORMATS.filter((item) => item === "webp" || item === "avif")) {
      try {
        let blob: Blob | null
        if (canUseWorker()) {
          const canvas = new OffscreenCanvas(2, 2)
          canvas.getContext("2d")?.fillRect(0, 0, 1, 1)
          blob = await canvas.convertToBlob({ type: MIME[format], quality: 0.8 })
        } else {
          const canvas = Object.assign(document.createElement("canvas"), { width: 2, height: 2 })
          canvas.getContext("2d")?.fillRect(0, 0, 1, 1)
          blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, MIME[format], 0.8))
        }
        if (blob && blob.type === MIME[format] && sniffFormat(new Uint8Array(await blob.slice(0, 64).arrayBuffer())) === format) found.add(format)
      } catch { /* not supported */ }
    }
    return found
  })()
  return encoders
}

type Pending = { id: string; resolve: (result: JobResult) => void; reject: (error: Error) => void; onStage: (stage: Stage) => void }

/**
 * Runs image jobs one after another. `dispose` stops the worker at once (cancelling the job in progress), and
 * the next `run` starts a fresh one.
 */
export class ImageEngine {
  private worker: Worker | null = null
  private pending: Pending | null = null
  private disposed = false

  async run(file: Blob, job: ImageJob, onStage: (stage: Stage) => void = () => {}): Promise<JobResult> {
    if (this.pending) throw new Error("The image engine is busy.")
    this.disposed = false
    const encodable = [...await detectEncoders()]
    if (this.disposed) throw new CancelledError()
    if (!canUseWorker()) {
      // On the page there's no stopping a job halfway; a cancelled one finishes and its result is dropped.
      const result = await processImage(file, job, new Set(encodable), pageSurface, onStage)
      if (this.disposed) throw new CancelledError()
      return result
    }
    const worker = this.worker ??= this.start()
    return new Promise<JobResult>((resolve, reject) => {
      const id = crypto.randomUUID()
      this.pending = { id, resolve, reject, onStage }
      worker.postMessage({ id, file, job, encodable } satisfies WorkerRequest)
    })
  }

  private start() {
    const worker = new Worker(new URL("./image.worker.ts", import.meta.url), { type: "module", name: "hellyeah-image" })
    worker.onmessage = (event: MessageEvent<WorkerReply>) => {
      const pending = this.pending
      const reply = event.data
      if (!pending || reply.id !== pending.id) return
      if (reply.type === "progress") return pending.onStage(reply.stage)
      this.pending = null
      if (reply.type === "done") pending.resolve(reply.result)
      else pending.reject(new Error(reply.message))
    }
    worker.onerror = (event) => {
      event.preventDefault()
      const pending = this.pending
      this.stopWorker()
      pending?.reject(new Error("The image engine stopped unexpectedly, probably out of memory. Try fewer or smaller images."))
    }
    return worker
  }

  private stopWorker() {
    this.worker?.terminate()
    this.worker = null
    this.pending = null
  }

  /** Stops everything now. A job in progress rejects with CancelledError. */
  dispose() {
    this.disposed = true
    const pending = this.pending
    this.stopWorker()
    pending?.reject(new CancelledError())
  }
}
