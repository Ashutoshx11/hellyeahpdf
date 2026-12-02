/**
 * Runs one heavy job in a fresh worker and stops the worker when it ends, fails or is cancelled. Used by the
 * passport, collage and tracing tools, which each make one result at a time rather than a batch.
 */

import { CancelledError } from "./engine.ts"

export type TaskReply<Result> =
  | { type: "progress"; value: number; label?: string }
  | { type: "done"; result: Result }
  | { type: "error"; message: string }

export type Progress = (value: number, label?: string) => void

export class OneShotWorker<Request, Result> {
  private readonly create: () => Worker
  private worker: Worker | null = null
  private reject: ((error: Error) => void) | null = null

  /** `create` must call `new Worker(new URL("./x.worker.ts", import.meta.url))` itself so the bundler finds it. */
  constructor(create: () => Worker) {
    this.create = create
  }

  run(request: Request, onProgress: Progress = () => {}, transfer: Transferable[] = []): Promise<Result> {
    this.cancel()
    const worker = this.worker = this.create()
    return new Promise<Result>((resolve, reject) => {
      this.reject = reject
      const finish = () => {
        if (this.worker === worker) {
          this.worker = null
          this.reject = null
        }
        worker.terminate()
      }
      worker.onmessage = (event: MessageEvent<TaskReply<Result>>) => {
        const reply = event.data
        if (reply.type === "progress") return onProgress(reply.value, reply.label)
        finish()
        if (reply.type === "done") resolve(reply.result)
        else reject(new UserFacingError(reply.message))
      }
      worker.onerror = (event) => {
        event.preventDefault()
        finish()
        reject(new UserFacingError("The browser stopped this job, probably because it ran out of memory. Try a smaller image or close other tabs."))
      }
      worker.postMessage(request, transfer)
    })
  }

  /** Stops the job now; its promise rejects with CancelledError. */
  cancel() {
    const reject = this.reject
    this.worker?.terminate()
    this.worker = null
    this.reject = null
    reject?.(new CancelledError())
  }
}

/** Wires a worker's message handler to a job function, replying with progress, the result or a message. */
export function serveOneShot<Request, Result>(handle: (request: Request, progress: Progress) => Promise<{ result: Result; transfer?: Transferable[] }>, fallbackMessage: string) {
  const scope = self as unknown as { onmessage: ((event: MessageEvent<Request>) => void) | null; postMessage: (message: TaskReply<Result>, transfer?: Transferable[]) => void }
  scope.onmessage = async (event) => {
    try {
      const { result, transfer } = await handle(event.data, (value, label) => scope.postMessage({ type: "progress", value, label }))
      scope.postMessage({ type: "done", result }, transfer ?? [])
    } catch (error) {
      scope.postMessage({ type: "error", message: isUserFacing(error) ? error.message : fallbackMessage })
    }
  }
}

/** Errors whose message is written for people: ours, and the image engine's per-file errors. */
const isUserFacing = (error: unknown): error is Error => error instanceof Error && (error.name === "UserFacingError" || error.name === "ImageJobError")

/** A failure worded for the person using the tool, shown as it is. */
export class UserFacingError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "UserFacingError"
  }
}
