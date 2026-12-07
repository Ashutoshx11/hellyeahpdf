"use client"

import * as React from "react"
import { Cpu, Music, ShieldCheck } from "lucide-react"

import { ActionLabel } from "@/components/ui/action-button"
import { codecLabel, formatBytes, formatTime } from "@/lib/media/model/formats"
import { PATH_LABEL, type MediaPath, type MediaProbe } from "@/lib/media/model/types"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { cn } from "@/lib/utils"
import { HalftoneField } from "@/components/ui/halftone"
import { ToolPage, InspectorPanel, InspectorHeader } from "@/components/workspace/page-layout"

/** The page frame every audio tool shares: heading, privacy note, the work on the left and settings on the right. */
export function AudioToolLayout({ route, children, aside }: { route: WorkspaceRoute; children: React.ReactNode; aside: React.ReactNode }) {
  return (
    // Laid out by the width the page really has (the sidebar can take a lot of it), not the window's.
    <ToolPage eyebrow={route.section} title={route.title} description={route.description} privacy="Audio never leaves this device">
      <div className="mt-8 grid gap-5 @4xl:grid-cols-[minmax(0,1fr)_310px]">
        {children}
        {aside}
      </div>
    </ToolPage>
  )
}

/** Sets a media element's source to a blob, revoking the URL when the blob changes or the element goes. */
export function useBlobSource<T extends HTMLAudioElement>(blob: Blob | undefined) {
  const ref = React.useRef<T>(null)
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
  }, [blob])
  return ref
}

export function ProgressBar({ value, label, className }: { value: number; label: string; className?: string }) {
  const percent = Math.round(Math.min(1, Math.max(0, value)) * 100)
  return (
    <div className={cn("h-1 w-full overflow-hidden rounded-full bg-muted", className)} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
      <div className="progress-dither h-full bg-primary transition-[width] duration-300" style={{ width: `${percent}%` }} />
    </div>
  )
}

export function DropZone({ onChoose, onFiles, title, hint, button }: { onChoose: () => void; onFiles: (files: FileList) => void; title: string; hint: string; button: string }) {
  const [dragging, setDragging] = React.useState(false)
  return (
    <button data-drop-zone=""
      type="button"
      onClick={onChoose}
      onDragEnter={(event) => { event.preventDefault(); setDragging(true) }}
      onDragOver={(event) => event.preventDefault()}
      onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false) }}
      onDrop={(event) => { event.preventDefault(); setDragging(false); onFiles(event.dataTransfer.files) }}
      className={cn("group relative isolate flex overflow-hidden [&>:not(canvas)]:relative min-h-[300px] w-full flex-col items-center justify-center rounded-2xl border border-dashed px-6 text-center transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-[340px]", dragging ? "border-foreground/50 bg-foreground/[0.02]" : "border-border bg-background/20 hover:border-foreground/30 hover:bg-foreground/[0.015]")}
      data-dragging={dragging || undefined}
    >
      <HalftoneField dragging={dragging} />
      <span className="flex size-16 items-center justify-center rounded-2xl border border-border bg-card text-muted-foreground shadow-sm group-data-[dragging]:-translate-y-1 group-data-[dragging]:scale-105 group-data-[dragging]:text-foreground transition-[color,transform] duration-300 group-hover:text-foreground"><Music className="size-6" aria-hidden="true" /></span>
      <span className="mt-5 text-base font-medium text-foreground">{title}</span>
      <span className="mt-2 max-w-sm text-[13px] leading-6 text-muted-foreground">{hint}</span>
      <ActionLabel className="mt-5">{button}</ActionLabel>
    </button>
  )
}

/** "4.2 MB · 3:05 · MP3 · 44.1 kHz stereo". */
export function describeAudio(file: File, probe?: MediaProbe) {
  if (!probe) return formatBytes(file.size)
  const parts = [formatBytes(file.size), formatTime(probe.duration)]
  if (probe.audio) parts.push(codecLabel(probe.audio.codec), `${(probe.audio.sampleRate / 1000).toFixed(probe.audio.sampleRate % 1000 ? 1 : 0)} kHz ${probe.audio.channels === 1 ? "mono" : probe.audio.channels === 2 ? "stereo" : `${probe.audio.channels} ch`}`)
  if (probe.video) parts.push("video")
  return parts.join(" · ")
}

export function PathTag({ path }: { path?: MediaPath }) {
  if (!path) return null
  return <span className="ml-1 inline-flex items-center gap-1 rounded-md border border-border px-1.5 py-px text-[11px] text-muted-foreground" data-path={path}><Cpu className="size-2.5" aria-hidden="true" />{PATH_LABEL[path]}</span>
}

/** The settings card on the right. */
export function SettingsPanel({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <InspectorPanel aria-label={`${title} settings`}>
      <InspectorHeader icon={icon} eyebrow="Settings" title={title} />
      <div className="mt-5 space-y-5">{children}</div>
    </InspectorPanel>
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

export type Notice = { tone: "info" | "error"; text: string }

export function NoticeLine({ notice }: { notice: Notice | null }) {
  if (!notice) return null
  return <p className={cn("rounded-xl border px-3 py-2.5 text-[11px] leading-4", notice.tone === "error" ? "border-destructive/20 bg-destructive/10 text-destructive" : "border-border bg-background/30 text-muted-foreground")} role={notice.tone === "error" ? "alert" : "status"}>{notice.text}</p>
}

export function PrivacyLine() {
  return (
    <div className="flex items-start gap-2 pt-1 text-[11px] leading-4 text-muted-foreground">
      <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
      Everything happens in this browser tab. Nothing is uploaded.
    </div>
  )
}

/** A player for a finished file. */
export function AudioResult({ file, label }: { file: Blob; label: string }) {
  const ref = useBlobSource<HTMLAudioElement>(file)
  return <audio ref={ref} controls aria-label={label} className="w-full" />
}
