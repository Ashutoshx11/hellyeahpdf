"use client"

import * as React from "react"

import { useToolMemory } from "@/lib/workspace/tool-memory"

import { WHISPER_RATE } from "@/lib/speech/model/audio"
import { cuesFromChunks, type Cue } from "@/lib/speech/model/cues"
import {
  downloadBytes, getWhisperModel, MAX_TRANSCRIBE_SECONDS, overallDownload, resolveDevice, SPEECH_DEFAULTS,
  type SpeechDevice, type SpeechSettings, type WhisperModel,
} from "@/lib/speech/model/whisper"
import { decodeAudio } from "@/lib/speech/runtime/decode"
import { hasWebGpu, modelCacheState, removeCachedModel, type ModelCacheState } from "@/lib/speech/runtime/model-cache"
import { CancelledError, Transcriber } from "@/lib/speech/runtime/transcriber"

export type Transcript = {
  cues: Cue[]
  /** Language used, as a code; `detected` when it was found rather than chosen. */
  language: string
  detected: boolean
  task: SpeechSettings["task"]
  model: string
  device: SpeechDevice
  /** Seconds of audio. */
  duration: number
}

export type RunState = {
  stage: "decoding" | "loading" | "detecting" | "transcribing"
  /** 0–1 of the model's bytes received (from the network or this browser's cache). */
  download: number
  /** Whether the model is coming from the network this time. */
  fetching: boolean
  windows: { done: number; total: number }
  /** What has been heard so far, for a live preview. */
  heard: string[]
  language?: string
}

/** `title` and `purpose` change the prompt's wording for other models (such as caption translation). */
export type ConsentRequest = {
  model: Pick<WhisperModel, "name" | "repo" | "license">
  device: SpeechDevice
  bytes: number
  answer: (yes: boolean) => void
  title?: string
  purpose?: string
  /** Where focus goes when the question closes: the run button, which is swapped out while the file is read. */
  returnTo?: React.RefObject<HTMLElement | null>
}

/** Everything a speech page needs to run Whisper: settings, model status, consent, progress and cancel. */
export function useTranscription(prefix: string) {
  const [settings, setSettingsState] = useToolMemory<SpeechSettings>(`${prefix}:settings`, SPEECH_DEFAULTS)
  const [gpu, setGpu] = React.useState<boolean | null>(null)
  const [cache, setCache] = React.useState<ModelCacheState | null>(null)
  const [consent, setConsent] = React.useState<ConsentRequest | null>(null)
  const [run, setRun] = React.useState<RunState | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [notice, setNotice] = React.useState<string | null>(null)
  const transcriber = React.useRef<Transcriber | null>(null)
  /** The page's run button, so focus can go back to it after the consent question. */
  const runButton = React.useRef<HTMLButtonElement>(null)
  /** Counts runs, so a cancelled one notices after each await and stops. */
  const runs = React.useRef(0)
  const [cacheVersion, setCacheVersion] = React.useState(0)

  const model = getWhisperModel(settings.model)
  const device = resolveDevice(settings.device, gpu ?? false)

  React.useEffect(() => {
    let live = true
    void hasWebGpu().then((found) => { if (live) setGpu(found) })
    return () => { live = false }
  }, [])

  React.useEffect(() => {
    let live = true
    void modelCacheState(model, device).then((state) => { if (live) setCache(state) })
    return () => { live = false }
  }, [model, device, cacheVersion])

  React.useEffect(() => () => {
    transcriber.current?.dispose()
    transcriber.current = null
  }, [])

  const running = run !== null
  const setSettings = (change: Partial<SpeechSettings>) => {
    if (running) return
    setSettingsState((current) => ({ ...current, ...change }))
    setError(null)
    setNotice(null)
  }

  /** Asks before any model byte is fetched; true at once when the model is already in this browser. */
  async function allowDownload(target: WhisperModel, on: SpeechDevice) {
    const state = await modelCacheState(target, on)
    if (state.ready) return { ok: true, fetching: false }
    const ok = await new Promise<boolean>((resolve) => setConsent({ model: target, device: on, bytes: state.missingBytes || downloadBytes(target, on), answer: resolve, returnTo: runButton }))
    setConsent(null)
    return { ok, fetching: true }
  }

  /** `override`: a task or language for this run only (the Screen Recorder translates its captions this way). */
  async function transcribe(file: File, override: Partial<Pick<SpeechSettings, "task" | "language">> = {}): Promise<Transcript | null> {
    if (running || consent) return null
    setError(null)
    setNotice(null)
    const target = model
    const on = device
    const { language, task } = { ...settings, ...override }
    const ticket = ++runs.current
    const stopped = () => runs.current !== ticket
    const loaded: Record<string, number> = {}
    try {
      // The file is read first, so one the browser can't decode fails before anything is downloaded.
      setRun({ stage: "decoding", download: 0, fetching: false, windows: { done: 0, total: 0 }, heard: [] })
      const audio = await decodeAudio(file, WHISPER_RATE, { maxSeconds: MAX_TRANSCRIBE_SECONDS })
      if (stopped()) throw new CancelledError()
      setRun(null)
      const { ok, fetching } = await allowDownload(target, on)
      if (stopped()) throw new CancelledError()
      if (!ok) {
        setNotice(`Nothing was downloaded. ${target.name} is needed to turn speech into text on this device.`)
        return null
      }
      setRun({ stage: "loading", download: 0, fetching, windows: { done: 0, total: 0 }, heard: [] })
      const worker = (transcriber.current ??= new Transcriber())
      const result = await worker.run({ model: target.id, device: on, audio: audio.samples, language, task }, (event) => {
        setRun((current) => {
          if (!current) return current
          if (event.type === "download") {
            loaded[event.file] = event.loaded
            return { ...current, download: overallDownload(target, on, loaded) }
          }
          if (event.type === "stage") return { ...current, stage: event.stage, download: event.stage === "loading" ? current.download : 1 }
          if (event.type === "language") return { ...current, language: event.code }
          return { ...current, windows: { done: event.done, total: event.total }, heard: event.text ? [...current.heard, event.text] : current.heard }
        })
      })
      return {
        cues: cuesFromChunks(result.chunks, audio.duration),
        language: result.language,
        detected: result.detected,
        task,
        model: target.name,
        device: result.device,
        duration: audio.duration,
      }
    } catch (failure) {
      if (failure instanceof CancelledError) setNotice("Stopped. Nothing was transcribed.")
      else {
        const speech = failure as Error & { device?: SpeechDevice }
        setError(speech.name === "SpeechError" ? speech.message : "Something went wrong while transcribing. Try again.")
        // The graphics card failed: run on the processor next time.
        if (speech.device === "webgpu") setSettingsState((current) => ({ ...current, device: "wasm" }))
      }
      return null
    } finally {
      if (!stopped()) setRun(null)
      setCacheVersion((version) => version + 1)
    }
  }

  /** Stops whatever is happening: reading the file, waiting for consent, or transcribing. */
  function cancel() {
    runs.current += 1
    consent?.answer(false)
    transcriber.current?.cancel()
    transcriber.current = null
    setRun(null)
  }

  async function removeModel() {
    if (running) return
    await removeCachedModel(model, device)
    setCacheVersion((version) => version + 1)
  }

  return { settings, setSettings, model, device, gpu, cache, consent, run, running, error, notice, setNotice, transcribe, cancel, removeModel, runButton }
}

export type Transcription = ReturnType<typeof useTranscription>
