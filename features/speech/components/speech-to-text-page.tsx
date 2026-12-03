"use client"

import * as React from "react"
import { Check, Copy, Download, FileAudio, TextQuote } from "lucide-react"

import { ActionButton } from "@/components/ui/action-button"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { useToolMemory } from "@/lib/workspace/tool-memory"

import { formatClock, toJson, toSrt, toText, toVtt } from "@/lib/speech/model/cues"
import { languageName } from "@/lib/speech/model/whisper"
import { useTranscription, type Transcript } from "@/components/media-tools/use-transcription"
import { AUDIO_ACCEPT, DropZone, FileActions, formatBytes, Note, Panel, PrivacyNote, SettingsPanel, SpeechToolLayout, stemOf, Toggle, useFilePicker, VIDEO_ACCEPT } from "./speech-ui"
import { ConsentDialog, LENGTH_NOTE, LiveTranscript, RunControls, SpeechNotes, WhisperSettings } from "./whisper-controls"

type Saved = Transcript & { source: string }
type Format = "txt" | "srt" | "vtt" | "json"

const FORMATS: { id: Format; label: string; type: string }[] = [
  { id: "txt", label: "TXT", type: "text/plain" },
  { id: "srt", label: "SRT", type: "application/x-subrip" },
  { id: "vtt", label: "VTT", type: "text/vtt" },
  { id: "json", label: "JSON", type: "application/json" },
]

export function SpeechToTextPage({ route }: { route: WorkspaceRoute }) {
  const speech = useTranscription("speech-to-text")
  const [file, setFile] = useToolMemory<File | null>("speech-to-text:file", null)
  const [result, setResult] = useToolMemory<Saved | null>("speech-to-text:result", null)
  const [timestamps, setTimestamps] = useToolMemory("speech-to-text:timestamps", true)
  const [copied, setCopied] = React.useState(false)
  const busy = speech.running || speech.consent !== null

  const pick = React.useCallback((next: File) => {
    if (busy) return
    setFile(next)
    setResult(null)
    speech.setNotice(null)
  }, [busy, setFile, setResult, speech])
  const picker = useFilePicker(`${AUDIO_ACCEPT},${VIDEO_ACCEPT}`, "Choose a recording", pick)

  async function start() {
    if (!file) return
    const transcript = await speech.transcribe(file)
    if (transcript) setResult({ ...transcript, source: file.name })
  }

  function save(format: Format) {
    if (!result) return
    const info = { model: result.model, language: result.language, task: result.task, duration: result.duration, source: result.source }
    const body = format === "txt" ? toText(result.cues, { timestamps }) : format === "srt" ? toSrt(result.cues) : format === "vtt" ? toVtt(result.cues) : toJson(result.cues, info)
    const type = FORMATS.find((item) => item.id === format)!.type
    downloadPdfArtifact(new Blob([body], { type: `${type};charset=utf-8` }), `${stemOf(result.source)}.${format}`)
  }

  async function copy() {
    if (!result) return
    try {
      await navigator.clipboard.writeText(toText(result.cues, { timestamps }))
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch {
      speech.setNotice("This browser didn’t allow copying. Select the text and copy it instead.")
    }
  }

  const words = result ? result.cues.reduce((sum, cue) => sum + cue.text.split(/\s+/).filter(Boolean).length, 0) : 0

  return (
    <SpeechToolLayout
      route={route}
      aside={
        <SettingsPanel icon={<TextQuote className="size-5" aria-hidden="true" />} title="Transcribe">
          <WhisperSettings speech={speech} />
          <Note>{LENGTH_NOTE} Video files work too: their sound is transcribed.</Note>
          <div className="mt-6 space-y-3 border-t border-border pt-5">
            <RunControls speech={speech} verb={result ? "Transcribe again" : "Transcribe"} disabled={!file} onRun={() => void start()} />
            {!file && <p className="text-[11px] leading-5 text-muted-foreground">Add a recording to start.</p>}
            <SpeechNotes speech={speech} />
            <PrivacyNote>Your recording is transcribed in this browser tab and never uploaded. Only the model is downloaded, once, after you agree.</PrivacyNote>
          </div>
        </SettingsPanel>
      }
    >
      <div className="min-w-0 space-y-5">
        <Panel id="recording-heading" title="Recording"
          detail={file ? `${file.name} · ${formatBytes(file.size)}` : "MP3, WAV, M4A, OGG, Opus, FLAC, or a video (MP4, WebM)."}
          actions={file ? <FileActions noun="recording" disabled={busy} onRemove={() => { setFile(null); setResult(null) }} onReplace={picker.choose} /> : undefined}>
          {picker.input}
          {!file ? (
            <DropZone title="Drop a recording here" hint="or choose one from this device. It’s transcribed in this tab; nothing is uploaded." action="Choose a recording" onChoose={picker.choose} onFiles={picker.take} />
          ) : speech.run ? (
            <LiveTranscript run={speech.run} />
          ) : result ? (
            <TranscriptView result={result} timestamps={timestamps} />
          ) : (
            <div className="flex min-h-40 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border p-6 text-center">
              <FileAudio className="size-5 text-muted-foreground" aria-hidden="true" />
              <p className="max-w-xs text-[11px] leading-5 text-muted-foreground">Choose the model and language, then press Transcribe. The transcript shows here with timestamps.</p>
            </div>
          )}
        </Panel>

        {result && !speech.run && (
          <Panel id="export-heading" title="Copy or download"
            detail={`${result.cues.length} segment${result.cues.length === 1 ? "" : "s"} · ${words.toLocaleString("en-US")} words · ${formatClock(result.duration)} · ${result.model} · ${languageName(result.language)}${result.detected ? " (detected)" : ""}${result.task === "translate" ? " → English" : ""}`}>
            <div className="space-y-4">
              <Toggle label="Timestamps in TXT and copy" description="Starts each line with its time, like [1:05]. SRT, VTT and JSON always have them." checked={timestamps} onChange={setTimestamps} />
              <div className="flex flex-wrap gap-2">
                <ActionButton size="md" onClick={() => void copy()} disabled={!result.cues.length}>{copied ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />} {copied ? "Copied" : "Copy text"}</ActionButton>
                {FORMATS.map((format) => (
                  <ActionButton key={format.id} tone="secondary" size="md" onClick={() => save(format.id)} disabled={!result.cues.length}><Download className="size-4" aria-hidden="true" /> {format.label}</ActionButton>
                ))}
              </div>
            </div>
          </Panel>
        )}
      </div>
      <ConsentDialog request={speech.consent} />
    </SpeechToolLayout>
  )
}

function TranscriptView({ result, timestamps }: { result: Saved; timestamps: boolean }) {
  if (!result.cues.length) {
    return <p className="rounded-2xl border border-dashed border-border p-6 text-center text-[11px] leading-5 text-muted-foreground" data-testid="transcript-empty">No speech was heard in this recording.</p>
  }
  return (
    <ol className="max-h-[min(60vh,560px)] space-y-1 overflow-y-auto pr-1" aria-label="Transcript" data-testid="transcript">
      {result.cues.map((cue, index) => (
        <li key={index} className="grid grid-cols-[auto_minmax(0,1fr)] gap-3 rounded-xl px-2 py-1.5 text-[13px] leading-6 hover:bg-accent/40">
          <span className={timestamps ? "pt-0.5 font-mono text-[11px] text-muted-foreground tabular-nums" : "sr-only"}>{formatClock(cue.start)}</span>
          <span className="min-w-0 break-words">{cue.text}</span>
        </li>
      ))}
    </ol>
  )
}
