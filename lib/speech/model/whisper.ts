/**
 * The Whisper models the speech tools can download, what each download contains and how big it is, and the
 * languages Whisper knows. Plain data: the consent prompt shows these sizes before anything is fetched.
 */

export type WhisperModelId = "tiny" | "base"
/** "webgpu" runs on the graphics card; "wasm" on the processor (WebAssembly). */
export type SpeechDevice = "webgpu" | "wasm"
export type SpeechTask = "transcribe" | "translate"

export type ModelFile = { path: string; bytes: number }
/** transformers.js names for weight precisions: q8 (8-bit), q4 (4-bit), fp32 (full). */
export type Precision = "q8" | "q4" | "fp32"

export type WhisperModel = {
  id: WhisperModelId
  name: string
  /** One line for the picker. */
  summary: string
  /** Hugging Face repository with the ONNX export. */
  repo: string
  /** Pinned commit, so the files (and their sizes) never change under us. */
  revision: string
  license: string
  /** The small config and tokenizer files every run needs. */
  common: ModelFile[]
  /** The ONNX weights, per device: quantized (q8) for the processor, fp32 encoder and q4 decoder for WebGPU. */
  weights: Record<SpeechDevice, { dtype: { encoder_model: Precision; decoder_model_merged: Precision }; files: ModelFile[] }>
}

const configFiles = (generation: number, tokenizerConfig: number): ModelFile[] => [
  { path: "config.json", bytes: 2243 },
  { path: "generation_config.json", bytes: generation },
  { path: "preprocessor_config.json", bytes: 339 },
  { path: "tokenizer.json", bytes: 2_480_466 },
  { path: "tokenizer_config.json", bytes: tokenizerConfig },
]

export const WHISPER_MODELS: WhisperModel[] = [
  {
    id: "tiny",
    name: "Whisper Tiny",
    summary: "Fast. Good for clear speech.",
    repo: "onnx-community/whisper-tiny",
    revision: "ff4177021cc41f7db950912b73ea4fdf7d01d8e7",
    license: "Apache-2.0 (OpenAI Whisper weights, MIT)",
    common: configFiles(3772, 282_683),
    weights: {
      wasm: {
        dtype: { encoder_model: "q8", decoder_model_merged: "q8" },
        files: [{ path: "onnx/encoder_model_quantized.onnx", bytes: 10_124_990 }, { path: "onnx/decoder_model_merged_quantized.onnx", bytes: 30_719_241 }],
      },
      webgpu: {
        dtype: { encoder_model: "fp32", decoder_model_merged: "q4" },
        files: [{ path: "onnx/encoder_model.onnx", bytes: 32_904_992 }, { path: "onnx/decoder_model_merged_q4.onnx", bytes: 86_713_702 }],
      },
    },
  },
  {
    id: "base",
    name: "Whisper Base",
    summary: "Slower, more accurate.",
    repo: "onnx-community/whisper-base",
    revision: "27a07b4b52b3a4c5886134bb4320e93e1a4bbc7c",
    license: "Apache-2.0 (OpenAI Whisper weights, MIT)",
    common: configFiles(3832, 282_682),
    weights: {
      wasm: {
        dtype: { encoder_model: "q8", decoder_model_merged: "q8" },
        files: [{ path: "onnx/encoder_model_quantized.onnx", bytes: 23_201_314 }, { path: "onnx/decoder_model_merged_quantized.onnx", bytes: 53_693_315 }],
      },
      webgpu: {
        dtype: { encoder_model: "fp32", decoder_model_merged: "q4" },
        files: [{ path: "onnx/encoder_model.onnx", bytes: 82_468_078 }, { path: "onnx/decoder_model_merged_q4.onnx", bytes: 123_602_419 }],
      },
    },
  },
]

export const MODEL_HOST = "https://huggingface.co"

export function getWhisperModel(id: WhisperModelId) {
  return WHISPER_MODELS.find((model) => model.id === id) ?? WHISPER_MODELS[0]
}

/** Every file one model needs on one device. */
export function modelFiles(model: WhisperModel, device: SpeechDevice): ModelFile[] {
  return [...model.common, ...model.weights[device].files]
}

export function downloadBytes(model: WhisperModel, device: SpeechDevice) {
  return modelFiles(model, device).reduce((sum, file) => sum + file.bytes, 0)
}

/** The address transformers.js fetches (and caches under) for one file. */
export function fileUrl(model: WhisperModel, path: string) {
  return `${MODEL_HOST}/${model.repo}/resolve/${model.revision}/${path}`
}

/** 43_613_734 → "43.6 MB". Decimal megabytes, as download sizes are usually given. */
export function formatMegabytes(bytes: number) {
  return `${(bytes / 1_000_000).toFixed(1)} MB`
}

/**
 * Turns per-file download progress into one fraction for the whole model: each file counts by its expected size,
 * so the bar moves evenly however the files arrive.
 */
export function overallDownload(model: WhisperModel, device: SpeechDevice, loaded: Record<string, number>) {
  const files = modelFiles(model, device)
  const total = files.reduce((sum, file) => sum + file.bytes, 0)
  const done = files.reduce((sum, file) => sum + Math.min(file.bytes, loaded[file.path] ?? 0), 0)
  return total ? done / total : 0
}

/** Longest recording the speech tools take, to keep memory bounded (16 kHz mono floats: 230 MB an hour). */
export const MAX_TRANSCRIBE_SECONDS = 60 * 60
/** Whisper hears 30 seconds at a time; neighbouring windows overlap by 5 seconds each side and are stitched. */
export const CHUNK_SECONDS = 30
export const STRIDE_SECONDS = 5

/** How many 30-second windows transformers.js will run for this many samples (for progress). */
export function windowCount(samples: number, rate: number, chunk = CHUNK_SECONDS, stride = STRIDE_SECONDS) {
  const window = rate * chunk
  const jump = window - 2 * rate * stride
  if (samples <= window) return 1
  return Math.ceil((samples - window) / jump) + 1
}

/** Whisper's languages as [code, name]. "auto" detects the language from the first 30 seconds. */
export const LANGUAGES: [string, string][] = [
  ["af", "Afrikaans"], ["sq", "Albanian"], ["am", "Amharic"], ["ar", "Arabic"], ["hy", "Armenian"], ["as", "Assamese"], ["az", "Azerbaijani"],
  ["ba", "Bashkir"], ["eu", "Basque"], ["be", "Belarusian"], ["bn", "Bengali"], ["bs", "Bosnian"], ["br", "Breton"], ["bg", "Bulgarian"],
  ["my", "Burmese"], ["ca", "Catalan"], ["zh", "Chinese"], ["hr", "Croatian"], ["cs", "Czech"], ["da", "Danish"], ["nl", "Dutch"],
  ["en", "English"], ["et", "Estonian"], ["fo", "Faroese"], ["fi", "Finnish"], ["fr", "French"], ["gl", "Galician"], ["ka", "Georgian"],
  ["de", "German"], ["el", "Greek"], ["gu", "Gujarati"], ["ht", "Haitian Creole"], ["ha", "Hausa"], ["haw", "Hawaiian"], ["he", "Hebrew"],
  ["hi", "Hindi"], ["hu", "Hungarian"], ["is", "Icelandic"], ["id", "Indonesian"], ["it", "Italian"], ["ja", "Japanese"], ["jw", "Javanese"],
  ["kn", "Kannada"], ["kk", "Kazakh"], ["km", "Khmer"], ["ko", "Korean"], ["lo", "Lao"], ["la", "Latin"], ["lv", "Latvian"], ["ln", "Lingala"],
  ["lt", "Lithuanian"], ["lb", "Luxembourgish"], ["mk", "Macedonian"], ["mg", "Malagasy"], ["ms", "Malay"], ["ml", "Malayalam"], ["mt", "Maltese"],
  ["mi", "Maori"], ["mr", "Marathi"], ["mn", "Mongolian"], ["ne", "Nepali"], ["no", "Norwegian"], ["nn", "Nynorsk"], ["oc", "Occitan"],
  ["ps", "Pashto"], ["fa", "Persian"], ["pl", "Polish"], ["pt", "Portuguese"], ["pa", "Punjabi"], ["ro", "Romanian"], ["ru", "Russian"],
  ["sa", "Sanskrit"], ["sr", "Serbian"], ["sn", "Shona"], ["sd", "Sindhi"], ["si", "Sinhala"], ["sk", "Slovak"], ["sl", "Slovenian"],
  ["so", "Somali"], ["es", "Spanish"], ["su", "Sundanese"], ["sw", "Swahili"], ["sv", "Swedish"], ["tl", "Tagalog"], ["tg", "Tajik"],
  ["ta", "Tamil"], ["tt", "Tatar"], ["te", "Telugu"], ["th", "Thai"], ["bo", "Tibetan"], ["tr", "Turkish"], ["tk", "Turkmen"],
  ["uk", "Ukrainian"], ["ur", "Urdu"], ["uz", "Uzbek"], ["vi", "Vietnamese"], ["cy", "Welsh"], ["yi", "Yiddish"], ["yo", "Yoruba"],
]

export const languageName = (code: string | null | undefined) => (code ? LANGUAGES.find(([key]) => key === code)?.[1] ?? code : "Unknown")

export type SpeechSettings = {
  model: WhisperModelId
  /** "auto" or a language code. */
  language: string
  task: SpeechTask
  /** Where to run. "auto" is the graphics card when the browser has WebGPU, else the processor. */
  device: SpeechDevice | "auto"
}

export const SPEECH_DEFAULTS: SpeechSettings = { model: "tiny", language: "auto", task: "transcribe", device: "auto" }

export function resolveDevice(preference: SpeechSettings["device"], hasWebGpu: boolean): SpeechDevice {
  if (preference === "auto") return hasWebGpu ? "webgpu" : "wasm"
  return preference === "webgpu" && !hasWebGpu ? "wasm" : preference
}
