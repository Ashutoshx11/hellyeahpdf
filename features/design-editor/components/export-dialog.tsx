"use client"

import * as React from "react"
import { Check, ClipboardCopy, Download, LoaderCircle, Square } from "lucide-react"

import { ActionButton } from "@/components/ui/action-button"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import { formatBytes } from "@/lib/media/model/formats"
import { useToolMemory } from "@/lib/workspace/tool-memory"
import { cn } from "@/lib/utils"

import type { DesignDocument } from "../model/document"
import { clipLength } from "../model/motion"
import { CANVAS_PRESETS, sizeLabel } from "../model/presets"
import { ExportCancelled, copyStill, exportBatch, exportMotion, exportName, exportStill, MAX_EXPORT_SIDE, MAX_GIF_SIDE, MAX_VIDEO_SIDE, videoSize, type MotionFormat, type StillFormat } from "../lib/export"
import type { Resources } from "../lib/render"
import { Choice, Dialog, Range, Tabs } from "./ui"

type Kind = "image" | "sizes" | "video"
type Settings = { kind: Kind; still: StillFormat; scale: 1 | 2 | 3; quality: number; motion: MotionFormat; videoScale: 1 | 2; fps: 15 | 24 | 30 | 60; sizes: string[] }
const DEFAULTS: Settings = { kind: "image", still: "png", scale: 2, quality: 90, motion: "mp4", videoScale: 1, fps: 30, sizes: ["x-post", "og-image", "linkedin-post", "instagram-square"] }

/**
 * Export: a picture (PNG, JPEG or WebP at 1–3×, or copied), the design at several sizes in one ZIP, or its motion as
 * MP4, WebM or GIF. Everything is drawn by the preview's renderer at the export size, on this device.
 */
export function ExportDialog({ doc, resources, onClose, onNotice }: { doc: DesignDocument; resources: Resources; onClose: () => void; onNotice: (text: string) => void }) {
  const [settings, setSettings] = useToolMemory<Settings>("design-editor:export", DEFAULTS)
  const [progress, setProgress] = React.useState<number | null>(null)
  const [done, setDone] = React.useState<File | null>(null)
  const [message, setMessage] = React.useState<{ text: string; error?: boolean } | null>(null)
  const [copied, setCopied] = React.useState(false)
  const abort = React.useRef<AbortController | null>(null)
  React.useEffect(() => () => abort.current?.abort(), [])

  const s = { ...DEFAULTS, ...settings }
  const change = (patch: Partial<Settings>) => { setSettings((current) => ({ ...DEFAULTS, ...current, ...patch })); setDone(null); setMessage(null) }
  const working = progress !== null
  const motion = doc.motion.preset !== "none"
  const stillSize = { width: doc.width * s.scale, height: doc.height * s.scale }
  const tooBig = Math.max(stillSize.width, stillSize.height) > MAX_EXPORT_SIDE
  const video = videoSize(doc, s.videoScale, s.motion === "gif" ? MAX_GIF_SIDE : MAX_VIDEO_SIDE)
  const seconds = clipLength(doc.motion.preset, doc.motion.duration)
  const fps: Settings["fps"] = s.motion === "gif" ? (s.fps > 24 ? 24 : s.fps) : s.fps === 15 ? 24 : s.fps

  async function run(task: (signal: AbortSignal) => Promise<File>) {
    if (working) return
    const controller = (abort.current = new AbortController())
    setDone(null)
    setMessage(null)
    setProgress(0)
    try {
      const file = await task(controller.signal)
      setDone(file)
      downloadPdfArtifact(file, file.name)
      setMessage({ text: `Saved ${file.name} (${formatBytes(file.size)}).` })
    } catch (error) {
      if (error instanceof ExportCancelled || controller.signal.aborted) setMessage({ text: "Export cancelled. Nothing was saved." })
      else setMessage({ text: error instanceof Error ? error.message : String(error), error: true })
    } finally {
      abort.current = null
      setProgress(null)
    }
  }

  const exportImage = () => run(async () => {
    const blob = await exportStill(doc, resources, s.still, s.scale, s.quality / 100)
    return new File([blob], exportName(doc, s.still), { type: blob.type })
  })
  const exportSizes = () => run(async (signal) => {
    const blob = await exportBatch(doc, resources, s.sizes, s.still, s.scale === 3 ? 2 : s.scale, s.quality / 100, setProgress, signal)
    return new File([blob], `${exportName(doc, s.still).replace(/\.[a-z]+$/, "")}-sizes.zip`, { type: "application/zip" })
  })
  const exportVideo = () => run(async (signal) => {
    const blob = await exportMotion(doc, resources, s.motion, s.videoScale, fps, setProgress, signal)
    return new File([blob], exportName(doc, s.motion), { type: blob.type })
  })
  async function copy() {
    setMessage(null)
    try {
      await copyStill(doc, resources, s.scale)
      setCopied(true)
      onNotice("Copied the image. Paste it anywhere.")
      window.setTimeout(() => setCopied(false), 1600)
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : String(error), error: true })
    }
  }

  const quality = s.still !== "png" && <Range name="Quality" value={s.quality} min={50} max={100} step={1} format={(value) => `${value}%`} onChange={(value) => change({ quality: value })} />

  return (
    <Dialog title="Export" closeLabel="Close export" onClose={onClose} busy={working} testId="export-dialog" width="max-w-lg"
      footer={<p className="text-[11px] leading-4 text-muted-foreground">Drawn in this tab by the same code as the preview. Nothing is uploaded.</p>}>
      <div className="-mx-5 -mt-4">
        <Tabs label="What to export" idBase="design-export" value={s.kind} onChange={(kind) => change({ kind })}
          tabs={[{ value: "image", label: "Image" }, { value: "sizes", label: "Several sizes" }, { value: "video", label: "Video or GIF" }]} />
      </div>
      <div id="design-export-panel" role="tabpanel" aria-labelledby={`design-export-tab-${s.kind}`} className="space-y-4">
        {s.kind !== "video" && (
          <Choice<StillFormat> size="dialog" label="Format" value={s.still} disabled={working}
            options={[{ value: "png", label: "PNG" }, { value: "jpeg", label: "JPEG" }, { value: "webp", label: "WebP" }]} onChange={(still) => change({ still })} />
        )}
        {s.kind === "image" && (
          <>
            <Choice size="dialog" label="Size" value={s.scale} disabled={working}
              options={([1, 2, 3] as const).map((scale) => ({ value: scale, label: `${scale}× · ${doc.width * scale} × ${doc.height * scale}`, disabled: Math.max(doc.width, doc.height) * scale > MAX_EXPORT_SIDE }))}
              onChange={(scale) => change({ scale })} />
            {quality}
            <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
              <ActionButton disabled={working || tooBig} onClick={() => void exportImage()} data-testid="export-image">
                {working ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : <Download className="size-4" aria-hidden="true" />} Download {s.still === "jpeg" ? "JPEG" : s.still.toUpperCase()}
              </ActionButton>
              <ActionButton tone="secondary" disabled={working || tooBig} onClick={() => void copy()} data-testid="copy-image" title="Copy a PNG to the clipboard">
                {copied ? <Check className="size-4" aria-hidden="true" /> : <ClipboardCopy className="size-4" aria-hidden="true" />} {copied ? "Copied" : "Copy"}
              </ActionButton>
            </div>
            {doc.background.kind === "transparent" && s.still === "jpeg" && <p className="text-[11px] text-muted-foreground">JPEG has no transparency, so the background will be white.</p>}
          </>
        )}
        {s.kind === "sizes" && (
          <>
            <fieldset>
              <legend className="mb-1.5 text-[11px] text-muted-foreground">Sizes, each laid out for its shape ({s.sizes.length} chosen)</legend>
              <div className="grid max-h-56 grid-cols-1 gap-0.5 overflow-y-auto rounded-lg bg-foreground/[0.03] p-1 sm:grid-cols-2">
                {CANVAS_PRESETS.map((preset) => {
                  const on = s.sizes.includes(preset.id)
                  return (
                    <label key={preset.id} className="flex h-11 min-w-0 cursor-pointer items-center gap-2 rounded-md px-2 text-[12px] hover:bg-foreground/[0.05] lg:h-8">
                      <input type="checkbox" checked={on} disabled={working} onChange={() => change({ sizes: on ? s.sizes.filter((id) => id !== preset.id) : [...s.sizes, preset.id] })} className="size-3.5 accent-foreground" />
                      <span className="min-w-0 flex-1 truncate" title={preset.label}>{preset.label}</span>
                      <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">{sizeLabel(preset)}</span>
                    </label>
                  )
                })}
              </div>
            </fieldset>
            <Choice size="dialog" label="Scale" value={s.scale === 3 ? 2 : s.scale} disabled={working} options={[{ value: 1, label: "1×" }, { value: 2, label: "2×" }]} onChange={(scale) => change({ scale })} />
            {quality}
            <ActionButton className="w-full" disabled={working || !s.sizes.length} onClick={() => void exportSizes()} data-testid="export-sizes">
              <Download className="size-4" aria-hidden="true" /> Download {s.sizes.length} {s.sizes.length === 1 ? "size" : "sizes"} as ZIP
            </ActionButton>
          </>
        )}
        {s.kind === "video" && (
          !motion ? (
            <p className="rounded-xl border border-border bg-foreground/[0.03] px-3 py-2.5 text-[12px] leading-5 text-muted-foreground" data-testid="no-motion">
              Pick an animation in the Motion tab first (Hero landing, Orbit, Hover float…). Video and GIF play it on the screenshot or code card.
            </p>
          ) : (
            <>
              <Choice<MotionFormat> size="dialog" label="Format" value={s.motion} disabled={working}
                options={[{ value: "mp4", label: "MP4" }, { value: "webm", label: "WebM" }, { value: "gif", label: "GIF" }]} onChange={(next) => change({ motion: next })} />
              <Choice size="dialog" label="Size" value={s.videoScale} disabled={working}
                options={([1, 2] as const).map((scale) => { const size = videoSize(doc, scale, s.motion === "gif" ? MAX_GIF_SIDE : MAX_VIDEO_SIDE); return { value: scale, label: `${size.width} × ${size.height}` } })}
                onChange={(videoScale) => change({ videoScale })} />
              <Choice size="dialog" label="Frame rate" value={fps} disabled={working}
                options={(s.motion === "gif" ? [15, 24] as const : [24, 30, 60] as const).map((value) => ({ value, label: `${value} fps` }))} onChange={(next) => change({ fps: next })} />
              <p className="text-[12px] text-muted-foreground" data-testid="video-summary">{video.width} × {video.height} · {seconds.toFixed(1)} s · {Math.round(seconds * fps)} frames</p>
              {!working && <ActionButton className="w-full" onClick={() => void exportVideo()} data-testid="export-video"><Download className="size-4" aria-hidden="true" /> Export {s.motion.toUpperCase()}</ActionButton>}
            </>
          )
        )}
        {working && (
          <div className="space-y-2" aria-live="polite">
            <p className="flex justify-between text-[12px] text-muted-foreground"><span className="flex items-center gap-1.5"><LoaderCircle className="size-3 animate-spin" aria-hidden="true" /> Rendering</span><span className="tabular-nums" data-testid="export-progress">{Math.round(progress * 100)}%</span></p>
            <div className="h-1 w-full overflow-hidden rounded-full bg-foreground/10" role="progressbar" aria-label="Export progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
              <div className="progress-dither h-full bg-foreground transition-[width] duration-200" style={{ width: `${Math.round(progress * 100)}%` }} />
            </div>
            {s.kind !== "image" && <ActionButton tone="secondary" className="w-full" onClick={() => abort.current?.abort()}><Square className="size-3.5" aria-hidden="true" /> Cancel</ActionButton>}
          </div>
        )}
        {message && <p className={cn("rounded-xl border px-3 py-2 text-[12px] leading-4", message.error ? "border-destructive/20 bg-destructive/10 text-destructive" : "border-border bg-foreground/[0.03] text-muted-foreground")} role={message.error ? "alert" : "status"} data-testid="export-message">{message.text}</p>}
        {done && !working && <ActionButton tone="secondary" className="w-full" onClick={() => downloadPdfArtifact(done, done.name)}><Download className="size-4" aria-hidden="true" /> Download {done.name} again</ActionButton>}
      </div>
    </Dialog>
  )
}
