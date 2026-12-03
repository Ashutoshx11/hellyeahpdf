/**
 * The Whisper worker: loads a model with transformers.js (ONNX Runtime Web on WebGPU or WebAssembly) and
 * transcribes 16 kHz audio in 30-second windows. Only model files are fetched (from Hugging Face, then from
 * this browser's cache); the audio never leaves this worker. The page stops the worker to cancel.
 */

import {
  AutomaticSpeechRecognitionPipeline, AutoProcessor, AutoTokenizer, env, Tensor, WhisperForConditionalGeneration, WhisperTextStreamer,
} from "@huggingface/transformers"

import { CHUNK_SECONDS, getWhisperModel, STRIDE_SECONDS, WHISPER_MODELS, windowCount, type SpeechDevice, type WhisperModelId } from "../model/whisper.ts"
import { WHISPER_RATE } from "../model/audio.ts"
import type { TranscribeRequest, TranscribeResult, WhisperEvent, WhisperReply } from "./protocol.ts"

const scope = self as unknown as { onmessage: ((event: MessageEvent<TranscribeRequest>) => void) | null; postMessage: (message: WhisperReply) => void; location: Location; navigator: Navigator & { gpu?: unknown } }
const send = (event: WhisperEvent) => scope.postMessage({ type: "event", event })

// Models only from the Hugging Face hub, never "local" paths on this site; files are kept in the Cache API.
env.allowLocalModels = false
env.allowRemoteModels = true
env.useBrowserCache = true

// ONNX Runtime's WebAssembly is served by this site (scripts/sync-ort-assets.mjs), not a CDN. Safari before 26
// without WebGPU needs the build without asyncify, as transformers.js itself would pick.
const onnx = env.backends.onnx as { versions?: { web?: string }; wasm?: { wasmPaths?: unknown; numThreads?: number } }
const ortVersion = onnx.versions?.web
if (onnx.wasm && ortVersion) {
  const agent = scope.navigator.userAgent
  const safari = /Safari\//.test(agent) && !/Chrome|Chromium|Edg|Android/.test(agent)
  const oldSafari = safari && Number(agent.match(/Version\/(\d+)/)?.[1] ?? 99) < 26
  const build = oldSafari && !scope.navigator.gpu ? "ort-wasm-simd-threaded" : "ort-wasm-simd-threaded.asyncify"
  const base = `${scope.location.origin}/ort/${ortVersion}/${build}`
  onnx.wasm.wasmPaths = { mjs: `${base}.mjs`, wasm: `${base}.wasm` }
}

let loaded: { key: string; pipe: AutomaticSpeechRecognitionPipeline } | null = null

/**
 * ONNX Runtime isn't in the offline precache, so it is kept beside the model in transformers.js's cache, where
 * transformers.js looks first. Saved from memory: transformers.js saves a clone of the download while it is still
 * streaming, which can fail ("Cache.put() encountered a network error") and leave nothing to run on offline.
 */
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

async function load(id: WhisperModelId, device: SpeechDevice) {
  const key = `${id}:${device}`
  if (loaded?.key === key) return loaded.pipe
  const model = getWhisperModel(id)
  loaded = null
  const progress_callback = (info: { status: string; file?: string; loaded?: number; total?: number }) => {
    if (!info.file) return
    if (info.status === "progress") send({ type: "download", file: info.file, loaded: info.loaded ?? 0, total: info.total ?? 0 })
    else if (info.status === "done") send({ type: "download", file: info.file, loaded: Number.POSITIVE_INFINITY, total: 0 })
  }
  // Built from its parts rather than with pipeline(): given a progress callback, pipeline() (transformers.js
  // 4.3) looks files up at the "main" revision, ignoring the pinned one. Every part here gets the pin.
  const options = { revision: model.revision, progress_callback }
  // AutoTokenizer first checks that tokenizer_config.json exists with no options, so at "main", which isn't in
  // the cache: offline that check fails even with every file downloaded. Pinning the URL template pins it too.
  env.remotePathTemplate = `{model}/resolve/${model.revision}/`
  // One after another: in parallel, files they share (the configs) would be fetched twice the first time.
  await keepRuntime()
  const processor = await AutoProcessor.from_pretrained(model.repo, options)
  const tokenizer = await AutoTokenizer.from_pretrained(model.repo, options)
  const whisper = await WhisperForConditionalGeneration.from_pretrained(model.repo, { ...options, device, dtype: model.weights[device].dtype })
  const pipe = new AutomaticSpeechRecognitionPipeline({ task: "automatic-speech-recognition", model: whisper, tokenizer, processor } as ConstructorParameters<typeof AutomaticSpeechRecognitionPipeline>[0])
  loaded = { key, pipe }
  return pipe
}

type GenerationConfig = { decoder_start_token_id: number; lang_to_id?: Record<string, number> }

/** Whisper's own language guess: the most likely language token after <|startoftranscript|> for the first 30 s. */
async function detectLanguage(pipe: AutomaticSpeechRecognitionPipeline, audio: Float32Array): Promise<string> {
  const config = (pipe.model as unknown as { generation_config: GenerationConfig }).generation_config
  const languages = Object.entries(config.lang_to_id ?? {})
  if (!languages.length) return "en"
  const sample = audio.subarray(0, WHISPER_RATE * CHUNK_SECONDS)
  const { input_features } = await (pipe.processor as unknown as (audio: Float32Array) => Promise<{ input_features: Tensor }>)(sample)
  const start = new Tensor("int64", BigInt64Array.from([BigInt(config.decoder_start_token_id)]), [1, 1])
  const output = await (pipe.model as unknown as (inputs: Record<string, Tensor>) => Promise<{ logits: Tensor }>)({ input_features, decoder_input_ids: start })
  const logits = output.logits.data as Float32Array
  const vocabulary = output.logits.dims.at(-1)!
  const last = logits.length - vocabulary
  let best = languages[0]
  for (const entry of languages) if (logits[last + entry[1]] > logits[last + best[1]]) best = entry
  return best[0].replace(/^<\|/, "").replace(/\|>$/, "")
}

async function transcribe(request: TranscribeRequest): Promise<TranscribeResult> {
  if (!WHISPER_MODELS.some((model) => model.id === request.model)) throw new UserFacingError("Unknown model.")
  send({ type: "stage", stage: "loading" })
  let pipe: AutomaticSpeechRecognitionPipeline
  try {
    pipe = await load(request.model, request.device)
  } catch (error) {
    throw new UserFacingError(loadFailure(error, request.device), request.device)
  }

  let language = request.language
  const detected = language === "auto"
  if (detected) {
    send({ type: "stage", stage: "detecting" })
    language = await detectLanguage(pipe, request.audio)
    send({ type: "language", code: language })
  }

  send({ type: "stage", stage: "transcribing" })
  const total = windowCount(request.audio.length, WHISPER_RATE)
  let done = 0
  let heard = ""
  const streamer = new WhisperTextStreamer(pipe.tokenizer as ConstructorParameters<typeof WhisperTextStreamer>[0], {
    skip_prompt: true,
    callback_function: (text: string) => { heard += text },
    on_finalize: () => {
      done += 1
      send({ type: "window", done: Math.min(done, total), total, text: heard.trim() })
      heard = ""
    },
  })
  const output = await pipe(request.audio, {
    language,
    task: request.task,
    return_timestamps: true,
    chunk_length_s: CHUNK_SECONDS,
    stride_length_s: STRIDE_SECONDS,
    streamer,
  } as Record<string, unknown>) as { chunks?: TranscribeResult["chunks"]; text: string }
  const chunks = output.chunks ?? (output.text.trim() ? [{ text: output.text, timestamp: [0, null] as [number, null] }] : [])
  return { chunks, language, detected, device: request.device }
}

function loadFailure(error: unknown, device: SpeechDevice) {
  const text = error instanceof Error ? error.message : String(error)
  if (/fetch|network|Failed to load|404|403|status/i.test(text)) return "The speech model couldn’t be downloaded. Check your connection and try again."
  if (device === "webgpu") return "The graphics card couldn’t run the speech model. Switch “Run on” to Processor and try again."
  return "The speech model couldn’t be started in this browser. Try reloading the page."
}

class UserFacingError extends Error {
  readonly device?: SpeechDevice
  constructor(message: string, device?: SpeechDevice) {
    super(message)
    this.name = "UserFacingError"
    this.device = device
  }
}

scope.onmessage = async (event) => {
  try {
    scope.postMessage({ type: "done", result: await transcribe(event.data) })
  } catch (error) {
    if (error instanceof UserFacingError) scope.postMessage({ type: "error", message: error.message, device: error.device })
    else {
      console.error(error)
      scope.postMessage({ type: "error", message: "Something went wrong while transcribing. Try again, or try the other model." })
    }
  }
}
