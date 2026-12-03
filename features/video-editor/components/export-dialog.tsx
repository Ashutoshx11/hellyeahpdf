"use client"

import * as React from "react"
import { Download, LoaderCircle, Square, X } from "lucide-react"

import { Segmented } from "@/components/media-tools/controls"
import { ActionButton } from "@/components/ui/action-button"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import { detectMediaCapabilities } from "@/lib/media/capabilities"
import { formatBytes, formatTime } from "@/lib/media/model/formats"
import type { MediaCapabilities } from "@/lib/media/model/types"
import { cn } from "@/lib/utils"

import { FPS_CHOICES, type VideoProject } from "../model/document"
import { describeExport, exportBlocker, FORMATS, type ExportFormat, type ExportSettings } from "../model/export"
import { ExportCancelled, runExport, type ExportResult } from "../lib/exporter"
import type { MediaStore } from "../lib/media-store"

type Done = ExportResult & { file: File }

/** Export: format, size and frame rate, then a worker renders the timeline with progress and cancel. */
export function ExportDialog({ doc, media, onClose }: { doc: VideoProject; media: MediaStore; onClose: () => void }) {
  const [settings, setSettings] = React.useState<ExportSettings>(() => ({ format: "mp4", scale: 1, fps: doc.fps as ExportSettings["fps"] }))
  const [caps, setCaps] = React.useState<MediaCapabilities | null>(null)
  const [progress, setProgress] = React.useState<number | null>(null)
  const [done, setDone] = React.useState<Done | null>(null)
  const [message, setMessage] = React.useState<{ text: string; error?: boolean } | null>(null)
  const abort = React.useRef<AbortController | null>(null)
  const dialog = React.useRef<HTMLDivElement>(null)

  React.useEffect(() => {
    let live = true
    void detectMediaCapabilities().then((found) => { if (live) setCaps(found) })
    return () => { live = false; abort.current?.abort() }
  }, [])

  // Focus moves into the dialog, and back to what opened it (the Export button) when it closes.
  React.useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    dialog.current?.focus()
    return () => opener?.focus({ preventScroll: true })
  }, [])

  const summary = describeExport(doc, settings)
  const blocker = exportBlocker(settings.format, caps)
  const empty = summary.duration <= 0
  const working = progress !== null

  const change = (next: Partial<ExportSettings>) => { setSettings((current) => ({ ...current, ...next })); setDone(null); setMessage(null) }

  async function start() {
    if (working || blocker || empty) return
    const controller = (abort.current = new AbortController())
    setDone(null)
    setMessage(null)
    setProgress(0)
    try {
      const result = await runExport(doc, media.record(), settings, setProgress, controller.signal)
      setDone({ ...result, file: new File([result.blob], summary.name, { type: result.blob.type }) })
      setMessage({ text: "Exported. Download it below." })
    } catch (error) {
      if (error instanceof ExportCancelled) setMessage({ text: "Export cancelled. Nothing was saved." })
      else setMessage({ text: error instanceof Error ? error.message : String(error), error: true })
    } finally {
      abort.current = null
      setProgress(null)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4" onPointerDown={(event) => { if (event.target === event.currentTarget && !working) onClose() }}>
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-label="Export video"
        tabIndex={-1}
        onKeyDown={(event) => {
          if (event.key === "Escape" && !working) { event.stopPropagation(); onClose() }
          // Tab stays inside the dialog while it's open.
          if (event.key === "Tab") {
            const items = [...event.currentTarget.querySelectorAll<HTMLElement>("button:not(:disabled), [href], input:not(:disabled), select:not(:disabled)")]
            if (!items.length) return
            const first = items[0]
            const last = items[items.length - 1]
            if (event.shiftKey && (document.activeElement === first || document.activeElement === event.currentTarget)) { event.preventDefault(); last.focus() }
            else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
          }
        }}
        className="max-h-[100svh] w-full max-w-md overflow-y-auto rounded-t-2xl [&_fieldset_button]:min-h-11 @4xl:[&_fieldset_button]:min-h-9 border border-border bg-popover p-5 text-popover-foreground shadow-xl outline-none sm:rounded-2xl"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">Export video</h2>
          <button type="button" className="-mr-2 flex size-11 items-center justify-center rounded-lg text-muted-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-30" aria-label="Close export" disabled={working} onClick={onClose}><X className="size-4" aria-hidden="true" /></button>
        </div>
        <div className="mt-4 space-y-4">
          <Segmented<ExportFormat> label="Format" value={settings.format} options={(["mp4", "webm"] as const).map((format) => ({ value: format, label: `${FORMATS[format].label} (${FORMATS[format].detail})`, disabled: working, title: exportBlocker(format, caps) ?? undefined }))} onChange={(format) => change({ format })} />
          <Segmented label="Size" value={String(settings.scale)} options={[{ value: "1", label: `Full (${doc.width}×${doc.height})`, disabled: working }, { value: "0.5", label: "Half", disabled: working }]} onChange={(scale) => change({ scale: Number(scale) as 1 | 0.5 })} />
          <Segmented label="Frame rate" value={String(settings.fps)} options={FPS_CHOICES.map((fps) => ({ value: String(fps), label: `${fps}`, disabled: working }))} onChange={(fps) => change({ fps: Number(fps) as ExportSettings["fps"] })} />
          <p className="text-[11px] leading-4 text-muted-foreground" data-testid="export-summary">
            {empty ? "The timeline is empty." : `${summary.name} · ${summary.width}×${summary.height} · ${settings.fps} fps · ${formatTime(summary.duration, { tenths: true })} (${summary.frames} frames)`}
          </p>
          {blocker && caps && <p className="rounded-xl border border-destructive/20 bg-destructive/10 px-3 py-2 text-[11px] leading-4 text-destructive" role="alert" data-testid="export-blocker">{blocker}</p>}
          {working ? (
            <div className="space-y-2" aria-live="polite">
              <p className="flex justify-between text-[11px] text-muted-foreground"><span className="flex items-center gap-1.5"><LoaderCircle className="size-3 animate-spin" aria-hidden="true" /> Rendering frames</span><span className="tabular-nums" data-testid="export-progress">{Math.round(progress * 100)}%</span></p>
              <div className="h-1 w-full overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="Export progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
                <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${Math.round(progress * 100)}%` }} />
              </div>
              <ActionButton tone="secondary" className="w-full" onClick={() => abort.current?.abort()}><Square className="size-3.5" aria-hidden="true" /> Cancel export</ActionButton>
            </div>
          ) : (
            <ActionButton className="w-full" tone={done ? "secondary" : "primary"} disabled={Boolean(blocker) || empty} onClick={() => void start()}>
              {done ? "Export again" : `Export ${FORMATS[settings.format].label}`}
            </ActionButton>
          )}
          {message && <p className={cn("rounded-xl border px-3 py-2 text-[11px] leading-4", message.error ? "border-destructive/20 bg-destructive/10 text-destructive" : "border-border bg-background/30 text-muted-foreground")} role={message.error ? "alert" : "status"}>{message.text}</p>}
          {done && !working && (
            <div className="space-y-2">
              <p className="text-[11px] text-muted-foreground" data-testid="export-result">{done.width}×{done.height} · {formatTime(done.duration, { tenths: true })} · {formatBytes(done.file.size)}{done.hasAudio ? "" : " · no sound"}</p>
              <ActionButton className="w-full" onClick={() => downloadPdfArtifact(done.file, done.file.name)}><Download className="size-4" aria-hidden="true" /> Download {done.file.name}</ActionButton>
            </div>
          )}
          <p className="text-[10px] leading-4 text-muted-foreground">Rendered in this tab with the browser’s own encoders (WebCodecs). Nothing is uploaded.</p>
        </div>
      </div>
    </div>
  )
}
