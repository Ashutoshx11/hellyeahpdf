/**
 * The noise reduction worker: RNNoise (BSD-3-Clause, built to WebAssembly by @shiguredo/rnnoise-wasm, Apache-2.0)
 * over 48 kHz mono audio, 10 ms at a time. The WebAssembly is part of this site's code; nothing is fetched.
 */

import { Rnnoise } from "@shiguredo/rnnoise-wasm"

import { processInFrames } from "../model/audio.ts"
import { RNNOISE_DELAY, type DenoiseReply, type DenoiseRequest } from "./denoise-protocol.ts"

const scope = self as unknown as { onmessage: ((event: MessageEvent<DenoiseRequest>) => void) | null; postMessage: (message: DenoiseReply, transfer?: Transferable[]) => void }

scope.onmessage = async (event) => {
  try {
    const rnnoise = await Rnnoise.load()
    const state = rnnoise.createDenoiseState()
    try {
      const wet = processInFrames(event.data.samples, rnnoise.frameSize, RNNOISE_DELAY, (frame) => { state.processFrame(frame) }, (done) => scope.postMessage({ type: "progress", value: done }))
      scope.postMessage({ type: "done", wet }, [wet.buffer])
    } finally {
      state.destroy()
    }
  } catch (error) {
    console.error(error)
    scope.postMessage({ type: "error", message: "Noise reduction couldn’t run in this browser. Try reloading the page." })
  }
}
