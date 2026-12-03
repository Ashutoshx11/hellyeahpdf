"use client"

import * as React from "react"
import { CheckCircle2, CloudDownload, Download, Square, Trash2 } from "lucide-react"

import { labelClass, Segmented } from "@/components/media-tools/controls"
import { ConsentDialog, describeRun } from "@/components/media-tools/speech-consent"
import { useTranscription } from "@/components/media-tools/use-transcription"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import { formatTime } from "@/lib/media/model/formats"
import { toSrt, toText, toVtt } from "@/lib/speech/model/cues"
import { downloadBytes, formatMegabytes, LANGUAGES, MAX_TRANSCRIBE_SECONDS, WHISPER_MODELS, type WhisperModelId } from "@/lib/speech/model/whisper"
import { cn } from "@/lib/utils"

import { fileStem, mixKey, PROJECT_RATE, type PodcastDocument } from "../model/document"
import { transcriptionWav } from "../lib/jobs"
import type { PodcastEditor } from "../hooks/use-podcast-editor"
import { Hint, Panel, ProgressBar, smallButton } from "./ui"

/**
 * An optional transcript of the episode with Whisper (the Speech to Text tool's engine, model cache and download
 * consent): the mix is turned into 16 kHz mono and transcribed in this tab. Phrases line up with the timeline.
 */
export function TranscriptPanel({ editor, doc }: { editor: PodcastEditor; doc: PodcastDocument }) {
  const speech = useTranscription("podcast-editor")
  const { settings, setSettings, model, cache, run, consent } = speech
  const transcript = doc.transcript
  const stale = transcript !== null && transcript.mixKey !== mixKey(doc)
  const tooLong = editor.duration > MAX_TRANSCRIBE_SECONDS
  const busy = editor.task !== null || speech.running || consent !== null
  const list = React.useRef<HTMLOListElement>(null)
  const current = transcript?.cues.findIndex((cue) => editor.playhead >= cue.start && editor.playhead < cue.end) ?? -1

  React.useEffect(() => {
    if (!editor.playing || current < 0) return
    list.current?.querySelector<HTMLElement>(`[data-cue="${current}"]`)?.scrollIntoView({ block: "nearest" })
  }, [current, editor.playing])

  async function transcribe() {
    const key = mixKey(doc)
    const file = await editor.runTask("Preparing the transcript", async (signal, progress) => {
      const { key: plan, frames } = await editor.mixReady()
      if (!frames) throw Object.assign(new Error("Add some audio first."), { name: "ProjectError" })
      return transcriptionWav(editor.worker(), plan, frames, progress, signal)
    }, "The episode couldn’t be prepared for transcribing.")
    if (!file) return
    const result = await speech.transcribe(file)
    if (!result) return
    editor.commit((value) => ({ ...value, transcript: { cues: result.cues, language: result.language, model: result.model, mixKey: key } }))
    editor.setNotice({ text: `Transcribed ${result.cues.length} phrase${result.cues.length === 1 ? "" : "s"} with ${result.model}.` })
  }

  const save = (format: "srt" | "vtt" | "txt") => {
    if (!transcript) return
    const body = format === "srt" ? toSrt(transcript.cues) : format === "vtt" ? toVtt(transcript.cues) : toText(transcript.cues)
    const type = format === "srt" ? "application/x-subrip" : format === "vtt" ? "text/vtt" : "text/plain"
    downloadPdfArtifact(new Blob([body], { type: `${type};charset=utf-8` }), `${fileStem(doc.name)}.${format}`)
  }

  return (
    <>
      <ConsentDialog request={consent} />
      <Panel title="Transcript">
        <Hint>Optional. Whisper runs in this tab: the model downloads once, only after you agree, and the audio never leaves this device.</Hint>
        <Segmented<WhisperModelId> label="Model" value={settings.model} onChange={(value) => setSettings({ model: value })}
          options={WHISPER_MODELS.map((item) => ({ value: item.id, label: item.name.replace("Whisper ", ""), title: item.summary, disabled: busy }))} />
        {cache && (cache.ready
          ? <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground" data-testid="model-status" data-ready="true"><CheckCircle2 className="size-3.5 text-primary" aria-hidden="true" /> {model.name} is in this browser</p>
          : <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground" data-testid="model-status" data-ready="false"><CloudDownload className="size-3.5" aria-hidden="true" /> {formatMegabytes(cache.missingBytes || downloadBytes(model, speech.device))} to download the first time</p>)}
        <label className="block">
          <span className={labelClass}>Spoken language</span>
          <select value={settings.language} disabled={busy} onChange={(event) => setSettings({ language: event.target.value })} className="mt-1.5 h-10 w-full rounded-lg border border-border bg-background/40 px-2 text-xs outline-none focus:border-primary focus-visible:ring-1 focus-visible:ring-ring dark:[color-scheme:dark] @4xl:h-8">
            <option value="auto">Detect automatically</option>
            {LANGUAGES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        {tooLong && <Hint tone="warn">Transcripts work on up to {MAX_TRANSCRIBE_SECONDS / 60} minutes; this episode is longer.</Hint>}
        {run ? (
          <div className="space-y-2" aria-live="polite">
            <p className="flex items-center justify-between gap-3 text-[11px] text-muted-foreground"><span className="min-w-0 truncate" data-testid="run-stage">{describeRun(run).label}</span><span className="tabular-nums">{Math.round(describeRun(run).value * 100)}%</span></p>
            <ProgressBar value={describeRun(run).value} label={describeRun(run).label} />
            <button type="button" className={smallButton} onClick={speech.cancel}><Square className="size-3.5" aria-hidden="true" /> Cancel</button>
          </div>
        ) : (
          <button type="button" className={smallButton} disabled={busy || tooLong || !doc.clips.length} onClick={() => void transcribe()}>{transcript ? "Transcribe again" : "Transcribe episode"}</button>
        )}
        {speech.error && <Hint tone="error">{speech.error}</Hint>}
        {speech.notice && <Hint>{speech.notice}</Hint>}
      </Panel>

      {transcript && (
        <Panel title={`${transcript.cues.length} phrase${transcript.cues.length === 1 ? "" : "s"}`} action={
          <button type="button" className={smallButton} aria-label="Remove transcript" title="Remove transcript" onClick={() => editor.commit((value) => ({ ...value, transcript: null }))}><Trash2 className="size-3.5" aria-hidden="true" /></button>
        }>
          {stale && <Hint tone="warn">The episode has changed since this was transcribed, so times may no longer match. Transcribe again to update it.</Hint>}
          <div className="flex flex-wrap gap-1.5">
            {(["srt", "vtt", "txt"] as const).map((format) => <button key={format} type="button" className={smallButton} onClick={() => save(format)}><Download className="size-3.5" aria-hidden="true" /> {format.toUpperCase()}</button>)}
          </div>
          <ol ref={list} className="max-h-[50svh] space-y-0.5 overflow-y-auto" data-testid="transcript">
            {transcript.cues.map((cue, index) => (
              <li key={`${cue.start}-${index}`}>
                <button type="button" data-cue={index} data-start={cue.start} data-end={cue.end} onClick={() => editor.seek(cue.start + 1 / PROJECT_RATE)}
                  className={cn("flex min-h-10 w-full items-center gap-2 rounded-lg px-2 py-1 text-left text-[11px] leading-4 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring @4xl:min-h-0", index === current && "bg-primary/10")}>
                  <span className="shrink-0 font-mono text-[10px] text-muted-foreground tabular-nums">{formatTime(cue.start)}</span>
                  <span className="min-w-0">{cue.text}</span>
                </button>
              </li>
            ))}
          </ol>
          <Hint>Timestamps are per phrase, not per word. Editing the audio by deleting words from the transcript is planned.</Hint>
        </Panel>
      )}
    </>
  )
}
