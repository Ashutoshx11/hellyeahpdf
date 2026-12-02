/** The page's side of the noise reduction worker: one recording at a time, stopped at once on cancel. */

import { CancelledError, SpeechError } from "./transcriber.ts"
import type { DenoiseReply, DenoiseRequest } from "./denoise-protocol.ts"

export class Denoiser {
  private worker: Worker | null = null
  private reject: ((error: Error) => void) | null = null

  /** Cleans 48 kHz samples, each channel on its own. The samples are copied, so the page keeps its original. */
  run(channels: Float32Array[], onProgress: (value: number) => void): Promise<Float32Array[]> {
    this.cancel()
    const worker = this.worker = new Worker(new URL("./denoise.worker.ts", import.meta.url), { type: "module", name: "hellyeah-denoise" })
    return new Promise<Float32Array[]>((resolve, reject) => {
      this.reject = reject
      const finish = () => {
        if (this.worker === worker) {
          this.worker = null
          this.reject = null
        }
        worker.terminate()
      }
      worker.onmessage = (event: MessageEvent<DenoiseReply>) => {
        const reply = event.data
        if (reply.type === "progress") return onProgress(reply.value)
        finish()
        if (reply.type === "done") resolve(reply.wet)
        else reject(new SpeechError(reply.message))
      }
      worker.onerror = (event) => {
        event.preventDefault()
        finish()
        reject(new SpeechError("The browser stopped noise reduction, probably because it ran out of memory. Try a shorter recording."))
      }
      const copies = channels.map((channel) => channel.slice())
      worker.postMessage({ channels: copies } satisfies DenoiseRequest, copies.map((copy) => copy.buffer))
    })
  }

  cancel() {
    const reject = this.reject
    this.worker?.terminate()
    this.worker = null
    this.reject = null
    reject?.(new CancelledError())
  }
}
