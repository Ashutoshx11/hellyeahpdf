"use client"

import * as React from "react"
import { Check, Download, FileText, ImageDown, LoaderCircle, LockKeyhole, ShieldCheck, Square, Trash2, Upload } from "lucide-react"

import { usePasswordPrompt } from "@/components/document-preview/password-prompt"
import { documentError, validatePdfSources } from "@/lib/document-runtime/contracts"
import { openPdfPreview } from "@/lib/document-runtime/preview/pdf-preview"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import { inspectAndUnlock, type InspectedSource } from "@/lib/document-runtime/jobs/unlock-sources"
import { PdfWorkerClient } from "@/lib/document-runtime/jobs/worker-client"
import { parsePageSelection } from "@/lib/document-runtime/page-ranges"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { useToolMemory } from "@/lib/workspace/tool-memory"

type Format = "png" | "jpeg"
type Output = { blob: Blob; fileName: string; count: number; width: number; height: number; capped: boolean }

// Large enough for 300 DPI on A3; bigger pages are scaled down rather than failing to allocate.
const MAXIMUM_PIXELS = 40_000_000

function stem(name: string) {
  return name.replace(/\.pdf$/i, "").replace(/[^a-z0-9-_]+/gi, "-").replace(/^-+|-+$/g, "") || "document"
}

function canvasBlob(canvas: HTMLCanvasElement, format: Format) {
  return new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("This browser could not encode the image.")), format === "png" ? "image/png" : "image/jpeg", 0.92))
}

export function PdfToImagesPage({ route }: { route: WorkspaceRoute }) {
  const [source, setSource] = useToolMemory<InspectedSource | null>("pdf-to-images:source", null)
  const [format, setFormat] = useToolMemory<Format>("pdf-to-images:format", "png")
  const [dpi, setDpi] = useToolMemory("pdf-to-images:dpi", 150)
  const [pages, setPages] = useToolMemory("pdf-to-images:pages", "all")
  const [busy, setBusy] = React.useState<"reading" | "rendering" | null>(null)
  const [progress, setProgress] = React.useState({ done: 0, total: 0 })
  const [error, setError] = React.useState<string | null>(null)
  const [output, setOutput] = useToolMemory<Output | null>("pdf-to-images:output", null)
  const [isDragging, setIsDragging] = React.useState(false)
  const inputRef = React.useRef<HTMLInputElement>(null)
  const clientRef = React.useRef<PdfWorkerClient | null>(null)
  const abortRef = React.useRef<AbortController | null>(null)
  const { ask, dialog } = usePasswordPrompt()

  React.useEffect(() => () => { clientRef.current?.dispose(); abortRef.current?.abort() }, [])

  let selection: number[] = []
  let selectionError: string | null = null
  if (source) {
    try { selection = parsePageSelection(pages, source.pageCount) } catch (caught) { selectionError = documentError(caught).message }
  }

  function changed() {
    setOutput(null)
    setError(null)
  }

  async function addFile(list: FileList | File[]) {
    const file = Array.from(list).at(-1)
    if (!file || busy) return
    changed()
    const incoming = [{ id: crypto.randomUUID(), file }]
    try { validatePdfSources(incoming) } catch (caught) { return setError(documentError(caught).message) }
    setBusy("reading")
    try {
      const client = (clientRef.current ??= new PdfWorkerClient())
      // pdf.js would also need the password, so locked files are unlocked once, up front.
      const outcome = await inspectAndUnlock((job) => client.run(job), incoming, ask)
      if (outcome.failed.length) setError(outcome.failed[0].error.message)
      else if (outcome.ready[0]) { setSource(outcome.ready[0]); setPages("all") }
    } catch (caught) {
      setError(documentError(caught).message)
    } finally {
      setBusy(null)
    }
  }

  async function convert() {
    if (!source || busy || !selection.length) return
    changed()
    setBusy("rendering")
    setProgress({ done: 0, total: selection.length })
    const abort = new AbortController()
    abortRef.current = abort
    const task = openPdfPreview(source.file)
    try {
      const document = await task.ready
      const images: Array<{ name: string; blob: Blob }> = []
      let size = { width: 0, height: 0 }
      let capped = false
      const extension = format === "png" ? "png" : "jpg"
      for (const [index, pageIndex] of selection.entries()) {
        const canvas = window.document.createElement("canvas")
        await document.renderPage({ canvas, pageNumber: pageIndex + 1, width: 1, zoom: dpi / 72, pixelRatio: 1, signal: abort.signal, maximumPixels: MAXIMUM_PIXELS })
        // The canvas CSS size is the unscaled target; a smaller bitmap means the pixel cap applied.
        if (canvas.width + 1 < parseFloat(canvas.style.width)) capped = true
        if (index === 0) size = { width: canvas.width, height: canvas.height }
        images.push({ name: `${stem(source.file.name)}-page-${pageIndex + 1}.${extension}`, blob: await canvasBlob(canvas, format) })
        canvas.width = 0
        canvas.height = 0
        setProgress({ done: index + 1, total: selection.length })
      }

      let result: Output
      if (images.length === 1) {
        result = { blob: images[0].blob, fileName: images[0].name, count: 1, ...size, capped }
      } else {
        const { default: JSZip } = await import("jszip")
        const zip = new JSZip()
        // PNG and JPEG are already compressed, so the ZIP only stores them.
        images.forEach((image) => zip.file(image.name, image.blob))
        const blob = await zip.generateAsync({ type: "blob", mimeType: "application/zip", compression: "STORE" })
        result = { blob, fileName: `${stem(source.file.name)}-images.zip`, count: images.length, ...size, capped }
      }
      setOutput(result)
      downloadPdfArtifact(result.blob, result.fileName)
    } catch (caught) {
      setError(abort.signal.aborted ? "Cancelled. Nothing was downloaded." : caught instanceof Error ? caught.message : "The pages could not be converted.")
    } finally {
      task.dispose()
      abortRef.current = null
      setBusy(null)
    }
  }

  const segmented = (label: string, value: string, options: Array<[string, string]>, onChange: (value: string) => void) => (
    <fieldset disabled={Boolean(busy)}>
      <legend className="text-[10px] font-medium tracking-[0.08em] text-muted-foreground uppercase">{label}</legend>
      <div className="mt-2 grid gap-1.5" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
        {options.map(([optionValue, optionLabel]) => <button key={optionValue} type="button" aria-pressed={value === optionValue} onClick={() => { onChange(optionValue); changed() }} className={`min-h-9 rounded-xl border px-2 text-[11px] font-medium ${value === optionValue ? "border-primary/40 bg-primary/10 text-foreground" : "border-border bg-background/30 text-muted-foreground hover:text-foreground"}`}>{optionLabel}</button>)}
      </div>
    </fieldset>
  )

  return (
    <div className="mx-auto min-h-full w-full max-w-[1180px] px-5 py-10 sm:px-7 md:py-16">
      {dialog}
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
        <section className="placeholder-panel overflow-hidden rounded-3xl p-5" aria-labelledby="images-source-heading">
          <h2 id="images-source-heading" className="text-sm font-medium">Your PDF</h2>
          <input ref={inputRef} className="sr-only" type="file" accept="application/pdf,.pdf" onChange={(event) => { if (event.target.files) void addFile(event.target.files); event.target.value = "" }} />
          {source ? (
            <div className="mt-4 flex items-center gap-3 rounded-2xl border border-border bg-card p-3.5 shadow-sm">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><FileText className="size-[18px]" aria-hidden="true" /></span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{source.file.name}</span>
                <span className="mt-0.5 block text-[11px] text-muted-foreground">{source.pageCount} page{source.pageCount === 1 ? "" : "s"}</span>
              </span>
              <button type="button" onClick={() => inputRef.current?.click()} disabled={Boolean(busy)} className="h-8 rounded-lg border border-border px-2.5 text-[11px] font-medium hover:bg-accent disabled:opacity-40">Replace</button>
              <button type="button" aria-label={`Remove ${source.file.name}`} disabled={Boolean(busy)} onClick={() => { setSource(null); changed() }} className="flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-25"><Trash2 className="size-3.5" aria-hidden="true" /></button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              onDragEnter={(event) => { event.preventDefault(); setIsDragging(true) }}
              onDragOver={(event) => event.preventDefault()}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(event) => { event.preventDefault(); setIsDragging(false); void addFile(event.dataTransfer.files) }}
              className={`group mt-4 flex min-h-[320px] w-full flex-col items-center justify-center rounded-2xl border border-dashed px-6 text-center transition-colors ${isDragging ? "border-primary bg-primary/[0.07]" : "border-border bg-background/20 hover:border-primary/50 hover:bg-primary/[0.025]"}`}
            >
              <span className="flex size-16 items-center justify-center rounded-2xl border border-border bg-card text-muted-foreground shadow-sm group-hover:text-primary">
                {busy === "reading" ? <LoaderCircle className="size-6 animate-spin" aria-hidden="true" /> : <Upload className="size-6" aria-hidden="true" />}
              </span>
              <span className="mt-5 text-base font-medium text-foreground">{busy === "reading" ? "Reading your PDF…" : "Drop a PDF here"}</span>
              <span className="mt-2 text-sm text-muted-foreground">or choose one from this device</span>
            </button>
          )}
        </section>

        <aside className="h-fit rounded-3xl border border-border bg-card/70 p-5 shadow-sm">
          <span className="flex size-10 items-center justify-center rounded-2xl bg-primary/10 text-primary"><ImageDown className="size-5" aria-hidden="true" /></span>
          <h2 className="mt-5 text-base font-semibold">Output settings</h2>
          <div className="mt-4 space-y-4">
            {segmented("Format", format, [["png", "PNG"], ["jpeg", "JPG"]], (value) => setFormat(value as Format))}
            {segmented("Resolution", String(dpi), [["72", "72 DPI"], ["150", "150 DPI"], ["300", "300 DPI"]], (value) => setDpi(Number(value)))}
            <label className="block">
              <span className="text-[10px] font-medium tracking-[0.08em] text-muted-foreground uppercase">Pages</span>
              <input value={pages} disabled={Boolean(busy)} onChange={(event) => { setPages(event.target.value); changed() }} placeholder="all, or 1-3, 5" className="mt-2 h-10 w-full rounded-xl border border-border bg-background/30 px-3 text-xs outline-none focus:border-primary" />
              <span className="mt-1.5 block text-[10px] leading-4 text-muted-foreground">{selectionError ?? (source ? `${selection.length} image${selection.length === 1 ? "" : "s"}` : "“all”, single pages or ranges")}</span>
            </label>
          </div>

          {busy === "rendering" && (
            <div className="mt-5" aria-live="polite">
              <div className="flex items-center justify-between text-[10px] text-muted-foreground"><span>Drawing page {Math.min(progress.done + 1, progress.total)} of {progress.total}</span><span>{Math.round((progress.done / Math.max(1, progress.total)) * 100)}%</span></div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${(progress.done / Math.max(1, progress.total)) * 100}%` }} /></div>
            </div>
          )}

          {busy === "rendering" ? (
            <button type="button" onClick={() => abortRef.current?.abort()} className="mt-6 flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-border bg-background px-4 text-sm font-semibold hover:bg-accent"><Square className="size-3.5" aria-hidden="true" /> Cancel</button>
          ) : (
            <button type="button" onClick={() => void convert()} disabled={!source || Boolean(busy) || !selection.length} className="mt-6 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-35">
              <Download className="size-4" aria-hidden="true" /> Convert & download
            </button>
          )}

          {error && <p className="mt-3 rounded-xl border border-destructive/20 bg-destructive/10 px-3 py-2.5 text-[11px] leading-4 text-destructive" role="alert">{error}</p>}
          {output && !error && (
            <div className="mt-3 rounded-xl border border-primary/20 bg-primary/[0.06] px-3 py-2.5" role="status">
              <p className="flex items-start gap-2 text-[11px] leading-4 text-muted-foreground"><Check className="mt-px size-3.5 shrink-0 text-primary" />
                {output.count} {format === "png" ? "PNG" : "JPG"}{output.count === 1 ? "" : "s"} · first page {output.width} × {output.height} px{output.capped ? " · very large pages were scaled down to stay under 40 megapixels" : ""}
              </p>
              <button type="button" onClick={() => downloadPdfArtifact(output.blob, output.fileName)} className="mt-2 text-[11px] font-semibold text-primary hover:underline">Download again</button>
            </div>
          )}
          <div className="mt-5 flex items-start gap-2 border-t border-border pt-4 text-[10px] leading-4 text-muted-foreground">
            <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
            Pages are drawn by pdf.js in this tab. Nothing is uploaded.
          </div>
        </aside>
      </div>
    </div>
  )
}
