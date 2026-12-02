/**
 * The on-device models behind the AI image tools, each pinned to one exact file (a Hugging Face commit and
 * its SHA-256), and the onnxruntime-web builds that run them. Plain data, shared by the page, the worker and
 * the Node tests. Why these models: ../MODELS.md.
 */

export type AiTool = "remove-background" | "upscale" | "inpaint"

export const AI_TOOLS: AiTool[] = ["remove-background", "upscale", "inpaint"]

/** A file fetched once and kept in this browser's Cache Storage. */
export type RemoteFile = { url: string; bytes: number; sha256?: string }

export type AiModel = RemoteFile & {
  name: string
  license: string
  /** The model's own page. */
  source: string
  /** Half-precision weights: WebGPU runs them only when the GPU supports shader-f16. */
  fp16: boolean
}

const HF = "https://huggingface.co"

export const AI_MODELS: Record<AiTool, AiModel> = {
  "remove-background": {
    name: "ISNet general use",
    license: "Apache-2.0",
    source: `${HF}/imgly/isnet-general-onnx`,
    url: `${HF}/imgly/isnet-general-onnx/resolve/440dea96dd4a3b06bbbf5abec3e26569dd7ec49f/onnx/model_fp16.onnx`,
    bytes: 88_152_708,
    sha256: "2eb4b5dda7ec41c617e59706e5aafa1f978c9a5f983d2518d9f0ae4d6eb04f20",
    fp16: true,
  },
  upscale: {
    name: "Real-ESRGAN general x4v3",
    license: "BSD-3-Clause",
    source: `${HF}/vlad-grig/realesr-general-x4v3-onnx`,
    url: `${HF}/vlad-grig/realesr-general-x4v3-onnx/resolve/0e95d93e454cf6b5de9bdf5a1c9e7ec340d38231/onnx/model.onnx`,
    bytes: 4_866_420,
    sha256: "7b10e80021ec3e0ff35017ae5022791879d93a799b2e201e1010a37510202266",
    fp16: false,
  },
  inpaint: {
    name: "MI-GAN",
    license: "MIT",
    source: `${HF}/andraniksargsyan/migan`,
    url: `${HF}/andraniksargsyan/migan/resolve/406830d0fa60666da0071c342ad2fbc8f30c5c64/migan_pipeline_v2.onnx`,
    bytes: 28_079_181,
    sha256: "6f1f3530a1a2324b19752018ce756088b07973cda8d7d890034ace5c8a48c40b",
    fp16: false,
  },
}

/** Must match the installed onnxruntime-web; the runtime files live under /onnxruntime/<version>/. */
export const ORT_VERSION = "1.31.1"

export type Backend = "webgpu" | "wasm"

export const BACKEND_LABEL: Record<Backend, string> = { webgpu: "WebGPU", wasm: "WebAssembly (CPU)" }

/**
 * The two onnxruntime-web builds. A browser downloads only one: the WebGPU build (which also runs on the CPU)
 * when it has a usable GPU, otherwise the smaller CPU-only build. Sizes are checked against node_modules by
 * tests/features/image-tools/ai-models.test.ts.
 */
export const RUNTIME_FILES: Record<Backend, { script: [string, number]; glue: [string, number]; wasm: [string, number] }> = {
  webgpu: { script: ["ort.webgpu.min.mjs", 70_742], glue: ["ort-wasm-simd-threaded.asyncify.mjs", 53_457], wasm: ["ort-wasm-simd-threaded.asyncify.wasm", 28_747_738] },
  wasm: { script: ["ort.wasm.min.mjs", 53_725], glue: ["ort-wasm-simd-threaded.mjs", 24_738], wasm: ["ort-wasm-simd-threaded.wasm", 14_848_852] },
}

export type RuntimeFiles = { script: RemoteFile; glue: RemoteFile; wasm: RemoteFile }

/** The runtime's files as absolute URLs on this site (`origin` is location.origin). */
export function runtimeFiles(backend: Backend, origin: string): RuntimeFiles {
  const file = ([name, bytes]: [string, number]): RemoteFile => ({ url: `${origin}/onnxruntime/${ORT_VERSION}/${name}`, bytes })
  const files = RUNTIME_FILES[backend]
  return { script: file(files.script), glue: file(files.glue), wasm: file(files.wasm) }
}

/** "88 MB", for the download prompt. */
export function megabytes(bytes: number) {
  const value = bytes / 1_000_000
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} MB`
}
