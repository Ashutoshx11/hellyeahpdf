"use client"

import * as React from "react"
import { Download, LoaderCircle, Square, X } from "lucide-react"

import { ActionButton } from "@/components/ui/action-button"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import { detectMediaCapabilities } from "@/lib/media/capabilities"
import { MediaEngine } from "@/lib/media/engine"
import { formatBytes } from "@/lib/media/model/formats"
import type { MediaCapabilities } from "@/lib/media/model/types"
import { cn } from "@/lib/utils"

import { outputSize } from "../model/layout"
import { assetIds, fileStem, RESOLUTIONS, type Resolution, type ScreenProject } from "../model/project"
import { programDuration, segments } from "../model/timeline"
import { exportProject, JobCancelled } from "../lib/jobs"
import type { MediaStore } from "../lib/media-store"
import { MAX_GIF_FRAMES, type Exported } from "../worker/protocol"
import { Choice, ProgressBar, clock } from "./ui"

type Format = "mp4" | "gif"
type Done = Exported & { file: File; note?: string }

const GIF_WIDTHS = [480, 640, 800, 960]

/** Why this browser can't export here, the way to export anyway (ffmpeg), or null when it can. */
function plan(format: Format, caps: MediaCapabilities | null): { blocker: string | null; viaFfmpeg: boolean } {
  if (!caps) return { blocker: "Checking what this browser can encode…", viaFfmpeg: false }
  if (!caps.webcodecs) return { blocker: "Exporting needs WebCodecs to read and draw the recording, which this browser doesn’t have. Current Chrome, Edge and Safari 17 or later have it.", viaFfmpeg: false }
  if (format === "gif") return { blocker: null, viaFfmpeg: false }
  if (caps.videoEncode.includes("avc")) return { blocker: null, viaFfmpeg: false }
  // No H.264 encoder: render WebM (VP9/Opus) here, then let the media engine's ffmpeg make the MP4.
  if (caps.videoEncode.includes("vp9") && caps.webassembly) return { blocker: null, viaFfmpeg: true }
  return { blocker: "This browser can’t encode H.264 or VP9 video, so it can’t make an MP4. Try a GIF, or another browser.", viaFfmpeg: false }
}

/** Export: MP4 (H.264/AAC) or GIF, at a chosen size, rendered and encoded in a worker with progress and cancel. */
export function ExportDialog({ doc, media, onClose }: { doc: ScreenProject; media: MediaStore; onClose: () => void }) {
  const [format, setFormat] = React.useState<Format>("mp4")
  const [resolution, setResolution] = React.useState<Resolution>(doc.style.resolution)
  const [fps, setFps] = React.useState(30)
  const [gifWidth, setGifWidth] = React.useState(640)
  const [gifFps, setGifFps] = React.useState(12)
  const [caps, setCaps] = React.useState<MediaCapabilities | null>(null)
  const [progress, setProgress] = React.useState<{ value: number; label: string } | null>(null)
  const [done, setDone] = React.useState<Done | null>(null)
  const [message, setMessage] = React.useState<{ text: string; error?: boolean } | null>(null)
  const abort = React.useRef<AbortController | null>(null)
  const dialog = React.useRef<HTMLDivElement>(null)

  React.useEffect(() => {
    let live = true
    void detectMediaCapabilities().then((found) => { if (live) setCaps(found) })
    return () => { live = false; abort.current?.abort() }
  }, [])

  React.useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    dialog.current?.focus()
    return () => opener?.focus({ preventScroll: true })
  }, [])

  const duration = programDuration(segments(doc))
  const size = format === "gif" ? { width: gifWidth, height: Math.round((gifWidth * outputSize(doc.style, 1080).height) / outputSize(doc.style, 1080).width / 2) * 2 } : outputSize(doc.style, resolution)
  const rate = format === "gif" ? gifFps : fps
  const frames = Math.max(1, Math.round(duration * rate))
  const tooLongGif = format === "gif" && frames > MAX_GIF_FRAMES
  const { blocker, viaFfmpeg } = plan(format, caps)
  const working = progress !== null
  const name = `${fileStem(doc.name)}.${format}`
  const reset = () => { setDone(null); setMessage(null) }

  async function start() {
    if (working || blocker || duration <= 0 || tooLongGif) return
    const controller = (abort.current = new AbortController())
    reset()
    setProgress({ value: 0, label: "Rendering frames" })
    try {
      const settings = format === "gif" ? { format: "gif" as const, fps: gifFps, size: gifWidth } : { format: viaFfmpeg ? "webm" as const : "mp4" as const, fps, size: resolution }
      let result = await exportProject(doc, media.record(assetIds(doc)), settings, { signal: controller.signal, onProgress: (value) => setProgress({ value: viaFfmpeg ? value * 0.5 : value, label: "Rendering frames" }) })
      let note: string | undefined
      if (viaFfmpeg) {
        setProgress({ value: 0.5, label: "Converting to MP4 with ffmpeg.wasm" })
        const engine = new MediaEngine()
        try {
          const converted = await engine.run(result.blob, { kind: "transcode", container: "mp4", video: { codec: "avc", bitrate: Math.round(size.width * size.height * fps * 0.12) }, audio: result.hasAudio ? { codec: "aac", bitrate: 160_000 } : null }, {
            signal: controller.signal, onProgress: ({ value }) => setProgress({ value: 0.5 + value * 0.5, label: "Converting to MP4 with ffmpeg.wasm" }),
          })
          result = { ...result, blob: converted.blob }
          note = converted.path === "ffmpeg" ? "Encoded to H.264 by ffmpeg.wasm, since this browser has no H.264 encoder." : undefined
        } finally {
          engine.dispose()
        }
      }
      setDone({ ...result, note, file: new File([result.blob], name, { type: result.blob.type || (format === "gif" ? "image/gif" : "video/mp4") }) })
      setMessage({ text: note ?? "Exported. Download it below." })
    } catch (error) {
      if (error instanceof JobCancelled || controller.signal.aborted) setMessage({ text: "Export cancelled. Nothing was saved." })
      else setMessage({ text: error instanceof Error ? error.message : String(error), error: true })
    } finally {
      abort.current = null
      setProgress(null)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 backdrop-blur-[2px] sm:items-center sm:p-4" onPointerDown={(event) => { if (event.target === event.currentTarget && !working) onClose() }}>
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-label="Export video"
        tabIndex={-1}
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
        className="flex max-h-[100svh] w-full max-w-md flex-col rounded-t-2xl border border-border bg-popover text-popover-foreground shadow-2xl outline-none sm:max-h-[86svh] sm:rounded-2xl"
      >
        <div className="flex items-center gap-2 border-b border-border px-5 py-2">
          <h2 className="text-[13px] font-semibold">Export</h2>
          <button type="button" className="-mr-2 ml-auto flex size-11 @4xl:size-8 items-center justify-center rounded-lg text-muted-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-30" aria-label="Close export" disabled={working} onClick={onClose}><X className="size-4" aria-hidden="true" /></button>
        </div>
        <div className="min-h-0 space-y-4 overflow-y-auto px-5 py-4">
          <Choice<Format> label="Format" value={format} onChange={(value) => { setFormat(value); reset() }} options={[{ value: "mp4", label: "MP4 video", disabled: working }, { value: "gif", label: "GIF", disabled: working }]} />
          {format === "mp4" ? (
            <>
              <Choice<Resolution> label="Resolution" value={resolution} onChange={(value) => { setResolution(value); reset() }} options={RESOLUTIONS.map((value) => ({ value, label: value === 2160 ? "4K" : `${value}p`, disabled: working }))} />
              <Choice<number> label="Frame rate" value={fps} onChange={(value) => { setFps(value); reset() }} options={[30, 60].map((value) => ({ value, label: `${value} fps`, disabled: working }))} />
            </>
          ) : (
            <>
              <Choice<number> label="Width" value={gifWidth} onChange={(value) => { setGifWidth(value); reset() }} options={GIF_WIDTHS.map((value) => ({ value, label: `${value}px`, disabled: working }))} />
              <Choice<number> label="Frame rate" value={gifFps} onChange={(value) => { setGifFps(value); reset() }} options={[8, 10, 12, 15].map((value) => ({ value, label: `${value} fps`, disabled: working }))} />
            </>
          )}
          <p className="font-mono text-[11px] leading-4 text-muted-foreground tabular-nums" data-testid="export-summary">
            {duration <= 0 ? "The whole recording is cut." : `${name} · ${size.width}×${size.height} · ${rate} fps · ${clock(duration)} (${frames} frames)`}
          </p>
          {tooLongGif && <p className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-[11px] leading-4 text-amber-700 dark:text-amber-300" role="alert">That’s {frames} frames; a GIF can have up to {MAX_GIF_FRAMES}. Lower the frame rate or cut the video shorter.</p>}
          {blocker && caps && <p className="rounded-xl border border-destructive/20 bg-destructive/10 px-3 py-2 text-[11px] leading-4 text-destructive" role="alert" data-testid="export-blocker">{blocker}</p>}
          {viaFfmpeg && format === "mp4" && <p className="text-[11px] leading-4 text-muted-foreground">This browser has no H.264 encoder, so the video is rendered as WebM and converted to MP4 by ffmpeg.wasm (about 10 MB, downloaded once).</p>}
          {working ? (
            <div className="space-y-2" aria-live="polite">
              <p className="flex justify-between text-[11px] text-muted-foreground"><span className="flex items-center gap-1.5"><LoaderCircle className="size-3 animate-spin" aria-hidden="true" /> {progress.label}</span><span className="tabular-nums" data-testid="export-progress">{Math.round(progress.value * 100)}%</span></p>
              <ProgressBar value={progress.value} label="Export progress" />
              <ActionButton tone="secondary" className="w-full" onClick={() => abort.current?.abort()}><Square className="size-3.5" aria-hidden="true" /> Cancel export</ActionButton>
            </div>
          ) : (
            <ActionButton className="w-full" tone={done ? "secondary" : "primary"} disabled={Boolean(blocker) || duration <= 0 || tooLongGif} onClick={() => void start()}>
              {done ? "Export again" : `Export ${format === "gif" ? "GIF" : "MP4"}`}
            </ActionButton>
          )}
          {message && <p className={cn("rounded-xl border px-3 py-2 text-[11px] leading-4", message.error ? "border-destructive/20 bg-destructive/10 text-destructive" : "border-border bg-background/30 text-muted-foreground")} role={message.error ? "alert" : "status"}>{message.text}</p>}
          {done && !working && (
            <div className="space-y-2">
              <p className="font-mono text-[11px] text-muted-foreground tabular-nums" data-testid="export-result" data-frames={done.frames} data-duration={done.duration.toFixed(3)} data-width={done.width} data-height={done.height}>
                {done.width}×{done.height} · {clock(done.duration)} · {done.frames} frames · {formatBytes(done.file.size)}{format === "mp4" && !done.hasAudio ? " · no sound" : ""}
              </p>
              <ActionButton className="w-full" onClick={() => downloadPdfArtifact(done.file, done.file.name)}><Download className="size-4" aria-hidden="true" /> Download {done.file.name}</ActionButton>
            </div>
          )}
          <p className="text-[11px] leading-4 text-muted-foreground">Rendered in this tab with the browser’s own encoders (WebCodecs). Nothing is uploaded.</p>
        </div>
      </div>
    </div>
  )
}
