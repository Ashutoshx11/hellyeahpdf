/**
 * Decides, on the page, which backend an AI tool will use and therefore which files it needs. Browser APIs are
 * only touched when called.
 */

import { AI_MODELS, AI_TOOLS, runtimeFiles, type AiModel, type AiTool, type Backend, type RemoteFile, type RuntimeFiles } from "../model/ai-models.ts"

/**
 * Lets the browser tests swap in tiny models and force a backend, set with Playwright's addInitScript before
 * the page loads. Normal visits never set it; anyone who does only changes what their own browser downloads.
 */
type TestOverrides = { models?: Partial<Record<AiTool, Partial<AiModel>>>; backend?: Backend }
const overrides = () => (globalThis as { __HELLYEAH_AI_TEST__?: TestOverrides }).__HELLYEAH_AI_TEST__

export type Gpu = { available: boolean; f16: boolean }

let gpu: Promise<Gpu> | null = null

type GpuAdapter = { features: { has: (name: string) => boolean }; info?: { isFallbackAdapter?: boolean } }
type GpuNavigator = { gpu?: { requestAdapter: (options?: { powerPreference?: string }) => Promise<GpuAdapter | null> } }

/** A real GPU through WebGPU. Software fallbacks (SwiftShader) are slower than WebAssembly, so they don't count. */
export function detectGpu(): Promise<Gpu> {
  gpu ??= (async () => {
    const forced = overrides()?.backend
    if (forced) return { available: forced === "webgpu", f16: forced === "webgpu" }
    try {
      const adapter = await (navigator as GpuNavigator).gpu?.requestAdapter({ powerPreference: "high-performance" })
      if (!adapter || adapter.info?.isFallbackAdapter) return { available: false, f16: false }
      return { available: true, f16: adapter.features.has("shader-f16") }
    } catch {
      return { available: false, f16: false }
    }
  })()
  return gpu
}

export type AiPlan = {
  tool: AiTool
  model: AiModel
  /** What the model will most likely run on; the worker falls back to WebAssembly if WebGPU fails. */
  backend: Backend
  runtime: RuntimeFiles
  /** Everything the tool needs on this device: the runtime, then the model. */
  files: RemoteFile[]
}

export function modelFor(tool: AiTool): AiModel {
  return { ...AI_MODELS[tool], ...overrides()?.models?.[tool] }
}

export async function planFor(tool: AiTool): Promise<AiPlan> {
  const model = modelFor(tool)
  const { available, f16 } = await detectGpu()
  // Half-precision weights need shader-f16 on the GPU; without it the CPU build is smaller and as fast.
  const backend: Backend = available && (!model.fp16 || f16) ? "webgpu" : "wasm"
  const runtime = runtimeFiles(backend, location.origin)
  return { tool, model, backend, runtime, files: [runtime.script, runtime.glue, runtime.wasm, model] }
}

/** Every file any AI tool could use with this browser's backends, so older versions can be cleaned out. */
export function knownUrls(): string[] {
  const urls = AI_TOOLS.map((tool) => modelFor(tool).url)
  for (const backend of ["webgpu", "wasm"] as const) {
    const runtime = runtimeFiles(backend, location.origin)
    urls.push(runtime.script.url, runtime.glue.url, runtime.wasm.url)
  }
  return urls
}
