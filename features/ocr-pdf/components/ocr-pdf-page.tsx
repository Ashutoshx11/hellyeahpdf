"use client"

import * as React from "react"
import { Check, Download, FileText, LoaderCircle, ShieldCheck, Square, Trash2, Upload } from "lucide-react"

import { usePasswordPrompt } from "@/components/document-preview/password-prompt"
import { documentError, validatePdfSources } from "@/lib/document-runtime/contracts"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import { inspectAndUnlock, type InspectedSource } from "@/lib/document-runtime/jobs/unlock-sources"
import { PdfWorkerClient } from "@/lib/document-runtime/jobs/worker-client"
import { OCR_LANGUAGES, ocrPageText, recognizePdf, type OcrLanguage, type OcrProgress } from "@/lib/document-runtime/ocr/recognize"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { useToolMemory } from "@/lib/workspace/tool-memory"

import { blocksOf, bodyFontSize, plainText } from "@/lib/document-runtime/text/layout"
import { ActionButton, ActionLabel } from "@/components/ui/action-button"
import { ToolPage } from "@/components/workspace/page-layout"

import { joinPages, type OcrPageText } from "../lib/text-tools"
import { OcrTextPanel } from "./ocr-text-panel"

// `pages` is missing from results kept before the text panel existed.
type Result = { pdf: { blob: Blob; fileName: string } | null; text: Blob; pages?: OcrPageText[]; words: number; recognised: number; skipped: number; note: string | null }

function stem(name: string) {
  return name.replace(/\.pdf$/i, "").replace(/[^a-z0-9-_]+/gi, "-").replace(/^-+|-+$/g, "") || "document"
}

export function OcrPdfPage({ route }: { route: WorkspaceRoute }) {
  const [source, setSource] = useToolMemory<InspectedSource | null>("ocr-pdf:source", null)
  const [languages, setLanguages] = useToolMemory<OcrLanguage[]>("ocr-pdf:languages", ["eng"])
  const [dpi, setDpi] = useToolMemory("ocr-pdf:dpi", 200)
  const [skipText, setSkipText] = useToolMemory("ocr-pdf:skip-text", true)
  const [result, setResult] = useToolMemory<Result | null>("ocr-pdf:result", null)
  // The recognised text as edited in the panel; null while it is unchanged.
  const [editedText, setEditedText] = useToolMemory<string | null>("ocr-pdf:text", null)
  const shownText = React.useMemo(() => editedText ?? (result?.pages?.length ? joinPages(result.pages) : ""), [editedText, result])
  const clearResult = () => { setResult(null); setEditedText(null) }
  const [busy, setBusy] = React.useState<"reading" | "ocr" | null>(null)
  const [progress, setProgress] = React.useState<OcrProgress | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [isDragging, setIsDragging] = React.useState(false)
  const inputRef = React.useRef<HTMLInputElement>(null)
  const clientRef = React.useRef<PdfWorkerClient | null>(null)
  const abortRef = React.useRef<AbortController | null>(null)
  const { ask, dialog } = usePasswordPrompt()

  React.useEffect(() => () => { clientRef.current?.dispose(); abortRef.current?.abort() }, [])
  const client = () => (clientRef.current ??= new PdfWorkerClient())

  async function addFile(list: FileList | File[]) {
    const file = Array.from(list).at(-1)
    if (!file || busy) return
    setError(null)
    clearResult()
    const incoming = [{ id: crypto.randomUUID(), file }]
    try { validatePdfSources(incoming) } catch (caught) { return setError(documentError(caught).message) }
    setBusy("reading")
    try {
      const worker = client()
      const outcome = await inspectAndUnlock((job) => worker.run(job), incoming, ask)
      if (outcome.failed.length) setError(outcome.failed[0].error.message)
      else if (outcome.ready[0]) setSource(outcome.ready[0])
    } catch (caught) {
      setError(documentError(caught).message)
    } finally {
      setBusy(null)
    }
  }

  async function run() {
    if (!source || busy) return
    setBusy("ocr")
    setError(null)
    clearResult()
    const abort = new AbortController()
    abortRef.current = abort
    try {
      const { pages, skipped } = await recognizePdf(source.file, { languages, dpi, skipPagesWithText: skipText, signal: abort.signal, onProgress: setProgress })
      if (!pages.length) throw new Error("Every page already has selectable text, so there was nothing to read. Turn off “Skip pages that already have text” to read them anyway.")
      const texts = pages.map((page) => ocrPageText(page, dpi))
      const body = bodyFontSize(texts)
      const blocks = texts.map((page) => blocksOf(page, body))
      const text = new Blob([plainText(blocks)], { type: "text/plain;charset=utf-8" })
      const pageTexts = pages.map((page, index) => ({ page: page.pageIndex + 1, text: blocks[index].map((block) => block.text).join("\n\n") }))
      const words = pages.reduce((sum, page) => sum + page.lines.reduce((count, line) => count + line.words.length, 0), 0)
      let pdf: Result["pdf"] = null
      let note: string | null = null
      const cancelLayer = () => clientRef.current?.cancel()
      abort.signal.addEventListener("abort", cancelLayer, { once: true })
      try {
        const response = await client().run({ version: 1, jobId: crypto.randomUUID(), sessionId: crypto.randomUUID(), revision: 0, operation: "pdf.add-text-layer", pages, sources: [{ id: source.id, file: source.file }] })
        if ("artifact" in response) {
          pdf = { blob: response.artifact.blob, fileName: response.artifact.fileName }
          const layered = "changed" in response.artifact ? response.artifact.changed ?? 0 : 0
          if (layered < words) note = `${words - layered} words in a script the PDF fonts can’t show are in the text file but not in the searchable layer.`
        }
      } catch (caught) {
        // Text the PDF fonts can't carry still comes out as a text file.
        note = documentError(caught).message
      } finally {
        abort.signal.removeEventListener("abort", cancelLayer)
      }
      if (abort.signal.aborted) throw new DOMException("Cancelled", "AbortError")
      const made: Result = { pdf, text, pages: pageTexts, words, recognised: pages.length, skipped: skipped.length, note }
      setResult(made)
      if (pdf) downloadPdfArtifact(pdf.blob, pdf.fileName)
      else downloadPdfArtifact(text, `${stem(source.file.name)}.txt`)
    } catch (caught) {
      setError(abort.signal.aborted ? "Cancelled. Nothing was downloaded." : caught instanceof Error ? caught.message : documentError(caught).message)
    } finally {
      abortRef.current = null
      setProgress(null)
      setBusy(null)
    }
  }

  const stageLabel = progress ? progress.stage === "loading" ? "Loading the OCR engine…" : `${progress.stage === "rendering" ? "Preparing" : "Reading"} page ${progress.page} of ${progress.pages}` : ""
  const overall = progress && progress.pages ? ((progress.page - 1 + (progress.stage === "reading" ? progress.fraction : 0)) / progress.pages) * 100 : 0

  return (
    <ToolPage eyebrow={route.section} title={route.title} description={route.description}>
      {dialog}
      <div className="mt-8 grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <section className="placeholder-panel overflow-hidden rounded-3xl p-5" aria-labelledby="ocr-source-heading">
          <h2 id="ocr-source-heading" className="text-[13px]/[18px] font-medium">Your scanned PDF</h2>
          <input ref={inputRef} className="sr-only" type="file" accept="application/pdf,.pdf" aria-label="Choose a scanned PDF" onChange={(event) => { if (event.target.files) void addFile(event.target.files); event.target.value = "" }} />
          {source ? (
            <div className="mt-4 flex items-center gap-3 rounded-2xl border border-border bg-card p-3.5 shadow-sm">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><FileText className="size-[18px]" aria-hidden="true" /></span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px]/[18px] font-medium">{source.file.name}</span>
                <span className="mt-0.5 block text-[11px] text-muted-foreground">{source.pageCount} page{source.pageCount === 1 ? "" : "s"}</span>
              </span>
              <button type="button" onClick={() => inputRef.current?.click()} disabled={Boolean(busy)} className="h-8 rounded-lg border border-border px-2.5 text-[11px] font-medium hover:bg-accent disabled:opacity-40">Replace</button>
              <button type="button" aria-label={`Remove ${source.file.name}`} disabled={Boolean(busy)} onClick={() => { setSource(null); clearResult() }} className="flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-25"><Trash2 className="size-3.5" aria-hidden="true" /></button>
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
              <span className="mt-5 text-base font-medium text-foreground">{busy === "reading" ? "Reading your PDF…" : "Drop a scanned PDF here"}</span>
              <span className="mt-2 text-[13px]/[18px] text-muted-foreground">or choose one from this device</span>
              <ActionLabel className="mt-5">Choose PDF</ActionLabel>
            </button>
          )}
          {source && result?.pages?.length ? (
            <OcrTextPanel
              text={shownText}
              edited={editedText !== null}
              onChange={setEditedText}
              onReset={() => setEditedText(null)}
              onDownload={(text) => downloadPdfArtifact(new Blob([text], { type: "text/plain;charset=utf-8" }), `${stem(source.file.name)}.txt`)}
            />
          ) : null}
          <p className="mt-4 text-[11px] leading-5 text-muted-foreground">The pages stay exactly as they are. The recognised words are laid invisibly over them, so you can search, select and copy the text.</p>
        </section>

        <aside className="h-fit space-y-4 rounded-3xl border border-border bg-card/70 p-5 shadow-sm">
          <Segmented label="Language" value={languages.join("+")} options={OCR_LANGUAGES.map((option) => [option.value.join("+"), option.label])} disabled={Boolean(busy)} onChange={(value) => setLanguages(value.split("+") as OcrLanguage[])} />
          <Segmented label="Detail" value={String(dpi)} options={[["200", "Standard"], ["300", "Small print"]]} disabled={Boolean(busy)} onChange={(value) => setDpi(Number(value))} />
          <button type="button" role="switch" aria-checked={skipText} disabled={Boolean(busy)} onClick={() => setSkipText(!skipText)} className="flex w-full items-center gap-3 rounded-xl border border-border bg-background/30 p-3 text-left">
            <span className="min-w-0 flex-1"><span className="block text-[12px]/[16px] font-medium">Skip pages that already have text</span><span className="mt-1 block text-[11px] leading-4 text-muted-foreground">Avoids doubling text on pages that are already searchable.</span></span>
            <span className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${skipText ? "bg-primary" : "bg-muted"}`}><span className={`absolute top-0.5 size-4 rounded-full bg-white shadow-sm transition-transform ${skipText ? "translate-x-[18px]" : "translate-x-0.5"}`} /></span>
          </button>
          <p className="rounded-xl border border-border bg-background/30 px-3 py-2.5 text-[11px] leading-4 text-muted-foreground">The first run downloads the OCR engine and language (about 6 MB); it’s kept for next time. Each page takes a few seconds.</p>

          {busy === "ocr" && progress && (
            <div aria-live="polite">
              <div className="flex items-center justify-between text-[11px] text-muted-foreground"><span>{stageLabel}</span><span>{Math.round(overall)}%</span></div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${overall}%` }} /></div>
            </div>
          )}
          {busy === "ocr" ? (
            <ActionButton tone="secondary" onClick={() => abortRef.current?.abort()} className="w-full"><Square className="size-3.5" aria-hidden="true" /> Cancel</ActionButton>
          ) : (
            <ActionButton onClick={() => void run()} disabled={!source || Boolean(busy)} className="w-full">
              <Download className="size-4" aria-hidden="true" /> Make searchable
            </ActionButton>
          )}
          {error && <p className="rounded-xl border border-destructive/20 bg-destructive/10 px-3 py-2.5 text-[11px] leading-4 text-destructive" role="alert">{error}</p>}
          {result && !error && source && (
            <div className="space-y-2 rounded-xl border border-primary/20 bg-primary/[0.06] px-3 py-2.5" role="status">
              <p className="flex items-center gap-2 text-[11px] text-muted-foreground"><Check className="size-3.5 shrink-0 text-primary" /> {result.words} words read on {result.recognised} page{result.recognised === 1 ? "" : "s"}{result.skipped ? ` · ${result.skipped} already had text` : ""}</p>
              {result.note && <p className="text-[11px] leading-4 text-muted-foreground">{result.note}</p>}
              <div className="flex gap-3">
                {result.pdf && <button type="button" onClick={() => downloadPdfArtifact(result.pdf!.blob, result.pdf!.fileName)} className="text-[11px] font-semibold text-primary hover:underline">Download searchable PDF</button>}
                <button type="button" onClick={() => downloadPdfArtifact(result.text, `${stem(source.file.name)}.txt`)} className="text-[11px] font-semibold text-primary hover:underline">Download text (.txt)</button>
              </div>
            </div>
          )}
          <div className="flex items-start gap-2 border-t border-border pt-4 text-[11px] leading-4 text-muted-foreground">
            <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
            Tesseract reads the pages in this tab. Nothing is uploaded.
          </div>
        </aside>
      </div>
    </ToolPage>
  )
}

function Segmented({ label, value, options, disabled, onChange }: { label: string; value: string; options: Array<[string, string]>; disabled: boolean; onChange: (value: string) => void }) {
  return (
    <fieldset disabled={disabled}>
      <legend className="text-[11px] font-medium tracking-[0.08em] text-muted-foreground uppercase">{label}</legend>
      <div className="mt-2 grid gap-1.5" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
        {options.map(([option, text]) => <button key={option} type="button" aria-pressed={value === option} onClick={() => onChange(option)} className={`min-h-9 rounded-xl border px-2 text-[11px] font-medium disabled:opacity-50 ${value === option ? "border-primary/40 bg-primary/10 text-foreground" : "border-border bg-background/30 text-muted-foreground hover:text-foreground"}`}>{text}</button>)}
      </div>
    </fieldset>
  )
}

