/**
 * The image engine's worker: one file per message, so a big batch never holds more than one decoded image.
 * The page terminates it when a batch ends, is cancelled, or the page is left.
 */

import type { OutputFormat } from "../model/formats.ts"
import type { ImageJob } from "../model/jobs.ts"
import { ImageJobError, offscreenSurface, processImage } from "./process.ts"
import type { WorkerReply, WorkerRequest } from "./protocol.ts"

const scope = self as unknown as { onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null; postMessage: (message: WorkerReply) => void }

scope.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const { id, file, job, encodable } = event.data
  const reply = (message: WorkerReply) => scope.postMessage(message)
  try {
    const result = await processImage(file, job as ImageJob, new Set(encodable as OutputFormat[]), offscreenSurface, (stage) => reply({ id, type: "progress", stage }))
    reply({ id, type: "done", result })
  } catch (error) {
    reply({ id, type: "error", message: error instanceof ImageJobError ? error.message : "Something went wrong with this image. Try again, or try another browser." })
  }
}
