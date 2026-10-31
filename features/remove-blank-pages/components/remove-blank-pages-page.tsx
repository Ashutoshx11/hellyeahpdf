"use client"

import * as React from "react"
import { Check, Download, FileText, LoaderCircle, LockKeyhole, ShieldCheck, Trash2, Upload } from "lucide-react"

import { usePasswordPrompt } from "@/components/document-preview/password-prompt"
import { BLANK_SENSITIVITY, blankPages, type BlankSensitivity } from "@/lib/document-runtime/analysis/blank-pages"
import { scanPages, type PageScan } from "@/lib/document-runtime/analysis/scan-pages"
import { documentError, validatePdfSources } from "@/lib/document-runtime/contracts"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import { inspectAndUnlock, type InspectedSource } from "@/lib/document-runtime/jobs/unlock-sources"
import { PdfWorkerClient } from "@/lib/document-runtime/jobs/worker-client"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { useToolMemory } from "@/lib/workspace/tool-memory"

type Result = { blob: Blob; fileName: string; removed: number; left: number }

/** Page numbers as a short list, such as 2, 5-7. */
function pageList(indexes: number[]) {
  const runs: string[] = []
  for (let index = 0; index < indexes.length; index += 1) {
    let end = index
    while (indexes[end + 1] === indexes[end] + 1) end += 1
    runs.push(end > index ? `${indexes[index] + 1}-${indexes[end] + 1}` : `${indexes[index] + 1}`)
    index = end
  }
  return runs.join(", ")
}

export function RemoveBlankPagesPage({ route }: { route: WorkspaceRoute }) {
  const [source, setSource] = useToolMemory<InspectedSource | null>("remove-blank-pages:source", null)
  const [sensitivity, setSensitivity] = useToolMemory<BlankSensitivity>("remove-blank-pages:sensitivity", "normal")
  const [result, setResult] = useToolMemory<Result | null>("remove-blank-pages:result", null)
  // What was seen on the current file's pages, and the pages ticked or unticked by hand on top of what
  // the sensitivity finds. Kept per file, so a new file starts fresh.
  const [scan, setScan] = React.useState<{ id: string; done: number; pages: PageScan[] | null; overrides: Map<number, boolean> } | null>(null)
  const [action, setAction] = React.useState<"reading" | "removing" | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [isDragging, setIsDragging] = React.useState(false)
  const inputRef = React.useRef<HTMLInputElement>(null)
  const clientRef = React.useRef<PdfWorkerClient | null>(null)
  const { ask, dialog } = usePasswordPrompt()

  React.useEffect(() => () => clientRef.current?.dispose(), [])
  const client = () => (clientRef.current ??= new PdfWorkerClient())

  // Look at the pages whenever the file changes, including one brought back after a reload.
  React.useEffect(() => {
    if (!source) return
    const abort = new AbortController()
    let made: PageScan[] = []
    scanPages(source.file, { signal: abort.signal, onPage: (done) => setScan({ id: source.id, done, pages: null, overrides: new Map() }) })
      .then((pages) => { made = pages; setScan({ id: source.id, done: pages.length, pages, overrides: new Map() }) })
      .catch((caught) => { if (!abort.signal.aborted) setError(caught instanceof Error ? caught.message : documentError(caught).message) })
    return () => {
      abort.abort()
      made.forEach((page) => URL.revokeObjectURL(page.thumbnail))
    }
  }, [source])

  const current = scan && scan.id === source?.id ? scan : null
  const scans = current?.pages ?? null
  const overrides = current?.overrides ?? new Map<number, boolean>()
  const scanning = Boolean(source && !scans && !error)
  const busy = action ?? (scanning ? "scanning" : null)
  const found = React.useMemo(() => new Set(scans ? blankPages(scans.map((scan) => scan.coverage), sensitivity) : []), [scans, sensitivity])
  const chosen = scans ? scans.flatMap((_, index) => (overrides.get(index) ?? found.has(index)) ? [index] : []) : []

  async function addFile(list: FileList | File[]) {
    const file = Array.from(list).at(-1)
    if (!file || busy) return
    setError(null)
    setResult(null)
    const incoming = [{ id: crypto.randomUUID(), file }]
    try { validatePdfSources(incoming) } catch (caught) { return setError(documentError(caught).message) }
    setAction("reading")
    try {
      const worker = client()
      const outcome = await inspectAndUnlock((job) => worker.run(job), incoming, ask)
      setAction(null)
      if (outcome.failed.length) setError(outcome.failed[0].error.message)
      else if (outcome.ready[0]) setSource(outcome.ready[0])
    } catch (caught) {
      setAction(null)
      setError(documentError(caught).message)
    }
  }

  async function remove() {
    if (!source || busy || !chosen.length) return
    setAction("removing")
    setError(null)
    try {
      const response = await client().run({ version: 1, jobId: crypto.randomUUID(), sessionId: crypto.randomUUID(), revision: 0, operation: "pdf.delete-pages", pages: pageList(chosen), sources: [{ id: source.id, file: source.file }] })
      if (!("artifact" in response) || !("pageCount" in response.artifact)) throw new Error("The pages could not be removed.")
      const fileName = response.artifact.fileName.replace(/-trimmed\.pdf$/, "-no-blanks.pdf")
      const made = { blob: response.artifact.blob, fileName, removed: chosen.length, left: response.artifact.pageCount }
      setResult(made)
      downloadPdfArtifact(made.blob, made.fileName)
    } catch (caught) {
      setError(documentError(caught).message)
    } finally {
      setAction(null)
    }
  }

  function toggle(index: number) {
    setResult(null)
    setScan((value) => value && { ...value, overrides: new Map(value.overrides).set(index, !(value.overrides.get(index) ?? found.has(index))) })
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

      <div className="mt-8 grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <section className="placeholder-panel overflow-hidden rounded-3xl p-5" aria-labelledby="blank-source-heading">
          <h2 id="blank-source-heading" className="text-sm font-medium">Your PDF</h2>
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
                <button type="button" aria-label={`Remove ${source.file.name}`} disabled={Boolean(busy)} onClick={() => { setSource(null); setResult(null); setError(null) }} className="flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-25"><Trash2 className="size-3.5" aria-hidden="true" /></button>
              </div>
              {busy === "scanning" && (
                <p className="mt-6 flex items-center gap-2 text-xs text-muted-foreground" aria-live="polite"><LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" /> Looking at page {Math.min((current?.done ?? 0) + 1, source.pageCount)} of {source.pageCount}…</p>
              )}
              {scans && (
                <>
                  <p className="mt-5 text-[11px] text-muted-foreground">Pages marked with a cross will be removed. Click a page to change it.</p>
                  <ul className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-3">
                    {scans.map((scan, index) => {
                      const removing = chosen.includes(index)
                      return (
                        <li key={index}>
                          <button type="button" aria-pressed={removing} aria-label={`Page ${index + 1}${removing ? ", will be removed" : ""}`} disabled={Boolean(busy)} onClick={() => toggle(index)}
                            className={`relative block w-full overflow-hidden rounded-xl border-2 bg-white p-1 transition-colors ${removing ? "border-destructive" : "border-transparent hover:border-border"}`}>
                            {/* eslint-disable-next-line @next/next/no-img-element -- local object URL */}
                            <img src={scan.thumbnail} alt="" className={`mx-auto max-h-32 w-auto ${removing ? "opacity-40" : ""}`} />
                            {removing && <span className="absolute inset-0 flex items-center justify-center"><Trash2 className="size-6 text-destructive" aria-hidden="true" /></span>}
                          </button>
                          <span className="mt-1 block text-center text-[10px] text-muted-foreground">{index + 1}</span>
                        </li>
                      )
                    })}
                  </ul>
                </>
              )}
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

        <aside className="h-fit space-y-4 rounded-3xl border border-border bg-card/70 p-5 shadow-sm">
          <fieldset disabled={Boolean(busy)}>
            <legend className="text-[10px] font-medium tracking-[0.08em] text-muted-foreground uppercase">Sensitivity</legend>
            <div className="mt-2 grid grid-cols-3 gap-1.5">
              {(Object.keys(BLANK_SENSITIVITY) as BlankSensitivity[]).map((option) => (
                <button key={option} type="button" aria-pressed={sensitivity === option} onClick={() => { setSensitivity(option); setScan((value) => value && { ...value, overrides: new Map() }); setResult(null) }}
                  className={`min-h-9 rounded-xl border px-2 text-[11px] font-medium disabled:opacity-50 ${sensitivity === option ? "border-primary/40 bg-primary/10 text-foreground" : "border-border bg-background/30 text-muted-foreground hover:text-foreground"}`}>{BLANK_SENSITIVITY[option].label}</button>
              ))}
            </div>
          </fieldset>
          <p className="rounded-xl border border-border bg-background/30 px-3 py-2.5 text-[10px] leading-4 text-muted-foreground">{BLANK_SENSITIVITY[sensitivity].hint}</p>

          {scans && (
            <p className="text-xs" aria-live="polite">
              {chosen.length ? <>{chosen.length} blank page{chosen.length === 1 ? "" : "s"} to remove: <span className="font-medium">{pageList(chosen)}</span></> : "No blank pages found. Click a page to remove it anyway, or try another sensitivity."}
            </p>
          )}
          <button type="button" onClick={() => void remove()} disabled={!scans || !chosen.length || Boolean(busy)} className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-35">
            {busy === "removing" ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : <Download className="size-4" aria-hidden="true" />}
            {chosen.length ? `Remove ${chosen.length} page${chosen.length === 1 ? "" : "s"}` : "Remove blank pages"}
          </button>
          {error && <p className="rounded-xl border border-destructive/20 bg-destructive/10 px-3 py-2.5 text-[11px] leading-4 text-destructive" role="alert">{error}</p>}
          {result && !error && (
            <div className="space-y-2 rounded-xl border border-primary/20 bg-primary/[0.06] px-3 py-2.5" role="status">
              <p className="flex items-center gap-2 text-[11px] text-muted-foreground"><Check className="size-3.5 shrink-0 text-primary" /> {result.removed} page{result.removed === 1 ? "" : "s"} removed · {result.left} left</p>
              <button type="button" onClick={() => downloadPdfArtifact(result.blob, result.fileName)} className="text-[11px] font-semibold text-primary hover:underline">Download again</button>
            </div>
          )}
          <div className="flex items-start gap-2 border-t border-border pt-4 text-[10px] leading-4 text-muted-foreground">
            <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
            Pages are looked at in this tab. Links and form fields on the pages you keep stay as they are.
          </div>
        </aside>
      </div>
    </div>
  )
}
