"use client"

import * as React from "react"
import { Check, CircleAlert, Clapperboard, Cpu, Download, Film, LoaderCircle, LockKeyhole, ShieldCheck, Square, Trash2, Upload, X } from "lucide-react"

import { NumberField } from "@/components/media-tools/controls"
import { ActionButton, ActionLabel } from "@/components/ui/action-button"
import { codecLabel, formatBytes, formatTime, VIDEO_ACCEPT } from "@/lib/media/model/formats"
import { PATH_LABEL, STAGE_LABEL, type MediaPath, type TimeRange } from "@/lib/media/model/types"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { cn } from "@/lib/utils"

import type { VideoBatch, VideoItem } from "../hooks/use-video-batch"

/** The page frame every video tool shares: heading, privacy note, files on the left and settings on the right. */
export function VideoToolLayout({ route, children, aside }: { route: WorkspaceRoute; children: React.ReactNode; aside: React.ReactNode }) {
  return (
    // Laid out by the width the page really has (the sidebar can take a lot of it), not the window's.
    <div className="@container mx-auto min-h-full w-full max-w-[1180px] px-4 py-8 sm:px-7 md:py-16">
      <header className="flex flex-col gap-5 border-b border-border pb-8 @2xl:flex-row @2xl:items-end @2xl:justify-between">
        <div className="min-w-0">
          <p className="text-[11px] font-medium tracking-[0.1em] text-primary uppercase">{route.section}</p>
          <h1 className="mt-3 text-[clamp(32px,3.6vw,48px)] leading-[1.05] font-semibold tracking-[-0.055em] text-pretty text-foreground">{route.title}</h1>
          <p className="mt-3 max-w-xl text-sm leading-6 text-muted-foreground">{route.description}</p>
        </div>
        <span className="flex w-fit shrink-0 items-center gap-2 rounded-full border border-border bg-card/60 px-3 py-1.5 text-[11px] text-muted-foreground">
          <LockKeyhole className="size-3.5 text-primary" aria-hidden="true" /> Videos never leave this device
        </span>
      </header>
      <div className="mt-8 grid gap-5 @4xl:grid-cols-[minmax(0,1fr)_310px]">
        {children}
        {aside}
      </div>
    </div>
  )
}

/** Sets a media element's source to a blob, revoking the URL when the blob changes or the element goes. */
export function useBlobSource<T extends HTMLVideoElement | HTMLImageElement | HTMLAudioElement>(blob: Blob | undefined) {
  const ref = React.useRef<T>(null)
  React.useEffect(() => {
    const element = ref.current
    if (!element || !blob) return
    const url = URL.createObjectURL(blob)
    element.src = url
    return () => {
      element.removeAttribute("src")
      if (element instanceof HTMLMediaElement) element.load()
      URL.revokeObjectURL(url)
    }
  }, [blob])
  return ref
}

/** The probe found no video or audio it can read: the file's row says why, and no player is shown. */
export const unreadable = (item: VideoItem) => item.status === "failed" && !item.probe

/**
 * A player for the selected file. Browsers can't play every container (AVI, MKV with some codecs); the tools
 * still work on those, so the player says so rather than showing a broken frame.
 */
export function VideoPlayer({ file, label, playerRef, onTime }: { file: Blob; label: string; playerRef?: React.RefObject<HTMLVideoElement | null>; onTime?: (time: number) => void }) {
  const ref = useBlobSource<HTMLVideoElement>(file)
  const [broken, setBroken] = React.useState(false)
  React.useImperativeHandle(playerRef, () => ref.current!, [ref])
  return (
    <div className="relative overflow-hidden rounded-2xl border border-border bg-black/90">
      {broken && (
        <p className="flex aspect-video items-center justify-center gap-2 px-6 text-center text-xs leading-5 text-white/70">
          <Clapperboard className="size-4 shrink-0" aria-hidden="true" /> This browser can’t play this format here, but the tool can still process it.
        </p>
      )}
      <video
        ref={ref}
        controls
        playsInline
        preload="metadata"
        aria-label={label}
        onError={() => setBroken(true)}
        onTimeUpdate={(event) => onTime?.(event.currentTarget.currentTime)}
        onSeeked={(event) => onTime?.(event.currentTarget.currentTime)}
        className={cn("block max-h-[420px] w-full bg-black object-contain", broken && "hidden")}
      />
    </div>
  )
}

export function ProgressBar({ value, label, className }: { value: number; label: string; className?: string }) {
  const percent = Math.round(Math.min(1, Math.max(0, value)) * 100)
  return (
    <div className={cn("h-1 w-full overflow-hidden rounded-full bg-muted", className)} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
      <div className="h-full rounded-full bg-primary transition-[width] duration-300" style={{ width: `${percent}%` }} />
    </div>
  )
}

export function DropZone({ onChoose, onFiles }: { onChoose: () => void; onFiles: (files: FileList) => void }) {
  const [dragging, setDragging] = React.useState(false)
  return (
    <button
      type="button"
      onClick={onChoose}
      onDragEnter={(event) => { event.preventDefault(); setDragging(true) }}
      onDragOver={(event) => event.preventDefault()}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => { event.preventDefault(); setDragging(false); onFiles(event.dataTransfer.files) }}
      className={cn("group flex min-h-[320px] w-full flex-col items-center justify-center rounded-2xl border border-dashed px-6 text-center transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-[360px]", dragging ? "border-primary bg-primary/[0.07]" : "border-border bg-background/20 hover:border-primary/50 hover:bg-primary/[0.025]")}
    >
      <span className="flex size-16 items-center justify-center rounded-2xl border border-border bg-card text-muted-foreground shadow-sm group-hover:text-primary"><Film className="size-6" aria-hidden="true" /></span>
      <span className="mt-5 text-base font-medium text-foreground">Drop videos here</span>
      <span className="mt-2 max-w-sm text-sm leading-6 text-muted-foreground">or choose them from this device. They’re processed in this tab, one at a time.</span>
      <ActionLabel className="mt-5">Choose videos</ActionLabel>
    </button>
  )
}

/** "12.4 MB · 0:42 · 1920×1080 · H.264". */
export function describeVideo(item: VideoItem) {
  const probe = item.probe
  if (!probe) return formatBytes(item.file.size)
  const parts = [formatBytes(item.file.size), formatTime(probe.duration)]
  if (probe.video) parts.push(`${probe.video.width}×${probe.video.height}`, codecLabel(probe.video.codec))
  else if (probe.audio) parts.push(`${codecLabel(probe.audio.codec)} audio`)
  return parts.join(" · ")
}

export function PathTag({ path }: { path?: MediaPath }) {
  if (!path) return null
  return <span className="ml-1 inline-flex items-center gap-1 rounded-md border border-border px-1.5 py-px text-[10px] text-muted-foreground" data-path={path}><Cpu className="size-2.5" aria-hidden="true" />{PATH_LABEL[path]}</span>
}

type PanelProps = {
  batch: VideoBatch
  heading: string
  /** Under the player, such as the scrubber or the range for the selected file. */
  controls?: (item: VideoItem) => React.ReactNode
  /** What a finished file shows below the player, such as the GIF or the frames. */
  result?: (item: VideoItem) => React.ReactNode
  /** The result line for a finished file. */
  detail: (item: VideoItem) => React.ReactNode
  workingLabel: string
  playerRef?: React.RefObject<HTMLVideoElement | null>
  onTime?: (time: number) => void
  /** Replaces the plain player once the selected file has been read (the editing tools draw over the video). */
  preview?: (item: VideoItem) => React.ReactNode
}

/** The drop zone, then the selected file's player and the list of files with their status. */
export function VideoFilesPanel({ batch, heading, controls, result, detail, workingLabel, playerRef, onTime, preview }: PanelProps) {
  const inputRef = React.useRef<HTMLInputElement>(null)
  const { items, running, selected } = batch
  const total = items.reduce((sum, item) => sum + item.file.size, 0)
  const choose = () => inputRef.current?.click()

  return (
    <section
      className="placeholder-panel min-w-0 overflow-hidden rounded-3xl"
      aria-labelledby="video-files-heading"
      onDragOver={(event) => { if (items.length) event.preventDefault() }}
      onDrop={(event) => { if (items.length) { event.preventDefault(); if (!running) batch.add(event.dataTransfer.files) } }}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
        <div className="min-w-0">
          <h2 id="video-files-heading" className="text-sm font-medium">{heading}</h2>
          <p className="mt-1 text-xs text-muted-foreground">{items.length ? `${items.length} video${items.length === 1 ? "" : "s"} · ${formatBytes(total)}` : "MP4, MOV, WebM, MKV, AVI and more."}</p>
        </div>
        {items.length > 0 && (
          <div className="flex gap-2">
            <ActionButton tone="secondary" size="md" onClick={batch.clear} disabled={running} aria-label="Remove all videos"><X className="size-4" aria-hidden="true" /> Clear</ActionButton>
            <ActionButton tone="secondary" size="md" onClick={choose} disabled={running}><Upload className="size-4" aria-hidden="true" /> Add videos</ActionButton>
          </div>
        )}
      </div>
      <input ref={inputRef} className="sr-only" type="file" accept={VIDEO_ACCEPT} multiple aria-label="Choose videos" tabIndex={-1} onChange={(event) => { if (event.target.files) batch.add(event.target.files); event.target.value = "" }} />

      {items.length === 0 ? (
        <div className="p-4 sm:p-5">
          <DropZone onChoose={choose} onFiles={(files) => { if (!running) batch.add(files) }} />
        </div>
      ) : (
        <div className="space-y-4 p-3 sm:p-5">
          {selected && (
            <div className="space-y-3">
              {preview && selected.probe?.video
                ? <React.Fragment key={selected.id}>{preview(selected)}</React.Fragment>
                : !unreadable(selected) && <VideoPlayer key={selected.id} file={selected.file} label={`Preview of ${selected.file.name}`} playerRef={playerRef} onTime={onTime} />}
              {selected.probe && controls?.(selected)}
              {selected.status === "done" && result?.(selected)}
            </div>
          )}
          <ol className="space-y-2" aria-label="Videos">
            {items.map((item) => {
              const isSelected = item.id === selected?.id
              return (
                <li key={item.id} data-video-status={item.status} data-video-name={item.file.name} className={cn("flex items-center gap-2 rounded-2xl border bg-card p-2.5 shadow-sm sm:gap-3 sm:p-3", isSelected && items.length > 1 ? "border-primary/50 ring-1 ring-primary/30" : "border-border")}>
                  <button type="button" aria-pressed={isSelected} aria-label={`Preview ${item.file.name}`} onClick={() => batch.select(item.id)} className="flex min-w-0 flex-1 items-center gap-3 rounded-xl text-left outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <span className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-border bg-muted/40 text-muted-foreground"><Film className="size-[18px]" aria-hidden="true" /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{item.file.name}</span>
                      <RowStatus item={item} detail={detail} workingLabel={workingLabel} />
                    </span>
                  </button>
                  {item.status === "done" && item.output && (
                    <button type="button" aria-label={`Download ${item.output.name}`} title={`Download ${item.output.name}`} onClick={() => batch.download(item.output!)} className="flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"><Download className="size-3.5" aria-hidden="true" /></button>
                  )}
                  <button type="button" aria-label={`Remove ${item.file.name}`} title="Remove" disabled={running} onClick={() => batch.remove(item.id)} className="flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-25"><Trash2 className="size-3.5" aria-hidden="true" /></button>
                </li>
              )
            })}
          </ol>
        </div>
      )}
    </section>
  )
}

function RowStatus({ item, detail, workingLabel }: { item: VideoItem; detail: PanelProps["detail"]; workingLabel: string }) {
  if (item.status === "working" || item.status === "probing") {
    const label = item.stage === "loading-engine" ? "Loading compatibility engine" : item.status === "probing" ? "Reading" : item.stage === "processing" ? workingLabel : STAGE_LABEL[item.stage ?? "reading"]
    return (
      <span className="mt-1.5 flex items-center gap-2 text-[11px] text-muted-foreground">
        <LoaderCircle className="size-3 shrink-0 animate-spin" aria-hidden="true" />
        <span className="shrink-0">{label}</span>
        {(item.status === "working" || item.stage === "loading-engine") && <ProgressBar value={item.progress} label={`${label} ${item.file.name}`} className="max-w-40" />}
      </span>
    )
  }
  if (item.status === "failed") {
    return <span className="mt-0.5 flex items-start gap-1 text-[11px] leading-4 text-destructive" role="status"><CircleAlert className="mt-0.5 size-3 shrink-0" aria-hidden="true" /> {item.error}</span>
  }
  if (item.status === "done") {
    return <span className="mt-0.5 flex items-start gap-1 text-[11px] leading-4 text-muted-foreground"><Check className="mt-0.5 size-3 shrink-0 text-primary" aria-hidden="true" /> <span className="min-w-0">{detail(item)} <PathTag path={item.path} /></span></span>
  }
  return <span className="mt-0.5 block truncate text-[11px] leading-4 text-muted-foreground">{describeVideo(item)}</span>
}

/** Start and end for the selected file, with buttons that take the player's current time. */
export function RangeFields({ range, duration, onChange, playerRef, disabled }: {
  range: { start: number; end: number }
  duration: number
  onChange: (range: TimeRange) => void
  playerRef: React.RefObject<HTMLVideoElement | null>
  disabled?: boolean
}) {
  const now = () => Math.round((playerRef.current?.currentTime ?? 0) * 10) / 10
  return (
    <fieldset disabled={disabled} className="grid gap-3 rounded-2xl border border-border bg-card/60 p-3 @lg:grid-cols-2">
      <legend className="sr-only">Part of the video</legend>
      <div className="min-w-0">
        <NumberField label="Start (seconds)" value={range.start} min={0} max={Math.max(0, duration - 0.1)} step={0.1} onChange={(start) => onChange({ start: start ?? 0, end: range.end })} />
        <button type="button" onClick={() => onChange({ start: now(), end: Math.max(range.end, now() + 0.1) })} className="mt-1.5 text-[11px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">Start at player position</button>
      </div>
      <div className="min-w-0">
        <NumberField label="End (seconds)" value={range.end} min={0.1} max={duration} step={0.1} onChange={(end) => onChange({ start: range.start, end: end ?? duration })} />
        <button type="button" onClick={() => onChange({ start: Math.min(range.start, Math.max(0, now() - 0.1)), end: now() })} className="mt-1.5 text-[11px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">End at player position</button>
      </div>
      <p className="text-[11px] text-muted-foreground @lg:col-span-2">{formatTime(range.start, { tenths: true })} – {formatTime(range.end, { tenths: true })} · {(range.end - range.start).toFixed(1)} s of {formatTime(duration)}</p>
    </fieldset>
  )
}

type ActionsProps = {
  batch: VideoBatch
  /** "Compress", "Convert"… */
  verb: string
  workingVerb: string
  onRun: () => void
  zipName: string
  summary?: React.ReactNode
  disabled?: boolean
}

/** Run, cancel, overall progress and downloads, at the bottom of the settings panel. */
export function BatchActions({ batch, verb, workingVerb, onRun, zipName, summary, disabled }: ActionsProps) {
  const { items, running, finished, notice, zipping, outputs } = batch
  const runnable = items.filter((item) => (item.status === "ready" || item.status === "failed") && item.probe).length
  const probing = items.some((item) => item.status === "probing")
  const onlyFailed = runnable > 0 && items.every((item) => item.status === "done" || item.status === "failed" || !item.probe)
  const working = items.find((item) => item.status === "working")
  const queueTotal = running ? items.filter((item) => item.status === "working" || item.status === "ready").length + items.filter((item) => item.status === "done" || item.status === "failed").length : 0
  const settled = items.filter((item) => item.status === "done" || item.status === "failed").length
  const overall = queueTotal ? (settled + (working?.stage === "processing" ? working.progress : 0)) / queueTotal : 0

  return (
    <div className="mt-6 space-y-3 border-t border-border pt-5">
      {summary}
      {running ? (
        <>
          <div className="space-y-2" aria-live="polite">
            <p className="flex items-center justify-between text-[11px] text-muted-foreground"><span>{workingVerb} video {Math.min(queueTotal, settled + 1)} of {queueTotal}</span><span className="tabular-nums">{Math.round(overall * 100)}%</span></p>
            <ProgressBar value={overall} label="Overall progress" />
          </div>
          <ActionButton tone="secondary" onClick={batch.cancel} className="w-full"><Square className="size-3.5" aria-hidden="true" /> Cancel</ActionButton>
        </>
      ) : runnable > 0 ? (
        <ActionButton tone={onlyFailed && finished.length ? "secondary" : "primary"} onClick={onRun} disabled={disabled || probing} className="w-full">
          {onlyFailed ? "Retry" : verb} {runnable} video{runnable === 1 ? "" : "s"}
        </ActionButton>
      ) : probing ? (
        <ActionButton tone="primary" disabled className="w-full"><LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> Reading videos</ActionButton>
      ) : null}
      {!running && outputs.length > 0 && (
        <ActionButton tone={runnable > 0 && !onlyFailed ? "secondary" : "primary"} onClick={() => void batch.downloadZip(outputs, zipName)} disabled={zipping} className="w-full">
          {zipping ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : <Download className="size-4" aria-hidden="true" />}
          {outputs.length > 1 ? `Download all ${outputs.length} (ZIP)` : "Download"}
        </ActionButton>
      )}
      {!items.length && <p className="text-[11px] leading-5 text-muted-foreground">Add videos to start.</p>}
      {notice && <p className={cn("rounded-xl border px-3 py-2.5 text-[11px] leading-4", notice.tone === "error" ? "border-destructive/20 bg-destructive/10 text-destructive" : "border-border bg-background/30 text-muted-foreground")} role={notice.tone === "error" ? "alert" : "status"}>{notice.text}</p>}
      <div className="flex items-start gap-2 pt-1 text-[10px] leading-4 text-muted-foreground">
        <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
        Everything happens in this browser tab. Nothing is uploaded.
      </div>
    </div>
  )
}

/** The settings card on the right. */
export function SettingsPanel({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <aside className="h-fit min-w-0 rounded-3xl border border-border bg-card/70 p-5 shadow-sm" aria-label={`${title} settings`}>
      <div className="flex items-center gap-3">
        <span className="flex size-10 items-center justify-center rounded-2xl bg-primary/10 text-primary">{icon}</span>
        <h2 className="text-base font-semibold">{title}</h2>
      </div>
      <div className="mt-5 space-y-5">{children}</div>
    </aside>
  )
}

/** Which engine the chosen output uses in this browser, and why when it's the fallback. */
export function EngineNote({ path, reason }: { path: MediaPath | null; reason: string }) {
  return (
    <p className="flex items-start gap-2 rounded-xl border border-border bg-background/30 px-3 py-2.5 text-[11px] leading-5 text-muted-foreground" data-testid="engine-note">
      <Cpu className="mt-1 size-3 shrink-0" aria-hidden="true" />
      <span>{path ? <>Runs on <span className="font-medium text-foreground">{PATH_LABEL[path]}</span>{reason ? `. ${reason}` : " in this browser."}</> : reason}</span>
    </p>
  )
}
