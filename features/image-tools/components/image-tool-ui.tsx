"use client"

import * as React from "react"
import { Check, CircleAlert, Download, ImageIcon, LoaderCircle, LockKeyhole, ShieldCheck, Square, Trash2, Upload, X } from "lucide-react"

import { ActionButton, ActionLabel } from "@/components/ui/action-button"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { cn } from "@/lib/utils"

import type { ImageBatch, ImageItem } from "../hooks/use-image-batch"
import { formatBytes, IMAGE_ACCEPT } from "../model/formats"

/** The page frame every image tool shares: heading, privacy note, files on the left and settings on the right. */
export function ImageToolLayout({ route, children, aside }: { route: WorkspaceRoute; children: React.ReactNode; aside: React.ReactNode }) {
  return (
    // Laid out by the width the page really has (the sidebar can take a lot of it), not the window's.
    <div className="@container mx-auto min-h-full w-full max-w-[1180px] px-4 py-8 sm:px-7 md:py-16">
      <header className="flex flex-col gap-5 border-b border-border pb-8 @2xl:flex-row @2xl:items-end @2xl:justify-between">
        <div>
          <p className="text-[11px] font-medium tracking-[0.1em] text-primary uppercase">{route.section}</p>
          <h1 className="mt-3 text-[clamp(32px,3.6vw,48px)] leading-[1.05] font-semibold tracking-[-0.055em] text-pretty text-foreground">{route.title}</h1>
          <p className="mt-3 max-w-xl text-sm leading-6 text-muted-foreground">{route.description}</p>
        </div>
        <span className="flex w-fit shrink-0 items-center gap-2 rounded-full border border-border bg-card/60 px-3 py-1.5 text-[11px] text-muted-foreground">
          <LockKeyhole className="size-3.5 text-primary" aria-hidden="true" /> Images never leave this device
        </span>
      </header>
      <div className="mt-8 grid gap-5 @4xl:grid-cols-[minmax(0,1fr)_310px]">
        {children}
        {aside}
      </div>
    </div>
  )
}

/**
 * Shows a file in an <img>: the object URL is made when the image mounts and revoked when it unmounts or the
 * file changes, so previews never leak memory.
 */
export function useBlobImage(blob: Blob | undefined) {
  const ref = React.useRef<HTMLImageElement>(null)
  React.useEffect(() => {
    const image = ref.current
    if (!image || !blob) return
    const url = URL.createObjectURL(blob)
    image.src = url
    return () => {
      image.removeAttribute("src")
      URL.revokeObjectURL(url)
    }
  }, [blob])
  return ref
}

function Thumb({ file }: { file: Blob }) {
  const ref = useBlobImage(file)
  const [broken, setBroken] = React.useState(false)
  return (
    <span className="relative flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-border bg-[conic-gradient(var(--muted)_25%,transparent_0_50%,var(--muted)_0_75%,transparent_0)] bg-[length:10px_10px] text-muted-foreground">
      {broken && <ImageIcon className="size-[18px]" aria-hidden="true" />}
      {/* eslint-disable-next-line @next/next/no-img-element -- a local blob, not something next/image can optimise */}
      <img ref={ref} alt="" decoding="async" onError={() => setBroken(true)} className={cn("size-full object-cover", broken && "hidden")} />
    </span>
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

/** The big dashed drop target shown before any file is added. */
export function DropZone({ title, hint, action, onChoose, onFiles, className }: {
  title: string
  hint: string
  /** The pill label, such as "Choose images". */
  action: string
  onChoose: () => void
  onFiles: (files: FileList) => void
  className?: string
}) {
  const [dragging, setDragging] = React.useState(false)
  return (
    <button
      type="button"
      onClick={onChoose}
      onDragEnter={(event) => { event.preventDefault(); setDragging(true) }}
      onDragOver={(event) => event.preventDefault()}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => { event.preventDefault(); setDragging(false); onFiles(event.dataTransfer.files) }}
      className={cn("group flex min-h-[320px] w-full flex-col items-center justify-center rounded-2xl border border-dashed px-6 text-center transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-[360px]", dragging ? "border-primary bg-primary/[0.07]" : "border-border bg-background/20 hover:border-primary/50 hover:bg-primary/[0.025]", className)}
    >
      <span className="flex size-16 items-center justify-center rounded-2xl border border-border bg-card text-muted-foreground shadow-sm group-hover:text-primary"><ImageIcon className="size-6" aria-hidden="true" /></span>
      <span className="mt-5 text-base font-medium text-foreground">{title}</span>
      <span className="mt-2 max-w-sm text-sm leading-6 text-muted-foreground">{hint}</span>
      <ActionLabel className="mt-5">{action}</ActionLabel>
    </button>
  )
}

type PanelProps = {
  batch: ImageBatch
  heading: string
  /** Shown above the list, such as the crop editor. */
  above?: React.ReactNode
  /** The result line for a finished image. */
  detail: (item: ImageItem) => React.ReactNode
  /** Extra line under a waiting image, such as the metadata found in it. */
  pending?: (item: ImageItem) => React.ReactNode
  /** Makes rows selectable (the crop tool edits the selected image). */
  selectedId?: string
  onSelect?: (id: string) => void
  /** The selectable row's accessible name. */
  selectLabel?: (item: ImageItem) => string
  workingLabel: string
}

/** The drop zone, then the list of images with their progress, results and errors. */
export function ImageFilesPanel({ batch, heading, above, detail, pending, selectedId, onSelect, selectLabel, workingLabel }: PanelProps) {
  const inputRef = React.useRef<HTMLInputElement>(null)
  const { items, running } = batch
  const total = items.reduce((sum, item) => sum + item.file.size, 0)
  const choose = () => inputRef.current?.click()
  const drop = (event: React.DragEvent) => {
    event.preventDefault()
    if (!running) void batch.add(event.dataTransfer.files)
  }

  return (
    <section className="placeholder-panel min-w-0 overflow-hidden rounded-3xl" aria-labelledby="image-files-heading" onDragOver={(event) => { if (items.length) event.preventDefault() }} onDrop={(event) => { if (items.length) drop(event) }}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
        <div className="min-w-0">
          <h2 id="image-files-heading" className="text-sm font-medium">{heading}</h2>
          <p className="mt-1 text-xs text-muted-foreground">{items.length ? `${items.length} image${items.length === 1 ? "" : "s"} · ${formatBytes(total)}` : "JPG, PNG, WebP, AVIF, GIF and BMP. As many as you like."}</p>
        </div>
        {items.length > 0 && (
          <div className="flex gap-2">
            <ActionButton tone="secondary" size="md" onClick={batch.clear} disabled={running} aria-label="Remove all images"><X className="size-4" aria-hidden="true" /> Clear</ActionButton>
            <ActionButton tone="secondary" size="md" onClick={choose} disabled={running}><Upload className="size-4" aria-hidden="true" /> Add images</ActionButton>
          </div>
        )}
      </div>
      <input ref={inputRef} className="sr-only" type="file" accept={IMAGE_ACCEPT} multiple aria-label="Choose images" tabIndex={-1} onChange={(event) => { if (event.target.files) void batch.add(event.target.files); event.target.value = "" }} />

      {items.length === 0 ? (
        <div className="p-4 sm:p-5">
          <DropZone title="Drop images here" hint="or choose them from this device. They’re processed in this tab, one at a time." action="Choose images" onChoose={choose} onFiles={(files) => { if (!running) void batch.add(files) }} />
        </div>
      ) : (
        <div className="p-3 sm:p-5">
          {above}
          <ol className="space-y-2" aria-label="Images">
            {items.map((item) => {
              const selectable = Boolean(onSelect)
              const selected = selectable && item.id === selectedId
              const main = (
                <>
                  <Thumb file={item.file} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{item.file.name}</span>
                    <RowStatus item={item} detail={detail} pending={pending} workingLabel={workingLabel} />
                  </span>
                </>
              )
              return (
                <li key={item.id} data-image-status={item.status} data-image-name={item.file.name} className={cn("flex items-center gap-2 rounded-2xl border bg-card p-2.5 shadow-sm sm:gap-3 sm:p-3", selected ? "border-primary/50 ring-1 ring-primary/30" : "border-border")}>
                  {selectable
                    ? <button type="button" aria-pressed={selected} aria-label={selectLabel ? selectLabel(item) : `Edit crop for ${item.file.name}`} onClick={() => onSelect!(item.id)} className="flex min-w-0 flex-1 items-center gap-3 rounded-xl text-left outline-none focus-visible:ring-2 focus-visible:ring-ring">{main}</button>
                    : <span className="flex min-w-0 flex-1 items-center gap-3">{main}</span>}
                  {item.status === "done" && item.output && (
                    <button type="button" aria-label={`Download ${item.output.name}`} title={`Download ${item.output.name}`} onClick={() => batch.download(item)} className="flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"><Download className="size-3.5" aria-hidden="true" /></button>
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

function RowStatus({ item, detail, pending, workingLabel }: { item: ImageItem; detail: PanelProps["detail"]; pending?: PanelProps["pending"]; workingLabel: string }) {
  if (item.status === "working") {
    return (
      <span className="mt-1.5 flex items-center gap-2 text-[11px] text-muted-foreground">
        <LoaderCircle className="size-3 shrink-0 animate-spin" aria-hidden="true" />
        <span className="shrink-0">{workingLabel}</span>
        <ProgressBar value={item.progress} label={`${workingLabel} ${item.file.name}`} className="max-w-40" />
      </span>
    )
  }
  if (item.status === "failed") {
    return <span className="mt-0.5 flex items-start gap-1 text-[11px] leading-4 text-destructive" role="status"><CircleAlert className="mt-0.5 size-3 shrink-0" aria-hidden="true" /> {item.error}</span>
  }
  if (item.status === "done") {
    return <span className="mt-0.5 flex items-start gap-1 text-[11px] leading-4 text-muted-foreground"><Check className="mt-0.5 size-3 shrink-0 text-primary" aria-hidden="true" /> <span className="min-w-0">{detail(item)}</span></span>
  }
  return (
    <span className="mt-0.5 block text-[11px] leading-4 text-muted-foreground">
      {formatBytes(item.file.size)}
      {pending?.(item)}
    </span>
  )
}

type ActionsProps = {
  batch: ImageBatch
  /** The button: "Compress", "Convert"… */
  verb: string
  /** The progress line: "Compressing", "Converting"… */
  workingVerb: string
  onRun: () => void
  zipName: string
  /** Shown above the buttons once there are results, such as total savings. */
  summary?: React.ReactNode
  disabled?: boolean
}

/** Run, cancel, overall progress and downloads, at the bottom of the settings panel. */
export function BatchActions({ batch, verb, workingVerb, onRun, zipName, summary, disabled }: ActionsProps) {
  const { items, running, finished, notice, zipping } = batch
  const todo = items.filter((item) => item.status !== "done").length
  // Everything left has already failed once: running again is a retry, and downloading is the main action.
  const onlyFailed = todo > 0 && items.every((item) => item.status === "done" || item.status === "failed")
  const working = items.find((item) => item.status === "working")
  const queueTotal = running ? items.filter((item) => item.status === "working" || item.status === "ready").length + items.filter((item) => item.status === "done" || item.status === "failed").length : 0
  const settled = items.filter((item) => item.status === "done" || item.status === "failed").length
  const overall = queueTotal ? (settled + (working?.progress ?? 0)) / queueTotal : 0

  return (
    <div className="mt-6 space-y-3 border-t border-border pt-5">
      {summary}
      {running ? (
        <>
          <div className="space-y-2" aria-live="polite">
            <p className="flex items-center justify-between text-[11px] text-muted-foreground"><span>{workingVerb} image {Math.min(queueTotal, settled + 1)} of {queueTotal}</span><span className="tabular-nums">{Math.round(overall * 100)}%</span></p>
            <ProgressBar value={overall} label="Overall progress" />
          </div>
          <ActionButton tone="secondary" onClick={batch.cancel} className="w-full"><Square className="size-3.5" aria-hidden="true" /> Cancel</ActionButton>
        </>
      ) : todo > 0 ? (
        <ActionButton tone={onlyFailed && finished.length ? "secondary" : "primary"} onClick={onRun} disabled={disabled || !items.length} className="w-full">
          {onlyFailed ? "Retry" : verb} {todo} image{todo === 1 ? "" : "s"}
        </ActionButton>
      ) : null}
      {!running && finished.length > 0 && (
        <ActionButton tone={todo > 0 && !onlyFailed ? "secondary" : "primary"} onClick={() => void batch.downloadAll(zipName)} disabled={zipping} className="w-full">
          {zipping ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : <Download className="size-4" aria-hidden="true" />}
          {finished.length > 1 ? `Download all ${finished.length} (ZIP)` : "Download image"}
        </ActionButton>
      )}
      {!items.length && <p className="text-[11px] leading-5 text-muted-foreground">Add images to start.</p>}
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
