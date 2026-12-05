"use client"

import * as React from "react"
import { Check, CircleAlert, Download, FileText, LoaderCircle, Plus, Trash2 } from "lucide-react"

import { convertOfficeFileSafely, loadOfficeConverter, officeExtension, OFFICE_EXTENSIONS } from "@/lib/document-runtime/convert/office-to-pdf"
import { documentError } from "@/lib/document-runtime/contracts"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import { PdfWorkerClient } from "@/lib/document-runtime/jobs/worker-client"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { useToolMemory } from "@/lib/workspace/tool-memory"
import { ActionButton } from "@/components/ui/action-button"
import { DropZone, FileList, FileRow, InspectorNote, RowAction, ToolAction, ToolAlert, ToolColumns, ToolPanel, ToolProgress, ToolResult } from "@/components/workspace/tool-kit"
import { ToolPage, InspectorPanel, InspectorHeader } from "@/components/workspace/page-layout"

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

  const choose = () => inputRef.current?.click()

  return (
    <ToolPage eyebrow={route.section} title={route.title} description={route.description}>
      <input ref={inputRef} className="sr-only" type="file" multiple tabIndex={-1} aria-label="Choose documents to convert" accept={OFFICE_EXTENSIONS.map((extension) => `.${extension}`).join(",")} onChange={(event) => { if (event.target.files) addFiles(event.target.files); event.target.value = "" }} />
      <ToolColumns inspector={
        <InspectorPanel>
          <InspectorHeader icon={<FileText aria-hidden="true" />} eyebrow="LibreOffice in this tab" title="Convert to PDF" description="The first conversion downloads the converter (about 77 MB) once; it stays in your browser’s cache after that." />
          {engine && <ToolProgress label="Downloading converter" percent={engine.total ? (engine.loaded / engine.total) * 100 : null} note={`${megabytes(engine.loaded)}${engine.total ? ` of ${megabytes(engine.total)}` : ""}`} />}
          <ToolAction onClick={() => void convertAll()} disabled={running || !items.some((item) => item.status !== "done")} busy={running} busyLabel={engine ? "Preparing converter…" : "Converting…"} icon={<FileText className="size-4" aria-hidden="true" />}>Convert to PDF</ToolAction>
          {error && <ToolAlert>{error}</ToolAlert>}
          {!isolated && <ToolAlert tone="info">Getting the converter ready… if this doesn’t clear, reload the page.</ToolAlert>}
          {done.length > 0 && !running && (
            <ToolResult
              title={`${done.length} PDF${done.length === 1 ? "" : "s"} ready`}
              onDownload={() => void downloadAll()}
              downloadLabel={done.length > 1 ? `Download ${done.length} PDFs (ZIP)` : `Download ${done[0].output!.name}`}
              onStartOver={() => { setItems([]); setError(null) }}
            />
          )}
          <InspectorNote>Documents are converted on this device by LibreOffice (MPL-2.0). Nothing is uploaded. Layout can differ slightly from Microsoft Office, especially with fonts you don’t have installed.</InspectorNote>
        </InspectorPanel>
      }>
        <ToolPanel
          id="office-files-heading"
          title="Your documents"
          busy={running}
          description={items.length ? `${items.length} document${items.length === 1 ? "" : "s"}` : `Word, Excel, PowerPoint, OpenDocument, RTF, CSV, HTML and text · up to ${MAX_FILES} at once`}
          actions={items.length > 0 && <ActionButton tone="secondary" size="md" onClick={choose} disabled={running}><Plus className="size-4" aria-hidden="true" /> Add documents</ActionButton>}
        >
          {items.length === 0 ? (
            <DropZone title="Drop Word, Excel or PowerPoint files" hint="or choose them from this device" action="Choose documents" limits={`Up to ${MAX_FILES} files · ${megabytes(MAX_BYTES)} each`} onChoose={choose} onFiles={(list) => addFiles(list)} />
          ) : (
            <FileList>
              {items.map((item) => (
                <FileRow
                  key={item.id}
                  data-office-status={item.status}
                  icon={<FileText aria-hidden="true" />}
                  name={item.file.name}
                  detail={
                    <span className={`flex items-center gap-1 ${item.status === "failed" ? "text-foreground" : ""}`}>
                      {item.status === "converting" && <LoaderCircle className="size-3 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
                      {item.status === "done" && <Check className="size-3 shrink-0 text-foreground" aria-hidden="true" />}
                      {item.status === "failed" && <CircleAlert className="size-3 shrink-0" aria-hidden="true" />}
                      {item.status === "waiting" ? megabytes(item.file.size) : item.status === "converting" ? "Converting…" : item.status === "done" ? `${item.pages} page${item.pages === 1 ? "" : "s"}` : item.error}
                    </span>
                  }
                  actions={<>
                    {item.output && <RowAction label={`Download ${item.output.name}`} onClick={() => downloadPdfArtifact(item.output!, item.output!.name)}><Download aria-hidden="true" /></RowAction>}
                    <RowAction label={`Remove ${item.file.name}`} tone="danger" disabled={running} onClick={() => setItems((current) => current.filter((other) => other.id !== item.id))}><Trash2 aria-hidden="true" /></RowAction>
                  </>}
                />
              ))}
            </FileList>
          )}
        </ToolPanel>
      </ToolColumns>
    </ToolPage>
  )
}
