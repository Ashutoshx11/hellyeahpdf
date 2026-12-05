"use client"

import * as React from "react"
import { Captions, Combine, Download, FileText, Film, Minus, Plus, Scissors, Trash2, WrapText } from "lucide-react"

import { ActionButton } from "@/components/ui/action-button"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { cn } from "@/lib/utils"
import { useToolMemory } from "@/lib/workspace/tool-memory"
import { CAPTION_BOX_ALPHA, CAPTION_FONT_FAMILY, CAPTION_FONT_WEIGHT, DEFAULT_CAPTION_STYLE, type CaptionStyle } from "@/lib/media/model/captions"

import {
  activeCueIndex, fitCues, formatTimestamp, importSubtitles, LINE_LENGTH, mergeWithNext, NUDGE_SECONDS, nudgeCue, removeCue, setCueText, splitCue, toSrt, toVtt, wrapText, type Cue,
} from "@/lib/speech/model/cues"
import type { BurnFormat } from "@/lib/speech/model/burn"
import { languageName } from "@/lib/speech/model/whisper"
import { useTranscription, type Transcript } from "@/components/media-tools/use-transcription"
import { BurnCaptions } from "./burn-captions"
import { DropZone, FileActions, formatBytes, Note, Panel, PrivacyNote, SettingsPanel, Slider, SpeechToolLayout, stemOf, useBlobSource, useFilePicker, VIDEO_ACCEPT } from "./speech-ui"
import { ConsentDialog, LENGTH_NOTE, LiveTranscript, RunControls, SpeechNotes, WhisperSettings } from "./whisper-controls"

/** What the cues came from: a transcription, or a subtitle file that was opened (`imported` is its name). */
type Saved = Omit<Transcript, "cues"> & { source: string; imported?: string }

const SUBTITLE_ACCEPT = ".srt,.vtt,text/vtt,application/x-subrip"

export function AutoSubtitlesPage({ route }: { route: WorkspaceRoute }) {
  const speech = useTranscription("auto-subtitles")
  const [file, setFile] = useToolMemory<File | null>("auto-subtitles:file", null)
  const [info, setInfo] = useToolMemory<Saved | null>("auto-subtitles:info", null)
  const [cues, setCues] = useToolMemory<Cue[]>("auto-subtitles:cues", [])
  const [maxChars, setMaxChars] = useToolMemory<number>("auto-subtitles:max-chars", LINE_LENGTH.default)
  const [style, setStyle] = useToolMemory<CaptionStyle>("auto-subtitles:burn-style", DEFAULT_CAPTION_STYLE)
  const [format, setFormat] = useToolMemory<BurnFormat>("auto-subtitles:burn-format", "mp4")
  const [time, setTime] = React.useState(0)
  const [importError, setImportError] = React.useState<string | null>(null)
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

  async function openSubtitles(picked: File) {
    if (!file || busy) return
    setImportError(null)
    const found = picked.size > 5 * 1024 * 1024 ? [] : importSubtitles(await picked.text())
    if (!found.length) {
      setImportError(`“${picked.name}” has no captions this tool can read. Choose an SRT or WebVTT file.`)
      return
    }
    const length = video.current && Number.isFinite(video.current.duration) ? video.current.duration : found.at(-1)!.end
    setInfo({ model: "", language: "", detected: false, task: "transcribe", device: "wasm", duration: length, source: file.name, imported: picked.name })
    setCues(found)
    speech.setNotice(null)
  }

  const subtitles = useFilePicker(SUBTITLE_ACCEPT, "Choose a subtitle file", (picked) => void openSubtitles(picked))

  async function start() {
    if (!file) return
    const transcript = await speech.transcribe(file)
    if (!transcript) return
    const { cues: found, ...rest } = transcript
    setImportError(null)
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
            {file && !busy && (
              <ActionButton tone="secondary" size="md" className="w-full" onClick={subtitles.choose}>
                <FileText className="size-4" aria-hidden="true" /> Open SRT or WebVTT
              </ActionButton>
            )}
            {subtitles.input}
            {picker.rejected && <Note tone="error">{picker.rejected}</Note>}
            {importError && <Note tone="error">{importError}</Note>}
            {info && !speech.run && (
              <div className="grid grid-cols-2 gap-2">
                <ActionButton tone="secondary" size="md" onClick={() => save("srt")} disabled={!cues.length}><Download className="size-4" aria-hidden="true" /> SRT</ActionButton>
                <ActionButton tone="secondary" size="md" onClick={() => save("vtt")} disabled={!cues.length}><Download className="size-4" aria-hidden="true" /> WebVTT</ActionButton>
              </div>
            )}
            {!file && <p className="text-[11px] leading-5 text-muted-foreground">Add a video to start.</p>}
            <SpeechNotes speech={speech} />
            {file && info && !speech.run && cues.length > 0 && (
              <BurnCaptions file={file} cues={cues} maxChars={maxChars} style={style} onStyle={setStyle} format={format} onFormat={setFormat} disabled={busy} />
            )}
            <PrivacyNote>The video’s sound is transcribed in this tab and never uploaded. Only the model is downloaded, once, after you agree.</PrivacyNote>
          </div>
        </SettingsPanel>
      }
    >
      <div className="min-w-0 space-y-5">
        <Panel id="video-heading" title="Video"
          detail={file ? `${file.name} · ${formatBytes(file.size)}` : "MP4 or WebM work in every modern browser; MOV and MKV where the browser can play them."}
          actions={file ? <FileActions noun="video" disabled={busy} onRemove={() => { setFile(null); setInfo(null); setCues([]); setImportError(null) }} onReplace={picker.choose} /> : undefined}>
          {picker.input}
          {!file ? (
            <DropZone title="Drop a video here" hint="or choose one from this device. Its speech becomes captions you can edit; nothing is uploaded." action="Choose a video" onChoose={picker.choose} onFiles={picker.take} icon={<Film className="size-6" aria-hidden="true" />} />
          ) : (
            <VideoPreview key={`${file.name}-${file.size}-${file.lastModified}`} file={file} videoRef={video} caption={active >= 0 ? wrapText(cues[active].text, maxChars) : []} style={style} onTime={setTime} />
          )}
        </Panel>

        {speech.run ? (
          <LiveTranscript run={speech.run} />
        ) : info ? (
          <Panel id="cues-heading" title="Captions"
            detail={`${cues.length} cue${cues.length === 1 ? "" : "s"} · ${info.imported ? `from ${info.imported}` : `${info.model} · ${languageName(info.language)}${info.detected ? " (detected)" : ""}${info.task === "translate" ? " → English" : ""}`}`}>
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

function VideoPreview({ file, videoRef, caption, style, onTime }: { file: File; videoRef: React.RefObject<HTMLVideoElement | null>; caption: string[]; style: CaptionStyle; onTime: (seconds: number) => void }) {
  useBlobSource(videoRef, file)
  const picture = usePictureRect(videoRef)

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

  // The caption is drawn over the picture as the burned-in version will be: the same size, colour, box and place.
  const fontPx = Math.max(6, style.fontSize * (picture?.height ?? 0)) || 16
  return (
    <div className="relative overflow-hidden rounded-2xl bg-black">
      <video ref={videoRef} controls playsInline preload="metadata" className="mx-auto block max-h-[min(55vh,520px)] w-full" aria-label={`Preview of ${file.name}`} data-testid="video-preview" />
      {caption.length > 0 && (
        <div className="pointer-events-none absolute flex justify-center" data-testid="caption-overlay"
          style={picture ? { left: picture.x, top: picture.y, width: picture.width, height: picture.height } : { inset: 0 }}>
          <p className="absolute max-w-[90%] text-center break-words" data-position={style.position}
            style={{
              [style.position]: "6%",
              font: `${CAPTION_FONT_WEIGHT} ${fontPx}px/1.25 ${CAPTION_FONT_FAMILY}`,
              color: style.color,
              padding: style.background ? `${fontPx * 0.22}px ${fontPx * 0.45}px` : 0,
              background: style.background ? `rgba(0, 0, 0, ${CAPTION_BOX_ALPHA})` : "transparent",
              WebkitTextStroke: style.background ? undefined : `${Math.max(1, fontPx * 0.14)}px rgba(0, 0, 0, 0.9)`,
              paintOrder: "stroke fill",
            }}>
            {caption.map((line, index) => <span key={index} className="block">{line}</span>)}
          </p>
        </div>
      )}
    </div>
  )
}

/** Where the picture sits inside the <video> element (letterboxed to fit), in the element's pixels. */
function usePictureRect(videoRef: React.RefObject<HTMLVideoElement | null>) {
  const [rect, setRect] = React.useState<{ x: number; y: number; width: number; height: number } | null>(null)
  React.useEffect(() => {
    const element = videoRef.current
    if (!element) return
    const measure = () => {
      const boxWidth = element.clientWidth
      const boxHeight = element.clientHeight
      if (!element.videoWidth || !element.videoHeight || !boxWidth || !boxHeight) return setRect(null)
      const scale = Math.min(boxWidth / element.videoWidth, boxHeight / element.videoHeight)
      const width = element.videoWidth * scale
      const height = element.videoHeight * scale
      setRect({ x: element.offsetLeft + (boxWidth - width) / 2, y: element.offsetTop + (boxHeight - height) / 2, width, height })
    }
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    element.addEventListener("loadedmetadata", measure)
    element.addEventListener("resize", measure)
    measure()
    return () => {
      observer.disconnect()
      element.removeEventListener("loadedmetadata", measure)
      element.removeEventListener("resize", measure)
    }
  }, [videoRef])
  return rect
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
        className="mt-2 w-full resize-y rounded-xl border border-border bg-background/30 px-3 py-2 text-[13px] leading-6 outline-none focus:border-primary" />
      {over && <p className="mt-1 text-[11px] leading-4 text-destructive">{lines.length} lines at {maxChars} characters; most players show two. Split it or shorten the text.</p>}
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
