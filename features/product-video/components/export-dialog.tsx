"use client"

import * as React from "react"
import { Download, LoaderCircle, Square, X } from "lucide-react"

import { ActionButton } from "@/components/ui/action-button"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import { MediaCancelledError } from "@/lib/media/model/errors"
import { formatBytes } from "@/lib/media/model/formats"
import { MAX_GIF_SECONDS } from "@/lib/media/model/motion-render-types"
import { frameSize, type LaunchProject, type TypographyProject } from "@/lib/motion/project"
import { documentDuration } from "@/lib/motion/render"
import { cn } from "@/lib/utils"

import { exportSupport, exportVideo, gifAllowed, type ExportFormat, type ExportQuality, type ExportResult, type ExportSupport } from "../lib/export"
import type { MediaLibrary } from "../lib/media-library"
import { Choice, ProgressBar, clock } from "./ui"

type Done = ExportResult & { file: File }

const fileStem = (name: string) => name.trim().replace(/[\\/:*?"<>|]+/g, "").replace(/\s+/g, "-").toLowerCase() || "video"

/**
 * Export: MP4, WebM, GIF (short videos) and, for Animated Typography, WebM with a transparent background when the
 * browser's VP9 encoder can keep alpha. Drawn by the preview's renderer and encoded in a worker, with progress and
 * cancel.
 */
export function ExportDialog({ doc, library, onClose }: { doc: LaunchProject | TypographyProject; library: MediaLibrary; onClose: () => void }) {
  const [format, setFormat] = React.useState<ExportFormat>("mp4")
  const [quality, setQuality] = React.useState<ExportQuality>(1080)
  const [fps, setFps] = React.useState<30 | 60>(30)
  const [support, setSupport] = React.useState<ExportSupport | null>(null)
  const [progress, setProgress] = React.useState<{ value: number; label: string } | null>(null)
  const [done, setDone] = React.useState<Done | null>(null)
  const [message, setMessage] = React.useState<{ text: string; error?: boolean } | null>(null)
  const abort = React.useRef<AbortController | null>(null)
  const dialog = React.useRef<HTMLDivElement>(null)

  React.useEffect(() => {
    let live = true
    void exportSupport().then((found) => { if (live) setSupport(found) })
    return () => { live = false; abort.current?.abort() }
  }, [])

  React.useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    dialog.current?.focus()
    return () => opener?.focus({ preventScroll: true })
  }, [])

  const typography = doc.kind === "typography"
  const duration = documentDuration(doc)
  const gif = format === "gif"
  const size = frameSize(doc.aspect, gif ? Math.min(480, quality) : quality)
  const rate = gif ? 15 : fps
  const extension = gif ? "gif" : format === "mp4" ? "mp4" : "webm"
  const name = `${fileStem(doc.name)}${format === "webm-alpha" ? "-transparent" : ""}.${extension}`
  const working = progress !== null

  const blocker = !support ? "Checking what this browser can encode…"
    : format === "mp4" && !support.mp4 ? "This browser can’t encode H.264 or VP9 video, so it can’t make an MP4. Try a GIF or another browser."
    : format.startsWith("webm") && !support.webm ? "This browser can’t encode VP9 video. Try MP4."
    : format === "webm-alpha" && !support.alpha ? "This browser’s VP9 encoder can’t keep transparency. Use a recent Chrome or Edge, or export a normal WebM."
    : gif && !gifAllowed(doc) ? `GIFs are for short videos (up to ${MAX_GIF_SECONDS} s); this one is ${duration.toFixed(1)} s. Export MP4, or shorten it.`
    : !support.gif && gif ? "Exporting needs WebCodecs, which this browser doesn’t have."
    : null

  const reset = () => { setDone(null); setMessage(null) }

  async function start() {
    if (working || blocker || duration <= 0) return
    const controller = (abort.current = new AbortController())
    reset()
    setProgress({ value: 0, label: "Rendering frames" })
    try {
      // Transparent: the same document with no background drawn.
      const target = format === "webm-alpha" ? { ...doc, background: { ...doc.background, kind: "transparent" as const } } : doc
      const result = await exportVideo(target, library, { format, quality, fps }, ({ value, stage }) => {
        setProgress({ value, label: stage === "loading-engine" ? "Loading ffmpeg" : value > 0.6 && support?.mp4 === "ffmpeg" && format === "mp4" ? "Converting to MP4 with ffmpeg" : "Rendering frames" })
      }, controller.signal)
      const file = new File([result.blob], name, { type: result.blob.type || (gif ? "image/gif" : `video/${extension}`) })
      setDone({ ...result, file })
      setMessage({ text: result.path === "ffmpeg" ? "Exported. This browser has no H.264 encoder, so ffmpeg made the MP4." : "Exported. Download it below." })
    } catch (error) {
      if (error instanceof MediaCancelledError || controller.signal.aborted) setMessage({ text: "Export cancelled. Nothing was saved." })
      else setMessage({ text: error instanceof Error ? error.message : String(error), error: true })
    } finally {
      abort.current = null
      setProgress(null)
    }
  }

  const formats: { value: ExportFormat; label: string; title?: string; disabled?: boolean }[] = [
    { value: "mp4", label: "MP4", disabled: working },
    { value: "webm", label: "WebM", disabled: working },
    ...(typography ? [{ value: "webm-alpha" as const, label: "Transparent", title: "WebM (VP9) with an alpha channel, for overlaying in an editor", disabled: working }] : []),
    { value: "gif", label: "GIF", disabled: working },
  ]

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 backdrop-blur-[2px] sm:items-center sm:p-4" onPointerDown={(event) => { if (event.target === event.currentTarget && !working) onClose() }}>
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-label="Export video"
        tabIndex={-1}
        data-testid="export-dialog"
        onKeyDown={(event) => {
          if (event.key === "Escape" && !working) { event.stopPropagation(); onClose() }
          if (event.key === "Tab") {
            const items = [...event.currentTarget.querySelectorAll<HTMLElement>("button:not(:disabled), [href], input:not(:disabled), select:not(:disabled)")]
            if (!items.length) return
            const first = items[0]
            const last = items[items.length - 1]
            if (event.shiftKey && (document.activeElement === first || document.activeElement === event.currentTarget)) { event.preventDefault(); last.focus() }
            else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
          }
        }}
        className="@container max-h-[100svh] w-full max-w-md overflow-y-auto rounded-t-2xl border border-border bg-popover p-5 text-popover-foreground shadow-2xl outline-none sm:rounded-2xl"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">Export</h2>
          <button type="button" className="-mr-2 flex size-11 items-center justify-center rounded-lg text-muted-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-30" aria-label="Close export" disabled={working} onClick={onClose}><X className="size-4" aria-hidden="true" /></button>
        </div>
        <div className="mt-4 space-y-4">
          <Choice<ExportFormat> label="Format" value={format} onChange={(value) => { setFormat(value); reset() }} options={formats} />
          {format === "webm-alpha" && (
            <p className="text-[11px] leading-4 text-muted-foreground" data-testid="alpha-support">
              {!support ? "Checking for transparent video support…" : support.alpha ? "Supported here: VP9 with an alpha channel. The background is left out; drop the file over footage in your editor." : "Not supported in this browser: its VP9 encoder can’t keep an alpha channel."}
            </p>
          )}
          {!gif && (
            <>
              <Choice<ExportQuality> label="Resolution" value={quality} onChange={(value) => { setQuality(value); reset() }} options={[{ value: 1080, label: "1080p", disabled: working }, { value: 720, label: "720p", disabled: working }]} />
              <Choice<30 | 60> label="Frame rate" value={fps} onChange={(value) => { setFps(value); reset() }} options={[{ value: 30, label: "30 fps", disabled: working }, { value: 60, label: "60 fps", disabled: working }]} />
            </>
          )}
          <p className="font-mono text-[11px] leading-4 text-muted-foreground tabular-nums" data-testid="export-summary">
            {name} · {size.width}×{size.height} · {rate} fps · {clock(duration)}{!typography && (doc as LaunchProject).music && !gif ? " · with music" : ""}
          </p>
          {blocker && support && <p className="rounded-xl border border-destructive/20 bg-destructive/10 px-3 py-2 text-[11px] leading-4 text-destructive" role="alert" data-testid="export-blocker">{blocker}</p>}
          {format === "mp4" && support?.mp4 === "ffmpeg" && <p className="text-[11px] leading-4 text-muted-foreground">This browser has no H.264 encoder, so the video is rendered as WebM and converted to MP4 by ffmpeg.wasm (about 10 MB, downloaded once).</p>}
          {working ? (
            <div className="space-y-2" aria-live="polite">
              <p className="flex justify-between text-[11px] text-muted-foreground"><span className="flex items-center gap-1.5"><LoaderCircle className="size-3 animate-spin" aria-hidden="true" /> {progress.label}</span><span className="tabular-nums" data-testid="export-progress">{Math.round(progress.value * 100)}%</span></p>
              <ProgressBar value={progress.value} label="Export progress" />
              <ActionButton tone="secondary" className="w-full" onClick={() => abort.current?.abort()} data-testid="cancel-export"><Square className="size-3.5" aria-hidden="true" /> Cancel export</ActionButton>
            </div>
          ) : (
            <ActionButton className="w-full" tone={done ? "secondary" : "primary"} disabled={Boolean(blocker) || duration <= 0} onClick={() => void start()} data-testid="start-export">
              {done ? "Export again" : `Export ${formats.find((item) => item.value === format)?.label}`}
            </ActionButton>
          )}
          {message && <p className={cn("rounded-xl border px-3 py-2 text-[11px] leading-4", message.error ? "border-destructive/20 bg-destructive/10 text-destructive" : "border-border bg-background/30 text-muted-foreground")} role={message.error ? "alert" : "status"}>{message.text}</p>}
          {done && !working && (
            <div className="space-y-2">
              <p className="font-mono text-[11px] text-muted-foreground tabular-nums" data-testid="export-result" data-duration={done.duration.toFixed(3)} data-width={done.width} data-height={done.height} data-path={done.path}>
                {done.width}×{done.height} · {clock(done.duration)} · {formatBytes(done.file.size)}
              </p>
              <ActionButton className="w-full" onClick={() => downloadPdfArtifact(done.file, done.file.name)} data-testid="download-export"><Download className="size-4" aria-hidden="true" /> Download {done.file.name}</ActionButton>
            </div>
          )}
          <p className="text-[11px] leading-4 text-muted-foreground">Rendered in this tab by the same renderer as the preview, with the browser’s own encoders. Nothing is uploaded.</p>
        </div>
      </div>
    </div>
  )
}
