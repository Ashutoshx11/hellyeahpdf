"use client"

import * as React from "react"
import { FileAudio, Replace, ShieldCheck, Trash2 } from "lucide-react"

import { ActionButton, ActionLabel } from "@/components/ui/action-button"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { cn } from "@/lib/utils"
import { HalftoneField } from "@/components/ui/halftone"
import { ToolPage, InspectorPanel, InspectorHeader } from "@/components/workspace/page-layout"

/** Layout and small controls the speech tools share, matching the image tools' look. */

export function SpeechToolLayout({ route, children, aside, badge = "Recordings never leave this device" }: { route: WorkspaceRoute; children: React.ReactNode; aside: React.ReactNode; badge?: string }) {
  return (
    // Laid out by the width the page really has (the sidebar can take a lot of it), not the window's.
    <ToolPage eyebrow={route.section} title={route.title} description={route.description} privacy={badge}>
      <div className="mt-8 grid gap-5 @4xl:grid-cols-[minmax(0,1fr)_310px]">
        {children}
        {aside}
      </div>
    </ToolPage>
  )
}

export function SettingsPanel({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <InspectorPanel aria-label={`${title} settings`}>
      <InspectorHeader icon={icon} eyebrow="Settings" title={title} />
      <div className="mt-5 space-y-5">{children}</div>
    </InspectorPanel>
  )
}

/** The main card: a heading row with optional actions, then its body. */
export function Panel({ id, title, detail, actions, children, className }: { id: string; title: string; detail?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("placeholder-panel flex min-w-0 flex-col overflow-hidden rounded-3xl", className)} aria-labelledby={id}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
        <div className="min-w-0 flex-1">
          <h2 id={id} className="text-[13px]/[18px] font-medium">{title}</h2>
          {detail && <div className="mt-1 truncate text-[12px]/[16px] text-muted-foreground">{detail}</div>}
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
      <div className="flex flex-1 flex-col p-3 sm:p-5">{children}</div>
    </section>
  )
}

export const labelClass = "text-[11px] font-medium tracking-[0.08em] text-muted-foreground uppercase"

export function Segmented<T extends string>({ label, value, options, onChange, disabled }: {
  label: string
  value: T
  options: { value: T; label: string; disabled?: boolean; title?: string }[]
  onChange: (value: T) => void
  disabled?: boolean
}) {
  return (
    <fieldset disabled={disabled}>
      <legend className={labelClass}>{label}</legend>
      <div className="mt-2 grid gap-1.5" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={value === option.value}
            disabled={option.disabled}
            title={option.title}
            onClick={() => onChange(option.value)}
            className={cn(
              "min-h-9 rounded-xl border px-2 text-[11px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40",
              value === option.value ? "border-primary/40 bg-primary/10 text-foreground" : "border-border bg-background/30 text-muted-foreground hover:text-foreground",
            )}
          >
            {option.label}
          </button>
        ))}
      </div>
    </fieldset>
  )
}

export function Slider({ label, value, min, max, step = 1, suffix = "", hint, onChange, disabled }: {
  label: string
  value: number
  min: number
  max: number
  step?: number
  suffix?: string
  hint?: string
  onChange: (value: number) => void
  disabled?: boolean
}) {
  const id = React.useId()
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className={labelClass}>{label}</label>
        <span className="font-mono text-[11px] text-foreground tabular-nums">{value}{suffix}</span>
      </div>
      <input id={id} type="range" min={min} max={max} step={step} value={value} disabled={disabled} onChange={(event) => onChange(Number(event.target.value))} className="mt-2.5 w-full accent-foreground disabled:opacity-40" />
      {hint && <p className="mt-1 text-[11px] leading-4 text-muted-foreground">{hint}</p>}
    </div>
  )
}

export function SelectField({ label, value, options, onChange, disabled }: { label: string; value: string; options: { value: string; label: string }[]; onChange: (value: string) => void; disabled?: boolean }) {
  const id = React.useId()
  return (
    <div>
      <label htmlFor={id} className={labelClass}>{label}</label>
      <select id={id} value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}
        className="mt-2 h-10 w-full rounded-xl border border-border bg-background/30 px-3 text-[12px]/[16px] text-foreground outline-none focus:border-primary disabled:opacity-40 dark:[color-scheme:dark]">
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </div>
  )
}

export function Toggle({ label, description, checked, onChange, disabled }: { label: string; description: string; checked: boolean; onChange: (checked: boolean) => void; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)} className="flex w-full items-center gap-3 rounded-xl border border-border bg-background/30 p-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40">
      <span className="min-w-0 flex-1"><span className="block text-[12px]/[16px] font-medium">{label}</span><span className="mt-1 block text-[11px] leading-4 text-muted-foreground">{description}</span></span>
      <span className={cn("relative h-5 w-9 shrink-0 rounded-full transition-colors", checked ? "bg-primary" : "bg-muted")}><span className={cn("absolute top-0.5 size-4 rounded-full shadow-sm transition-transform", checked ? "translate-x-[18px] bg-primary-foreground" : "translate-x-0.5 bg-white dark:bg-foreground/80")} /></span>
    </button>
  )
}

export function Note({ children, tone = "plain" }: { children: React.ReactNode; tone?: "plain" | "error" }) {
  return (
    <p className={cn("rounded-xl border px-3 py-2.5 text-[11px] leading-5", tone === "error" ? "border-destructive/20 bg-destructive/10 text-destructive" : "border-border bg-background/30 text-muted-foreground")} role={tone === "error" ? "alert" : undefined}>
      {children}
    </p>
  )
}

export function ProgressBar({ value, label, className }: { value: number; label: string; className?: string }) {
  const percent = Math.round(Math.min(1, Math.max(0, value)) * 100)
  return (
    <div className={cn("h-1 w-full overflow-hidden rounded-full bg-muted", className)} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
      <div className="progress-dither h-full bg-primary transition-[width] duration-300" style={{ width: `${percent}%` }} />
    </div>
  )
}

export function PrivacyNote({ children = "Everything happens in this browser tab. Your recording is never uploaded." }: { children?: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2 pt-1 text-[11px] leading-4 text-muted-foreground">
      <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
      <span>{children}</span>
    </div>
  )
}

/** The dashed drop target shown before a file is chosen. */
export function DropZone({ title, hint, action, onChoose, onFiles, icon }: { title: string; hint: string; action: string; onChoose: () => void; onFiles: (files: FileList) => void; icon?: React.ReactNode }) {
  const [dragging, setDragging] = React.useState(false)
  return (
    <button
      type="button"
      onClick={onChoose}
      onDragEnter={(event) => { event.preventDefault(); setDragging(true) }}
      onDragOver={(event) => event.preventDefault()}
      onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false) }}
      onDrop={(event) => { event.preventDefault(); setDragging(false); onFiles(event.dataTransfer.files) }}
      className={cn("group relative isolate flex overflow-hidden [&>:not(canvas)]:relative min-h-[300px] w-full flex-1 flex-col items-center justify-center rounded-2xl border border-dashed px-6 text-center transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-[340px]", dragging ? "border-foreground/50 bg-foreground/[0.02]" : "border-border bg-background/20 hover:border-foreground/30 hover:bg-foreground/[0.015]")}
      data-dragging={dragging || undefined}
    >
      <HalftoneField dragging={dragging} />
      <span className="flex size-16 items-center justify-center rounded-2xl border border-border bg-card text-muted-foreground shadow-sm group-data-[dragging]:-translate-y-1 group-data-[dragging]:scale-105 group-data-[dragging]:text-foreground transition-[color,transform] duration-300 group-hover:text-foreground">{icon ?? <FileAudio className="size-6" aria-hidden="true" />}</span>
      <span className="mt-5 text-base font-medium text-foreground">{title}</span>
      <span className="mt-2 max-w-sm text-[13px] leading-6 text-muted-foreground">{hint}</span>
      <ActionLabel className="mt-5">{action}</ActionLabel>
    </button>
  )
}

/**
 * A hidden file input plus the Replace / Remove buttons for the chosen file. An empty file is turned down when
 * it's added, with `rejected` saying why, rather than failing later when it's run.
 */
export function useFilePicker(accept: string, label: string, onFile: (file: File) => void) {
  const ref = React.useRef<HTMLInputElement>(null)
  const [rejected, setRejected] = React.useState<string | null>(null)
  const choose = React.useCallback(() => ref.current?.click(), [])
  const take = React.useCallback((list: FileList | null) => {
    const files = Array.from(list ?? [])
    if (!files.length) return
    const file = files.find((item) => item.size > 0)
    setRejected(file ? null : "That file is empty.")
    if (file) onFile(file)
  }, [onFile])
  const input = <input ref={ref} className="sr-only" type="file" accept={accept} aria-label={label} tabIndex={-1} onChange={(event) => { take(event.target.files); event.target.value = "" }} />
  return { choose, take, input, rejected }
}

export function FileActions({ onReplace, onRemove, disabled, noun }: { onReplace: () => void; onRemove: () => void; disabled?: boolean; noun: string }) {
  return (
    <>
      <ActionButton tone="secondary" size="md" onClick={onRemove} disabled={disabled} aria-label={`Remove ${noun}`}><Trash2 className="size-4" aria-hidden="true" /> Remove</ActionButton>
      <ActionButton tone="secondary" size="md" onClick={onReplace} disabled={disabled}><Replace className="size-4" aria-hidden="true" /> Replace</ActionButton>
    </>
  )
}

export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`
}

/** "talk.final.mp3" → "talk.final" */
export const stemOf = (name: string) => name.replace(/\.[^.]+$/, "") || "recording"

export const AUDIO_ACCEPT = "audio/*,.mp3,.wav,.m4a,.aac,.ogg,.oga,.opus,.flac,.weba"
export const VIDEO_ACCEPT = "video/*,.mp4,.m4v,.webm,.mov,.mkv"

/**
 * Plays a file in an <audio> or <video>: the object URL is made when the element mounts and revoked when it
 * unmounts or the file changes, so previews never leak memory.
 */
export function useBlobSource(ref: React.RefObject<HTMLMediaElement | null>, blob: Blob | null) {
  React.useEffect(() => {
    const element = ref.current
    if (!element || !blob) return
    const url = URL.createObjectURL(blob)
    element.src = url
    return () => {
      element.removeAttribute("src")
      element.load()
      URL.revokeObjectURL(url)
    }
  }, [ref, blob])
}

/**
 * The chosen recording before the tool has run: a player to check it's the right one, then what happens next. The
 * same look as the audio tools' preview, so every tool shows what it's working on.
 */
export function RecordingPreview({ file, hint, icon }: { file: File; hint: React.ReactNode; icon?: React.ReactNode }) {
  const audio = React.useRef<HTMLAudioElement>(null)
  useBlobSource(audio, file)
  return (
    <div className="flex flex-1 flex-col gap-4">
      <audio ref={audio} controls preload="metadata" className="w-full" aria-label={`Play ${file.name}`} data-testid="recording-preview" />
      <div className="flex min-h-40 flex-1 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border p-6 text-center">
        <span className="text-muted-foreground [&_svg]:size-5" aria-hidden="true">{icon ?? <FileAudio />}</span>
        <p className="max-w-xs text-[11px] leading-5 text-muted-foreground">{hint}</p>
      </div>
    </div>
  )
}
