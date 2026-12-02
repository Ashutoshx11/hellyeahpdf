/** The page's side of the export worker. Aborting the signal terminates the worker, which cancels and frees everything. */

import type { VideoProject } from "../model/document.ts"
import type { ExportSettings } from "../model/export.ts"
import type { ExportReply, ExportRequest } from "../worker/protocol.ts"

export type ExportResult = Extract<ExportReply, { type: "done" }>

export class ExportCancelled extends Error {
  constructor() {
    super("Export cancelled.")
    this.name = "ExportCancelled"
  }
}

export function runExport(project: VideoProject, media: Record<string, Blob>, settings: ExportSettings, onProgress: (value: number) => void, signal: AbortSignal): Promise<ExportResult> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new ExportCancelled())
    const worker = new Worker(new URL("../worker/export.worker.ts", import.meta.url), { type: "module", name: "hellyeah-video-export" })
    const finish = () => {
      signal.removeEventListener("abort", abort)
      worker.terminate()
    }
    const abort = () => {
      finish()
      reject(new ExportCancelled())
    }
    signal.addEventListener("abort", abort, { once: true })
    worker.onmessage = (event: MessageEvent<ExportReply>) => {
      const reply = event.data
      if (reply.type === "progress") return onProgress(reply.value)
      finish()
      if (reply.type === "done") resolve(reply)
      else reject(new Error(reply.message))
    }
    worker.onerror = (event) => {
      event.preventDefault()
      finish()
      reject(new Error("The browser stopped the export, probably because it ran out of memory. Try half size, or close other tabs."))
    }
    worker.postMessage({ project, media, settings } satisfies ExportRequest)
  })
}
