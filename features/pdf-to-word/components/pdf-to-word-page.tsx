"use client"

import * as React from "react"
import { FileText, Trash2 } from "lucide-react"

import { usePasswordPrompt } from "@/components/document-preview/password-prompt"
import { documentError, validatePdfSources } from "@/lib/document-runtime/contracts"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import { inspectAndUnlock, type InspectedSource } from "@/lib/document-runtime/jobs/unlock-sources"
import { PdfWorkerClient } from "@/lib/document-runtime/jobs/worker-client"
import type { PageText } from "@/lib/document-runtime/preview/contracts"
import { readPdfPageTexts } from "@/lib/document-runtime/convert/pdf-pages"
import { OCR_LANGUAGES, ocrPageText, recognizePdf, type OcrLanguage } from "@/lib/document-runtime/ocr/recognize"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { useToolMemory } from "@/lib/workspace/tool-memory"

import { blocksOf, bodyFontSize, plainText } from "@/lib/document-runtime/text/layout"
import { ActionButton } from "@/components/ui/action-button"
import { DropZone, FieldHint, FileRow, InspectorNote, RowAction, RowButton, SegmentedField, ToolAction, ToolAlert, ToolColumns, ToolPanel, ToolProgress, ToolResult } from "@/components/workspace/tool-kit"
import { ToolPage, InspectorPanel, InspectorHeader } from "@/components/workspace/page-layout"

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
    const abort = new AbortController()
    abortRef.current = abort
    return readPdfPageTexts(file, { signal: abort.signal, onPage: (done, total) => setProgress({ done, total }) })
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

  const choose = () => inputRef.current?.click()
  const clear = () => { setSource(null); setOutput(null); setScanned(false); setError(null) }

  return (
    <ToolPage eyebrow={route.section} title={route.title} description={route.description}>
      {dialog}
      <input ref={inputRef} className="sr-only" type="file" accept="application/pdf,.pdf" tabIndex={-1} aria-label="Choose a PDF to convert" onChange={(event) => { if (event.target.files) void addFile(event.target.files); event.target.value = "" }} />
      <ToolColumns inspector={
        <InspectorPanel>
          <InspectorHeader icon={<FileText aria-hidden="true" />} eyebrow="Output" title="What you get" />
          <ul className="mt-4 list-disc space-y-1.5 border-t border-border pt-4 pl-4 text-[12px] leading-5 text-muted-foreground">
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
          {busy === "converting" ? (
            <ToolProgress
              label={`Reading page ${Math.min(progress.done + 1, Math.max(progress.total, 1))} of ${progress.total || "…"}`}
              percent={(progress.done / Math.max(1, progress.total)) * 100}
              onCancel={() => { cancelledRef.current = true; abortRef.current?.abort() }}
            />
          ) : (
            <ToolAction onClick={() => void convert()} disabled={!source || Boolean(busy)}>{format === "txt" ? "Save as text" : "Convert to Word"}</ToolAction>
          )}
          {error && <ToolAlert>{error}</ToolAlert>}
          {scanned && !busy && (
            <div className="mt-3 space-y-3 rounded-2xl border border-border bg-background/30 p-3.5">
              <p className="text-[12px] font-medium text-foreground">Read the scan with OCR</p>
              <div role="group" aria-label="OCR language">
                <SegmentedField label="Language" value={ocrLanguages.join("+")} options={OCR_LANGUAGES.map((option) => ({ value: option.value.join("+"), label: option.label }))} onChange={(value) => setOcrLanguages(value.split("+") as OcrLanguage[])} />
              </div>
              <ActionButton size="md" onClick={() => void convert(true)} className="w-full">Read with OCR</ActionButton>
              <FieldHint className="mt-0">The first run downloads the OCR engine (about 6 MB) and keeps it for next time.</FieldHint>
            </div>
          )}
          {output && !error && (
            <ToolResult title={`${output.paragraphs} paragraph${output.paragraphs === 1 ? "" : "s"} written to ${output.fileName}`} size={output.blob.size} onDownload={() => downloadPdfArtifact(output.blob, output.fileName)} onStartOver={clear} />
          )}
          <InspectorNote>Text is read by pdf.js in this tab. Nothing is uploaded.</InspectorNote>
        </InspectorPanel>
      }>
        <ToolPanel id="word-source-heading" title="Your PDF" description="Text PDFs convert straight away; scans can be read with OCR." busy={Boolean(busy)}>
          {source ? (
            <FileRow
              as="div"
              icon={<FileText aria-hidden="true" />}
              name={source.file.name}
              detail={`${source.pageCount} page${source.pageCount === 1 ? "" : "s"}`}
              actions={<>
                <RowButton onClick={choose} disabled={Boolean(busy)}>Replace</RowButton>
                <RowAction label={`Remove ${source.file.name}`} tone="danger" disabled={Boolean(busy)} onClick={clear}><Trash2 aria-hidden="true" /></RowAction>
              </>}
            />
          ) : (
            <DropZone title="Drop a PDF here" hint="or choose one from this device" action="Choose PDF" limits="Maximum 250 MB" busy={busy === "reading"} busyTitle="Reading your PDF…" onChoose={choose} onFiles={(list) => void addFile(list)} />
          )}
        </ToolPanel>
      </ToolColumns>
    </ToolPage>
  )
}
