"use client"

import * as React from "react"
import { Eraser, FileText, Tags, Trash2 } from "lucide-react"

import { usePasswordPrompt } from "@/components/document-preview/password-prompt"
import { documentError, validatePdfSources, type PdfMetadata } from "@/lib/document-runtime/contracts"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import { inspectAndUnlock, type InspectedSource } from "@/lib/document-runtime/jobs/unlock-sources"
import { PdfWorkerClient } from "@/lib/document-runtime/jobs/worker-client"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { useToolMemory } from "@/lib/workspace/tool-memory"
import { ActionButton } from "@/components/ui/action-button"
import { DropZone, FileRow, InspectorNote, RowAction, RowButton, TextField, ToolAction, ToolAlert, ToolColumns, ToolPanel, ToolResult } from "@/components/workspace/tool-kit"
import { ToolPage, InspectorPanel, InspectorHeader } from "@/components/workspace/page-layout"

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

  const choose = () => inputRef.current?.click()
  const clear = () => { setSource(null); setDone(null); setError(null); setMetadata(empty); setOriginal(empty) }

  return (
    <ToolPage eyebrow={route.section} title={route.title} description={route.description}>
      {dialog}
      <input ref={inputRef} className="sr-only" type="file" accept="application/pdf,.pdf" tabIndex={-1} aria-label="Choose a PDF" onChange={(event) => { if (event.target.files) void addFile(event.target.files); event.target.value = "" }} />
      <ToolColumns inspector={
        <InspectorPanel>
          <InspectorHeader icon={<Tags aria-hidden="true" />} eyebrow="Document details" title="Save" description="Empty fields are removed. The document info and its XMP metadata are both written, so every viewer shows what you set here." />
          <ToolAction onClick={() => void save(false)} disabled={!source || Boolean(busy) || !changed} busy={busy === "saving"}>Save details</ToolAction>
          <ActionButton tone="secondary" size="md" onClick={() => void save(true)} disabled={!source || Boolean(busy)} className="mt-2 w-full">
            <Eraser className="size-3.5" aria-hidden="true" /> Remove all metadata
          </ActionButton>
          {error && <ToolAlert>{error}</ToolAlert>}
          {done && !error && (
            <ToolResult title={`${done.cleared ? "All metadata removed" : "Details saved"} in ${done.fileName}`} size={done.blob.size} onDownload={() => downloadPdfArtifact(done.blob, done.fileName)} onStartOver={clear} />
          )}
          <InspectorNote>Read and written in this tab. Nothing is uploaded.</InspectorNote>
        </InspectorPanel>
      }>
        <ToolPanel id="metadata-heading" title="Document details" description="The title, author and other details PDF viewers show, and that travel with the file." busy={Boolean(busy)}>
          {source ? (
            <>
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
              <div className="mt-5 grid gap-4 @xl:grid-cols-2">
                {fields.map(([key, label, hint]) => (
                  <TextField key={key} label={label} hint={hint || undefined} value={metadata[key]} maxLength={2000} disabled={Boolean(busy)} onChange={(event) => { setMetadata({ ...metadata, [key]: event.target.value }); setDone(null) }} />
                ))}
              </div>
            </>
          ) : (
            <DropZone title="Drop a PDF here" hint="or choose one from this device" action="Choose PDF" limits="Maximum 250 MB" busy={busy === "reading"} busyTitle="Reading your PDF…" onChoose={choose} onFiles={(list) => void addFile(list)} />
          )}
        </ToolPanel>
      </ToolColumns>
    </ToolPage>
  )
}
