/**
 * The AI tools' worker. It loads onnxruntime-web from the bytes the page hands it (read from Cache Storage, so
 * it works offline), creates one session for the tool's model, then runs images one at a time. The page
 * terminates it to cancel and when it's left, which frees the session, the GPU device and every buffer.
 */

import type * as Ort from "onnxruntime-web"

import type { AiJob } from "../model/ai-jobs.ts"
import type { Backend } from "../model/ai-models.ts"
import type { AiReply, AiRequest } from "./ai-protocol.ts"
import { processAi, type Runtime } from "./ai-process.ts"
import { ImageJobError } from "./process.ts"

const scope = self as unknown as { onmessage: ((event: MessageEvent<AiRequest>) => void) | null; postMessage: (message: AiReply) => void }
const reply = (message: AiReply) => scope.postMessage(message)

let runtime: Runtime | null = null

async function load({ model, runtime: files, backend }: Extract<AiRequest, { type: "load" }>): Promise<Backend> {
  const script = URL.createObjectURL(new Blob([files.script], { type: "text/javascript" }))
  const glue = URL.createObjectURL(new Blob([files.glue], { type: "text/javascript" }))
  try {
    const ort = (await import(/* webpackIgnore: true */ script)) as typeof Ort
    // One thread: these pages aren't cross-origin isolated, so WebAssembly threads aren't available.
    ort.env.wasm.numThreads = 1
    ort.env.wasm.proxy = false
    ort.env.wasm.wasmPaths = { mjs: glue }
    ort.env.wasm.wasmBinary = files.wasm
    ort.env.logLevel = "error"
    const bytes = new Uint8Array(model)
    if (backend === "webgpu") {
      try {
        const session = await ort.InferenceSession.create(bytes, { executionProviders: ["webgpu"], graphOptimizationLevel: "all" })
        runtime = { ort, session, backend: "webgpu" }
        return "webgpu"
      } catch (error) {
        // A GPU that turns out unusable (lost device, missing feature): the same build runs on the CPU.
        console.warn("WebGPU session failed; using WebAssembly", error)
      }
    }
    const session = await ort.InferenceSession.create(bytes, { executionProviders: ["wasm"], graphOptimizationLevel: "all" })
    runtime = { ort, session, backend: "wasm" }
    return "wasm"
  } finally {
    URL.revokeObjectURL(script)
    URL.revokeObjectURL(glue)
  }
}

scope.onmessage = async (event: MessageEvent<AiRequest>) => {
  const message = event.data
  if (message.type === "load") {
    try {
      reply({ type: "loaded", backend: await load(message) })
    } catch (error) {
      console.error(error)
      reply({ type: "load-error", message: "The model couldn’t be started in this browser. It may be out of memory; close other tabs and try again." })
    }
    return
  }
  const { id, file, job } = message
  if (!runtime) return reply({ id, type: "error", message: "The model isn’t loaded." })
  try {
    const result = await processAi(file, job as AiJob, runtime, (value) => reply({ id, type: "progress", value }))
    reply({ id, type: "done", result })
  } catch (error) {
    if (!(error instanceof ImageJobError)) console.error(error)
    reply({ id, type: "error", message: error instanceof ImageJobError ? error.message : "Something went wrong with this image. It may be too large for this device’s memory; try a smaller one." })
  }
}
