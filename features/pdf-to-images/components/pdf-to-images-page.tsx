"use client"

import * as React from "react"
import { FileText, ImageDown, Trash2 } from "lucide-react"

import { PdfPreview } from "@/components/document-preview/pdf-preview"
import { usePasswordPrompt } from "@/components/document-preview/password-prompt"
import { documentError, validatePdfSources } from "@/lib/document-runtime/contracts"
import { renderPdfPages } from "@/lib/document-runtime/convert/pdf-pages"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import { inspectAndUnlock, type InspectedSource } from "@/lib/document-runtime/jobs/unlock-sources"
import { PdfWorkerClient } from "@/lib/document-runtime/jobs/worker-client"
import { parsePageSelection } from "@/lib/document-runtime/page-ranges"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { useToolMemory } from "@/lib/workspace/tool-memory"
import { DropZone, FileRow, InspectorNote, InspectorSection, RowAction, RowButton, SegmentedField, TextField, ToolAction, ToolAlert, ToolColumns, ToolPanel, ToolProgress, ToolResult, formatFileSize } from "@/components/workspace/tool-kit"
import { ToolPage, InspectorPanel, InspectorHeader } from "@/components/workspace/page-layout"

type Format = "png" | "jpeg"
type Output = { blob: Blob; fileName: string; count: number; width: number; height: number; capped: boolean }

function stem(name: string) {
  return name.replace(/\.pdf$/i, "").replace(/[^a-z0-9-_]+/gi, "-").replace(/^-+|-+$/g, "") || "document"
}

export function PdfToImagesPage({ route }: { route: WorkspaceRoute }) {
  const [source, setSource] = useToolMemory<InspectedSource | null>("pdf-to-images:source", null)
  const [format, setFormat] = useToolMemory<Format>("pdf-to-images:format", "png")
  const [dpi, setDpi] = useToolMemory("pdf-to-images:dpi", 150)
  const [pages, setPages] = useToolMemory("pdf-to-images:pages", "all")
  const [busy, setBusy] = React.useState<"reading" | "rendering" | null>(null)
  const [progress, setProgress] = React.useState({ done: 0, total: 0 })
  const [error, setError] = React.useState<string | null>(null)
  const [output, setOutput] = useToolMemory<Output | null>("pdf-to-images:output", null)
  const inputRef = React.useRef<HTMLInputElement>(null)
  const clientRef = React.useRef<PdfWorkerClient | null>(null)
  const abortRef = React.useRef<AbortController | null>(null)
  const { ask, dialog } = usePasswordPrompt()

  React.useEffect(() => () => { clientRef.current?.dispose(); abortRef.current?.abort() }, [])

  let selection: number[] = []
  let selectionError: string | null = null
  if (source) {
    try { selection = parsePageSelection(pages, source.pageCount) } catch (caught) { selectionError = documentError(caught).message }
  }

  function changed() {
    setOutput(null)
    setError(null)
  }

  async function addFile(list: FileList | File[]) {
    const file = Array.from(list).at(-1)
    if (!file || busy) return
    changed()
    const incoming = [{ id: crypto.randomUUID(), file }]
    try { validatePdfSources(incoming) } catch (caught) { return setError(documentError(caught).message) }
    setBusy("reading")
    try {
      const client = (clientRef.current ??= new PdfWorkerClient())
      // pdf.js would also need the password, so locked files are unlocked once, up front.
      const outcome = await inspectAndUnlock((job) => client.run(job), incoming, ask)
      if (outcome.failed.length) setError(outcome.failed[0].error.message)
      else if (outcome.ready[0]) { setSource(outcome.ready[0]); setPages("all") }
    } catch (caught) {
      setError(documentError(caught).message)
    } finally {
      setBusy(null)
    }
  }

  async function convert() {
    if (!source || busy || !selection.length) return
    changed()
    setBusy("rendering")
    setProgress({ done: 0, total: selection.length })
    const abort = new AbortController()
    abortRef.current = abort
    try {
      const extension = format === "png" ? "png" : "jpg"
      const rendered = await renderPdfPages(source.file, { format, dpi, pages: selection, signal: abort.signal, onPage: (done, total) => setProgress({ done, total }) })
      const images = rendered.map((page) => ({ name: `${stem(source.file.name)}-page-${page.pageNumber}.${extension}`, blob: page.blob }))
      const size = rendered[0] ? { width: rendered[0].width, height: rendered[0].height } : { width: 0, height: 0 }
      const capped = rendered.some((page) => page.capped)

      let result: Output
      if (images.length === 1) {
        result = { blob: images[0].blob, fileName: images[0].name, count: 1, ...size, capped }
      } else {
        const { default: JSZip } = await import("jszip")
        const zip = new JSZip()
        // PNG and JPEG are already compressed, so the ZIP only stores them.
        images.forEach((image) => zip.file(image.name, image.blob))
        const blob = await zip.generateAsync({ type: "blob", mimeType: "application/zip", compression: "STORE" })
        result = { blob, fileName: `${stem(source.file.name)}-images.zip`, count: images.length, ...size, capped }
      }
      setOutput(result)
      downloadPdfArtifact(result.blob, result.fileName)
    } catch (caught) {
      setError(abort.signal.aborted ? "Cancelled. Nothing was downloaded." : caught instanceof Error ? caught.message : "The pages could not be converted.")
    } finally {
      abortRef.current = null
      setBusy(null)
    }
  }

  const choose = () => inputRef.current?.click()
  function startOver() {
    setSource(null)
    setPages("all")
    changed()
  }

  return (
    <ToolPage eyebrow={route.section} title={route.title} description={route.description}>
      {dialog}
      <input ref={inputRef} className="sr-only" type="file" accept="application/pdf,.pdf" tabIndex={-1} aria-label="Choose a PDF" onChange={(event) => { if (event.target.files) void addFile(event.target.files); event.target.value = "" }} />
      <ToolColumns inspector={
        <InspectorPanel>
          <InspectorHeader icon={<ImageDown aria-hidden="true" />} eyebrow="One image per page" title="Output settings" />
          <InspectorSection>
            <SegmentedField label="Format" value={format} disabled={Boolean(busy)} options={[{ value: "png", label: "PNG" }, { value: "jpeg", label: "JPG" }]} onChange={(value) => { setFormat(value); changed() }} />
            <SegmentedField label="Resolution" value={String(dpi)} disabled={Boolean(busy)} options={[{ value: "72", label: "72 DPI" }, { value: "150", label: "150 DPI" }, { value: "300", label: "300 DPI" }]} onChange={(value) => { setDpi(Number(value)); changed() }} />
            <TextField label="Pages" value={pages} disabled={Boolean(busy)} onChange={(event) => { setPages(event.target.value); changed() }} placeholder="all, or 1-3, 5" hint={selectionError ?? (source ? `${selection.length} image${selection.length === 1 ? "" : "s"}` : "“all”, single pages or ranges")} />
          </InspectorSection>

          {busy === "rendering" ? (
            <ToolProgress label={`Drawing page ${Math.min(progress.done + 1, progress.total)} of ${progress.total}`} percent={(progress.done / Math.max(1, progress.total)) * 100} onCancel={() => abortRef.current?.abort()} />
          ) : (
            <ToolAction onClick={() => void convert()} disabled={!source || Boolean(busy) || !selection.length}>Convert & download</ToolAction>
          )}

          {error && <ToolAlert>{error}</ToolAlert>}
          {output && !error && (
            <ToolResult
              title={`${output.count} ${format === "png" ? "PNG" : "JPG"}${output.count === 1 ? "" : "s"} ready`}
              detail={`First page ${output.width} × ${output.height} px${output.capped ? " · very large pages were scaled down to stay under 40 megapixels" : ""}`}
              fileName={output.fileName}
              size={output.blob.size}
              onDownload={() => downloadPdfArtifact(output.blob, output.fileName)}
              onStartOver={startOver}
            />
          )}
          <InspectorNote>Pages are drawn by pdf.js in this tab. Nothing is uploaded.</InspectorNote>
        </InspectorPanel>
      }>
        <ToolPanel id="images-source-heading" title="Your PDF" description={source ? `${source.pageCount} page${source.pageCount === 1 ? "" : "s"} · ${formatFileSize(source.file.size)}` : "Each page you pick becomes its own image."} busy={Boolean(busy)}>
          {source ? (
            <>
              <FileRow
                as="div"
                icon={<FileText aria-hidden="true" />}
                name={source.file.name}
                detail={`${source.pageCount} page${source.pageCount === 1 ? "" : "s"}`}
                actions={<>
                  <RowButton onClick={choose} disabled={Boolean(busy)}>Replace</RowButton>
                  <RowAction label={`Remove ${source.file.name}`} tone="danger" disabled={Boolean(busy)} onClick={() => { setSource(null); changed() }}><Trash2 aria-hidden="true" /></RowAction>
                </>}
              />
              <div className="mt-4"><PdfPreview description="Check the pages before you go on." source={{ key: source.id, blob: source.file, title: source.file.name, expectedPageCount: source.pageCount }} paused={busy === "rendering"} /></div>
            </>
          ) : (
            <DropZone title="Drop a PDF here" hint="or choose one from this device" action="Choose PDF" limits="Maximum 250 MB" busy={busy === "reading"} busyTitle="Reading your PDF…" onChoose={choose} onFiles={(list) => void addFile(list)} />
          )}
        </ToolPanel>
      </ToolColumns>
    </ToolPage>
  )
}
