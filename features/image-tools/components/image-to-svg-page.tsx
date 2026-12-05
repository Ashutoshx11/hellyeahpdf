"use client"

import * as React from "react"
import { CircleAlert, Download, LoaderCircle, Replace, ShieldCheck, Spline, Square, Trash2 } from "lucide-react"

import { ActionButton } from "@/components/ui/action-button"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { cn } from "@/lib/utils"
import { useToolMemory } from "@/lib/workspace/tool-memory"

import { CancelledError, messageFor, Tracer } from "../lib/composer"
import type { TraceResult } from "../lib/trace"
import { formatBytes, IMAGE_ACCEPT, stemOf } from "../model/formats"
import { readImageInfo } from "../lib/image-info"
import { COLOR_RANGE, TRACE_DEFAULTS, TRACE_MAX_PIXELS, tooSmallMessage, type PaletteMode, type TraceSettings } from "../model/trace"
import { MoreSettings, Note, Segmented, Slider, Toggle } from "./controls"
import { DropZone, ImageToolLayout, ProgressBar, SettingsPanel, useBlobImage } from "./image-tool-ui"

type Saved = TraceResult & { name: string; bytes: number }

const DETAIL = ["", "Simple", "Low", "Medium", "High", "Fine"]
const SMOOTHING = ["Crisp", "Light", "Some", "Smooth", "Smoother", "Smoothest"]

export function ImageToSvgPage({ route }: { route: WorkspaceRoute }) {
  const [settings, setSettingsState] = useToolMemory<TraceSettings>("image-to-svg:settings", TRACE_DEFAULTS)
  const [file, setFile] = useToolMemory<File | null>("image-to-svg:file", null)
  const [result, setResult] = useToolMemory<Saved | null>("image-to-svg:result", null)
  const [run, setRun] = React.useState<{ progress: number; label: string } | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [notice, setNotice] = React.useState<string | null>(null)
  /** Why the last file chosen wasn't taken; the image already here (if any) stays. */
  const [rejected, setRejected] = React.useState<string | null>(null)
  const tracer = React.useRef<Tracer | null>(null)
  const inputRef = React.useRef<HTMLInputElement>(null)
  React.useEffect(() => () => tracer.current?.cancel(), [])
  const running = run !== null

  const stale = () => {
    setResult(null)
    setError(null)
    setNotice(null)
  }
  const setSettings = (change: Partial<TraceSettings>) => {
    if (running) return
    setSettingsState((current) => ({ ...current, ...change }))
    stale()
  }
  const choose = () => inputRef.current?.click()
  const take = async (list: FileList | null) => {
    const files = Array.from(list ?? [])
    if (!files.length || running) return
    const next = files.find((item) => item.size > 0)
    if (!next) return setRejected("That file is empty.")
    // A tiny image traces to an empty SVG, so it's turned down here, with the reason.
    const { size } = await readImageInfo(next)
    const small = size && tooSmallMessage(size)
    if (small) return setRejected(small)
    setRejected(null)
    setFile(next)
    stale()
  }
  const clear = () => {
    if (running) return
    setFile(null)
    setRejected(null)
    stale()
  }

  async function trace() {
    if (!file || running) return
    stale()
    setRun({ progress: 0.01, label: "Starting" })
    const worker = (tracer.current ??= new Tracer())
    try {
      const traced = await worker.run({ file, settings }, (progress, label) => setRun({ progress, label: label ?? "Tracing" }))
      setResult({ ...traced, name: stemOf(file.name), bytes: new Blob([traced.svg]).size })
    } catch (failure) {
      if (failure instanceof CancelledError) setNotice("Stopped. Nothing was traced.")
      else setError(messageFor(failure, "This image couldn’t be traced. Try fewer colours, less detail or a smaller image."))
    } finally {
      setRun(null)
    }
  }

  const svgBlob = React.useMemo(() => (result ? new Blob([result.svg], { type: "image/svg+xml" }) : null), [result])

  return (
    <ImageToolLayout
      route={route}
      aside={
        <SettingsPanel icon={<Spline className="size-5" aria-hidden="true" />} title="Trace">
          <Segmented<PaletteMode> label="Colours" value={settings.palette} options={[{ value: "color", label: "Colour" }, { value: "grayscale", label: "Greys" }, { value: "bw", label: "Black & white" }]} onChange={(palette) => setSettings({ palette })} />
          {settings.palette !== "bw" && <Slider label={settings.palette === "grayscale" ? "Number of greys" : "Number of colours"} value={settings.colors} min={COLOR_RANGE.min} max={COLOR_RANGE.max} onChange={(colors) => setSettings({ colors })} hint="Fewer colours give simpler, smaller SVGs. Logos need 2–8; photos look posterised at any count." />}
          <Slider label={`Detail · ${DETAIL[settings.detail]}`} value={settings.detail} min={1} max={5} onChange={(detail) => setSettings({ detail })} hint="Higher keeps small specks and follows edges more closely, at the cost of size." />
          <MoreSettings changed={settings.smoothing !== TRACE_DEFAULTS.smoothing || settings.removeBackground !== TRACE_DEFAULTS.removeBackground}>
            <Slider label={`Smoothing · ${SMOOTHING[settings.smoothing]}`} value={settings.smoothing} min={0} max={5} onChange={(smoothing) => setSettings({ smoothing })} hint="Softens noise and jagged edges before tracing, and rounds sharp corners." />
            <Toggle label="Remove background" description="Leaves out the colour that fills the image’s edges, usually the background, so the shapes sit on transparency." checked={settings.removeBackground} onChange={(removeBackground) => setSettings({ removeBackground })} />
          </MoreSettings>
          <Note>Works best on logos, icons, drawings and scans with flat colours. Images over {TRACE_MAX_PIXELS / 1_000_000} megapixel are traced at a smaller size to stay fast; the SVG still opens at the original size.</Note>

          <div className="mt-6 space-y-3 border-t border-border pt-5">
            {running ? (
              <>
                <div className="space-y-2" aria-live="polite">
                  <p className="flex items-center justify-between gap-3 text-[11px] text-muted-foreground"><span className="truncate">{run.label}</span><span className="tabular-nums">{Math.round(run.progress * 100)}%</span></p>
                  <ProgressBar value={run.progress} label="Tracing" />
                </div>
                <ActionButton tone="secondary" onClick={() => tracer.current?.cancel()} className="w-full"><Square className="size-3.5" aria-hidden="true" /> Cancel</ActionButton>
              </>
            ) : result && svgBlob ? (
              <ActionButton onClick={() => downloadPdfArtifact(svgBlob, `${result.name}.svg`)} className="w-full"><Download className="size-4" aria-hidden="true" /> Download SVG</ActionButton>
            ) : (
              <ActionButton onClick={() => void trace()} disabled={!file} className="w-full">Trace to SVG</ActionButton>
            )}
            {!file && <p className="text-[11px] leading-5 text-muted-foreground">Add an image to start.</p>}
            {rejected && <p className="rounded-xl border border-destructive/20 bg-destructive/10 px-3 py-2.5 text-[11px] leading-4 text-destructive" role="alert" data-testid="svg-rejected">{rejected}</p>}
            {notice && <p className="rounded-xl border border-border bg-background/30 px-3 py-2.5 text-[11px] leading-4 text-muted-foreground" role="status">{notice}</p>}
            <div className="flex items-start gap-2 pt-1 text-[11px] leading-4 text-muted-foreground">
              <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
              Everything happens in this browser tab. Nothing is uploaded.
            </div>
          </div>
        </SettingsPanel>
      }
    >
      <section className="placeholder-panel min-w-0 overflow-hidden rounded-3xl" aria-labelledby="svg-heading">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
          <div className="min-w-0">
            <h2 id="svg-heading" className="text-[13px]/[18px] font-medium">Image to trace</h2>
            <p className={cn("mt-1 text-[12px]/[16px] text-muted-foreground", file && "truncate")}>{file ? `${file.name} · ${formatBytes(file.size)}` : "A logo, icon or drawing works best. JPG, PNG, WebP, AVIF, GIF or BMP."}</p>
          </div>
          {file && (
            <div className="flex gap-2">
              <ActionButton tone="secondary" size="md" onClick={clear} disabled={running} aria-label="Remove image"><Trash2 className="size-4" aria-hidden="true" /> Remove</ActionButton>
              <ActionButton tone="secondary" size="md" onClick={choose} disabled={running}><Replace className="size-4" aria-hidden="true" /> Replace</ActionButton>
            </div>
          )}
        </div>
        <input ref={inputRef} className="sr-only" type="file" accept={IMAGE_ACCEPT} aria-label="Choose an image" tabIndex={-1} onChange={(event) => { void take(event.target.files); event.target.value = "" }} />
        <div className="p-3 sm:p-5">
          {!file ? (
            <DropZone title="Drop an image here" hint="or choose one from this device. It’s traced into shapes in this tab, and you can download the SVG." action="Choose an image" onChoose={choose} onFiles={(files) => void take(files)} />
          ) : (
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,240px),1fr))] gap-3">
              <Pane title="Original">
                <BlobPreview key={`${file.name}-${file.size}-${file.lastModified}`} blob={file} label={`Original: ${file.name}`} />
              </Pane>
              <Pane title="SVG" detail={result ? `${result.colors} colour${result.colors === 1 ? "" : "s"} · ${result.paths.toLocaleString("en-US")} shapes · ${formatBytes(result.bytes)}` : undefined}>
                {running ? (
                  <div className="flex w-full max-w-56 flex-col items-center gap-3 text-center text-[11px] text-muted-foreground" aria-live="polite">
                    <LoaderCircle className="size-5 animate-spin" aria-hidden="true" />
                    <span>{run.label}</span>
                    <ProgressBar value={run.progress} label="Tracing progress" />
                  </div>
                ) : error ? (
                  <p className="flex max-w-xs items-start gap-2 text-left text-[11px] leading-5 text-destructive" role="alert" data-testid="trace-error"><CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" /> {error}</p>
                ) : result && svgBlob ? (
                  <BlobPreview blob={svgBlob} label="The traced SVG" testId="svg-preview" />
                ) : (
                  <p className="max-w-56 text-center text-[11px] leading-5 text-muted-foreground">Choose the settings, then press Trace to SVG. The result shows here next to the original.</p>
                )}
              </Pane>
              {result && (result.traced.width !== result.source.width || result.traced.height !== result.source.height) && (
                <p className="col-span-full text-[11px] leading-5 text-muted-foreground" data-testid="trace-scaled">
                  Traced at {result.traced.width} × {result.traced.height} px, scaled down from {result.source.width} × {result.source.height} to keep it quick. The SVG opens at {result.source.width} × {result.source.height}.
                </p>
              )}
              {result?.removed && <p className="col-span-full text-[11px] leading-5 text-muted-foreground">Background left out: <span className="inline-block size-2.5 rounded-sm border border-border align-middle" style={{ background: result.removed }} aria-hidden="true" /> {result.removed}.</p>}
            </div>
          )}
        </div>
      </section>
    </ImageToolLayout>
  )
}

function Pane({ title, detail, children }: { title: string; detail?: string; children: React.ReactNode }) {
  return (
    <figure className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
      <figcaption className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 border-b border-border px-3 py-2">
        <span className="text-[12px]/[16px] font-medium">{title}</span>
        {detail && <span className="text-[11px] text-muted-foreground tabular-nums" data-testid="svg-stats">{detail}</span>}
      </figcaption>
      <div className={cn("flex min-h-56 flex-1 items-center justify-center p-3", "bg-[conic-gradient(var(--muted)_25%,transparent_0_50%,var(--muted)_0_75%,transparent_0)] bg-[length:14px_14px]")}>{children}</div>
    </figure>
  )
}

function BlobPreview({ blob, label, testId }: { blob: Blob; label: string; testId?: string }) {
  const ref = useBlobImage(blob)
  // eslint-disable-next-line @next/next/no-img-element -- a local blob preview; an SVG in <img> can't run scripts
  return <img ref={ref} alt={label} data-testid={testId} className="block max-h-[min(50vh,420px)] w-auto max-w-full object-contain" />
}
