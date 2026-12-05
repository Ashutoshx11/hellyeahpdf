"use client"

import * as React from "react"
import { Download, LoaderCircle, Square } from "lucide-react"

import { ActionButton } from "@/components/ui/action-button"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import { detectMediaCapabilities } from "@/lib/media/capabilities"
import { formatBytes, formatTime } from "@/lib/media/model/formats"
import type { MediaCapabilities } from "@/lib/media/model/types"
import { cn } from "@/lib/utils"

import { FPS_CHOICES, type VideoProject } from "../model/document"
import { describeExport, exportBlocker, exportSize, FORMATS, type ExportFormat, type ExportSettings } from "../model/export"
import { ExportCancelled, runExport, type ExportResult } from "../lib/exporter"
import type { MediaStore } from "../lib/media-store"
import { Choice, Dialog } from "./ui"

type Done = ExportResult & { file: File }

/** Export: format, size and frame rate, then a worker renders the timeline with progress and cancel. */
export function ExportDialog({ doc, media, onClose }: { doc: VideoProject; media: MediaStore; onClose: () => void }) {
  const [settings, setSettings] = React.useState<ExportSettings>(() => ({ format: "mp4", scale: 1, fps: doc.fps as ExportSettings["fps"] }))
  const [caps, setCaps] = React.useState<MediaCapabilities | null>(null)
  const [progress, setProgress] = React.useState<number | null>(null)
  const [done, setDone] = React.useState<Done | null>(null)
  const [message, setMessage] = React.useState<{ text: string; error?: boolean } | null>(null)
  const abort = React.useRef<AbortController | null>(null)

  React.useEffect(() => {
    let live = true
    void detectMediaCapabilities().then((found) => { if (live) setCaps(found) })
    return () => { live = false; abort.current?.abort() }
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

  const busy = <span className="flex items-center gap-1.5"><LoaderCircle className="size-3 animate-spin" aria-hidden="true" /> Rendering frames</span>
  return (
    <Dialog title="Export video" closeLabel="Close export" onClose={onClose} busy={working}
      footer={<p className="text-[11px] leading-4 text-muted-foreground">Rendered in this tab with the browser’s own encoders (WebCodecs). Nothing is uploaded.</p>}>
      <Choice<ExportFormat> size="dialog" label="Format" value={settings.format} disabled={working}
        options={(["mp4", "webm"] as const).map((format) => ({ value: format, label: FORMATS[format].label, title: exportBlocker(format, caps) ?? FORMATS[format].detail }))}
        onChange={(format) => change({ format })} />
      <Choice size="dialog" label="Size" value={String(settings.scale)} disabled={working}
        options={[{ value: "1", label: `Full · ${doc.width} × ${doc.height}` }, { value: "0.5", label: `Half · ${exportSize(doc, 0.5).width} × ${exportSize(doc, 0.5).height}` }]}
        onChange={(scale) => change({ scale: Number(scale) as 1 | 0.5 })} />
      <Choice size="dialog" label="Frame rate" value={String(settings.fps)} disabled={working}
        options={FPS_CHOICES.map((fps) => ({ value: String(fps), label: `${fps}` }))}
        onChange={(fps) => change({ fps: Number(fps) as ExportSettings["fps"] })} />
      <p className="text-[12px] leading-4 text-muted-foreground" data-testid="export-summary">
        {empty ? "The timeline is empty." : `${summary.name} · ${summary.width}×${summary.height} · ${settings.fps} fps · ${formatTime(summary.duration, { tenths: true })} (${summary.frames} frames) · ${FORMATS[settings.format].detail}`}
      </p>
      {blocker && caps && <p className="rounded-xl border border-destructive/20 bg-destructive/10 px-3 py-2 text-[12px] leading-4 text-destructive" role="alert" data-testid="export-blocker">{blocker}</p>}
      {working ? (
        <div className="space-y-2" aria-live="polite">
          <p className="flex justify-between text-[12px] text-muted-foreground">{busy}<span className="tabular-nums" data-testid="export-progress">{Math.round(progress * 100)}%</span></p>
          <div className="h-1 w-full overflow-hidden rounded-full bg-foreground/10" role="progressbar" aria-label="Export progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
            <div className="progress-dither h-full bg-foreground transition-[width] duration-200" style={{ width: `${Math.round(progress * 100)}%` }} />
          </div>
          <ActionButton tone="secondary" className="w-full" onClick={() => abort.current?.abort()}><Square className="size-3.5" aria-hidden="true" /> Cancel export</ActionButton>
        </div>
      ) : (
        <ActionButton className="w-full" tone={done ? "secondary" : "primary"} disabled={Boolean(blocker) || empty} onClick={() => void start()}>
          {done ? "Export again" : `Export ${FORMATS[settings.format].label}`}
        </ActionButton>
      )}
      {message && <p className={cn("rounded-xl border px-3 py-2 text-[12px] leading-4", message.error ? "border-destructive/20 bg-destructive/10 text-destructive" : "border-border bg-foreground/[0.03] text-muted-foreground")} role={message.error ? "alert" : "status"}>{message.text}</p>}
      {done && !working && (
        <div className="space-y-2">
          <p className="text-[12px] text-muted-foreground" data-testid="export-result">{done.width}×{done.height} · {formatTime(done.duration, { tenths: true })} · {formatBytes(done.file.size)}{done.hasAudio ? "" : " · no sound"}</p>
          <ActionButton className="w-full" onClick={() => downloadPdfArtifact(done.file, done.file.name)}><Download className="size-4" aria-hidden="true" /> Download {done.file.name}</ActionButton>
        </div>
      )}
    </Dialog>
  )
}
