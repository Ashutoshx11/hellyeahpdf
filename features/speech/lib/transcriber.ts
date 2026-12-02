/**
 * The page's side of the Whisper worker. The worker stays alive between runs so a loaded model is reused;
 * cancelling stops it at once (and the next run loads the model again, from this browser's cache).
 */

import type { TranscribeRequest, TranscribeResult, WhisperEvent, WhisperReply } from "./protocol.ts"
import type { SpeechDevice } from "../model/whisper.ts"

export class CancelledError extends Error {
  constructor() {
    super("Cancelled")
    this.name = "CancelledError"
  }
}

/** A failure worded for people, shown as it is. `device` is set when the graphics card was the problem. */
export class SpeechError extends Error {
  readonly device?: SpeechDevice
  constructor(message: string, device?: SpeechDevice) {
    super(message)
    this.name = "SpeechError"
    this.device = device
  }
}

export class Transcriber {
  private worker: Worker | null = null
  private reject: ((error: Error) => void) | null = null

  run(request: TranscribeRequest, onEvent: (event: WhisperEvent) => void): Promise<TranscribeResult> {
    this.cancel()
    const worker = (this.worker ??= new Worker(new URL("./whisper.worker.ts", import.meta.url), { type: "module", name: "hellyeah-whisper" }))
    return new Promise<TranscribeResult>((resolve, reject) => {
      this.reject = reject
      const settle = () => { this.reject = null }
      worker.onmessage = (event: MessageEvent<WhisperReply>) => {
        const reply = event.data
        if (reply.type === "event") return onEvent(reply.event)
        settle()
        if (reply.type === "done") resolve(reply.result)
        else reject(new SpeechError(reply.message, reply.device))
      }
      worker.onerror = (event) => {
        event.preventDefault()
        settle()
        this.dispose()
        reject(new SpeechError("The browser stopped the speech engine, probably because it ran out of memory. Try a shorter recording, the Tiny model, or close other tabs."))
      }
      worker.postMessage(request, [request.audio.buffer])
    })
  }

  /** Stops the current run now; its promise rejects with CancelledError. */
  cancel() {
    const reject = this.reject
    if (!reject) return
    this.reject = null
    this.dispose()
    reject(new CancelledError())
  }

  /** Stops the worker and frees the model it holds. */
  dispose() {
    this.worker?.terminate()
    this.worker = null
  }
}
