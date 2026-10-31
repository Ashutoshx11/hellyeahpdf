"use client"

import * as React from "react"
import {
  Archive,
  ArrowDown,
  ArrowUp,
  Check,
  Crop,
  Download,
  ImageDown,
  FileText,
  FlipHorizontal2,
  Grid2X2,
  Layers3,
  LayoutGrid,
  LoaderCircle,
  LockKeyhole,
  Minimize2,
  Plus,
  Scissors,
  ShieldCheck,
  Trash2,
  Upload,
} from "lucide-react"

import { outputDetail, toolOperation, type PageToolOptions, type PageToolOutput, type PageToolSlug, type SelectedPdf } from "../model/page-tool-request"
import { documentError, validatePdfSources, type PdfJobRequest, type PdfOperationOptions, type PdfProgress } from "@/lib/document-runtime/contracts"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import { PdfWorkerClient } from "@/lib/document-runtime/jobs/worker-client"
import { inspectAndUnlock } from "@/lib/document-runtime/jobs/unlock-sources"
import { usePasswordPrompt } from "@/components/document-preview/password-prompt"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { useToolMemory } from "@/lib/workspace/tool-memory"

const toolConfigs: Record<PageToolSlug, {
  icon: typeof FileText
  eyebrow: string
  helper: string
  action: string
  minimumFiles: number
  maximumFiles: number
}> = {
  "compress-pdf": { icon: Minimize2, eyebrow: "Shrink file size", helper: "Re-encode photos and scans as smaller JPEGs; text and drawings stay sharp.", action: "Compress & download", minimumFiles: 1, maximumFiles: 1 },
  "split-pdf": { icon: Scissors, eyebrow: "Extract precisely", helper: "Separate every page or turn custom page ranges into individual PDFs.", action: "Split & download", minimumFiles: 1, maximumFiles: 1 },
  "alternate-mix": { icon: Layers3, eyebrow: "Interleave documents", helper: "Combine two PDFs by alternating one page from each document.", action: "Mix & download", minimumFiles: 2, maximumFiles: 2 },
  "pages-per-sheet": { icon: Grid2X2, eyebrow: "Create compact sheets", helper: "Place two or four original pages onto each A4 output sheet.", action: "Create sheets", minimumFiles: 1, maximumFiles: 1 },
  "flip-mirror": { icon: FlipHorizontal2, eyebrow: "Mirror every page", helper: "Flip the complete PDF horizontally or vertically while preserving vectors.", action: "Flip & download", minimumFiles: 1, maximumFiles: 1 },
  "organize-pages": { icon: LayoutGrid, eyebrow: "Rebuild the page order", helper: "Reorder, remove, or duplicate pages with one precise page sequence.", action: "Organize & download", minimumFiles: 1, maximumFiles: 1 },
  "crop-resize": { icon: Crop, eyebrow: "Refine page bounds", helper: "Trim equal margins and optionally fit pages to A4 or US Letter.", action: "Crop & download", minimumFiles: 1, maximumFiles: 1 },
  "pdf-to-zip": { icon: Archive, eyebrow: "Package for delivery", helper: "Bundle original PDFs or extract every page as its own PDF inside a ZIP.", action: "Create ZIP", minimumFiles: 1, maximumFiles: 30 },
  "extract-images": { icon: ImageDown, eyebrow: "Save embedded pictures", helper: "Save the photos and graphics inside a PDF as image files, without re-compressing them.", action: "Save pictures", minimumFiles: 1, maximumFiles: 1 },
}

const defaultOptions: PageToolOptions = {
  splitMode: "every",
  pageRange: "1-3, 4, 5-7",
  reverseSecond: false,
  pagesPerSheet: 2,
  flipDirection: "horizontal",
  pageOrder: "",
  pageSize: "original",
  cropMargin: 0,
  zipMode: "originals",
  minimumImageSize: 32,
  compression: "balanced",
}

function formatBytes(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(bytes > 10 * 1024 * 1024 ? 0 : 1)} MB`
}

function workerProgress(event: PdfProgress) {
  if (event.stage === "saving") return 80
  if (event.stage === "validating") return 86
  if (event.stage === "packaging") return 86 + Math.round(((event.completed ?? 0) / (event.total ?? 100)) * 12)
  return event.total ? 8 + Math.round(((event.completed ?? 0) / event.total) * 70) : 8
}

function jobRequest(operation: PdfOperationOptions, sources: SelectedPdf[] | File[]): PdfJobRequest {
  return {
    version: 1, jobId: crypto.randomUUID(), sessionId: crypto.randomUUID(), revision: 0, ...operation,
    sources: sources.map((item) => item instanceof File ? { id: crypto.randomUUID(), file: item } : { id: item.id, file: item.file }),
  }
}

function downloadOutput(output: PageToolOutput) {
  downloadPdfArtifact(output.blob, output.fileName)
}

export function PageManagementToolPage({ route }: { route: WorkspaceRoute }) {
  const tool = route.path.split("/").at(-1) as PageToolSlug
  const config = toolConfigs[tool]
  const [files, setFiles] = useToolMemory<SelectedPdf[]>(`${route.path}:files`, [])
  const [options, setOptions] = useToolMemory<PageToolOptions>(`${route.path}:options`, defaultOptions)
  const [isReading, setIsReading] = React.useState(false)
  const [isProcessing, setIsProcessing] = React.useState(false)
  const [isDragging, setIsDragging] = React.useState(false)
  const [progress, setProgress] = React.useState(0)
  const [message, setMessage] = React.useState<string | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [lastOutput, setLastOutput] = useToolMemory<PageToolOutput | null>(`${route.path}:output`, null)
  const inputRef = React.useRef<HTMLInputElement>(null)
  const clientRef = React.useRef<PdfWorkerClient | null>(null)
  const { ask: askPassword, dialog: passwordDialog } = usePasswordPrompt()

  React.useEffect(() => () => clientRef.current?.dispose(), [])

  if (!config) return null

  const totalPages = files.reduce((sum, item) => sum + item.pageCount, 0)
  const totalSize = files.reduce((sum, item) => sum + item.file.size, 0)
  const canProcess = files.length >= config.minimumFiles && files.length <= config.maximumFiles && !isReading && !isProcessing
  const acceptsMultiple = config.maximumFiles > 1
  const Icon = config.icon

  function updateOptions(patch: Partial<PageToolOptions>) {
    setOptions((current) => ({ ...current, ...patch }))
    setMessage(null)
    setError(null)
  }

  async function addFiles(fileList: FileList | File[]) {
    const incoming = Array.from(fileList)
    if (!incoming.length) return
    setIsReading(true)
    setError(null)
    setMessage(null)
    setLastOutput(null)

    try {
      const pdfFiles = incoming.filter((file) => file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf"))
      if (pdfFiles.length !== incoming.length) throw new Error("Only PDF files can be used here.")
      const request = jobRequest({ operation: "pdf.inspect" }, acceptsMultiple ? pdfFiles : pdfFiles.slice(-1))
      // Check count and size limits before the worker reads any bytes.
      validatePdfSources(acceptsMultiple ? [...files, ...request.sources] : request.sources)

      if (!clientRef.current) clientRef.current = new PdfWorkerClient()
      const client = clientRef.current
      // Locked PDFs are unlocked here (asking for a password only if needed), so every tool accepts them.
      const outcome = await inspectAndUnlock((job) => client.run(job), request.sources, askPassword)
      if (outcome.failed.length) throw new Error(outcome.failed[0].error.message)
      const inspected: SelectedPdf[] = outcome.ready
      const notes = [
        outcome.unlocked.length ? `Unlocked ${outcome.unlocked.map((name) => `“${name}”`).join(", ")}.` : "",
        outcome.skipped.length ? `Left out ${outcome.skipped.map((name) => `“${name}”`).join(", ")} (no password).` : "",
      ].filter(Boolean)
      if (notes.length) setMessage(notes.join(" "))

      const next = acceptsMultiple ? [...files, ...inspected].slice(0, config.maximumFiles) : inspected.slice(-1)
      setFiles(next)
      if (tool === "organize-pages" && next[0]) setOptions((current) => ({ ...current, pageOrder: `1-${next[0].pageCount}` }))
      if (acceptsMultiple && files.length + inspected.length > config.maximumFiles) {
        setMessage(`This tool accepts up to ${config.maximumFiles} PDFs.`)
      }
    } catch (caught) {
      setError(caught instanceof Error && !("code" in caught) ? caught.message : documentError(caught).message)
    } finally {
      setIsReading(false)
    }
  }

  function removeFile(index: number) {
    setFiles((current) => current.filter((_, fileIndex) => fileIndex !== index))
    setLastOutput(null)
    setMessage(null)
  }

  function moveFile(index: number, direction: -1 | 1) {
    setFiles((current) => {
      const target = index + direction
      if (target < 0 || target >= current.length) return current
      const reordered = [...current]
      ;[reordered[index], reordered[target]] = [reordered[target], reordered[index]]
      return reordered
    })
  }

  async function processFiles() {
    if (!canProcess) return
    setIsProcessing(true)
    setProgress(2)
    setError(null)
    setMessage(null)
    setLastOutput(null)

    try {
      if (!clientRef.current) clientRef.current = new PdfWorkerClient()
      const result = await clientRef.current.run(jobRequest(toolOperation(tool, options), files), (event) => setProgress(workerProgress(event)))
      if (!("artifact" in result)) throw new Error("The PDF worker returned an unexpected result. Please retry.")
      const output: PageToolOutput = { blob: result.artifact.blob, fileName: result.artifact.fileName, detail: outputDetail(tool, options, result.artifact, files) }
      setProgress(100)
      setLastOutput(output)
      setMessage(output.detail)
      downloadOutput(output)
    } catch (caught) {
      setError(caught instanceof Error && !("code" in caught) ? caught.message : documentError(caught).message)
      setProgress(0)
    } finally {
      setIsProcessing(false)
    }
  }

  return (
    <div className="mx-auto min-h-full w-full max-w-[1180px] px-5 py-10 sm:px-7 md:py-16">
      {passwordDialog}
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
        <section className="placeholder-panel overflow-hidden rounded-3xl" aria-labelledby="selected-files-heading">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
            <div>
              <h2 id="selected-files-heading" className="text-sm font-medium">Your PDFs</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                {files.length ? `${files.length} file${files.length === 1 ? "" : "s"} · ${totalPages} pages · ${formatBytes(totalSize)}` : config.helper}
              </p>
            </div>
            {files.length > 0 && (
              <button type="button" onClick={() => inputRef.current?.click()} className="flex h-9 items-center gap-2 rounded-xl border border-border bg-card px-3 text-xs font-medium hover:bg-accent">
                <Plus className="size-4" aria-hidden="true" /> {acceptsMultiple ? "Add PDFs" : "Replace PDF"}
              </button>
            )}
          </div>

          <input
            ref={inputRef}
            className="sr-only"
            type="file"
            accept="application/pdf,.pdf"
            multiple={acceptsMultiple}
            onChange={(event) => { if (event.target.files) void addFiles(event.target.files); event.target.value = "" }}
          />

          {files.length === 0 ? (
            <div className="p-5">
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                onDragEnter={(event) => { event.preventDefault(); setIsDragging(true) }}
                onDragOver={(event) => event.preventDefault()}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(event) => { event.preventDefault(); setIsDragging(false); void addFiles(event.dataTransfer.files) }}
                className={`group flex min-h-[430px] w-full flex-col items-center justify-center rounded-2xl border border-dashed px-6 text-center transition-colors ${isDragging ? "border-primary bg-primary/[0.07]" : "border-border bg-background/20 hover:border-primary/50 hover:bg-primary/[0.025]"}`}
              >
                <span className="flex size-16 items-center justify-center rounded-2xl border border-border bg-card text-muted-foreground shadow-sm group-hover:text-primary">
                  {isReading ? <LoaderCircle className="size-6 animate-spin" aria-hidden="true" /> : <Upload className="size-6" aria-hidden="true" />}
                </span>
                <span className="mt-5 text-base font-medium text-foreground">{isReading ? "Reading your PDF…" : `Drop ${acceptsMultiple ? "PDFs" : "a PDF"} here`}</span>
                <span className="mt-2 max-w-sm text-sm leading-6 text-muted-foreground">or choose {acceptsMultiple ? `up to ${config.maximumFiles} files` : "one file"} from this device</span>
                <span className="mt-5 rounded-full bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground">Choose {acceptsMultiple ? "PDFs" : "PDF"}</span>
                <span className="mt-4 text-[10px] text-muted-foreground">Maximum 250 MB per file</span>
              </button>
            </div>
          ) : (
            <div className="min-h-[430px] p-4 sm:p-5">
              <ol className="space-y-2">
                {files.map((item, index) => (
                  <li key={`${item.file.name}-${item.file.lastModified}-${index}`} className="flex items-center gap-3 rounded-2xl border border-border bg-card p-3.5 shadow-sm">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><FileText className="size-[18px]" aria-hidden="true" /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{item.file.name}</span>
                      <span className="mt-0.5 block text-[11px] text-muted-foreground">{item.pageCount} page{item.pageCount === 1 ? "" : "s"} · {formatBytes(item.file.size)}</span>
                    </span>
                    {acceptsMultiple && (
                      <span className="hidden items-center gap-0.5 sm:flex">
                        <FileAction label="Move up" icon={ArrowUp} disabled={index === 0} onClick={() => moveFile(index, -1)} />
                        <FileAction label="Move down" icon={ArrowDown} disabled={index === files.length - 1} onClick={() => moveFile(index, 1)} />
                      </span>
                    )}
                    <FileAction label={`Remove ${item.file.name}`} icon={Trash2} onClick={() => removeFile(index)} destructive />
                  </li>
                ))}
              </ol>
              {files.length < config.minimumFiles && (
                <button type="button" onClick={() => inputRef.current?.click()} className="mt-3 flex w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-border px-4 py-5 text-xs font-medium text-muted-foreground hover:border-primary/40 hover:text-primary">
                  <Plus className="size-4" aria-hidden="true" /> Add {config.minimumFiles - files.length} more PDF{config.minimumFiles - files.length === 1 ? "" : "s"}
                </button>
              )}
            </div>
          )}
        </section>

        <aside className="h-fit rounded-3xl border border-border bg-card/70 p-5 shadow-sm">
          <span className="flex size-10 items-center justify-center rounded-2xl bg-primary/10 text-primary"><Icon className="size-5" aria-hidden="true" /></span>
          <p className="mt-5 text-[10px] font-medium tracking-[0.1em] text-primary uppercase">{config.eyebrow}</p>
          <h2 className="mt-1 text-base font-semibold">Output settings</h2>
          <p className="mt-2 text-xs leading-5 text-muted-foreground">{config.helper}</p>

          <div className="mt-6 border-t border-border pt-5">
            <ToolOptions tool={tool} options={options} pageCount={files[0]?.pageCount ?? 0} onChange={updateOptions} />
          </div>

          {isProcessing && (
            <div className="mt-5" aria-live="polite">
              <div className="flex items-center justify-between text-[10px] text-muted-foreground"><span>Processing locally</span><span>{progress}%</span></div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${progress}%` }} /></div>
            </div>
          )}

          <button
            type="button"
            onClick={processFiles}
            disabled={!canProcess}
            className="mt-6 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-35"
          >
            {isProcessing ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : <Download className="size-4" aria-hidden="true" />}
            {isProcessing ? "Working…" : config.action}
          </button>

          {error && <p className="mt-3 rounded-xl border border-destructive/20 bg-destructive/10 px-3 py-2.5 text-[11px] leading-4 text-destructive" role="alert">{error}</p>}
          {message && !error && (
            <div className="mt-3 rounded-xl border border-primary/20 bg-primary/[0.06] px-3 py-2.5" role="status">
              <p className="flex items-center gap-2 text-[11px] text-muted-foreground"><Check className="size-3.5 shrink-0 text-primary" /> {message}</p>
              {lastOutput && <button type="button" onClick={() => downloadOutput(lastOutput)} className="mt-2 text-[11px] font-semibold text-primary hover:underline">Download again</button>}
            </div>
          )}

          <div className="mt-5 flex items-start gap-2 border-t border-border pt-4 text-[10px] leading-4 text-muted-foreground">
            <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
            Processing happens in this tab. Files are never uploaded or retained.
          </div>
        </aside>
      </div>
    </div>
  )
}

function ToolOptions({ tool, options, pageCount, onChange }: {
  tool: PageToolSlug
  options: PageToolOptions
  pageCount: number
  onChange: (patch: Partial<PageToolOptions>) => void
}) {
  if (tool === "compress-pdf") return (
    <div className="space-y-4">
      <SegmentedControl label="Compression" value={options.compression} options={[{ value: "lossless", label: "Lossless" }, { value: "balanced", label: "Balanced" }, { value: "strong", label: "Strong" }]} onChange={(value) => onChange({ compression: value as PageToolOptions["compression"] })} />
      <SettingNote>{{
        lossless: "Only tidies the file structure. Nothing visible changes; savings are usually small.",
        balanced: "Photos and scans become JPEGs at quality 75, at most 2500 px on the long side. Text and vector graphics are untouched.",
        strong: "Photos and scans become JPEGs at quality 50, at most 1500 px. Smallest files; fine print in scans can blur.",
      }[options.compression]}</SettingNote>
    </div>
  )

  if (tool === "split-pdf") return (
    <div className="space-y-4">
      <SegmentedControl label="Split method" value={options.splitMode} options={[{ value: "every", label: "Every page" }, { value: "custom", label: "Ranges" }]} onChange={(value) => onChange({ splitMode: value as PageToolOptions["splitMode"] })} />
      {options.splitMode === "custom" && <TextSetting label="Page ranges" value={options.pageRange} placeholder={pageCount ? `1-${Math.min(3, pageCount)}, ${pageCount}` : "1-3, 5, 8-10"} onChange={(pageRange) => onChange({ pageRange })} hint="Each comma-separated range becomes its own PDF." />}
    </div>
  )

  if (tool === "alternate-mix") return (
    <ToggleSetting label="Reverse second PDF" description="Useful for double-sided scans made in two passes." checked={options.reverseSecond} onChange={(reverseSecond) => onChange({ reverseSecond })} />
  )

  if (tool === "pages-per-sheet") return <SegmentedControl label="Layout" value={String(options.pagesPerSheet)} options={[{ value: "2", label: "2 per sheet" }, { value: "4", label: "4 per sheet" }]} onChange={(value) => onChange({ pagesPerSheet: Number(value) as 2 | 4 })} />
  if (tool === "flip-mirror") return <SegmentedControl label="Flip direction" value={options.flipDirection} options={[{ value: "horizontal", label: "Horizontal" }, { value: "vertical", label: "Vertical" }]} onChange={(value) => onChange({ flipDirection: value as PageToolOptions["flipDirection"] })} />
  if (tool === "organize-pages") return <TextSetting label="New page order" value={options.pageOrder} placeholder={pageCount ? `1-${pageCount}` : "3, 1-2, 2"} onChange={(pageOrder) => onChange({ pageOrder })} hint="Use a page twice to duplicate it; omit it to remove it." />

  if (tool === "crop-resize") return (
    <div className="space-y-4">
      <SelectSetting label="Output size" value={options.pageSize} onChange={(pageSize) => onChange({ pageSize: pageSize as PageToolOptions["pageSize"] })} options={[{ value: "original", label: "Keep cropped size" }, { value: "a4", label: "Fit to A4" }, { value: "letter", label: "Fit to US Letter" }]} />
      <NumberSetting label="Trim each edge" value={options.cropMargin} suffix="mm" onChange={(cropMargin) => onChange({ cropMargin })} />
    </div>
  )

  if (tool === "pdf-to-zip") return <SegmentedControl label="Package" value={options.zipMode} options={[{ value: "originals", label: "Original PDFs" }, { value: "pages", label: "Every page" }]} onChange={(value) => onChange({ zipMode: value as PageToolOptions["zipMode"] })} />
  if (tool === "extract-images") return (
    <div className="space-y-4">
      <SegmentedControl label="Leave out small images" value={String(options.minimumImageSize)} options={[{ value: "0", label: "Keep all" }, { value: "32", label: "Icons" }, { value: "100", label: "Under 100 px" }]} onChange={(value) => onChange({ minimumImageSize: Number(value) })} />
      <SettingNote>JPEG pictures are saved exactly as stored. Other pictures become lossless PNGs. Pictures in formats that can’t be saved exactly (such as CMYK) are counted, not converted.</SettingNote>
    </div>
  )
  return null
}

function SettingNote({ children }: { children: React.ReactNode }) {
  return <p className="rounded-xl border border-border bg-background/30 px-3 py-3 text-[11px] leading-5 text-muted-foreground">{children}</p>
}

function SegmentedControl({ label, value, options, onChange }: { label: string; value: string; options: { value: string; label: string }[]; onChange: (value: string) => void }) {
  return (
    <fieldset>
      <legend className="text-[10px] font-medium tracking-[0.08em] text-muted-foreground uppercase">{label}</legend>
      <div className="mt-2 grid gap-1.5" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
        {options.map((option) => <button key={option.value} type="button" aria-pressed={value === option.value} onClick={() => onChange(option.value)} className={`min-h-9 rounded-xl border px-2 text-[11px] font-medium ${value === option.value ? "border-primary/40 bg-primary/10 text-foreground" : "border-border bg-background/30 text-muted-foreground hover:text-foreground"}`}>{option.label}</button>)}
      </div>
    </fieldset>
  )
}

function TextSetting({ label, value, placeholder, hint, onChange }: { label: string; value: string; placeholder: string; hint: string; onChange: (value: string) => void }) {
  return (
    <label className="block">
      <span className="text-[10px] font-medium tracking-[0.08em] text-muted-foreground uppercase">{label}</span>
      <input value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} className="mt-2 h-10 w-full rounded-xl border border-border bg-background/30 px-3 text-xs text-foreground outline-none focus:border-primary" />
      <span className="mt-1.5 block text-[10px] leading-4 text-muted-foreground">{hint}</span>
    </label>
  )
}

function SelectSetting({ label, value, options, onChange }: { label: string; value: string; options: { value: string; label: string }[]; onChange: (value: string) => void }) {
  return (
    <label className="block">
      <span className="text-[10px] font-medium tracking-[0.08em] text-muted-foreground uppercase">{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value)} className="mt-2 h-10 w-full rounded-xl border border-border bg-background px-3 text-xs text-foreground outline-none focus:border-primary">
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </label>
  )
}

function NumberSetting({ label, value, suffix, onChange }: { label: string; value: number; suffix: string; onChange: (value: number) => void }) {
  return (
    <label className="block">
      <span className="text-[10px] font-medium tracking-[0.08em] text-muted-foreground uppercase">{label}</span>
      <span className="mt-2 flex h-10 items-center rounded-xl border border-border bg-background/30 px-3 focus-within:border-primary">
        <input type="number" min={0} max={50} step={1} value={value} onChange={(event) => onChange(Math.max(0, Math.min(50, Number(event.target.value))))} className="min-w-0 flex-1 bg-transparent text-xs text-foreground outline-none" />
        <span className="text-[10px] text-muted-foreground">{suffix}</span>
      </span>
    </label>
  )
}

function ToggleSetting({ label, description, checked, onChange }: { label: string; description: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className="flex w-full items-center gap-3 rounded-xl border border-border bg-background/30 p-3 text-left">
      <span className="min-w-0 flex-1"><span className="block text-xs font-medium">{label}</span><span className="mt-1 block text-[10px] leading-4 text-muted-foreground">{description}</span></span>
      <span className={`relative h-5 w-9 rounded-full transition-colors ${checked ? "bg-primary" : "bg-muted"}`}><span className={`absolute top-0.5 size-4 rounded-full bg-white shadow-sm transition-transform ${checked ? "translate-x-[18px]" : "translate-x-0.5"}`} /></span>
    </button>
  )
}

function FileAction({ label, icon: Icon, onClick, disabled = false, destructive = false }: { label: string; icon: typeof ArrowUp; onClick: () => void; disabled?: boolean; destructive?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-label={label} title={label} className={`flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-20 ${destructive ? "hover:bg-destructive/10 hover:text-destructive" : ""}`}>
      <Icon className="size-3.5" aria-hidden="true" />
    </button>
  )
}
