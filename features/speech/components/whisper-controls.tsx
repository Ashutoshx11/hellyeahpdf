"use client"

import * as React from "react"
import { CheckCircle2, CloudDownload, LoaderCircle, Square } from "lucide-react"

import { ActionButton } from "@/components/ui/action-button"

import { downloadBytes, formatMegabytes, LANGUAGES, MAX_TRANSCRIBE_SECONDS, WHISPER_MODELS, type WhisperModelId } from "@/lib/speech/model/whisper"
import { describeRun } from "@/components/media-tools/speech-consent"
import type { RunState, Transcription } from "@/components/media-tools/use-transcription"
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
        <p className="mt-1.5 text-[11px] leading-4 text-muted-foreground">{model.summary}</p>
        <ModelStatus speech={speech} />
      </div>
      <div>
        <Segmented label="Run on" value={device} disabled={busy}
          options={[
            { value: "webgpu", label: "Graphics card", disabled: gpu === false, title: gpu === false ? "This browser has no WebGPU" : "Faster on most computers; a larger download" },
            { value: "wasm", label: "Processor", title: "Works everywhere; the smaller download" },
          ]}
          onChange={(value) => setSettings({ device: value })} />
        {gpu === false && <p className="mt-1.5 text-[11px] leading-4 text-muted-foreground">Graphics card needs WebGPU, which this browser doesn’t have.</p>}
      </div>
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
  const { run, consent, cancel, runButton: runButtonRef } = speech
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
  return <ActionButton ref={runButtonRef} onClick={onRun} disabled={disabled || consent !== null} className="w-full">{verb}</ActionButton>
}

/** Live text while transcribing, so long recordings show they're working. */
export function LiveTranscript({ run }: { run: RunState }) {
  return (
    <div className="flex min-h-48 flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-border p-5 text-center" aria-live="polite">
      <LoaderCircle className="size-5 animate-spin text-muted-foreground" aria-hidden="true" />
      <p className="text-[12px]/[16px] font-medium">{describeRun(run).label}</p>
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

export { ConsentDialog, describeRun } from "@/components/media-tools/speech-consent"
