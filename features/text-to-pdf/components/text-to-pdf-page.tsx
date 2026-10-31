"use client"

import * as React from "react"
import { Check, Download, FileUp, LoaderCircle, LockKeyhole, ShieldCheck } from "lucide-react"

import { documentError, type StampFont } from "@/lib/document-runtime/contracts"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import { PdfWorkerClient } from "@/lib/document-runtime/jobs/worker-client"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { useToolMemory } from "@/lib/workspace/tool-memory"

const MAX_FILE_BYTES = 5 * 1024 * 1024

export function TextToPdfPage({ route }: { route: WorkspaceRoute }) {
  const [text, setText] = useToolMemory("text-to-pdf:text", "")
  const [title, setTitle] = useToolMemory("text-to-pdf:title", "")
  const [font, setFont] = useToolMemory<StampFont>("text-to-pdf:font", "sans")
  const [fontSize, setFontSize] = useToolMemory("text-to-pdf:size", 11)
  const [pageSize, setPageSize] = useToolMemory<"a4" | "letter">("text-to-pdf:page", "a4")
  const [output, setOutput] = useToolMemory<{ blob: Blob; fileName: string; pageCount: number } | null>("text-to-pdf:output", null)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const inputRef = React.useRef<HTMLInputElement>(null)
  const clientRef = React.useRef<PdfWorkerClient | null>(null)

  React.useEffect(() => () => clientRef.current?.dispose(), [])

  async function openFile(list: FileList | null) {
    const file = list?.[0]
    if (!file) return
    if (file.size > MAX_FILE_BYTES) return setError("Choose a text file under 5 MB.")
    setError(null)
    setOutput(null)
    setText(await file.text())
    if (!title.trim()) setTitle(file.name.replace(/\.[^.]+$/, ""))
  }

  async function create() {
    if (busy) return
    setBusy(true)
    setError(null)
    setOutput(null)
    try {
      const client = (clientRef.current ??= new PdfWorkerClient())
      const result = await client.run({ version: 1, jobId: crypto.randomUUID(), sessionId: crypto.randomUUID(), revision: 0, sources: [], operation: "pdf.from-text", text, fontSize, pageSize, font, title: title.trim() || "Text" })
      if (!("artifact" in result) || !("pageCount" in result.artifact)) throw new Error("Unexpected result")
      const made = { blob: result.artifact.blob, fileName: result.artifact.fileName, pageCount: result.artifact.pageCount }
      setOutput(made)
      downloadPdfArtifact(made.blob, made.fileName)
    } catch (caught) {
      setError(documentError(caught).message)
    } finally {
      setBusy(false)
    }
  }

  const seg = <T extends string | number>(label: string, value: T, options: Array<[T, string]>, onChange: (value: T) => void) => (
    <fieldset>
      <legend className="text-[10px] font-medium tracking-[0.08em] text-muted-foreground uppercase">{label}</legend>
      <div className="mt-2 grid gap-1.5" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
        {options.map(([option, text]) => <button key={String(option)} type="button" aria-pressed={value === option} onClick={() => { onChange(option); setOutput(null) }} className={`min-h-9 rounded-xl border px-2 text-[11px] font-medium ${value === option ? "border-primary/40 bg-primary/10 text-foreground" : "border-border bg-background/30 text-muted-foreground hover:text-foreground"}`}>{text}</button>)}
      </div>
    </fieldset>
  )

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
        <section className="placeholder-panel overflow-hidden rounded-3xl p-5" aria-labelledby="text-source-heading">
          <div className="flex items-center justify-between gap-3">
            <h2 id="text-source-heading" className="text-sm font-medium">Your text</h2>
            <input ref={inputRef} type="file" className="sr-only" aria-label="Open a text file" accept=".txt,.md,.csv,.log,.json,.xml,text/plain,text/markdown" onChange={(event) => { void openFile(event.target.files); event.target.value = "" }} />
            <button type="button" onClick={() => inputRef.current?.click()} className="flex h-8 items-center gap-1.5 rounded-lg border border-border px-2.5 text-[11px] font-medium hover:bg-accent"><FileUp className="size-3.5" aria-hidden="true" /> Open a file</button>
          </div>
          <textarea
            aria-label="Text to turn into a PDF"
            value={text}
            onChange={(event) => { setText(event.target.value); setOutput(null) }}
            placeholder="Type or paste text here, or open a .txt or .md file."
            className="mt-4 min-h-[420px] w-full resize-y rounded-2xl border border-border bg-background/40 p-4 font-mono text-xs leading-5 text-foreground outline-none focus:border-primary"
          />
          <p className="mt-2 text-[10px] text-muted-foreground">{text.length.toLocaleString()} characters · {text ? text.split("\n").length.toLocaleString() : 0} lines</p>
        </section>

        <aside className="h-fit space-y-4 rounded-3xl border border-border bg-card/70 p-5 shadow-sm">
          <label className="block">
            <span className="text-[10px] font-medium tracking-[0.08em] text-muted-foreground uppercase">Title</span>
            <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={200} placeholder="Text" className="mt-2 h-10 w-full rounded-xl border border-border bg-background/30 px-3 text-xs outline-none focus:border-primary" />
          </label>
          {seg("Font", font, [["sans", "Sans"], ["serif", "Serif"], ["mono", "Mono"]], setFont)}
          {seg("Size", fontSize, [[10, "10 pt"], [11, "11 pt"], [12, "12 pt"], [14, "14 pt"]], setFontSize)}
          {seg("Page", pageSize, [["a4", "A4"], ["letter", "US Letter"]], setPageSize)}
          <p className="rounded-xl border border-border bg-background/30 px-3 py-2.5 text-[10px] leading-4 text-muted-foreground">Long lines wrap; blank lines are kept. ₹, Greek and Cyrillic switch to DejaVu Sans automatically, and Hindi to Noto Sans Devanagari, with its letters joined properly. Other Indian scripts aren’t supported yet.</p>
          <button type="button" onClick={() => void create()} disabled={!text.trim() || busy} className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-35">
            {busy ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : <Download className="size-4" aria-hidden="true" />} {busy ? "Creating…" : "Create PDF"}
          </button>
          {error && <p className="rounded-xl border border-destructive/20 bg-destructive/10 px-3 py-2.5 text-[11px] leading-4 text-destructive" role="alert">{error}</p>}
          {output && !error && (
            <div className="rounded-xl border border-primary/20 bg-primary/[0.06] px-3 py-2.5" role="status">
              <p className="flex items-center gap-2 text-[11px] text-muted-foreground"><Check className="size-3.5 shrink-0 text-primary" /> {output.pageCount} page{output.pageCount === 1 ? "" : "s"} in {output.fileName}</p>
              <button type="button" onClick={() => downloadPdfArtifact(output.blob, output.fileName)} className="mt-2 text-[11px] font-semibold text-primary hover:underline">Download again</button>
            </div>
          )}
          <div className="flex items-start gap-2 border-t border-border pt-4 text-[10px] leading-4 text-muted-foreground">
            <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
            The PDF is made in this tab. Nothing is uploaded.
          </div>
        </aside>
      </div>
    </div>
  )
}
