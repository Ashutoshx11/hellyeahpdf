/**
 * The page's side of the media engine. Jobs run one at a time in a worker named "hellyeah-media".
 * `dispose()` terminates the worker, which cancels the job in progress and frees everything it held (decoders,
 * encoders, the ffmpeg heap); the next `run` starts a fresh worker.
 *
 *   const engine = new MediaEngine()
 *   const { probe } = await engine.run(file, { kind: "probe" })
 *   const { blob, path } = await engine.run(file, { kind: "transcode", container: "mp4", video: { codec: "avc", quality: 0.7 }, audio: { codec: "aac", copy: true } }, { onProgress })
 *   engine.dispose()
 */

import { MediaCancelledError, MediaJobError, MediaReadError } from "./model/errors.ts"
import type { MediaJob, MediaProgress, MediaResult } from "./model/types.ts"
import type { MediaReply, MediaRequest } from "./protocol.ts"

export type RunOptions = {
  onProgress?: (progress: MediaProgress) => void
  /** Aborting disposes the engine, like `dispose()`. */
  signal?: AbortSignal
  /**
   * Buffers handed to the worker instead of copied, such as an encode-audio job's PCM channels. They're unusable
   * on the page afterwards; for long audio this saves a second copy of everything.
   */
  transfer?: Transferable[]
}

type ResultOf<K extends MediaJob["kind"]> = Extract<MediaResult, { kind: K }>

type Pending = { id: string; resolve: (result: MediaResult) => void; reject: (error: Error) => void; onProgress?: (progress: MediaProgress) => void }

export class MediaEngine {
  private worker: Worker | null = null
  private pending: Pending | null = null

  /** Runs one job. `file` is null only for encode-audio and audiogram, which take PCM instead. */
  run<J extends MediaJob>(file: (Blob & { name?: string }) | null, job: J, { onProgress, signal, transfer = [] }: RunOptions = {}): Promise<ResultOf<J["kind"]>> {
    if (this.pending) return Promise.reject(new Error("The media engine is busy."))
    if (signal?.aborted) return Promise.reject(new MediaCancelledError())
    const worker = (this.worker ??= this.start())
    const promise = new Promise<MediaResult>((resolve, reject) => {
      const id = crypto.randomUUID()
      this.pending = { id, resolve, reject, onProgress }
      worker.postMessage({ id, file, job } satisfies MediaRequest, transfer)
    })
    if (signal) {
      const abort = () => this.dispose()
      signal.addEventListener("abort", abort, { once: true })
      void promise.finally(() => signal.removeEventListener("abort", abort)).catch(() => undefined)
    }
    return promise as Promise<ResultOf<J["kind"]>>
  }

  private start() {
    const worker = new Worker(new URL("./media.worker.ts", import.meta.url), { type: "module", name: "hellyeah-media" })
    worker.onmessage = (event: MessageEvent<MediaReply>) => {
      const pending = this.pending
      const reply = event.data
      if (!pending || reply.id !== pending.id) return
      if (reply.type === "progress") return pending.onProgress?.({ value: reply.value, stage: reply.stage })
      this.pending = null
      if (reply.type === "done") pending.resolve(reply.result)
      else pending.reject(reply.read ? new MediaReadError(reply.message) : new MediaJobError(reply.message))
    }
    worker.onerror = (event) => {
      event.preventDefault()
      const pending = this.pending
      this.stop()
      pending?.reject(new MediaJobError("The browser stopped this job, probably because it ran out of memory. Try a shorter or smaller video, or close other tabs."))
    }
    return worker
  }

  private stop() {
    this.worker?.terminate()
    this.worker = null
    this.pending = null
  }

  /** Whether a job is running. */
  get busy() {
    return Boolean(this.pending)
  }

  /** Stops everything now and frees the worker. A job in progress rejects with MediaCancelledError. */
  dispose() {
    const pending = this.pending
    this.stop()
    pending?.reject(new MediaCancelledError())
  }
}
