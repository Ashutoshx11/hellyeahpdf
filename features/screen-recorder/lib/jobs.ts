/** The page's side of the worker: one job per worker, cancelled (and freed) by aborting the signal. */

import type { Exported, ExportSettings, Peaks, Prepared, WorkerReply, WorkerRequest } from "../worker/protocol.ts"
import type { FoundClick } from "../model/click-finder.ts"
import type { ActivitySample } from "../model/suggest.ts"
import type { ScreenProject } from "../model/project.ts"

export class JobCancelled extends Error {
  constructor() {
    super("Cancelled.")
    this.name = "JobCancelled"
  }
}

type Options = { onProgress?: (value: number) => void; signal?: AbortSignal }

function run<T>(request: WorkerRequest, done: (reply: WorkerReply) => T | undefined, { onProgress, signal }: Options = {}): Promise<T> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new JobCancelled())
    const worker = new Worker(new URL("../worker/screen.worker.ts", import.meta.url), { type: "module", name: `hellyeah-screen-${request.kind}` })
    const finish = () => {
      signal?.removeEventListener("abort", abort)
      worker.terminate()
    }
    const abort = () => {
      finish()
      reject(new JobCancelled())
    }
    signal?.addEventListener("abort", abort, { once: true })
    worker.onmessage = (event: MessageEvent<WorkerReply>) => {
      const reply = event.data
      if (reply.type === "progress") return onProgress?.(reply.value)
      finish()
      if (reply.type === "error") return reject(new Error(reply.message))
      const value = done(reply)
      if (value === undefined) reject(new Error("The worker answered something unexpected."))
      else resolve(value)
    }
    worker.onerror = (event) => {
      event.preventDefault()
      finish()
      reject(new Error("The browser stopped the job, probably because it ran out of memory. Try a smaller size, or close other tabs."))
    }
    worker.postMessage(request)
  })
}

export const prepareMedia = (blob: Blob, remux: boolean, options?: Options) => run<Prepared>({ kind: "prepare", blob, remux }, (reply) => (reply.type === "prepared" ? reply.result : undefined), options)
export const readPeaks = (blob: Blob, options?: Options) => run<Peaks>({ kind: "peaks", blob, perSecond: 100 }, (reply) => (reply.type === "peaks" ? reply.result : undefined), options)
export const readActivity = (blob: Blob, start: number, end: number, options?: Options) => run<ActivitySample[]>({ kind: "activity", blob, start, end }, (reply) => (reply.type === "activity" ? reply.result : undefined), options)
export const readClicks = (blob: Blob, start: number, end: number, options?: Options) => run<FoundClick[]>({ kind: "clicks", blob, start, end }, (reply) => (reply.type === "clicks" ? reply.result : undefined), options)
export const exportProject = (project: ScreenProject, media: Record<string, Blob>, settings: ExportSettings, options?: Options) =>
  run<Exported>({ kind: "export", project, media, settings }, (reply) => (reply.type === "exported" ? reply.result : undefined), options)
