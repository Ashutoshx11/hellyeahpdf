"use client"

import * as React from "react"
import { Check, Download, Eraser, FileText, LoaderCircle, LockKeyhole, ShieldCheck, Trash2, Upload } from "lucide-react"

import { usePasswordPrompt } from "@/components/document-preview/password-prompt"
import { documentError, validatePdfSources, type PdfMetadata } from "@/lib/document-runtime/contracts"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import { inspectAndUnlock, type InspectedSource } from "@/lib/document-runtime/jobs/unlock-sources"
import { PdfWorkerClient } from "@/lib/document-runtime/jobs/worker-client"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { useToolMemory } from "@/lib/workspace/tool-memory"

const empty: PdfMetadata = { title: "", author: "", subject: "", keywords: "", creator: "", producer: "" }
const fields: Array<[keyof PdfMetadata, string, string]> = [
  ["title", "Title", "Shown in the browser tab and viewer title bar"],
  ["author", "Author", ""],
  ["subject", "Subject", ""],
  ["keywords", "Keywords", "Separate with commas"],
  ["creator", "Created with", "The app the document was made in"],
  ["producer", "PDF producer", "The tool that wrote the PDF"],
]

export function EditMetadataPage({ route }: { route: WorkspaceRoute }) {
  const [source, setSource] = useToolMemory<InspectedSource | null>("edit-metadata:source", null)
  const [metadata, setMetadata] = useToolMemory<PdfMetadata>("edit-metadata:fields", empty)
  const [original, setOriginal] = useToolMemory<PdfMetadata>("edit-metadata:original", empty)
  const [done, setDone] = useToolMemory<{ blob: Blob; fileName: string; cleared: boolean } | null>("edit-metadata:done", null)
  const [busy, setBusy] = React.useState<"reading" | "saving" | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [isDragging, setIsDragging] = React.useState(false)
  const inputRef = React.useRef<HTMLInputElement>(null)
  const clientRef = React.useRef<PdfWorkerClient | null>(null)
  const { ask, dialog } = usePasswordPrompt()

  React.useEffect(() => () => clientRef.current?.dispose(), [])
  const client = () => (clientRef.current ??= new PdfWorkerClient())

  async function addFile(list: FileList | File[]) {
    const file = Array.from(list).at(-1)
    if (!file || busy) return
    setError(null)
    setDone(null)
    const incoming = [{ id: crypto.randomUUID(), file }]
    try { validatePdfSources(incoming) } catch (caught) { return setError(documentError(caught).message) }
    setBusy("reading")
    try {
      const worker = client()
      const outcome = await inspectAndUnlock((job) => worker.run(job), incoming, ask)
      if (outcome.failed.length) return setError(outcome.failed[0].error.message)
      const ready = outcome.ready[0]
      if (!ready) return
      const result = await worker.run({ version: 1, jobId: crypto.randomUUID(), sessionId: crypto.randomUUID(), revision: 0, operation: "pdf.read-metadata", sources: [{ id: ready.id, file: ready.file }] })
      if (!("metadata" in result)) throw new Error("Unexpected result")
      setSource(ready)
      setMetadata(result.metadata)
      setOriginal(result.metadata)
    } catch (caught) {
      setError(documentError(caught).message)
    } finally {
      setBusy(null)
    }
  }

  async function save(clear: boolean) {
    if (!source || busy) return
    setBusy("saving")
    setError(null)
    setDone(null)
    try {
      const result = await client().run({ version: 1, jobId: crypto.randomUUID(), sessionId: crypto.randomUUID(), revision: 0, operation: "pdf.set-metadata", metadata, clear, sources: [{ id: source.id, file: source.file }] })
      if (!("artifact" in result)) throw new Error("Unexpected result")
      setDone({ blob: result.artifact.blob, fileName: result.artifact.fileName, cleared: clear })
      if (clear) setMetadata(empty)
      downloadPdfArtifact(result.artifact.blob, result.artifact.fileName)
    } catch (caught) {
      setError(documentError(caught).message)
    } finally {
      setBusy(null)
    }
  }

  const changed = fields.some(([key]) => metadata[key] !== original[key])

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
        <section className="placeholder-panel overflow-hidden rounded-3xl p-5" aria-labelledby="metadata-heading">
          <h2 id="metadata-heading" className="text-sm font-medium">Document details</h2>
          <input ref={inputRef} className="sr-only" type="file" accept="application/pdf,.pdf" aria-label="Choose a PDF" onChange={(event) => { if (event.target.files) void addFile(event.target.files); event.target.value = "" }} />
          {source ? (
            <>
              <div className="mt-4 flex items-center gap-3 rounded-2xl border border-border bg-card p-3.5 shadow-sm">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><FileText className="size-[18px]" aria-hidden="true" /></span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{source.file.name}</span>
                  <span className="mt-0.5 block text-[11px] text-muted-foreground">{source.pageCount} page{source.pageCount === 1 ? "" : "s"}</span>
                </span>
                <button type="button" onClick={() => inputRef.current?.click()} disabled={Boolean(busy)} className="h-8 rounded-lg border border-border px-2.5 text-[11px] font-medium hover:bg-accent disabled:opacity-40">Replace</button>
                <button type="button" aria-label={`Remove ${source.file.name}`} disabled={Boolean(busy)} onClick={() => { setSource(null); setDone(null); setMetadata(empty); setOriginal(empty) }} className="flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-25"><Trash2 className="size-3.5" aria-hidden="true" /></button>
              </div>
              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                {fields.map(([key, label, hint]) => (
                  <label key={key} className="block">
                    <span className="text-[10px] font-medium tracking-[0.08em] text-muted-foreground uppercase">{label}</span>
                    <input value={metadata[key]} maxLength={2000} disabled={Boolean(busy)} onChange={(event) => { setMetadata({ ...metadata, [key]: event.target.value }); setDone(null) }} className="mt-2 h-10 w-full rounded-xl border border-border bg-background/30 px-3 text-xs text-foreground outline-none focus:border-primary" />
                    {hint && <span className="mt-1 block text-[10px] text-muted-foreground">{hint}</span>}
                  </label>
                ))}
              </div>
            </>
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
          <h2 className="text-base font-semibold">Save</h2>
          <p className="mt-2 text-xs leading-5 text-muted-foreground">Empty fields are removed. Older XMP metadata is dropped so viewers show what you set here.</p>
          <button type="button" onClick={() => void save(false)} disabled={!source || Boolean(busy) || !changed} className="mt-5 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-35">
            {busy === "saving" ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : <Download className="size-4" aria-hidden="true" />} Save details
          </button>
          <button type="button" onClick={() => void save(true)} disabled={!source || Boolean(busy)} className="mt-2 flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-border px-4 text-xs font-semibold hover:bg-accent disabled:cursor-not-allowed disabled:opacity-35">
            <Eraser className="size-3.5" aria-hidden="true" /> Remove all metadata
          </button>
          {error && <p className="mt-3 rounded-xl border border-destructive/20 bg-destructive/10 px-3 py-2.5 text-[11px] leading-4 text-destructive" role="alert">{error}</p>}
          {done && !error && (
            <div className="mt-3 rounded-xl border border-primary/20 bg-primary/[0.06] px-3 py-2.5" role="status">
              <p className="flex items-center gap-2 text-[11px] text-muted-foreground"><Check className="size-3.5 shrink-0 text-primary" /> {done.cleared ? "All metadata removed" : "Details saved"} in {done.fileName}</p>
              <button type="button" onClick={() => downloadPdfArtifact(done.blob, done.fileName)} className="mt-2 text-[11px] font-semibold text-primary hover:underline">Download again</button>
            </div>
          )}
          <div className="mt-5 flex items-start gap-2 border-t border-border pt-4 text-[10px] leading-4 text-muted-foreground">
            <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
            Read and written in this tab. Nothing is uploaded.
          </div>
        </aside>
      </div>
    </div>
  )
}
