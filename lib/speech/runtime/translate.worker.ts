/**
 * The translation worker: loads an OPUS-MT (Marian) model with transformers.js (ONNX Runtime Web on WebAssembly) and
 * translates caption texts one after another. Only model files are fetched (from Hugging Face, pinned to a commit,
 * then from this browser's cache); the text never leaves this worker. Set up like the Whisper worker
 * (whisper.worker.ts): this site's ONNX Runtime files, kept beside the model for offline use.
 */

import { AutoModelForSeq2SeqLM, AutoTokenizer, env, TranslationPipeline } from "@huggingface/transformers"

import { splitSentences, translationModelFor } from "../model/translation.ts"
import type { TranslateEvent, TranslateReply, TranslateRequest } from "./translate-protocol.ts"

const scope = self as unknown as { onmessage: ((event: MessageEvent<TranslateRequest>) => void) | null; postMessage: (message: TranslateReply) => void; location: Location }
const send = (event: TranslateEvent) => scope.postMessage({ type: "event", event })

env.allowLocalModels = false
env.allowRemoteModels = true
env.useBrowserCache = true

const onnx = env.backends.onnx as { versions?: { web?: string }; wasm?: { wasmPaths?: unknown } }
const ortVersion = onnx.versions?.web
if (onnx.wasm && ortVersion) {
  const base = `${scope.location.origin}/ort/${ortVersion}/ort-wasm-simd-threaded.asyncify`
  onnx.wasm.wasmPaths = { mjs: `${base}.mjs`, wasm: `${base}.wasm` }
}

/** ONNX Runtime's files, saved beside the model so translating works offline (see whisper.worker.ts). */
async function keepRuntime() {
  const paths = onnx.wasm?.wasmPaths as { mjs?: string; wasm?: string } | undefined
  if (typeof caches === "undefined" || !paths) return
  const cache = await caches.open(env.cacheKey).catch(() => null)
  if (!cache) return
  await Promise.all([[paths.wasm, "application/wasm"], [paths.mjs, "text/javascript"]].map(async ([url, type]) => {
    if (!url || (await cache.match(url))) return
    try {
      const response = await fetch(url)
      if (!response.ok) return
      const bytes = await response.arrayBuffer()
      await cache.put(url, new Response(bytes, { headers: { "content-type": type!, "content-length": String(bytes.byteLength) } }))
    } catch {
      // transformers.js fetches it itself and says why if that fails too.
    }
  }))
}

let loaded: { target: string; pipe: TranslationPipeline } | null = null

async function load(target: string) {
  if (loaded?.target === target) return loaded.pipe
  const model = translationModelFor(target)
  if (!model) throw new UserFacingError("There’s no translation model for that language.")
  loaded = null
  const progress_callback = (info: { status: string; file?: string; loaded?: number; total?: number }) => {
    if (!info.file) return
    if (info.status === "progress") send({ type: "download", file: info.file, loaded: info.loaded ?? 0, total: info.total ?? 0 })
    else if (info.status === "done") send({ type: "download", file: info.file, loaded: Number.POSITIVE_INFINITY, total: 0 })
  }
  // Built from its parts, every one pinned (pipeline() looks files up at "main" when given a progress callback).
  const options = { revision: model.revision, progress_callback }
  env.remotePathTemplate = `{model}/resolve/${model.revision}/`
  await keepRuntime()
  const tokenizer = await AutoTokenizer.from_pretrained(model.repo, options)
  const seq2seq = await AutoModelForSeq2SeqLM.from_pretrained(model.repo, { ...options, device: "wasm", dtype: "q8" })
  const pipe = new TranslationPipeline({ task: "translation", model: seq2seq, tokenizer } as ConstructorParameters<typeof TranslationPipeline>[0])
  loaded = { target, pipe }
  return pipe
}

async function translate(request: TranslateRequest): Promise<string[]> {
  send({ type: "stage", stage: "loading" })
  let pipe: TranslationPipeline
  try {
    pipe = await load(request.target)
  } catch (error) {
    if (error instanceof UserFacingError) throw error
    const text = error instanceof Error ? error.message : String(error)
    throw new UserFacingError(/fetch|network|Failed to load|404|403|status/i.test(text) ? "The translation model couldn’t be downloaded. Check your connection and try again." : "The translation model couldn’t be started in this browser. Try reloading the page.")
  }
  send({ type: "stage", stage: "translating" })
  const out: string[] = []
  for (const [index, text] of request.texts.entries()) {
    const sentences = splitSentences(text)
    const pieces: string[] = []
    for (const sentence of sentences) {
      const result = await pipe(sentence, { max_new_tokens: 256 } as Record<string, unknown>) as { translation_text: string }[] | { translation_text: string }
      pieces.push((Array.isArray(result) ? result[0]?.translation_text : result.translation_text)?.trim() ?? "")
    }
    out.push(pieces.filter(Boolean).join(" "))
    send({ type: "progress", done: index + 1, total: request.texts.length })
  }
  return out
}

class UserFacingError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "UserFacingError"
  }
}

scope.onmessage = async (event) => {
  try {
    scope.postMessage({ type: "done", texts: await translate(event.data) })
  } catch (error) {
    if (error instanceof UserFacingError) scope.postMessage({ type: "error", message: error.message })
    else {
      console.error(error)
      scope.postMessage({ type: "error", message: "Something went wrong while translating. Try again." })
    }
  }
}
