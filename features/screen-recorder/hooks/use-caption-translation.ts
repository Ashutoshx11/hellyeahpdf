"use client"

import * as React from "react"

import type { ConsentRequest } from "@/components/media-tools/use-transcription"
import { translationBytes, translationDownload, type TranslationModel } from "@/lib/speech/model/translation"
import { CancelledError } from "@/lib/speech/runtime/transcriber"
import { translationCacheState } from "@/lib/speech/runtime/translation-cache"
import { Translator } from "@/lib/speech/runtime/translator"

export type TranslationRun = { stage: "loading" | "translating"; download: number; fetching: boolean; done: number; total: number }

/** Runs an OPUS-MT model on caption texts: asks before downloading it, shows progress, can be stopped. */
export function useCaptionTranslation() {
  const [consent, setConsent] = React.useState<ConsentRequest | null>(null)
  const [run, setRun] = React.useState<TranslationRun | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const translator = React.useRef<Translator | null>(null)
  const runs = React.useRef(0)

  React.useEffect(() => () => {
    translator.current?.dispose()
    translator.current = null
  }, [])

  async function allowDownload(model: TranslationModel) {
    const state = await translationCacheState(model)
    if (state.ready) return { ok: true, fetching: false }
    const ok = await new Promise<boolean>((resolve) => setConsent({
      model, device: "wasm", bytes: state.missingBytes || translationBytes(model), answer: resolve,
      title: "Download the translation model?", purpose: `To translate the captions into ${model.language} on this device`,
    }))
    setConsent(null)
    return { ok, fetching: true }
  }

  /** The texts translated, or null when stopped, refused or failed (the reason is in `error`). */
  async function translate(model: TranslationModel, texts: string[]): Promise<string[] | null> {
    if (run || consent) return null
    setError(null)
    const ticket = ++runs.current
    const stopped = () => runs.current !== ticket
    const loaded: Record<string, number> = {}
    try {
      const { ok, fetching } = await allowDownload(model)
      if (stopped()) throw new CancelledError()
      if (!ok) {
        setError(`Nothing was downloaded. ${model.name} is needed to translate the captions on this device.`)
        return null
      }
      setRun({ stage: "loading", download: 0, fetching, done: 0, total: texts.length })
      const worker = (translator.current ??= new Translator())
      return await worker.run({ target: model.target, texts }, (event) => setRun((current) => {
        if (!current) return current
        if (event.type === "download") {
          loaded[event.file] = event.loaded
          return { ...current, download: translationDownload(model, loaded) }
        }
        if (event.type === "stage") return { ...current, stage: event.stage, download: event.stage === "loading" ? current.download : 1 }
        return { ...current, done: event.done, total: event.total }
      }))
    } catch (failure) {
      if (!(failure instanceof CancelledError)) setError((failure as Error).name === "SpeechError" ? (failure as Error).message : "Something went wrong while translating. Try again.")
      return null
    } finally {
      if (!stopped()) setRun(null)
    }
  }

  function cancel() {
    runs.current += 1
    consent?.answer(false)
    translator.current?.cancel()
    translator.current = null
    setRun(null)
  }

  return { consent, run, error, setError, translate, cancel }
}
