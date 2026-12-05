"use client"

import * as React from "react"
import { Download, FileText, ScanText, Trash2 } from "lucide-react"

import { usePasswordPrompt } from "@/components/document-preview/password-prompt"
import { documentError, validatePdfSources } from "@/lib/document-runtime/contracts"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import { inspectAndUnlock, type InspectedSource } from "@/lib/document-runtime/jobs/unlock-sources"
import { PdfWorkerClient } from "@/lib/document-runtime/jobs/worker-client"
import { OCR_LANGUAGES, ocrPageText, recognizePdf, type OcrLanguage, type OcrProgress } from "@/lib/document-runtime/ocr/recognize"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { useToolMemory } from "@/lib/workspace/tool-memory"

import { blocksOf, bodyFontSize, plainText } from "@/lib/document-runtime/text/layout"
import { ActionButton } from "@/components/ui/action-button"
import { InspectorHeader, InspectorPanel, ToolPage } from "@/components/workspace/page-layout"
import { DropZone, FileRow, InspectorNote, InspectorSection, RowAction, RowButton, SegmentedField, SettingNote, ToggleField, ToolAction, ToolAlert, ToolColumns, ToolPanel, ToolProgress, ToolResult } from "@/components/workspace/tool-kit"

import { joinPages, type OcrPageText } from "../lib/text-tools"
import { OcrTextPanel } from "./ocr-text-panel"
import { plural } from "@/lib/text/count"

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
          if (layered < words) note = `${plural(words - layered, "word")} in a script the PDF fonts can’t show are in the text file but not in the searchable layer.`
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

  const choose = () => inputRef.current?.click()

  return (
    <ToolPage eyebrow={route.section} title={route.title} description={route.description}>
      {dialog}
      <input ref={inputRef} className="sr-only" type="file" accept="application/pdf,.pdf" tabIndex={-1} aria-label="Choose a scanned PDF" onChange={(event) => { if (event.target.files) void addFile(event.target.files); event.target.value = "" }} />
      <ToolColumns inspector={
        <InspectorPanel>
          <InspectorHeader icon={<ScanText aria-hidden="true" />} eyebrow="Text recognition" title="Make it searchable" />
          <InspectorSection>
            <SegmentedField label="Language" value={languages.join("+")} options={OCR_LANGUAGES.map((option) => ({ value: option.value.join("+"), label: option.label }))} disabled={Boolean(busy)} onChange={(value) => setLanguages(value.split("+") as OcrLanguage[])} />
            <SegmentedField label="Detail" value={String(dpi)} options={[{ value: "200", label: "Standard" }, { value: "300", label: "Small print" }]} disabled={Boolean(busy)} onChange={(value) => setDpi(Number(value))} />
            <ToggleField label="Skip pages that already have text" description="Avoids doubling text on pages that are already searchable." checked={skipText} disabled={Boolean(busy)} onChange={setSkipText} />
            <SettingNote>The first run downloads the OCR engine and language (about 6 MB); it’s kept for next time. Each page takes a few seconds.</SettingNote>
          </InspectorSection>

          {busy === "ocr" ? (
            <ToolProgress label={stageLabel || "Starting…"} percent={progress ? overall : null} onCancel={() => abortRef.current?.abort()} />
          ) : (
            <ToolAction onClick={() => void run()} disabled={!source || Boolean(busy)}>Make searchable</ToolAction>
          )}
          {error && <ToolAlert>{error}</ToolAlert>}
          {result && !error && source && (
            <ToolResult
              title={`${plural(result.words, "word")} read on ${plural(result.recognised, "page")}${result.skipped ? ` · ${result.skipped} already had text` : ""}`}
              detail={result.note}
              onStartOver={() => { setSource(null); clearResult() }}
            >
              <div className="mt-3 flex flex-wrap gap-2">
                {result.pdf && <ActionButton tone="secondary" size="sm" onClick={() => downloadPdfArtifact(result.pdf!.blob, result.pdf!.fileName)} className="flex-1"><Download className="size-3.5" aria-hidden="true" /> Download searchable PDF</ActionButton>}
                <ActionButton tone="secondary" size="sm" onClick={() => downloadPdfArtifact(result.text, `${stem(source.file.name)}.txt`)} className="flex-1"><FileText className="size-3.5" aria-hidden="true" /> Download text (.txt)</ActionButton>
              </div>
            </ToolResult>
          )}
          <InspectorNote>Tesseract reads the pages in this tab. Nothing is uploaded.</InspectorNote>
        </InspectorPanel>
      }>
        <ToolPanel id="ocr-source-heading" title="Your scanned PDF" description="The pages stay exactly as they are. The recognised words are laid invisibly over them, so you can search, select and copy the text." busy={Boolean(busy)}>
          {source ? (
            <FileRow
              as="div"
              icon={<FileText aria-hidden="true" />}
              name={source.file.name}
              detail={`${source.pageCount} page${source.pageCount === 1 ? "" : "s"}`}
              actions={<>
                <RowButton onClick={choose} disabled={Boolean(busy)}>Replace</RowButton>
                <RowAction label={`Remove ${source.file.name}`} tone="danger" disabled={Boolean(busy)} onClick={() => { setSource(null); clearResult() }}><Trash2 aria-hidden="true" /></RowAction>
              </>}
            />
          ) : (
            <DropZone title="Drop a scanned PDF here" hint="or choose one from this device" action="Choose PDF" limits="Maximum 250 MB" busy={busy === "reading"} busyTitle="Reading your PDF…" onChoose={choose} onFiles={(list) => void addFile(list)} />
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
        </ToolPanel>
      </ToolColumns>
    </ToolPage>
  )
}
