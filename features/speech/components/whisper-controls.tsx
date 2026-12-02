"use client"

import * as React from "react"
import { CheckCircle2, CloudDownload, LoaderCircle, Square } from "lucide-react"

import { ActionButton } from "@/components/ui/action-button"

import { downloadBytes, formatMegabytes, LANGUAGES, languageName, MAX_TRANSCRIBE_SECONDS, WHISPER_MODELS, type WhisperModelId } from "../model/whisper"
import type { ConsentRequest, RunState, Transcription } from "../hooks/use-transcription"
import { Note, ProgressBar, SelectField, Segmented, Toggle } from "./speech-ui"

const LANGUAGE_OPTIONS = [{ value: "auto", label: "Detect automatically" }, ...LANGUAGES.map(([value, label]) => ({ value, label }))]

/** Model, device, language and task, with whether the model is already in this browser. */
export function WhisperSettings({ speech }: { speech: Transcription }) {
  const { settings, setSettings, model, device, gpu, running, consent } = speech
  const busy = running || consent !== null
  return (
    <>
      <div>
        <Segmented<WhisperModelId> label="Model" value={settings.model} disabled={busy}
          options={WHISPER_MODELS.map((item) => ({ value: item.id, label: item.name.replace("Whisper ", ""), title: item.summary }))}
          onChange={(value) => setSettings({ model: value })} />
        <p className="mt-1.5 text-[10px] leading-4 text-muted-foreground">{model.summary}</p>
        <ModelStatus speech={speech} />
      </div>
      <Segmented label="Run on" value={device} disabled={busy}
        options={[
          { value: "webgpu", label: "Graphics card", disabled: gpu === false, title: gpu === false ? "This browser has no WebGPU" : "Faster on most computers; a larger download" },
          { value: "wasm", label: "Processor", title: "Works everywhere; the smaller download" },
        ]}
        onChange={(value) => setSettings({ device: value })} />
      <SelectField label="Spoken language" value={settings.language} disabled={busy} options={LANGUAGE_OPTIONS} onChange={(language) => setSettings({ language })} />
      <Toggle label="Translate to English" description="Writes an English translation instead of the words as spoken." checked={settings.task === "translate"} disabled={busy}
        onChange={(on) => setSettings({ task: on ? "translate" : "transcribe" })} />
    </>
  )
}

function ModelStatus({ speech }: { speech: Transcription }) {
  const { model, device, cache, removeModel, running } = speech
  if (!cache) return <p className="mt-2 text-[11px] text-muted-foreground">Checking this browser…</p>
  if (cache.ready) {
    return (
      <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground" data-testid="model-status" data-ready="true">
        <span className="flex items-center gap-1.5 text-foreground"><CheckCircle2 className="size-3.5 text-primary" aria-hidden="true" /> Downloaded · ready</span>
        <button type="button" className="underline-offset-2 hover:text-foreground hover:underline disabled:opacity-40" disabled={running} onClick={() => void removeModel()}>Remove from this browser</button>
      </p>
    )
  }
  return (
    <p className="mt-2 flex items-center gap-1.5 text-[11px] text-muted-foreground" data-testid="model-status" data-ready="false">
      <CloudDownload className="size-3.5 shrink-0" aria-hidden="true" /> Not downloaded · {formatMegabytes(cache.missingBytes || downloadBytes(model, device))} the first time
    </p>
  )
}

/** The main button, or progress and Cancel while running. */
export function RunControls({ speech, verb, disabled, onRun }: { speech: Transcription; verb: string; disabled: boolean; onRun: () => void }) {
  const { run, consent, cancel } = speech
  if (run) {
    const { label, value } = describeRun(run)
    return (
      <>
        <div className="space-y-2" aria-live="polite">
          <p className="flex items-center justify-between gap-3 text-[11px] text-muted-foreground"><span className="min-w-0 truncate" data-testid="run-stage">{label}</span><span className="tabular-nums">{Math.round(value * 100)}%</span></p>
          <ProgressBar value={value} label={label} />
        </div>
        <ActionButton tone="secondary" onClick={cancel} className="w-full"><Square className="size-3.5" aria-hidden="true" /> Cancel</ActionButton>
      </>
    )
  }
  return <ActionButton onClick={onRun} disabled={disabled || consent !== null} className="w-full">{verb}</ActionButton>
}

export function describeRun(run: RunState): { label: string; value: number } {
  if (run.stage === "decoding") return { label: "Reading the audio", value: 0.02 }
  if (run.stage === "loading") return { label: run.fetching ? "Downloading the model" : "Loading the model", value: run.download }
  if (run.stage === "detecting") return { label: "Detecting the language", value: 0 }
  const { done, total } = run.windows
  const language = run.language ? ` · ${languageName(run.language)}` : ""
  return { label: total ? `Transcribing · ${Math.min(done + 1, total)} of ${total} × 30 s${language}` : `Transcribing${language}`, value: total ? done / total : 0 }
}

/** Live text while transcribing, so long recordings show they're working. */
export function LiveTranscript({ run }: { run: RunState }) {
  return (
    <div className="flex min-h-48 flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-border p-5 text-center" aria-live="polite">
      <LoaderCircle className="size-5 animate-spin text-muted-foreground" aria-hidden="true" />
      <p className="text-xs font-medium">{describeRun(run).label}</p>
      {run.heard.length > 0 && <p className="line-clamp-4 max-w-prose text-[11px] leading-5 text-muted-foreground" data-testid="live-text">{run.heard.join(" ")}</p>}
    </div>
  )
}

export function SpeechNotes({ speech }: { speech: Transcription }) {
  return (
    <>
      {speech.error && <Note tone="error">{speech.error}</Note>}
      {speech.notice && <p className="rounded-xl border border-border bg-background/30 px-3 py-2.5 text-[11px] leading-4 text-muted-foreground" role="status">{speech.notice}</p>}
    </>
  )
}

export const LENGTH_NOTE = `Up to ${MAX_TRANSCRIBE_SECONDS / 60} minutes per file. Whisper listens 30 seconds at a time; timestamps are per phrase, not per word.`

/** Asks before downloading a model: what, how big, from where, and that the recording stays here. */
export function ConsentDialog({ request }: { request: ConsentRequest | null }) {
  const titleId = React.useId()
  const accept = React.useRef<HTMLButtonElement>(null)
  React.useEffect(() => { if (request) accept.current?.focus() }, [request])
  if (!request) return null
  const { model, device, bytes, answer } = request
  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/55 p-4 backdrop-blur-[3px]" role="dialog" aria-modal="true" aria-labelledby={titleId}
      onKeyDown={(event) => { if (event.key === "Escape") answer(false) }}>
      <div className="w-full max-w-md rounded-2xl border border-border bg-card p-5 shadow-xl">
        <span className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary"><CloudDownload className="size-5" aria-hidden="true" /></span>
        <h2 id={titleId} className="mt-4 text-base font-semibold">Download the speech model?</h2>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          To turn speech into text on this device, {model.name} needs to be downloaded once. Your recording stays on this device and is never uploaded.
        </p>
        <dl className="mt-4 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 rounded-xl border border-border bg-background/40 p-3 text-xs">
          <dt className="text-muted-foreground">Size</dt><dd className="font-medium tabular-nums" data-testid="consent-size">{formatMegabytes(bytes)}</dd>
          <dt className="text-muted-foreground">From</dt><dd className="min-w-0 break-words">Hugging Face (huggingface.co/{model.repo})</dd>
          <dt className="text-muted-foreground">Runs on</dt><dd>{device === "webgpu" ? "Graphics card (WebGPU)" : "Processor (WebAssembly)"}</dd>
          <dt className="text-muted-foreground">Licence</dt><dd className="min-w-0 break-words">{model.license}</dd>
        </dl>
        <p className="mt-3 text-[11px] leading-5 text-muted-foreground">It’s kept in this browser, so next time it’s ready without downloading. You can remove it from the tool’s settings.</p>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <ActionButton tone="secondary" size="md" onClick={() => answer(false)}>Not now</ActionButton>
          <ActionButton ref={accept} size="md" onClick={() => answer(true)}>Download {formatMegabytes(bytes)}</ActionButton>
        </div>
      </div>
    </div>
  )
}
