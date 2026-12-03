/** Whether a translation model is already in this browser (transformers.js's Cache API store, as for Whisper). */

import { translationBytes, translationFileUrl, type TranslationModel } from "../model/translation.ts"
import type { ModelCacheState } from "./model-cache.ts"

const CACHE_NAME = "transformers-cache"

export async function translationCacheState(model: TranslationModel): Promise<ModelCacheState> {
  const all = { ready: false, missingBytes: translationBytes(model) }
  if (typeof caches === "undefined") return all
  try {
    if (!(await caches.has(CACHE_NAME))) return all
    const cache = await caches.open(CACHE_NAME)
    const found = await Promise.all(model.files.map(async (file) => Boolean(await cache.match(translationFileUrl(model, file.path)))))
    const missingBytes = model.files.reduce((sum, file, index) => sum + (found[index] ? 0 : file.bytes), 0)
    return { ready: missingBytes === 0, missingBytes }
  } catch {
    return all
  }
}
