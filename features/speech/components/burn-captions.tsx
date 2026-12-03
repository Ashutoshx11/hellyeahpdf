"use client"

import * as React from "react"
import { Download, Flame, Square } from "lucide-react"

import { ActionButton } from "@/components/ui/action-button"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import { detectMediaCapabilities } from "@/lib/media/capabilities"
import { MediaEngine } from "@/lib/media/engine"
import { CAPTION_FONT_SIZE, type CaptionStyle } from "@/lib/media/model/captions"
import { MediaCancelledError } from "@/lib/media/model/errors"
import type { MediaCapabilities } from "@/lib/media/model/types"

import { burnedName, burnJob, type BurnFormat } from "@/lib/speech/model/burn"
import { formatClock, type Cue } from "@/lib/speech/model/cues"
import { formatBytes, labelClass, Note, ProgressBar, Segmented, Slider, Toggle } from "./speech-ui"

type Burned = { blob: Blob; name: string; width: number; height: number; duration: number; key: string }

/**
 * Style controls and the Burn button: the media engine re-encodes the video with the cues drawn on every frame
 * (WebCodecs only). Progress, cancel and the result's download live here.
 */
export function BurnCaptions({ file, cues, maxChars, style, onStyle, format, onFormat, disabled }: {
  file: File
  cues: Cue[]
  maxChars: number
  style: CaptionStyle
  onStyle: (style: CaptionStyle) => void
  format: BurnFormat
  onFormat: (format: BurnFormat) => void
  disabled?: boolean
}) {
  const [caps, setCaps] = React.useState<MediaCapabilities | null>(null)
  const [progress, setProgress] = React.useState<{ label: string; value: number } | null>(null)
  const [result, setResult] = React.useState<Burned | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [notice, setNotice] = React.useState<string | null>(null)
  const engine = React.useRef<MediaEngine | null>(null)
  const running = progress !== null

  React.useEffect(() => {
    let live = true
    void detectMediaCapabilities().then((found) => live && setCaps(found))
    return () => { live = false }
  }, [])
  React.useEffect(() => () => engine.current?.dispose(), [])

  // What the last result was made from: it's offered only while nothing has changed since.
  const key = React.useMemo(() => JSON.stringify([file.name, file.size, file.lastModified, cues, maxChars, style, format]), [file, cues, maxChars, style, format])
  const current = result?.key === key ? result : null

  async function burn() {
    if (running) return
    setError(null)
    setNotice(null)
    setResult(null)
    setProgress({ label: "Reading the video", value: 0 })
    const media = (engine.current ??= new MediaEngine())
    try {
      const { probe } = await media.run(file, { kind: "probe" })
      if (!probe.video) throw new Error("This file has no video track, so there’s nothing to draw captions on.")
      const job = burnJob(cues, maxChars, style, format, probe)
      const made = await media.run(file, job, {
        onProgress: ({ stage, value }) => setProgress(stage === "processing" ? { label: "Drawing and encoding", value } : { label: stage === "loading-engine" ? "Loading" : "Reading the video", value: 0 }),
      })
      setResult({ blob: made.blob, name: burnedName(file.name, format), width: made.width, height: made.height, duration: made.duration, key })
    } catch (failure) {
      if (failure instanceof MediaCancelledError) setNotice("Stopped. No video was made.")
      else setError(failure instanceof Error && failure.message ? failure.message : "The captions couldn’t be burned in. Try again, or try a shorter video.")
    } finally {
      setProgress(null)
    }
  }

  function cancel() {
    engine.current?.dispose()
    engine.current = null
  }

  const unsupported = caps && (!caps.webcodecs || !caps.videoEncode.length)
  const encodable = (value: BurnFormat) => !caps || caps.videoEncode.includes(value === "mp4" ? "avc" : "vp9")
  const set = (change: Partial<CaptionStyle>) => onStyle({ ...style, ...change })
  const busy = running || disabled

  return (
    <section className="space-y-4 border-t border-border pt-5" aria-labelledby="burn-heading" data-testid="burn-captions">
      <div>
        <h3 id="burn-heading" className="flex items-center gap-2 text-[13px]/[18px] font-medium"><Flame className="size-4 text-primary" aria-hidden="true" /> Burn into the video</h3>
        <p className="mt-1 text-[11px] leading-4 text-muted-foreground">Draws the captions onto the picture, so they show everywhere, even where subtitle files aren’t supported. The preview shows the style.</p>
      </div>
      <Slider label="Text size" value={Math.round(style.fontSize * 1000) / 10} min={CAPTION_FONT_SIZE.min * 100} max={CAPTION_FONT_SIZE.max * 100} step={0.5} suffix="% of height"
        disabled={busy} onChange={(value) => set({ fontSize: value / 100 })} />
      <ColorField label="Text colour" value={style.color} disabled={busy} onChange={(color) => set({ color })} />
      <Toggle label="Background box" description={style.background ? "A dark box behind the text." : "No box: the text gets a dark outline."} checked={style.background} disabled={busy} onChange={(background) => set({ background })} />
      <Segmented label="Position" value={style.position} disabled={busy} onChange={(position) => set({ position })}
        options={[{ value: "bottom", label: "Bottom" }, { value: "top", label: "Top" }]} />
      <Segmented label="Format" value={format} disabled={busy} onChange={onFormat}
        options={[
          { value: "mp4", label: "MP4", disabled: !encodable("mp4"), title: encodable("mp4") ? "H.264 and AAC: plays everywhere" : "This browser can’t encode H.264" },
          { value: "webm", label: "WebM", disabled: !encodable("webm"), title: encodable("webm") ? "VP9 and Opus" : "This browser can’t encode VP9" },
        ]} />

      {unsupported ? (
        <Note tone="error">This browser can’t burn captions in: it needs WebCodecs video encoding, found in recent Chrome, Edge and Safari. The SRT and WebVTT files still work.</Note>
      ) : running ? (
        <div className="space-y-3">
          <div className="space-y-2" aria-live="polite">
            <p className="flex items-center justify-between gap-3 text-[11px] text-muted-foreground"><span className="truncate">{progress.label}</span><span className="tabular-nums">{Math.round(progress.value * 100)}%</span></p>
            <ProgressBar value={progress.value} label="Burning captions" />
          </div>
          <ActionButton tone="secondary" size="md" className="w-full" onClick={cancel}><Square className="size-3.5" aria-hidden="true" /> Cancel</ActionButton>
        </div>
      ) : (
        <ActionButton size="md" className="w-full" disabled={disabled || !cues.length || !encodable(format)} onClick={() => void burn()}>
          <Flame className="size-4" aria-hidden="true" /> {current ? "Burn again" : "Burn captions into video"}
        </ActionButton>
      )}
      {current && !running && (
        <div className="space-y-2 rounded-xl border border-border bg-background/30 p-3" data-testid="burn-result">
          <p className="text-[11px] leading-4 text-muted-foreground">{current.name} · {current.width}×{current.height} · {formatClock(current.duration)} · {formatBytes(current.blob.size)}</p>
          <ActionButton size="md" className="w-full" onClick={() => downloadPdfArtifact(current.blob, current.name)}>
            <Download className="size-4" aria-hidden="true" /> Download {format === "mp4" ? "MP4" : "WebM"}
          </ActionButton>
        </div>
      )}
      {error && <Note tone="error">{error}</Note>}
      {notice && <p className="rounded-xl border border-border bg-background/30 px-3 py-2.5 text-[11px] leading-4 text-muted-foreground" role="status">{notice}</p>}
    </section>
  )
}

function ColorField({ label, value, onChange, disabled }: { label: string; value: string; onChange: (value: string) => void; disabled?: boolean }) {
  const id = React.useId()
  const swatches = ["#ffffff", "#ffeb3b", "#00e5ff", "#000000"]
  return (
    <div>
      <label htmlFor={id} className={labelClass}>{label}</label>
      <div className="mt-2 flex items-center gap-2">
        <input id={id} type="color" value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}
          className="h-9 w-12 shrink-0 cursor-pointer rounded-lg border border-border bg-background/30 p-1 disabled:opacity-40" />
        <span className="font-mono text-[11px] text-muted-foreground uppercase tabular-nums">{value}</span>
        <div className="ml-auto flex gap-1.5">
          {swatches.map((swatch) => (
            <button key={swatch} type="button" disabled={disabled} aria-label={`Text colour ${swatch}`} aria-pressed={value === swatch} onClick={() => onChange(swatch)}
              className="size-6 rounded-full border border-border shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40 aria-pressed:ring-2 aria-pressed:ring-primary"
              style={{ background: swatch }} />
          ))}
        </div>
      </div>
    </div>
  )
}
