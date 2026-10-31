"use client"

import * as React from "react"
import { Check, CircleAlert, Download, FileText, LoaderCircle, LockKeyhole, LockKeyholeOpen, ShieldCheck, Trash2, Upload } from "lucide-react"

import { usePasswordPrompt } from "@/components/document-preview/password-prompt"
import { documentError, validatePdfSources } from "@/lib/document-runtime/contracts"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import { unlockOne } from "@/lib/document-runtime/jobs/unlock-sources"
import { PdfWorkerClient } from "@/lib/document-runtime/jobs/worker-client"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { useToolMemory } from "@/lib/workspace/tool-memory"

type Status = "waiting" | "working" | "unlocked" | "not-locked" | "skipped" | "failed"
type Item = { id: string; file: File; status: Status; output?: File; pageCount?: number; error?: string }

function stem(name: string) {
  return name.replace(/\.pdf$/i, "") || "document"
}

function formatBytes(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(bytes > 10 * 1024 * 1024 ? 0 : 1)} MB`
}

const statusText: Record<Status, string> = {
  waiting: "Waiting",
  working: "Unlocking…",
  unlocked: "Unlocked",
  "not-locked": "Wasn’t locked",
  skipped: "Skipped — no password",
  failed: "Couldn’t unlock",
}

export function UnlockPdfPage({ route }: { route: WorkspaceRoute }) {
  // A file interrupted by leaving the page is waiting again on return.
  const [items, setItems] = useToolMemory<Item[]>("unlock-pdf:items", [], { keep: (list) => list.map((item) => item.status === "working" ? { ...item, status: "waiting" } : item) })
  const [error, setError] = React.useState<string | null>(null)
  const [isDragging, setIsDragging] = React.useState(false)
  const [running, setRunning] = React.useState(false)
  const inputRef = React.useRef<HTMLInputElement>(null)
  const clientRef = React.useRef<PdfWorkerClient | null>(null)
  const { ask, dialog } = usePasswordPrompt()

  React.useEffect(() => () => clientRef.current?.dispose(), [])

  const patch = (id: string, change: Partial<Item>) => setItems((current) => current.map((item) => item.id === id ? { ...item, ...change } : item))

  async function addFiles(list: FileList | File[]) {
    if (running) return
    const incoming = Array.from(list).map((file) => ({ id: crypto.randomUUID(), file, status: "waiting" as const }))
    if (!incoming.length) return
    setError(null)
    try {
      validatePdfSources([...items, ...incoming])
    } catch (caught) {
      setError(documentError(caught).message)
      return
    }
    setItems((current) => [...current, ...incoming])
    setRunning(true)
    if (!clientRef.current) clientRef.current = new PdfWorkerClient()
    const client = clientRef.current
    // One at a time, so password prompts appear in the order the files were added.
    for (const item of incoming) {
      patch(item.id, { status: "working" })
      try {
        const opened = await unlockOne((job) => client.run(job), { id: item.id, file: item.file }, ask)
        if (!opened) patch(item.id, { status: "skipped" })
        else patch(item.id, {
          status: opened.wasLocked ? "unlocked" : "not-locked",
          output: new File([opened.file], `${stem(item.file.name)}-unlocked.pdf`, { type: "application/pdf" }),
          pageCount: opened.pageCount,
        })
      } catch (caught) {
        patch(item.id, { status: "failed", error: documentError(caught).message })
      }
    }
    setRunning(false)
  }

  const unlocked = items.filter((item) => item.status === "unlocked" && item.output)

  async function downloadAll() {
    if (unlocked.length === 1) return downloadPdfArtifact(unlocked[0].output!, unlocked[0].output!.name)
    if (!clientRef.current) clientRef.current = new PdfWorkerClient()
    try {
      const sources = unlocked.map((item) => ({ id: crypto.randomUUID(), file: item.output! }))
      const result = await clientRef.current.run({ version: 1, jobId: crypto.randomUUID(), sessionId: crypto.randomUUID(), revision: 0, operation: "pdf.zip", mode: "originals", sources })
      if ("artifact" in result) downloadPdfArtifact(result.artifact.blob, "unlocked-pdfs.zip")
    } catch (caught) {
      setError(documentError(caught).message)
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
          <LockKeyhole className="size-3.5 text-primary" aria-hidden="true" /> Files and passwords stay on this device
        </span>
      </header>

      <div className="mt-8 grid gap-5 lg:grid-cols-[minmax(0,1fr)_310px]">
        <section className="placeholder-panel overflow-hidden rounded-3xl" aria-labelledby="unlock-files-heading">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
            <div>
              <h2 id="unlock-files-heading" className="text-sm font-medium">Locked PDFs</h2>
              <p className="mt-1 text-xs text-muted-foreground">{items.length ? `${items.length} PDF${items.length === 1 ? "" : "s"}` : "Add PDFs; you’ll be asked for a password only if one is needed."}</p>
            </div>
            {items.length > 0 && (
              <button type="button" onClick={() => inputRef.current?.click()} disabled={running} className="flex h-9 items-center gap-2 rounded-xl border border-border bg-card px-3 text-xs font-medium hover:bg-accent disabled:opacity-40">
                <Upload className="size-4" aria-hidden="true" /> Add PDFs
              </button>
            )}
          </div>
          <input ref={inputRef} className="sr-only" type="file" accept="application/pdf,.pdf" multiple onChange={(event) => { if (event.target.files) void addFiles(event.target.files); event.target.value = "" }} />

          {items.length === 0 ? (
            <div className="p-5">
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                onDragEnter={(event) => { event.preventDefault(); setIsDragging(true) }}
                onDragOver={(event) => event.preventDefault()}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(event) => { event.preventDefault(); setIsDragging(false); void addFiles(event.dataTransfer.files) }}
                className={`group flex min-h-[360px] w-full flex-col items-center justify-center rounded-2xl border border-dashed px-6 text-center transition-colors ${isDragging ? "border-primary bg-primary/[0.07]" : "border-border bg-background/20 hover:border-primary/50 hover:bg-primary/[0.025]"}`}
              >
                <span className="flex size-16 items-center justify-center rounded-2xl border border-border bg-card text-muted-foreground shadow-sm group-hover:text-primary"><LockKeyholeOpen className="size-6" aria-hidden="true" /></span>
                <span className="mt-5 text-base font-medium text-foreground">Drop locked PDFs here</span>
                <span className="mt-2 max-w-sm text-sm leading-6 text-muted-foreground">or choose up to 30 from this device</span>
                <span className="mt-5 rounded-full bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground">Choose PDFs</span>
              </button>
            </div>
          ) : (
            <ol className="space-y-2 p-4 sm:p-5">
              {items.map((item) => (
                <li key={item.id} className="flex items-center gap-3 rounded-2xl border border-border bg-card p-3.5 shadow-sm" data-unlock-status={item.status}>
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><FileText className="size-[18px]" aria-hidden="true" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{item.file.name}</span>
                    <span className={`mt-0.5 flex items-center gap-1 text-[11px] ${item.status === "failed" ? "text-destructive" : "text-muted-foreground"}`}>
                      {item.status === "working" ? <LoaderCircle className="size-3 animate-spin" aria-hidden="true" /> : item.status === "unlocked" ? <Check className="size-3 text-primary" aria-hidden="true" /> : item.status === "failed" ? <CircleAlert className="size-3" aria-hidden="true" /> : null}
                      {statusText[item.status]}{item.pageCount ? ` · ${item.pageCount} page${item.pageCount === 1 ? "" : "s"}` : ""} · {formatBytes(item.file.size)}{item.error ? ` — ${item.error}` : ""}
                    </span>
                  </span>
                  {item.status === "unlocked" && item.output && (
                    <button type="button" aria-label={`Download ${item.output.name}`} title={`Download ${item.output.name}`} onClick={() => downloadPdfArtifact(item.output!, item.output!.name)} className="flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"><Download className="size-3.5" aria-hidden="true" /></button>
                  )}
                  <button type="button" aria-label={`Remove ${item.file.name}`} disabled={running} onClick={() => setItems((current) => current.filter((other) => other.id !== item.id))} className="flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-25"><Trash2 className="size-3.5" aria-hidden="true" /></button>
                </li>
              ))}
            </ol>
          )}
        </section>

        <aside className="h-fit rounded-3xl border border-border bg-card/70 p-5 shadow-sm">
          <span className="flex size-10 items-center justify-center rounded-2xl bg-primary/10 text-primary"><LockKeyholeOpen className="size-5" aria-hidden="true" /></span>
          <h2 className="mt-5 text-base font-semibold">How it works</h2>
          <ul className="mt-3 space-y-2 text-xs leading-5 text-muted-foreground">
            <li>PDFs that only block printing or editing open without a password.</li>
            <li>For password-protected PDFs, you’ll be asked for the password. It’s used once and never saved.</li>
            <li>Other tools unlock files the same way, so you only need this page to keep an unlocked copy.</li>
          </ul>
          <button type="button" onClick={() => void downloadAll()} disabled={!unlocked.length || running} className="mt-6 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-35">
            <Download className="size-4" aria-hidden="true" /> {unlocked.length > 1 ? `Download ${unlocked.length} PDFs (ZIP)` : "Download unlocked PDF"}
          </button>
          {error && <p className="mt-3 rounded-xl border border-destructive/20 bg-destructive/10 px-3 py-2.5 text-[11px] leading-4 text-destructive" role="alert">{error}</p>}
          <div className="mt-5 flex items-start gap-2 border-t border-border pt-4 text-[10px] leading-4 text-muted-foreground">
            <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
            Only unlock files you have the right to open. Processing happens in this tab with the open-source qpdf engine.
          </div>
        </aside>
      </div>
    </div>
  )
}
