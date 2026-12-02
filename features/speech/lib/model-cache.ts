/**
 * Whether a Whisper model is already in this browser. transformers.js keeps each file it downloads in the Cache
 * API under its Hugging Face address, so looking a file up there needs no network.
 */

import { fileUrl, modelFiles, type SpeechDevice, type WhisperModel } from "../model/whisper.ts"

/** The Cache API name transformers.js uses (its `env.cacheKey`). */
const CACHE_NAME = "transformers-cache"

/** "ready" when every file is here; otherwise how many bytes are still to download. */
export type ModelCacheState = { ready: boolean; missingBytes: number }

export async function modelCacheState(model: WhisperModel, device: SpeechDevice): Promise<ModelCacheState> {
  const files = modelFiles(model, device)
  const all = { ready: false, missingBytes: files.reduce((sum, file) => sum + file.bytes, 0) }
  if (typeof caches === "undefined") return all
  try {
    if (!(await caches.has(CACHE_NAME))) return all
    const cache = await caches.open(CACHE_NAME)
    const found = await Promise.all(files.map(async (file) => Boolean(await cache.match(fileUrl(model, file.path)))))
    const missingBytes = files.reduce((sum, file, index) => sum + (found[index] ? 0 : file.bytes), 0)
    return { ready: missingBytes === 0, missingBytes }
  } catch {
    return all
  }
}

/** Removes one model's files (for one device) from this browser. */
export async function removeCachedModel(model: WhisperModel, device: SpeechDevice) {
  if (typeof caches === "undefined") return
  const cache = await caches.open(CACHE_NAME)
  await Promise.all(modelFiles(model, device).filter((file) => file.path.startsWith("onnx/")).map((file) => cache.delete(fileUrl(model, file.path))))
}

let webGpu: Promise<boolean> | null = null

/** Whether WebGPU can give this page a graphics adapter. Asked once. */
export function hasWebGpu(): Promise<boolean> {
  webGpu ??= (async () => {
    try {
      const gpu = (navigator as Navigator & { gpu?: { requestAdapter: () => Promise<unknown> } }).gpu
      return Boolean(gpu && (await gpu.requestAdapter()))
    } catch {
      return false
    }
  })()
  return webGpu
}
