"use client"

import * as React from "react"
import { Check, Download, FileText, LoaderCircle, LockKeyhole, ShieldCheck, Square, Trash2, Upload } from "lucide-react"

import { usePasswordPrompt } from "@/components/document-preview/password-prompt"
import { documentError, validatePdfSources } from "@/lib/document-runtime/contracts"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import { inspectAndUnlock, type InspectedSource } from "@/lib/document-runtime/jobs/unlock-sources"
import { PdfWorkerClient } from "@/lib/document-runtime/jobs/worker-client"
import type { PageText } from "@/lib/document-runtime/preview/contracts"
import { openPdfPreview } from "@/lib/document-runtime/preview/pdf-preview"
import { OCR_LANGUAGES, ocrPageText, recognizePdf, type OcrLanguage } from "@/lib/document-runtime/ocr/recognize"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { useToolMemory } from "@/lib/workspace/tool-memory"

import { blocksOf, bodyFontSize, plainText } from "@/lib/document-runtime/text/layout"

function stem(name: string) {
  return name.replace(/\.pdf$/i, "").replace(/[^a-z0-9-_]+/gi, "-").replace(/^-+|-+$/g, "") || "document"
}

/** PDF to Word and PDF to Text share the reading and layout steps; only the file written differs. */
export function PdfToWordPage({ route, format = "docx" }: { route: WorkspaceRoute; format?: "docx" | "txt" }) {
  const memory = format === "txt" ? "pdf-to-text" : "pdf-to-word"
  const [source, setSource] = useToolMemory<InspectedSource | null>(`${memory}:source`, null)
  const [busy, setBusy] = React.useState<"reading" | "converting" | null>(null)
  const [progress, setProgress] = React.useState({ done: 0, total: 0 })
  const [error, setError] = React.useState<string | null>(null)
  const [output, setOutput] = useToolMemory<{ blob: Blob; fileName: string; paragraphs: number } | null>(`${memory}:output`, null)
  const [isDragging, setIsDragging] = React.useState(false)
  // Set when a PDF turns out to be a scan, so OCR can be offered instead of a dead end.
  const [scanned, setScanned] = React.useState(false)
  const [ocrLanguages, setOcrLanguages] = useToolMemory<OcrLanguage[]>(`${memory}:ocr-languages`, ["eng"])
  const inputRef = React.useRef<HTMLInputElement>(null)
  const clientRef = React.useRef<PdfWorkerClient | null>(null)
  const cancelledRef = React.useRef(false)
  const abortRef = React.useRef<AbortController | null>(null)
  const { ask, dialog } = usePasswordPrompt()

  React.useEffect(() => () => { clientRef.current?.dispose(); cancelledRef.current = true; abortRef.current?.abort() }, [])

  async function addFile(list: FileList | File[]) {
    const file = Array.from(list).at(-1)
    if (!file || busy) return
    setError(null)
    setOutput(null)
    setScanned(false)
    const incoming = [{ id: crypto.randomUUID(), file }]
    try { validatePdfSources(incoming) } catch (caught) { return setError(documentError(caught).message) }
    setBusy("reading")
    try {
      const client = (clientRef.current ??= new PdfWorkerClient())
      const outcome = await inspectAndUnlock((job) => client.run(job), incoming, ask)
      if (outcome.failed.length) setError(outcome.failed[0].error.message)
      else if (outcome.ready[0]) setSource(outcome.ready[0])
    } catch (caught) {
      setError(documentError(caught).message)
    } finally {
      setBusy(null)
    }
  }

  /** Reads each page's text; with `withOcr`, scanned pages are read by Tesseract instead. */
  async function readPages(file: File, withOcr: boolean): Promise<PageText[]> {
    if (withOcr) {
      const abort = new AbortController()
      abortRef.current = abort
      const dpi = 200
      const { pages } = await recognizePdf(file, {
        languages: ocrLanguages, dpi, signal: abort.signal,
        onProgress: (step) => setProgress({ done: Math.max(0, step.page - 1) + (step.stage === "reading" ? step.fraction : 0), total: step.pages || 1 }),
      })
      return pages.map((page) => ocrPageText(page, dpi))
    }
    const task = openPdfPreview(file)
    try {
      const document = await task.ready
      setProgress({ done: 0, total: document.pageCount })
      const pages: PageText[] = []
      for (let number = 1; number <= document.pageCount; number += 1) {
        if (cancelledRef.current) throw new Error("Cancelled. Nothing was downloaded.")
        pages.push(await document.pageText(number))
        setProgress({ done: number, total: document.pageCount })
      }
      return pages
    } finally {
      task.dispose()
    }
  }

  async function convert(withOcr = false) {
    if (!source || busy) return
    setError(null)
    setOutput(null)
    setBusy("converting")
    cancelledRef.current = false
    try {
      const pages = await readPages(source.file, withOcr)
      const characters = pages.reduce((sum, page) => sum + page.items.reduce((count, item) => count + item.text.trim().length, 0), 0)
      if (characters < 20) {
        if (withOcr) throw new Error("No text could be recognised in this PDF. Try the other language, or check that the scan is clear.")
        setScanned(true)
        throw new Error("This PDF has no selectable text (it looks scanned). Read it with OCR below; each page takes a few seconds.")
      }
      const body = bodyFontSize(pages)
      const blocks = pages.map((page) => blocksOf(page, body))
      let blob: Blob
      if (format === "txt") blob = new Blob([plainText(blocks)], { type: "text/plain;charset=utf-8" })
      else {
        // The Word writer is loaded only when someone converts.
        const { writeDocx } = await import("../model/docx-writer")
        blob = await writeDocx(blocks, source.file.name.replace(/\.pdf$/i, ""))
      }
      const result = { blob, fileName: `${stem(source.file.name)}.${format}`, paragraphs: blocks.flat().length }
      setOutput(result)
      downloadPdfArtifact(result.blob, result.fileName)
    } catch (caught) {
      setError(cancelledRef.current || abortRef.current?.signal.aborted ? "Cancelled. Nothing was downloaded." : caught instanceof Error ? caught.message : "This PDF could not be converted.")
    } finally {
      abortRef.current = null
      setBusy(null)
    }
  }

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
        <section className="placeholder-panel overflow-hidden rounded-3xl p-5" aria-labelledby="word-source-heading">
          <h2 id="word-source-heading" className="text-sm font-medium">Your PDF</h2>
          <input ref={inputRef} className="sr-only" type="file" accept="application/pdf,.pdf" aria-label="Choose a PDF to convert" onChange={(event) => { if (event.target.files) void addFile(event.target.files); event.target.value = "" }} />
          {source ? (
            <div className="mt-4 flex items-center gap-3 rounded-2xl border border-border bg-card p-3.5 shadow-sm">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><FileText className="size-[18px]" aria-hidden="true" /></span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{source.file.name}</span>
                <span className="mt-0.5 block text-[11px] text-muted-foreground">{source.pageCount} page{source.pageCount === 1 ? "" : "s"}</span>
              </span>
              <button type="button" onClick={() => inputRef.current?.click()} disabled={Boolean(busy)} className="h-8 rounded-lg border border-border px-2.5 text-[11px] font-medium hover:bg-accent disabled:opacity-40">Replace</button>
              <button type="button" aria-label={`Remove ${source.file.name}`} disabled={Boolean(busy)} onClick={() => { setSource(null); setOutput(null); setScanned(false) }} className="flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-25"><Trash2 className="size-3.5" aria-hidden="true" /></button>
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
          <h2 className="text-base font-semibold">What you get</h2>
          <ul className="mt-3 list-disc space-y-1.5 pl-4 text-xs leading-5 text-muted-foreground">
            {format === "txt" ? <>
              <li>A UTF-8 .txt file with the text in reading order, one paragraph per block.</li>
              <li>Pages are separated by a page break (form feed).</li>
              <li>Formatting, tables and pictures are left out.</li>
            </> : <>
              <li>An editable Word file with your text, paragraphs, headings and lists.</li>
              <li>Each PDF page starts on a new page.</li>
              <li>Exact layout, tables, columns and pictures aren’t reproduced. For an exact copy, use PDF to Images.</li>
            </>}
          </ul>
          {busy === "converting" && (
            <div className="mt-5" aria-live="polite">
              <div className="flex items-center justify-between text-[10px] text-muted-foreground"><span>Reading page {Math.min(progress.done + 1, Math.max(progress.total, 1))} of {progress.total || "…"}</span><span>{Math.round((progress.done / Math.max(1, progress.total)) * 100)}%</span></div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${(progress.done / Math.max(1, progress.total)) * 100}%` }} /></div>
            </div>
          )}
          {busy === "converting" ? (
            <button type="button" onClick={() => { cancelledRef.current = true; abortRef.current?.abort() }} className="mt-6 flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-border bg-background px-4 text-sm font-semibold hover:bg-accent"><Square className="size-3.5" aria-hidden="true" /> Cancel</button>
          ) : (
            <button type="button" onClick={() => void convert()} disabled={!source || Boolean(busy)} className="mt-6 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-35">
              <Download className="size-4" aria-hidden="true" /> {format === "txt" ? "Save as text" : "Convert to Word"}
            </button>
          )}
          {error && <p className="mt-3 rounded-xl border border-destructive/20 bg-destructive/10 px-3 py-2.5 text-[11px] leading-4 text-destructive" role="alert">{error}</p>}
          {scanned && !busy && (
            <div className="mt-3 space-y-2 rounded-xl border border-border bg-background/30 p-3">
              <p className="text-[11px] font-medium">Read the scan with OCR</p>
              <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="OCR language">
                {OCR_LANGUAGES.map((option) => {
                  const key = option.value.join("+")
                  return <button key={key} type="button" aria-pressed={ocrLanguages.join("+") === key} onClick={() => setOcrLanguages(option.value)} className={`min-h-8 rounded-lg border px-2 text-[10px] font-medium ${ocrLanguages.join("+") === key ? "border-primary/40 bg-primary/10" : "border-border text-muted-foreground"}`}>{option.label}</button>
                })}
              </div>
              <button type="button" onClick={() => void convert(true)} className="flex h-9 w-full items-center justify-center gap-2 rounded-lg bg-primary text-xs font-semibold text-primary-foreground hover:opacity-90">Read with OCR</button>
              <p className="text-[10px] leading-4 text-muted-foreground">The first run downloads the OCR engine (about 6 MB) and keeps it for next time.</p>
            </div>
          )}
          {output && !error && (
            <div className="mt-3 rounded-xl border border-primary/20 bg-primary/[0.06] px-3 py-2.5" role="status">
              <p className="flex items-center gap-2 text-[11px] text-muted-foreground"><Check className="size-3.5 shrink-0 text-primary" /> {output.paragraphs} paragraph{output.paragraphs === 1 ? "" : "s"} written to {output.fileName}</p>
              <button type="button" onClick={() => downloadPdfArtifact(output.blob, output.fileName)} className="mt-2 text-[11px] font-semibold text-primary hover:underline">Download again</button>
            </div>
          )}
          <div className="mt-5 flex items-start gap-2 border-t border-border pt-4 text-[10px] leading-4 text-muted-foreground">
            <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
            Text is read by pdf.js in this tab. Nothing is uploaded.
          </div>
        </aside>
      </div>
    </div>
  )
}
