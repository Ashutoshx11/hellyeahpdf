/**
 * The page's side of the translation worker. The worker stays alive between runs so a loaded model is reused;
 * cancelling stops it at once.
 */

import { CancelledError, SpeechError } from "./transcriber.ts"
import type { TranslateEvent, TranslateReply, TranslateRequest } from "./translate-protocol.ts"

export class Translator {
  private worker: Worker | null = null
  private reject: ((error: Error) => void) | null = null

  run(request: TranslateRequest, onEvent: (event: TranslateEvent) => void): Promise<string[]> {
    this.cancel()
    const worker = (this.worker ??= new Worker(new URL("./translate.worker.ts", import.meta.url), { type: "module", name: "hellyeah-translate" }))
    return new Promise<string[]>((resolve, reject) => {
      this.reject = reject
      worker.onmessage = (event: MessageEvent<TranslateReply>) => {
        const reply = event.data
        if (reply.type === "event") return onEvent(reply.event)
        this.reject = null
        if (reply.type === "done") resolve(reply.texts)
        else reject(new SpeechError(reply.message))
      }
      worker.onerror = (event) => {
        event.preventDefault()
        this.reject = null
        this.dispose()
        reject(new SpeechError("The browser stopped the translation engine, probably because it ran out of memory. Close other tabs and try again."))
      }
      worker.postMessage(request)
    })
  }

  cancel() {
    const reject = this.reject
    if (!reject) return
    this.reject = null
    this.dispose()
    reject(new CancelledError())
  }

  dispose() {
    this.worker?.terminate()
    this.worker = null
  }
}
