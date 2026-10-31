"use client"

import * as React from "react"
import { ArrowDown, ArrowUp, Check, Download, Images, LoaderCircle, LockKeyhole, Plus, ShieldCheck, Trash2, Upload } from "lucide-react"

import { documentError, IMAGE_LIMITS, validateImageSources, type PdfJobRequest, type PdfProgress } from "@/lib/document-runtime/contracts"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import { PdfWorkerClient } from "@/lib/document-runtime/jobs/worker-client"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { useToolMemory } from "@/lib/workspace/tool-memory"

type SelectedImage = { id: string; file: File; previewUrl: string }
type PageSize = Extract<PdfJobRequest, { operation: "pdf.from-images" }>["pageSize"]
type Margin = Extract<PdfJobRequest, { operation: "pdf.from-images" }>["margin"]
type Output = { blob: Blob; fileName: string; pageCount: number }

const accept = "image/jpeg,image/png,image/webp,image/gif,image/bmp,image/avif,.jpg,.jpeg,.png,.webp,.gif,.bmp,.avif,.heic,.heif"

function formatBytes(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(bytes > 10 * 1024 * 1024 ? 0 : 1)} MB`
}

function workerProgress(event: PdfProgress) {
  if (event.stage === "saving") return 90
  if (event.stage === "validating") return 96
  return event.total ? 6 + Math.round(((event.completed ?? 0) / event.total) * 80) : 6
}

export function ImagesToPdfPage({ route }: { route: WorkspaceRoute }) {
  const [images, setImages] = useToolMemory<SelectedImage[]>("images-to-pdf:images", [], { revive: (list) => list.map((image) => ({ ...image, previewUrl: URL.createObjectURL(image.file) })) })
  const [pageSize, setPageSize] = useToolMemory<PageSize>("images-to-pdf:page-size", "a4")
  const [margin, setMargin] = useToolMemory<Margin>("images-to-pdf:margin", "small")
  const [isProcessing, setIsProcessing] = React.useState(false)
  const [isDragging, setIsDragging] = React.useState(false)
  const [progress, setProgress] = React.useState(0)
  const [error, setError] = React.useState<string | null>(null)
  const [output, setOutput] = useToolMemory<Output | null>("images-to-pdf:output", null)
  const inputRef = React.useRef<HTMLInputElement>(null)
  const clientRef = React.useRef<PdfWorkerClient | null>(null)
  // Thumbnails stay valid while the images are remembered; each one is revoked when its image is removed.
  React.useEffect(() => () => clientRef.current?.dispose(), [])

  const totalSize = images.reduce((sum, image) => sum + image.file.size, 0)

  function changed() {
    setOutput(null)
    setError(null)
  }

  function addFiles(fileList: FileList | File[]) {
    const incoming = Array.from(fileList).map((file) => ({ id: crypto.randomUUID(), file }))
    if (!incoming.length || isProcessing) return
    changed()
    try {
      // Same checks the worker runs, so a bad pick is reported before anything is read.
      validateImageSources([...images, ...incoming])
    } catch (caught) {
      setError(documentError(caught).message)
      return
    }
    const added = incoming.map((item) => {
      const previewUrl = URL.createObjectURL(item.file)
      return { ...item, previewUrl }
    })
    setImages((current) => [...current, ...added])
  }

  function removeImage(id: string) {
    const removed = images.find((image) => image.id === id)
    if (removed) {
      URL.revokeObjectURL(removed.previewUrl)
    }
    setImages((current) => current.filter((image) => image.id !== id))
    changed()
  }

  function moveImage(index: number, direction: -1 | 1) {
    setImages((current) => {
      const target = index + direction
      if (target < 0 || target >= current.length) return current
      const reordered = [...current]
      ;[reordered[index], reordered[target]] = [reordered[target], reordered[index]]
      return reordered
    })
    changed()
  }

  async function convert() {
    if (!images.length || isProcessing) return
    setIsProcessing(true)
    setProgress(2)
    changed()
    try {
      if (!clientRef.current) clientRef.current = new PdfWorkerClient()
      const request: PdfJobRequest = {
        version: 1, jobId: crypto.randomUUID(), sessionId: crypto.randomUUID(), revision: 0,
        operation: "pdf.from-images", pageSize, margin, sources: images.map(({ id, file }) => ({ id, file })),
      }
      const result = await clientRef.current.run(request, (event) => setProgress(workerProgress(event)))
      if (result.operation !== "pdf.from-images") throw new Error("The PDF worker returned an unexpected result. Please retry.")
      const next = { blob: result.artifact.blob, fileName: result.artifact.fileName, pageCount: result.artifact.pageCount }
      setProgress(100)
      setOutput(next)
      downloadPdfArtifact(next.blob, next.fileName)
    } catch (caught) {
      setError(caught instanceof Error && !("code" in caught) ? caught.message : documentError(caught).message)
      setProgress(0)
    } finally {
      setIsProcessing(false)
    }
  }

  return (
    <div className="mx-auto min-h-full w-full max-w-[1180px] px-5 py-10 sm:px-7 md:py-16">
      <header className="flex flex-col gap-5 border-b border-border pb-8 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-medium tracking-[0.1em] text-primary uppercase">{route.section}</p>
          <h1 className="mt-3 text-4xl font-semibold tracking-[-0.055em] text-foreground sm:text-5xl">{route.title}</h1>
          <p className="mt-3 max-w-xl text-sm leading-6 text-muted-foreground">{route.description}</p>
        </div>
        <span className="flex w-fit items-center gap-2 rounded-full border border-border bg-card/60 px-3 py-1.5 text-[11px] text-muted-foreground">
          <LockKeyhole className="size-3.5 text-primary" aria-hidden="true" /> Files stay on this device
        </span>
      </header>

      <div className="mt-8 grid gap-5 lg:grid-cols-[minmax(0,1fr)_310px]">
        <section className="placeholder-panel overflow-hidden rounded-3xl" aria-labelledby="selected-images-heading">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
            <div>
              <h2 id="selected-images-heading" className="text-sm font-medium">Your images</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                {images.length ? `${images.length} image${images.length === 1 ? "" : "s"} · ${formatBytes(totalSize)} · one page each, top to bottom` : "JPG, PNG, WebP, GIF, BMP or AVIF"}
              </p>
            </div>
            {images.length > 0 && (
              <button type="button" onClick={() => inputRef.current?.click()} disabled={isProcessing} className="flex h-9 items-center gap-2 rounded-xl border border-border bg-card px-3 text-xs font-medium hover:bg-accent disabled:opacity-40">
                <Plus className="size-4" aria-hidden="true" /> Add images
              </button>
            )}
          </div>

          <input
            ref={inputRef}
            className="sr-only"
            type="file"
            accept={accept}
            multiple
            onChange={(event) => { if (event.target.files) addFiles(event.target.files); event.target.value = "" }}
          />

          {images.length === 0 ? (
            <div className="p-5">
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                onDragEnter={(event) => { event.preventDefault(); setIsDragging(true) }}
                onDragOver={(event) => event.preventDefault()}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(event) => { event.preventDefault(); setIsDragging(false); addFiles(event.dataTransfer.files) }}
                className={`group flex min-h-[430px] w-full flex-col items-center justify-center rounded-2xl border border-dashed px-6 text-center transition-colors ${isDragging ? "border-primary bg-primary/[0.07]" : "border-border bg-background/20 hover:border-primary/50 hover:bg-primary/[0.025]"}`}
              >
                <span className="flex size-16 items-center justify-center rounded-2xl border border-border bg-card text-muted-foreground shadow-sm group-hover:text-primary">
                  <Upload className="size-6" aria-hidden="true" />
                </span>
                <span className="mt-5 text-base font-medium text-foreground">Drop images here</span>
                <span className="mt-2 max-w-sm text-sm leading-6 text-muted-foreground">or choose up to {IMAGE_LIMITS.maximumFiles} from this device</span>
                <span className="mt-5 rounded-full bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground">Choose images</span>
                <span className="mt-4 text-[10px] text-muted-foreground">Maximum 50 MB per image · phone photos keep their orientation</span>
              </button>
            </div>
          ) : (
            <div className="min-h-[430px] p-4 sm:p-5">
              <ol className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
                {images.map((image, index) => (
                  <li key={image.id} className="flex h-fit flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
                    <span className="relative block aspect-[3/4] overflow-hidden bg-muted/40">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={image.previewUrl} alt={`Page ${index + 1}: ${image.file.name}`} className="absolute inset-0 h-full w-full object-contain p-2" />
                      <span className="absolute top-2 left-2 rounded-md bg-background/85 px-1.5 py-0.5 text-[10px] font-medium tabular-nums">{index + 1}</span>
                    </span>
                    <span className="flex items-center gap-1 border-t border-border px-2 py-1.5">
                      <span className="min-w-0 flex-1 truncate text-[11px]" title={image.file.name}>{image.file.name}</span>
                      <ImageAction label={`Move ${image.file.name} earlier`} icon={ArrowUp} disabled={isProcessing || index === 0} onClick={() => moveImage(index, -1)} />
                      <ImageAction label={`Move ${image.file.name} later`} icon={ArrowDown} disabled={isProcessing || index === images.length - 1} onClick={() => moveImage(index, 1)} />
                      <ImageAction label={`Remove ${image.file.name}`} icon={Trash2} disabled={isProcessing} onClick={() => removeImage(image.id)} />
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </section>

        <aside className="h-fit rounded-3xl border border-border bg-card/70 p-5 shadow-sm">
          <span className="flex size-10 items-center justify-center rounded-2xl bg-primary/10 text-primary"><Images className="size-5" aria-hidden="true" /></span>
          <p className="mt-5 text-[10px] font-medium tracking-[0.1em] text-primary uppercase">One image per page</p>
          <h2 className="mt-1 text-base font-semibold">Output settings</h2>
          <p className="mt-2 text-xs leading-5 text-muted-foreground">JPG and PNG are placed as-is, with no re-compression. Other formats are converted losslessly.</p>

          <div className="mt-6 space-y-4 border-t border-border pt-5">
            <Segmented label="Page size" value={pageSize} onChange={(value) => { setPageSize(value as PageSize); changed() }} options={[{ value: "a4", label: "A4" }, { value: "letter", label: "Letter" }, { value: "image", label: "Fit image" }]} />
            <Segmented label="Margin" value={margin} onChange={(value) => { setMargin(value as Margin); changed() }} options={[{ value: "none", label: "None" }, { value: "small", label: "Small" }, { value: "large", label: "Large" }]} />
          </div>

          {isProcessing && (
            <div className="mt-5" aria-live="polite">
              <div className="flex items-center justify-between text-[10px] text-muted-foreground"><span>Processing locally</span><span>{progress}%</span></div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${progress}%` }} /></div>
            </div>
          )}

          <button
            type="button"
            onClick={() => void convert()}
            disabled={!images.length || isProcessing}
            className="mt-6 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-35"
          >
            {isProcessing ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : <Download className="size-4" aria-hidden="true" />}
            {isProcessing ? "Working…" : "Create PDF"}
          </button>

          {error && <p className="mt-3 rounded-xl border border-destructive/20 bg-destructive/10 px-3 py-2.5 text-[11px] leading-4 text-destructive" role="alert">{error}</p>}
          {output && !error && (
            <div className="mt-3 rounded-xl border border-primary/20 bg-primary/[0.06] px-3 py-2.5" role="status">
              <p className="flex items-center gap-2 text-[11px] text-muted-foreground"><Check className="size-3.5 shrink-0 text-primary" /> {output.pageCount} page{output.pageCount === 1 ? "" : "s"} · {formatBytes(output.blob.size)}</p>
              <button type="button" onClick={() => downloadPdfArtifact(output.blob, output.fileName)} className="mt-2 text-[11px] font-semibold text-primary hover:underline">Download again</button>
            </div>
          )}

          <div className="mt-5 flex items-start gap-2 border-t border-border pt-4 text-[10px] leading-4 text-muted-foreground">
            <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
            Processing happens in this tab. Images are never uploaded or retained.
          </div>
        </aside>
      </div>
    </div>
  )
}

function ImageAction({ label, icon: Icon, disabled, onClick }: { label: string; icon: typeof Trash2; disabled: boolean; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick} className="flex size-7 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-30">
      <Icon className="size-3.5" aria-hidden="true" />
    </button>
  )
}

function Segmented({ label, value, options, onChange }: { label: string; value: string; options: { value: string; label: string }[]; onChange: (value: string) => void }) {
  return (
    <fieldset>
      <legend className="text-[10px] font-medium tracking-[0.08em] text-muted-foreground uppercase">{label}</legend>
      <div className="mt-2 grid gap-1.5" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
        {options.map((option) => <button key={option.value} type="button" aria-pressed={value === option.value} onClick={() => onChange(option.value)} className={`min-h-9 rounded-xl border px-2 text-[11px] font-medium ${value === option.value ? "border-primary/40 bg-primary/10 text-foreground" : "border-border bg-background/30 text-muted-foreground hover:text-foreground"}`}>{option.label}</button>)}
      </div>
    </fieldset>
  )
}
