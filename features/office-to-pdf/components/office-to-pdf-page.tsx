"use client"

import * as React from "react"
import { Check, CircleAlert, Download, FileText, LoaderCircle, LockKeyhole, ShieldCheck, Trash2, Upload } from "lucide-react"

import { convertOfficeFileSafely, loadOfficeConverter, officeExtension, OFFICE_EXTENSIONS } from "@/lib/document-runtime/convert/office-to-pdf"
import { documentError } from "@/lib/document-runtime/contracts"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import { PdfWorkerClient } from "@/lib/document-runtime/jobs/worker-client"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { useToolMemory } from "@/lib/workspace/tool-memory"

type Item = { id: string; file: File; status: "waiting" | "converting" | "done" | "failed"; output?: File; pages?: number; error?: string }

const MAX_FILES = 20
const MAX_BYTES = 100 * 1024 * 1024
const RELOAD_KEY = "hell-yeah-pdf-office-isolation-reload"

function stem(name: string) {
  return name.replace(/\.[^.]+$/, "").replace(/[^a-z0-9-_]+/gi, "-").replace(/^-+|-+$/g, "") || "document"
}

const megabytes = (bytes: number) => `${Math.round(bytes / (1024 * 1024))} MB`
const noSubscription = () => () => {}

export function OfficeToPdfPage({ route }: { route: WorkspaceRoute }) {
  // A conversion interrupted by leaving the page is waiting again on return.
  const [items, setItems] = useToolMemory<Item[]>("office-to-pdf:items", [], { keep: (list) => list.map((item) => item.status === "converting" ? { ...item, status: "waiting" } : item) })
  const [running, setRunning] = React.useState(false)
  const [engine, setEngine] = React.useState<{ loaded: number; total: number } | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [isDragging, setIsDragging] = React.useState(false)
  const inputRef = React.useRef<HTMLInputElement>(null)
  const clientRef = React.useRef<PdfWorkerClient | null>(null)
  // The isolation headers only apply to a full page load, not an in-app navigation.
  const isolated = React.useSyncExternalStore(noSubscription, () => globalThis.crossOriginIsolated === true, () => true)

  React.useEffect(() => () => clientRef.current?.dispose(), [])
  React.useEffect(() => {
    if (isolated) { try { sessionStorage.removeItem(RELOAD_KEY) } catch { /* storage blocked */ } return }
    try {
      if (sessionStorage.getItem(RELOAD_KEY)) return
      sessionStorage.setItem(RELOAD_KEY, "1")
    } catch { return }
    window.location.reload()
  }, [isolated])

  const patch = (id: string, change: Partial<Item>) => setItems((current) => current.map((item) => item.id === id ? { ...item, ...change } : item))

  function addFiles(list: FileList | File[]) {
    if (running) return
    setError(null)
    const incoming = Array.from(list)
    const unsupported = incoming.filter((file) => !officeExtension(file.name))
    if (unsupported.length) return setError(`“${unsupported[0].name}” isn’t a supported document. Use Word, Excel, PowerPoint, OpenDocument, RTF, CSV, HTML or text files.`)
    if (incoming.some((file) => file.size > MAX_BYTES)) return setError("Keep each document at or below 100 MB.")
    if (items.length + incoming.length > MAX_FILES) return setError(`Convert up to ${MAX_FILES} documents at a time.`)
    setItems((current) => [...current, ...incoming.map((file) => ({ id: crypto.randomUUID(), file, status: "waiting" as const }))])
  }

  async function convertAll() {
    const pending = items.filter((item) => item.status !== "done")
    if (running || !pending.length) return
    setRunning(true)
    setError(null)
    try {
      // Load the engine up front so its download shows once; each file then converts under a watchdog.
      await loadOfficeConverter((progress) => setEngine(progress))
      setEngine(null)
      const client = (clientRef.current ??= new PdfWorkerClient())
      for (const item of pending) {
        patch(item.id, { status: "converting", error: undefined })
        try {
          const pdf = new File([await convertOfficeFileSafely(item.file, (progress) => setEngine(progress))], `${stem(item.file.name)}.pdf`, { type: "application/pdf" })
          setEngine(null)
          // Reopen the result in the PDF worker so a broken conversion is reported, not downloaded.
          const check = await client.run({ version: 1, jobId: crypto.randomUUID(), sessionId: crypto.randomUUID(), revision: 0, operation: "pdf.inspect", sources: [{ id: item.id, file: pdf }] })
          const inspection = check.operation === "pdf.inspect" ? check.inspections[0] : null
          if (!inspection || inspection.status !== "ready") throw new Error("The converted PDF couldn’t be opened.")
          patch(item.id, { status: "done", output: pdf, pages: inspection.pageCount })
        } catch (caught) {
          patch(item.id, { status: "failed", error: caught instanceof Error ? caught.message : "This document couldn’t be converted." })
        }
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : documentError(caught).message)
      setEngine(null)
    } finally {
      setRunning(false)
    }
  }

  const done = items.filter((item) => item.status === "done" && item.output)

  async function downloadAll() {
    if (done.length === 1) return downloadPdfArtifact(done[0].output!, done[0].output!.name)
    try {
      const client = (clientRef.current ??= new PdfWorkerClient())
      const result = await client.run({ version: 1, jobId: crypto.randomUUID(), sessionId: crypto.randomUUID(), revision: 0, operation: "pdf.zip", mode: "originals", sources: done.map((item) => ({ id: item.id, file: item.output! })) })
      if ("artifact" in result) downloadPdfArtifact(result.artifact.blob, "converted-pdfs.zip")
    } catch (caught) {
      setError(documentError(caught).message)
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

      <div className="mt-8 grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <section className="placeholder-panel overflow-hidden rounded-3xl p-5" aria-labelledby="office-files-heading">
          <div className="flex items-center justify-between gap-3">
            <h2 id="office-files-heading" className="text-sm font-medium">Your documents</h2>
            {items.length > 0 && <button type="button" onClick={() => inputRef.current?.click()} disabled={running} className="flex h-9 items-center gap-2 rounded-xl border border-border bg-card px-3 text-xs font-medium hover:bg-accent disabled:opacity-40"><Upload className="size-4" aria-hidden="true" /> Add documents</button>}
          </div>
          <input ref={inputRef} className="sr-only" type="file" multiple aria-label="Choose documents to convert" accept={OFFICE_EXTENSIONS.map((extension) => `.${extension}`).join(",")} onChange={(event) => { if (event.target.files) addFiles(event.target.files); event.target.value = "" }} />
          {items.length === 0 ? (
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              onDragEnter={(event) => { event.preventDefault(); setIsDragging(true) }}
              onDragOver={(event) => event.preventDefault()}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(event) => { event.preventDefault(); setIsDragging(false); addFiles(event.dataTransfer.files) }}
              className={`group mt-4 flex min-h-[320px] w-full flex-col items-center justify-center rounded-2xl border border-dashed px-6 text-center transition-colors ${isDragging ? "border-primary bg-primary/[0.07]" : "border-border bg-background/20 hover:border-primary/50 hover:bg-primary/[0.025]"}`}
            >
              <span className="flex size-16 items-center justify-center rounded-2xl border border-border bg-card text-muted-foreground shadow-sm group-hover:text-primary"><Upload className="size-6" aria-hidden="true" /></span>
              <span className="mt-5 text-base font-medium text-foreground">Drop Word, Excel or PowerPoint files</span>
              <span className="mt-2 text-sm text-muted-foreground">Also OpenDocument, RTF, CSV, HTML and text · up to {MAX_FILES} at once</span>
            </button>
          ) : (
            <ol className="mt-4 space-y-2">
              {items.map((item) => (
                <li key={item.id} className="flex items-center gap-3 rounded-2xl border border-border bg-card p-3 shadow-sm" data-office-status={item.status}>
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><FileText className="size-4" aria-hidden="true" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{item.file.name}</span>
                    <span className={`mt-0.5 flex items-center gap-1 text-[11px] ${item.status === "failed" ? "text-destructive" : "text-muted-foreground"}`}>
                      {item.status === "converting" && <LoaderCircle className="size-3 animate-spin" aria-hidden="true" />}
                      {item.status === "done" && <Check className="size-3 text-primary" aria-hidden="true" />}
                      {item.status === "failed" && <CircleAlert className="size-3" aria-hidden="true" />}
                      {item.status === "waiting" ? megabytes(item.file.size) : item.status === "converting" ? "Converting…" : item.status === "done" ? `${item.pages} page${item.pages === 1 ? "" : "s"}` : item.error}
                    </span>
                  </span>
                  {item.output && <button type="button" aria-label={`Download ${item.output.name}`} onClick={() => downloadPdfArtifact(item.output!, item.output!.name)} className="flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"><Download className="size-3.5" aria-hidden="true" /></button>}
                  <button type="button" aria-label={`Remove ${item.file.name}`} disabled={running} onClick={() => setItems((current) => current.filter((other) => other.id !== item.id))} className="flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-25"><Trash2 className="size-3.5" aria-hidden="true" /></button>
                </li>
              ))}
            </ol>
          )}
        </section>

        <aside className="h-fit rounded-3xl border border-border bg-card/70 p-5 shadow-sm">
          <h2 className="text-base font-semibold">Convert to PDF</h2>
          <p className="mt-2 text-xs leading-5 text-muted-foreground">Uses LibreOffice running in this tab. The first conversion downloads the converter (about 77 MB) once; it stays in your browser’s cache after that.</p>
          {engine && (
            <div className="mt-5" aria-live="polite">
              <div className="flex items-center justify-between text-[10px] text-muted-foreground"><span>Downloading converter</span><span>{megabytes(engine.loaded)}{engine.total ? ` of ${megabytes(engine.total)}` : ""}</span></div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${engine.total ? (engine.loaded / engine.total) * 100 : 5}%` }} /></div>
            </div>
          )}
          <button type="button" onClick={() => void convertAll()} disabled={running || !items.some((item) => item.status !== "done")} className="mt-6 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-35">
            {running ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : <FileText className="size-4" aria-hidden="true" />}
            {running ? (engine ? "Preparing converter…" : "Converting…") : "Convert to PDF"}
          </button>
          {done.length > 0 && !running && (
            <button type="button" onClick={() => void downloadAll()} className="mt-2 flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-border bg-card px-4 text-xs font-semibold hover:bg-accent">
              <Download className="size-4" aria-hidden="true" /> {done.length > 1 ? `Download ${done.length} PDFs (ZIP)` : `Download ${done[0].output!.name}`}
            </button>
          )}
          {error && <p className="mt-3 rounded-xl border border-destructive/20 bg-destructive/10 px-3 py-2.5 text-[11px] leading-4 text-destructive" role="alert">{error}</p>}
          {!isolated && <p className="mt-3 text-[11px] leading-4 text-amber-700 dark:text-amber-300" role="status">Getting the converter ready… if this doesn’t clear, reload the page.</p>}
          <div className="mt-5 flex items-start gap-2 border-t border-border pt-4 text-[10px] leading-4 text-muted-foreground">
            <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
            Documents are converted on this device by LibreOffice (MPL-2.0). Nothing is uploaded. Layout can differ slightly from Microsoft Office, especially with fonts you don’t have installed.
          </div>
        </aside>
      </div>
    </div>
  )
}
