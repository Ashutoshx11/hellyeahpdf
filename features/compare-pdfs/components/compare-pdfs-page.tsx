"use client"

import * as React from "react"
import { ArrowLeftRight, Download, FileText, ImageIcon, LoaderCircle, LockKeyhole, Minus, Plus, Replace, Trash2, Upload } from "lucide-react"

import { usePasswordPrompt } from "@/components/document-preview/password-prompt"
import { compareDocuments, type CompareProgress, type CompareResult } from "@/lib/document-runtime/compare/compare-documents"
import type { Change } from "@/lib/document-runtime/compare/diff"
import { changeMarks, describeChange, lineRects } from "@/lib/document-runtime/compare/marks"
import { documentError, validatePdfSources } from "@/lib/document-runtime/contracts"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import { inspectAndUnlock, type InspectedSource } from "@/lib/document-runtime/jobs/unlock-sources"
import { PdfWorkerClient } from "@/lib/document-runtime/jobs/worker-client"
import { openPdfPreview } from "@/lib/document-runtime/preview/pdf-preview"
import type { PreviewDocument } from "@/lib/document-runtime/preview/contracts"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { useToolMemory } from "@/lib/workspace/tool-memory"

type Side = "original" | "revised"
type Rect = [number, number, number, number]
type Entry = { key: string; page: number; kind: "added" | "removed" | "changed" | "visual"; text: string }

function stem(name: string) {
  return name.replace(/\.pdf$/i, "").replace(/[^a-z0-9-_]+/gi, "-").replace(/^-+|-+$/g, "") || "document"
}

/** The list shown beside the pages: every word change, then pages that only look different. */
function entries(result: CompareResult): Entry[] {
  const words = (result.changes ?? []).map((change, index): Entry => {
    const page = (change.added[0] ?? change.after ?? change.before ?? change.removed[0])?.page ?? 1
    const kind = change.added.length && change.removed.length ? "changed" : change.added.length ? "added" : "removed"
    return { key: `w${index}`, page, kind, text: describeChange(change) }
  })
  const visual = result.visual.map((page): Entry => ({ key: `v${page}`, page, kind: "visual", text: "Pictures, drawings or layout look different" }))
  const extra = [
    ...result.onlyIn.original.map((page): Entry => ({ key: `o${page}`, page, kind: "removed", text: "Page only in the original" })),
    ...result.onlyIn.revised.map((page): Entry => ({ key: `r${page}`, page, kind: "added", text: "Page only in the revision" })),
  ]
  return [...words, ...visual, ...extra].sort((first, second) => first.page - second.page)
}

/** Highlight boxes for one side, by page, in the page's shown coordinates. */
function highlights(changes: Change[], side: Side) {
  return lineRects(changes.flatMap((change) => side === "original" ? change.removed : change.added), (word) => word.box)
}

/** Keeps a preview of a file open while it's shown, to draw its pages. */
function usePreview(file: File | undefined) {
  const [document, setDocument] = React.useState<{ file: File; preview: PreviewDocument } | null>(null)
  React.useEffect(() => {
    if (!file) return
    const task = openPdfPreview(file)
    task.ready.then((preview) => setDocument({ file, preview })).catch(() => undefined)
    return () => task.dispose()
  }, [file])
  return document && document.file === file ? document.preview : null
}

export function ComparePdfsPage({ route }: { route: WorkspaceRoute }) {
  const [original, setOriginal] = useToolMemory<InspectedSource | null>("compare-pdfs:original", null)
  const [revised, setRevised] = useToolMemory<InspectedSource | null>("compare-pdfs:revised", null)
  const [comparison, setComparison] = React.useState<{ key: string; result: CompareResult | null; progress: CompareProgress | null; error: string | null } | null>(null)
  // Each slot reads its file on its own, so both can be added at once.
  const [adding, setAdding] = React.useState<Record<Side, boolean>>({ original: false, revised: false })
  const [exporting, setExporting] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  // One worker per slot, plus one for the export: a worker runs one job at a time.
  const clientsRef = React.useRef(new Map<Side | "export", PdfWorkerClient>())
  const pagesRef = React.useRef<HTMLDivElement>(null)
  const { ask, dialog } = usePasswordPrompt()

  React.useEffect(() => {
    const clients = clientsRef.current
    return () => clients.forEach((client) => client.dispose())
  }, [])
  const client = (purpose: Side | "export") => {
    const clients = clientsRef.current
    if (!clients.has(purpose)) clients.set(purpose, new PdfWorkerClient())
    return clients.get(purpose)!
  }
  const key = original && revised ? `${original.id}:${revised.id}` : null

  // Compare whenever both files are there, including after a reload brings them back.
  React.useEffect(() => {
    if (!original || !revised || !key) return
    const abort = new AbortController()
    compareDocuments(original.file, revised.file, { signal: abort.signal, onProgress: (progress) => setComparison({ key, result: null, progress, error: null }) })
      .then((result) => setComparison({ key, result, progress: null, error: null }))
      .catch((caught) => { if (!abort.signal.aborted) setComparison({ key, result: null, progress: null, error: caught instanceof Error ? caught.message : documentError(caught).message }) })
    return () => abort.abort()
  }, [original, revised, key])

  const current = comparison && comparison.key === key ? comparison : null
  const result = current?.result ?? null
  const comparing = Boolean(key && !result && !current?.error)
  const list = React.useMemo(() => result ? entries(result) : [], [result])
  const marks = React.useMemo(() => ({
    original: highlights(result?.changes ?? [], "original"),
    revised: highlights(result?.changes ?? [], "revised"),
  }), [result])
  // Removals need a word in the revision to hang their note on; a revision with no text has none.
  const exportMarks = React.useMemo(() => changeMarks(result?.changes ?? []), [result])
  const originalPreview = usePreview(result ? original?.file : undefined)
  const revisedPreview = usePreview(result ? revised?.file : undefined)

  async function addFile(side: Side, list: FileList | File[]) {
    const file = Array.from(list).at(-1)
    if (!file || adding[side]) return
    setError(null)
    const incoming = [{ id: crypto.randomUUID(), file }]
    try { validatePdfSources(incoming) } catch (caught) { return setError(documentError(caught).message) }
    setAdding((current) => ({ ...current, [side]: true }))
    try {
      const worker = client(side)
      const outcome = await inspectAndUnlock((job) => worker.run(job), incoming, ask)
      if (outcome.failed.length) setError(outcome.failed[0].error.message)
      else if (outcome.ready[0]) (side === "original" ? setOriginal : setRevised)(outcome.ready[0])
    } catch (caught) {
      setError(documentError(caught).message)
    } finally {
      setAdding((current) => ({ ...current, [side]: false }))
    }
  }

  async function downloadMarked() {
    if (!revised || !exportMarks.length || exporting) return
    setExporting(true)
    setError(null)
    try {
      const response = await client("export").run({ version: 1, jobId: crypto.randomUUID(), sessionId: crypto.randomUUID(), revision: 0, operation: "pdf.mark-changes", marks: exportMarks, sources: [{ id: revised.id, file: revised.file }] })
      if (!("artifact" in response)) throw new Error("The marked-up copy could not be made.")
      downloadPdfArtifact(response.artifact.blob, response.artifact.fileName)
    } catch (caught) {
      setError(documentError(caught).message)
    } finally {
      setExporting(false)
    }
  }

  function downloadReport() {
    if (!original || !revised || !result) return
    const lines = [`Comparing “${original.file.name}” (original) with “${revised.file.name}” (revised)`, "", ...list.map((entry) => `Page ${entry.page}: ${entry.text}`)]
    downloadPdfArtifact(new Blob([`${lines.join("\n")}\n`], { type: "text/plain;charset=utf-8" }), `${stem(revised.file.name)}-changes.txt`)
  }

  function show(page: number) {
    const target = pagesRef.current?.querySelector<HTMLElement>(`[data-compare-page="${page}"]`)
    target?.scrollIntoView({ behavior: "smooth", block: "start" })
  }

  const pairCount = result ? Math.max(result.original.pages.length, result.revised.pages.length) : 0
  const counts = {
    changed: result?.changes?.length ?? 0,
    visual: result?.visual.length ?? 0,
    pages: result ? result.onlyIn.original.length + result.onlyIn.revised.length : 0,
  }

  return (
    <div className="mx-auto flex min-h-full w-full max-w-[1500px] flex-col px-5 py-8 sm:px-7">
      {dialog}
      <header className="flex flex-col gap-4 border-b border-border pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-medium tracking-[0.1em] text-primary uppercase">{route.section}</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-[-0.05em] text-foreground sm:text-4xl">{route.title}</h1>
          <p className="mt-2 max-w-xl text-sm leading-6 text-muted-foreground">{route.description}</p>
        </div>
        <span className="flex w-fit items-center gap-2 rounded-full border border-border bg-card/60 px-3 py-1.5 text-[11px] text-muted-foreground">
          <LockKeyhole className="size-3.5 text-primary" aria-hidden="true" /> Files stay on this device
        </span>
      </header>

      <div className="mt-6 grid flex-1 gap-5 lg:grid-cols-[320px_minmax(0,1fr)]">
        <aside className="h-fit space-y-4 rounded-3xl border border-border bg-card/70 p-4 shadow-sm lg:sticky lg:top-4">
          <FileSlot label="Original" source={original} busy={adding.original} disabled={adding.original} onFiles={(files) => void addFile("original", files)} onRemove={() => setOriginal(null)} />
          <div className="flex justify-center">
            <button type="button" aria-label="Swap original and revised" disabled={!original || !revised || adding.original || adding.revised} onClick={() => { setOriginal(revised); setRevised(original) }} className="flex size-8 items-center justify-center rounded-full border border-border text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-30">
              <ArrowLeftRight className="size-3.5 rotate-90" aria-hidden="true" />
            </button>
          </div>
          <FileSlot label="Revised" source={revised} busy={adding.revised} disabled={adding.revised} onFiles={(files) => void addFile("revised", files)} onRemove={() => setRevised(null)} />

          {comparing && (
            <p className="flex items-center gap-2 text-xs text-muted-foreground" aria-live="polite">
              <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" />
              {current?.progress?.stage === "looking" ? `Looking at page ${current.progress.done} of ${current.progress.total}…` : `Reading the words${current?.progress ? ` · ${current.progress.done} of ${current.progress.total} pages` : ""}…`}
            </p>
          )}
          {current?.error && <p className="rounded-xl border border-destructive/20 bg-destructive/10 px-3 py-2.5 text-[11px] leading-4 text-destructive" role="alert">{current.error}</p>}
          {error && <p className="rounded-xl border border-destructive/20 bg-destructive/10 px-3 py-2.5 text-[11px] leading-4 text-destructive" role="alert">{error}</p>}

          {result && (
            <div className="space-y-3 border-t border-border pt-4">
              <p className="text-sm font-medium" role="status">
                {result.changes === null ? "These files are too different to compare word by word."
                  : counts.changed + counts.visual + counts.pages === 0 ? "No differences found."
                  : [
                    counts.changed && `${counts.changed} ${counts.changed === 1 ? "change" : "changes"} to the text`,
                    counts.visual && `${counts.visual} ${counts.visual === 1 ? "page looks" : "pages look"} different`,
                    counts.pages && `${counts.pages} ${counts.pages === 1 ? "page" : "pages"} in only one file`,
                  ].filter(Boolean).join(" · ")}
              </p>
              {!result.original.words && !result.revised.words && <p className="text-[11px] leading-4 text-muted-foreground">Neither file has selectable text, so only how the pages look was compared. Run OCR PDF on scans first to compare their words.</p>}
              {list.length > 0 && (
                <ol className="max-h-[42vh] space-y-1 overflow-y-auto pr-1" aria-label="Differences">
                  {list.map((entry) => (
                    <li key={entry.key}>
                      <button type="button" onClick={() => show(entry.page)} className="flex w-full gap-2 rounded-lg px-2 py-1.5 text-left text-[11px] leading-4 hover:bg-accent">
                        <EntryIcon kind={entry.kind} />
                        <span className="min-w-0 flex-1"><span className="font-medium text-foreground">Page {entry.page}</span> <span className="text-muted-foreground">{entry.text}</span></span>
                      </button>
                    </li>
                  ))}
                </ol>
              )}
              <div className="grid gap-2">
                <button type="button" onClick={() => void downloadMarked()} disabled={!exportMarks.length || exporting} className="flex h-10 items-center justify-center gap-2 rounded-xl bg-primary px-3 text-xs font-semibold text-primary-foreground hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-35">
                  {exporting ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" /> : <Download className="size-3.5" aria-hidden="true" />} Download marked-up copy
                </button>
                <button type="button" onClick={downloadReport} disabled={!list.length} className="h-9 rounded-xl border border-border text-xs font-medium hover:bg-accent disabled:opacity-35">Download list of changes (.txt)</button>
              </div>
              <p className="text-[10px] leading-4 text-muted-foreground">The marked-up copy is the revised PDF with new words highlighted and notes where words were removed, as comments any PDF reader can show or delete.</p>
            </div>
          )}
        </aside>

        <section ref={pagesRef} aria-label="Pages side by side" className="min-w-0">
          {!result ? (
            <div className="flex min-h-[420px] flex-col items-center justify-center rounded-3xl border border-dashed border-border px-6 text-center text-sm text-muted-foreground">
              <Replace className="mb-4 size-8 text-muted-foreground/60" aria-hidden="true" />
              {key ? "Comparing…" : "Add the original and the revised PDF. Their words are compared in reading order, and each pair of pages is checked for changed pictures and layout."}
            </div>
          ) : (
            <div className="space-y-6">
              <div className="sticky top-0 z-10 grid grid-cols-2 gap-4 bg-background/90 py-2 text-[11px] font-medium text-muted-foreground backdrop-blur">
                <span className="flex items-center gap-1.5 truncate"><span className="size-2 rounded-full bg-red-500" aria-hidden="true" /> Original · {original?.file.name}</span>
                <span className="flex items-center gap-1.5 truncate"><span className="size-2 rounded-full bg-green-500" aria-hidden="true" /> Revised · {revised?.file.name}</span>
              </div>
              {Array.from({ length: pairCount }, (_, index) => index + 1).map((page) => (
                <div key={page} data-compare-page={page} className="scroll-mt-12">
                  <p className="mb-2 text-[11px] text-muted-foreground">
                    Page {page}{result.visual.includes(page) && <span className="ml-2 rounded-full bg-amber-500/15 px-2 py-0.5 text-amber-700 dark:text-amber-300">looks different</span>}
                  </p>
                  <div className="grid grid-cols-2 gap-4">
                    <PagePane preview={originalPreview} page={page} size={result.original.pages[page - 1]} rects={marks.original.get(page) ?? []} tone="removed" />
                    <PagePane preview={revisedPreview} page={page} size={result.revised.pages[page - 1]} rects={marks.revised.get(page) ?? []} tone="added" />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  )
}

function EntryIcon({ kind }: { kind: Entry["kind"] }) {
  const style = { added: "bg-green-500/15 text-green-700 dark:text-green-300", removed: "bg-red-500/15 text-red-700 dark:text-red-300", changed: "bg-amber-500/15 text-amber-700 dark:text-amber-300", visual: "bg-sky-500/15 text-sky-700 dark:text-sky-300" }[kind]
  const Icon = { added: Plus, removed: Minus, changed: ArrowLeftRight, visual: ImageIcon }[kind]
  return <span className={`mt-px flex size-4 shrink-0 items-center justify-center rounded ${style}`}><Icon className="size-2.5" aria-hidden="true" /></span>
}

/** One page, drawn when it scrolls into view, with the changed words marked over it. */
function PagePane({ preview, page, size, rects, tone }: { preview: PreviewDocument | null; page: number; size: { width: number; height: number } | undefined; rects: Rect[]; tone: "added" | "removed" }) {
  const holder = React.useRef<HTMLDivElement>(null)
  const canvas = React.useRef<HTMLCanvasElement>(null)
  const [visible, setVisible] = React.useState(false)
  const [drawn, setDrawn] = React.useState(false)

  React.useEffect(() => {
    const element = holder.current
    if (!element || visible) return
    const observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) setVisible(true) }, { rootMargin: "600px" })
    observer.observe(element)
    return () => observer.disconnect()
  }, [visible])

  React.useEffect(() => {
    if (!visible || !preview || !canvas.current || !holder.current || !size) return
    const abort = new AbortController()
    preview.renderPage({ canvas: canvas.current, pageNumber: page, width: holder.current.clientWidth, pixelRatio: Math.min(2, window.devicePixelRatio || 1), signal: abort.signal })
      .then(() => { if (canvas.current) { canvas.current.style.width = "100%"; canvas.current.style.height = "auto" } setDrawn(true) })
      .catch(() => undefined)
    return () => abort.abort()
  }, [visible, preview, page, size])

  if (!size) return <div className="flex aspect-[3/4] items-center justify-center rounded-xl border border-dashed border-border text-[11px] text-muted-foreground">No page {page} in this file</div>
  return (
    <div ref={holder} className="relative overflow-hidden rounded-lg border border-border bg-white shadow-sm" style={{ aspectRatio: `${size.width} / ${size.height}` }} data-compare-side={tone === "added" ? "revised" : "original"}>
      <canvas ref={canvas} className="block" aria-label={`Page ${page}`} />
      {!drawn && <span className="absolute inset-0 flex items-center justify-center"><FileText className="size-6 text-neutral-300" aria-hidden="true" /></span>}
      {rects.map(([x0, y0, x1, y1], index) => (
        <span key={index} data-compare-mark={tone} className={`pointer-events-none absolute rounded-[2px] ${tone === "added" ? "bg-green-500/30 ring-1 ring-green-600/50" : "bg-red-500/25 ring-1 ring-red-600/50"}`}
          style={{ left: `${(x0 / size.width) * 100}%`, top: `${(y0 / size.height) * 100}%`, width: `${((x1 - x0) / size.width) * 100}%`, height: `${((y1 - y0) / size.height) * 100}%` }} />
      ))}
    </div>
  )
}

function FileSlot({ label, source, busy, disabled, onFiles, onRemove }: { label: string; source: InspectedSource | null; busy: boolean; disabled: boolean; onFiles: (files: FileList) => void; onRemove: () => void }) {
  const input = React.useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = React.useState(false)
  return (
    <div>
      <p className="text-[10px] font-medium tracking-[0.08em] text-muted-foreground uppercase">{label}</p>
      <input ref={input} className="sr-only" type="file" accept="application/pdf,.pdf" aria-label={`Choose the ${label.toLowerCase()} PDF`} onChange={(event) => { if (event.target.files) onFiles(event.target.files); event.target.value = "" }} />
      {source ? (
        <div className="mt-2 flex items-center gap-2.5 rounded-xl border border-border bg-background/40 p-2.5">
          <FileText className="size-4 shrink-0 text-primary" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-xs font-medium">{source.file.name}</span>
            <span className="block text-[10px] text-muted-foreground">{source.pageCount} page{source.pageCount === 1 ? "" : "s"}</span>
          </span>
          <button type="button" disabled={disabled} onClick={() => input.current?.click()} className="h-7 rounded-lg border border-border px-2 text-[10px] font-medium hover:bg-accent disabled:opacity-40">Replace</button>
          <button type="button" aria-label={`Remove ${source.file.name}`} disabled={disabled} onClick={onRemove} className="flex size-7 items-center justify-center rounded-lg text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-25"><Trash2 className="size-3.5" aria-hidden="true" /></button>
        </div>
      ) : (
        <button type="button" disabled={disabled} onClick={() => input.current?.click()}
          onDragEnter={(event) => { event.preventDefault(); setDragging(true) }} onDragOver={(event) => event.preventDefault()} onDragLeave={() => setDragging(false)}
          onDrop={(event) => { event.preventDefault(); setDragging(false); onFiles(event.dataTransfer.files) }}
          className={`mt-2 flex h-20 w-full items-center justify-center gap-2 rounded-xl border border-dashed text-xs text-muted-foreground disabled:opacity-50 ${dragging ? "border-primary bg-primary/[0.07]" : "border-border hover:border-primary/50 hover:text-foreground"}`}>
          {busy ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : <Upload className="size-4" aria-hidden="true" />} {busy ? "Reading…" : `Add the ${label.toLowerCase()} PDF`}
        </button>
      )}
    </div>
  )
}
