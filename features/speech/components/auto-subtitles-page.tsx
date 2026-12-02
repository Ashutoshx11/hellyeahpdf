"use client"

import * as React from "react"
import { Captions, Combine, Download, Film, Minus, Plus, Scissors, Trash2, WrapText } from "lucide-react"

import { ActionButton } from "@/components/ui/action-button"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { cn } from "@/lib/utils"
import { useToolMemory } from "@/lib/workspace/tool-memory"

import {
  activeCueIndex, fitCues, formatTimestamp, LINE_LENGTH, mergeWithNext, NUDGE_SECONDS, nudgeCue, removeCue, setCueText, splitCue, toSrt, toVtt, wrapText, type Cue,
} from "@/lib/speech/model/cues"
import { languageName } from "@/lib/speech/model/whisper"
import { useTranscription, type Transcript } from "@/components/media-tools/use-transcription"
import { DropZone, FileActions, formatBytes, Note, Panel, PrivacyNote, SettingsPanel, Slider, SpeechToolLayout, stemOf, useBlobSource, useFilePicker, VIDEO_ACCEPT } from "./speech-ui"
import { ConsentDialog, LENGTH_NOTE, LiveTranscript, RunControls, SpeechNotes, WhisperSettings } from "./whisper-controls"

type Saved = Omit<Transcript, "cues"> & { source: string }

export function AutoSubtitlesPage({ route }: { route: WorkspaceRoute }) {
  const speech = useTranscription("auto-subtitles")
  const [file, setFile] = useToolMemory<File | null>("auto-subtitles:file", null)
  const [info, setInfo] = useToolMemory<Saved | null>("auto-subtitles:info", null)
  const [cues, setCues] = useToolMemory<Cue[]>("auto-subtitles:cues", [])
  const [maxChars, setMaxChars] = useToolMemory<number>("auto-subtitles:max-chars", LINE_LENGTH.default)
  const [time, setTime] = React.useState(0)
  const video = React.useRef<HTMLVideoElement>(null)
  const busy = speech.running || speech.consent !== null
  const duration = info?.duration ?? 0

  const picker = useFilePicker(VIDEO_ACCEPT, "Choose a video", (next) => {
    if (busy) return
    setFile(next)
    setInfo(null)
    setCues([])
    speech.setNotice(null)
  })

  async function start() {
    if (!file) return
    const transcript = await speech.transcribe(file)
    if (!transcript) return
    const { cues: found, ...rest } = transcript
    setInfo({ ...rest, source: file.name })
    setCues(fitCues(found, maxChars))
  }

  function save(format: "srt" | "vtt") {
    if (!info) return
    const body = format === "srt" ? toSrt(cues, { maxChars }) : toVtt(cues, { maxChars })
    downloadPdfArtifact(new Blob([body], { type: format === "srt" ? "application/x-subrip;charset=utf-8" : "text/vtt;charset=utf-8" }), `${stemOf(info.source)}.${format}`)
  }

  const seek = (seconds: number) => {
    if (video.current) video.current.currentTime = seconds
    setTime(seconds)
  }

  const active = activeCueIndex(cues, time)
  const tooLong = cues.filter((cue) => wrapText(cue.text, maxChars).length > 2).length

  return (
    <SpeechToolLayout
      route={route}
      badge="Videos never leave this device"
      aside={
        <SettingsPanel icon={<Captions className="size-5" aria-hidden="true" />} title="Subtitles">
          <WhisperSettings speech={speech} />
          <Slider label="Characters per line" value={maxChars} min={LINE_LENGTH.min} max={LINE_LENGTH.max} onChange={setMaxChars}
            hint="Lines wrap at this length in the preview and the files. 42 is the usual limit; two lines per cue." />
          {info && tooLong > 0 && (
            <ActionButton tone="secondary" size="md" className="w-full" disabled={busy} onClick={() => setCues((current) => fitCues(current, maxChars))}>
              <WrapText className="size-4" aria-hidden="true" /> Split {tooLong} cue{tooLong === 1 ? "" : "s"} over two lines
            </ActionButton>
          )}
          <Note>{LENGTH_NOTE}</Note>
          <div className="mt-6 space-y-3 border-t border-border pt-5">
            <RunControls speech={speech} verb={info ? "Make subtitles again" : "Make subtitles"} disabled={!file} onRun={() => void start()} />
            {info && !speech.run && (
              <div className="grid grid-cols-2 gap-2">
                <ActionButton tone="secondary" size="md" onClick={() => save("srt")} disabled={!cues.length}><Download className="size-4" aria-hidden="true" /> SRT</ActionButton>
                <ActionButton tone="secondary" size="md" onClick={() => save("vtt")} disabled={!cues.length}><Download className="size-4" aria-hidden="true" /> WebVTT</ActionButton>
              </div>
            )}
            {!file && <p className="text-[11px] leading-5 text-muted-foreground">Add a video to start.</p>}
            <SpeechNotes speech={speech} />
            <p className="rounded-xl border border-dashed border-border px-3 py-2.5 text-[11px] leading-4 text-muted-foreground" data-testid="burn-in-planned">
              <span className="font-medium text-foreground">Burn captions into the video</span> · planned. For now, upload the SRT or WebVTT file alongside your video; YouTube, Vimeo and most players and editors accept them.
            </p>
            <PrivacyNote>The video’s sound is transcribed in this tab and never uploaded. Only the model is downloaded, once, after you agree.</PrivacyNote>
          </div>
        </SettingsPanel>
      }
    >
      <div className="min-w-0 space-y-5">
        <Panel id="video-heading" title="Video"
          detail={file ? `${file.name} · ${formatBytes(file.size)}` : "MP4 or WebM work in every modern browser; MOV and MKV where the browser can play them."}
          actions={file ? <FileActions noun="video" disabled={busy} onRemove={() => { setFile(null); setInfo(null); setCues([]) }} onReplace={picker.choose} /> : undefined}>
          {picker.input}
          {!file ? (
            <DropZone title="Drop a video here" hint="or choose one from this device. Its speech becomes captions you can edit; nothing is uploaded." action="Choose a video" onChoose={picker.choose} onFiles={picker.take} icon={<Film className="size-6" aria-hidden="true" />} />
          ) : (
            <VideoPreview key={`${file.name}-${file.size}-${file.lastModified}`} file={file} videoRef={video} caption={active >= 0 ? wrapText(cues[active].text, maxChars) : []} onTime={setTime} />
          )}
        </Panel>

        {speech.run ? (
          <LiveTranscript run={speech.run} />
        ) : info ? (
          <Panel id="cues-heading" title="Captions"
            detail={`${cues.length} cue${cues.length === 1 ? "" : "s"} · ${info.model} · ${languageName(info.language)}${info.detected ? " (detected)" : ""}${info.task === "translate" ? " → English" : ""}`}>
            {cues.length ? (
              <ol className="max-h-[min(70vh,720px)] space-y-2 overflow-y-auto pr-1" aria-label="Caption cues" data-testid="cue-list">
                {cues.map((cue, index) => (
                  <CueRow key={index} cue={cue} index={index} active={index === active} last={index === cues.length - 1} maxChars={maxChars}
                    onSeek={() => seek(cue.start + 0.001)}
                    onText={(text) => setCues((current) => setCueText(current, index, text))}
                    onNudge={(edge, delta) => setCues((current) => nudgeCue(current, index, edge, delta, duration || cue.end + 3600))}
                    onSplit={() => setCues((current) => splitCue(current, index))}
                    onMerge={() => setCues((current) => mergeWithNext(current, index))}
                    onRemove={() => setCues((current) => removeCue(current, index))} />
                ))}
              </ol>
            ) : (
              <p className="rounded-2xl border border-dashed border-border p-6 text-center text-[11px] leading-5 text-muted-foreground">No speech was heard in this video.</p>
            )}
          </Panel>
        ) : null}
      </div>
      <ConsentDialog request={speech.consent} />
    </SpeechToolLayout>
  )
}

function VideoPreview({ file, videoRef, caption, onTime }: { file: File; videoRef: React.RefObject<HTMLVideoElement | null>; caption: string[]; onTime: (seconds: number) => void }) {
  useBlobSource(videoRef, file)

  // timeupdate fires only a few times a second; follow playback every frame so captions change on time.
  React.useEffect(() => {
    const element = videoRef.current
    if (!element) return
    let frame = 0
    const tick = () => {
      onTime(element.currentTime)
      if (!element.paused) frame = requestAnimationFrame(tick)
    }
    const start = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(tick) }
    const once = () => onTime(element.currentTime)
    element.addEventListener("play", start)
    element.addEventListener("seeked", once)
    element.addEventListener("timeupdate", once)
    return () => {
      cancelAnimationFrame(frame)
      element.removeEventListener("play", start)
      element.removeEventListener("seeked", once)
      element.removeEventListener("timeupdate", once)
    }
  }, [videoRef, onTime])

  return (
    <div className="relative overflow-hidden rounded-2xl bg-black">
      <video ref={videoRef} controls playsInline preload="metadata" className="mx-auto block max-h-[min(55vh,520px)] w-full" aria-label={`Preview of ${file.name}`} data-testid="video-preview" />
      {caption.length > 0 && (
        <div className="pointer-events-none absolute inset-x-0 bottom-12 flex justify-center px-4" data-testid="caption-overlay">
          <p className="max-w-full rounded-md bg-black/75 px-2 py-1 text-center text-sm leading-snug font-medium text-white sm:text-base">
            {caption.map((line, index) => <span key={index} className="block break-words">{line}</span>)}
          </p>
        </div>
      )}
    </div>
  )
}

function CueRow({ cue, index, active, last, maxChars, onSeek, onText, onNudge, onSplit, onMerge, onRemove }: {
  cue: Cue
  index: number
  active: boolean
  last: boolean
  maxChars: number
  onSeek: () => void
  onText: (text: string) => void
  onNudge: (edge: "start" | "end", delta: number) => void
  onSplit: () => void
  onMerge: () => void
  onRemove: () => void
}) {
  const lines = wrapText(cue.text, maxChars)
  const over = lines.length > 2
  return (
    <li className={cn("rounded-2xl border bg-card p-3 shadow-sm", active ? "border-primary/50 ring-1 ring-primary/30" : "border-border")} data-cue={index + 1} aria-current={active || undefined}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <button type="button" onClick={onSeek} className="rounded-md text-[11px] font-medium text-muted-foreground tabular-nums hover:text-foreground" aria-label={`Play from cue ${index + 1}`}>#{index + 1}</button>
        <TimeNudge label="Start" value={cue.start} index={index} onNudge={(delta) => onNudge("start", delta)} />
        <TimeNudge label="End" value={cue.end} index={index} onNudge={(delta) => onNudge("end", delta)} />
        <div className="ml-auto flex gap-1">
          <IconButton label={`Split cue ${index + 1}`} onClick={onSplit}><Scissors className="size-3.5" aria-hidden="true" /></IconButton>
          <IconButton label={`Merge cue ${index + 1} with the next`} onClick={onMerge} disabled={last}><Combine className="size-3.5" aria-hidden="true" /></IconButton>
          <IconButton label={`Delete cue ${index + 1}`} onClick={onRemove} danger><Trash2 className="size-3.5" aria-hidden="true" /></IconButton>
        </div>
      </div>
      <textarea value={cue.text} onChange={(event) => onText(event.target.value)} rows={2} aria-label={`Text of cue ${index + 1}`}
        className="mt-2 w-full resize-y rounded-xl border border-border bg-background/30 px-3 py-2 text-sm leading-6 outline-none focus:border-primary" />
      {over && <p className="mt-1 text-[10px] leading-4 text-destructive">{lines.length} lines at {maxChars} characters; most players show two. Split it or shorten the text.</p>}
    </li>
  )
}

function TimeNudge({ label, value, index, onNudge }: { label: string; value: number; index: number; onNudge: (delta: number) => void }) {
  return (
    <span className="flex items-center gap-1 text-[11px]">
      <span className="text-muted-foreground">{label}</span>
      <IconButton label={`${label} of cue ${index + 1} earlier`} onClick={() => onNudge(-NUDGE_SECONDS)}><Minus className="size-3" aria-hidden="true" /></IconButton>
      <span className="font-mono tabular-nums" data-testid={`cue-${index + 1}-${label.toLowerCase()}`}>{formatTimestamp(value, ".").slice(3)}</span>
      <IconButton label={`${label} of cue ${index + 1} later`} onClick={() => onNudge(NUDGE_SECONDS)}><Plus className="size-3" aria-hidden="true" /></IconButton>
    </span>
  )
}

function IconButton({ label, onClick, children, disabled, danger }: { label: string; onClick: () => void; children: React.ReactNode; disabled?: boolean; danger?: boolean }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} disabled={disabled}
      className={cn("flex size-7 items-center justify-center rounded-lg text-muted-foreground disabled:opacity-25", danger ? "hover:bg-destructive/10 hover:text-destructive" : "hover:bg-accent hover:text-foreground")}>
      {children}
    </button>
  )
}
