/**
 * Text translation models the Screen Recorder's captions can download: Helsinki-NLP's OPUS-MT (Marian) English →
 * other language models, as ONNX exports for transformers.js (Xenova/opus-mt-*), pinned to a commit so the files
 * and their sizes never change under us. Whisper itself translates any language into English (its "translate"
 * task), so captions in another language go through English: English speech is translated directly, other speech
 * is first translated into English by Whisper. Few languages, each checked to load and run; quantized (q8) weights on
 * the processor.
 */

import { MODEL_HOST, type ModelFile } from "./whisper.ts"

export type TranslationModel = {
  /** The target language code. */
  target: string
  /** The target language's name. */
  language: string
  name: string
  repo: string
  revision: string
  license: string
  files: ModelFile[]
}

const files = (tokenizer: number, encoder: number, decoder: number, config = 1411, tokenizerConfig = 280): ModelFile[] => [
  { path: "config.json", bytes: config },
  { path: "generation_config.json", bytes: 293 },
  { path: "tokenizer.json", bytes: tokenizer },
  { path: "tokenizer_config.json", bytes: tokenizerConfig },
  { path: "onnx/encoder_model_quantized.onnx", bytes: encoder },
  { path: "onnx/decoder_model_merged_quantized.onnx", bytes: decoder },
]

export const TRANSLATION_MODELS: TranslationModel[] = [
  {
    target: "de", language: "German", name: "OPUS-MT English → German", repo: "Xenova/opus-mt-en-de", revision: "1ca130c44c4c5441ef16d48aae521a424ab644f7",
    license: "CC-BY-4.0 (Helsinki-NLP/opus-mt-en-de, Language Technology Research Group at the University of Helsinki)",
    files: files(5_498_450, 49_366_942, 56_652_404),
  },
  {
    target: "fr", language: "French", name: "OPUS-MT English → French", repo: "Xenova/opus-mt-en-fr", revision: "28726206f80896b90035bd99cccd5cc1e151f916",
    license: "Apache-2.0 (Helsinki-NLP/opus-mt-en-fr)",
    files: files(5_637_839, 50_090_398, 57_381_512),
  },
  {
    target: "es", language: "Spanish", name: "OPUS-MT English → Spanish", repo: "Xenova/opus-mt-en-es", revision: "4b002a4c7edd54a7ced58877258b87f7efd3f892",
    license: "Apache-2.0 (Helsinki-NLP/opus-mt-en-es)",
    files: files(6_262_682, 52_899_742, 60_212_804, 1468, 282),
  },
  {
    target: "it", language: "Italian", name: "OPUS-MT English → Italian", repo: "Xenova/opus-mt-en-it", revision: "075406e3c8c2c30634d4a1bd8f00c21d9e162011",
    license: "Apache-2.0 (Helsinki-NLP/opus-mt-en-it)",
    files: files(7_904_597, 60_597_150, 67_970_348, 1376),
  },
]

/** Languages captions can be translated into: English (Whisper) and the OPUS-MT targets. */
export const TRANSLATION_TARGETS: [string, string][] = [["en", "English"], ...TRANSLATION_MODELS.map((model): [string, string] => [model.target, model.language])]

export const translationModelFor = (target: string) => TRANSLATION_MODELS.find((model) => model.target === target) ?? null

export const translationBytes = (model: TranslationModel) => model.files.reduce((sum, file) => sum + file.bytes, 0)

/** The address transformers.js fetches (and caches under) for one file. */
export const translationFileUrl = (model: TranslationModel, path: string) => `${MODEL_HOST}/${model.repo}/resolve/${model.revision}/${path}`

/** Download progress over the whole model, each file counted by its expected size. */
export function translationDownload(model: TranslationModel, loaded: Record<string, number>) {
  const total = translationBytes(model)
  const done = model.files.reduce((sum, file) => sum + Math.min(file.bytes, loaded[file.path] ?? 0), 0)
  return total ? done / total : 0
}

/**
 * Sentences for the model: Marian translates a sentence or two well and drifts on long inputs, so a long phrase is
 * split at sentence ends (kept whole otherwise) and the pieces joined again after translation.
 */
export function splitSentences(text: string): string[] {
  const parts = text.match(/[^.!?。！？]+[.!?。！？]+["')\]]*\s*|[^.!?。！？]+$/g)?.map((part) => part.trim()).filter(Boolean) ?? []
  return parts.length ? parts : [text.trim()].filter(Boolean)
}
