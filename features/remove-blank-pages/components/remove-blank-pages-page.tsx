"use client"

import * as React from "react"
import { FileMinus2, FileText, Trash2 } from "lucide-react"

import { usePasswordPrompt } from "@/components/document-preview/password-prompt"
import { BLANK_SENSITIVITY, blankPages, type BlankSensitivity } from "@/lib/document-runtime/analysis/blank-pages"
import { scanPages, type PageScan } from "@/lib/document-runtime/analysis/scan-pages"
import { documentError, validatePdfSources } from "@/lib/document-runtime/contracts"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import { inspectAndUnlock, type InspectedSource } from "@/lib/document-runtime/jobs/unlock-sources"
import { PdfWorkerClient } from "@/lib/document-runtime/jobs/worker-client"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { useToolMemory } from "@/lib/workspace/tool-memory"
import { DropZone, FileRow, InspectorNote, InspectorSection, RowAction, RowButton, SegmentedField, SettingNote, ToolAction, ToolAlert, ToolColumns, ToolPanel, ToolProgress, ToolResult } from "@/components/workspace/tool-kit"
import { InspectorHeader, InspectorPanel, ToolPage } from "@/components/workspace/page-layout"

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

  const choose = () => inputRef.current?.click()
  const clear = () => { setSource(null); setResult(null); setError(null) }

  return (
    <ToolPage eyebrow={route.section} title={route.title} description={route.description}>
      {dialog}
      <input ref={inputRef} className="sr-only" type="file" accept="application/pdf,.pdf" tabIndex={-1} aria-label="Choose a PDF" onChange={(event) => { if (event.target.files) void addFile(event.target.files); event.target.value = "" }} />
      <ToolColumns inspector={
        <InspectorPanel>
          <InspectorHeader icon={<FileMinus2 aria-hidden="true" />} eyebrow="Find empty pages" title="Output settings" />
          <InspectorSection>
            <SegmentedField
              label="Sensitivity"
              value={sensitivity}
              disabled={Boolean(busy)}
              options={(Object.keys(BLANK_SENSITIVITY) as BlankSensitivity[]).map((option) => ({ value: option, label: BLANK_SENSITIVITY[option].label }))}
              onChange={(option) => { setSensitivity(option); setScan((value) => value && { ...value, overrides: new Map() }); setResult(null) }}
            />
            <SettingNote>{BLANK_SENSITIVITY[sensitivity].hint}</SettingNote>
            {scans && (
              <p className="text-[12px]/[18px] text-foreground" aria-live="polite">
                {chosen.length ? <>{chosen.length} blank page{chosen.length === 1 ? "" : "s"} to remove: <span className="font-medium">{pageList(chosen)}</span></> : "No blank pages found. Click a page to remove it anyway, or try another sensitivity."}
              </p>
            )}
          </InspectorSection>
          <ToolAction onClick={() => void remove()} disabled={!scans || !chosen.length || Boolean(busy)} busy={busy === "removing"}>
            {chosen.length ? `Remove ${chosen.length} page${chosen.length === 1 ? "" : "s"}` : "Remove blank pages"}
          </ToolAction>
          {error && <ToolAlert>{error}</ToolAlert>}
          {result && !error && (
            <ToolResult title={`${result.removed} page${result.removed === 1 ? "" : "s"} removed · ${result.left} left`} fileName={result.fileName} size={result.blob.size} onDownload={() => downloadPdfArtifact(result.blob, result.fileName)} onStartOver={clear} />
          )}
          <InspectorNote>Pages are looked at in this tab. Links and form fields on the pages you keep stay as they are.</InspectorNote>
        </InspectorPanel>
      }>
        <ToolPanel id="blank-source-heading" title="Your PDF" description="Every page is checked for ink. You choose what goes before anything is removed." busy={Boolean(busy)}>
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
              {busy === "scanning" && (
                <ToolProgress label={`Looking at page ${Math.min((current?.done ?? 0) + 1, source.pageCount)} of ${source.pageCount}…`} percent={((current?.done ?? 0) / Math.max(1, source.pageCount)) * 100} />
              )}
              {scans && (
                <>
                  <p className="mt-5 text-[11px] text-muted-foreground">Pages marked with a bin will be removed. Click a page to change it.</p>
                  <ul className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-3">
                    {scans.map((scan, index) => {
                      const removing = chosen.includes(index)
                      return (
                        <li key={index}>
                          <button type="button" aria-pressed={removing} aria-label={`Page ${index + 1}${removing ? ", will be removed" : ""}`} disabled={Boolean(busy)} onClick={() => toggle(index)}
                            className={`relative block w-full overflow-hidden rounded-xl border-2 bg-white p-1 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring ${removing ? "border-foreground" : "border-transparent hover:border-border"}`}>
                            {/* eslint-disable-next-line @next/next/no-img-element -- local object URL */}
                            <img src={scan.thumbnail} alt="" className={`mx-auto max-h-32 w-auto ${removing ? "opacity-30" : ""}`} />
                            {removing && <span className="absolute inset-0 flex items-center justify-center"><span className="flex size-9 items-center justify-center rounded-full bg-neutral-900 text-white shadow-sm"><Trash2 className="size-4" aria-hidden="true" /></span></span>}
                          </button>
                          <span className="mt-1 block text-center text-[11px] text-muted-foreground">{index + 1}</span>
                        </li>
                      )
                    })}
                  </ul>
                </>
              )}
            </>
          ) : (
            <DropZone title="Drop a PDF here" hint="or choose one from this device" action="Choose PDF" limits="Maximum 250 MB" busy={busy === "reading"} busyTitle="Reading your PDF…" onChoose={choose} onFiles={(list) => void addFile(list)} />
          )}
        </ToolPanel>
      </ToolColumns>
    </ToolPage>
  )
}
