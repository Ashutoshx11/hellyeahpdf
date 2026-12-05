"use client"

import { useRef, useState } from "react"
import { PiArrowClockwise, PiArrowDown, PiArrowUp, PiFiles, PiPlus, PiTrash, PiX } from "react-icons/pi"

import { PdfPreview } from "@/components/document-preview/pdf-preview"
import { SourceThumbnail } from "@/components/document-preview/source-thumbnail"
import { chooseMergePreview, mergePreviewSources, selectedMergePreview, type MergePreviewChoice } from "../model/merge-preview"

import { useMergePdfs } from "../hooks/use-merge-pdfs"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { ActionButton } from "@/components/ui/action-button"
import { AddMoreButton, DropZone, FileList, FileRow, InspectorNote, RowAction, ToolAction, ToolAlert, ToolColumns, ToolPanel, ToolProgress, ToolResult } from "@/components/workspace/tool-kit"
import { ToolPage, InspectorPanel, InspectorHeader } from "@/components/workspace/page-layout"
import { plural } from "@/lib/text/count"

function formatBytes(bytes: number) {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function MergePdfsPage({ route }: { route: WorkspaceRoute }) {
  const [previewChoice, setPreviewChoice] = useState<MergePreviewChoice | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const {
    state, busy, unreadCount, totalPages, totalSize, canMerge, progressText, progressPercent,
    addFiles, cancel, merge, retryReading, moveSource, removeSource, clearAll, downloadAgain,
    passwordDialog,
  } = useMergePdfs()
  const previewSources = mergePreviewSources(state)
  const preview = selectedMergePreview(state, previewChoice)
  const hasFiles = state.sources.length > 0
  const selectPreview = (key: string) => setPreviewChoice(chooseMergePreview(state, key))

  const choose = () => inputRef.current?.click()

  const inspector = (
    <InspectorPanel>
      <InspectorHeader icon={<PiFiles aria-hidden="true" />} eyebrow="Combine documents" title={hasFiles ? `${plural(totalPages, "page")} · ${formatBytes(totalSize)}` : "Output settings"} description="Files merge from top to bottom. Changing the list clears the old result and its preview." />
      {busy && <ToolProgress label={progressText} percent={progressPercent} note="The file list is locked until this job finishes or you cancel." />}
      <ToolAction disabled={!canMerge} onClick={merge} busy={state.job?.operation === "pdf.merge"} busyLabel="Merging…">Merge & download</ToolAction>
      {busy && <ActionButton tone="secondary" onClick={cancel} className="mt-2 w-full"><PiX className="size-4" aria-hidden="true" /> Cancel</ActionButton>}
      {!busy && unreadCount > 0 && <ActionButton tone="secondary" size="md" onClick={retryReading} className="mt-3 w-full"><PiArrowClockwise className="size-4" aria-hidden="true" />Retry reading PDFs</ActionButton>}
      {state.rejected && <ToolAlert>{state.rejected}</ToolAlert>}
      {state.error && <ToolAlert>{state.error}</ToolAlert>}
      {state.notice && !state.error && !state.output && <ToolAlert tone="info">{state.notice}</ToolAlert>}
      {state.output && !state.error && (
        <ToolResult title={state.notice ?? "Merged"} fileName={state.output.fileName} size={state.output.blob.size} onDownload={downloadAgain} onStartOver={clearAll}>
          <button type="button" aria-pressed={preview?.kind === "result"} onClick={() => selectPreview(state.output!.jobId)} className="mt-2 ml-6 block rounded text-[12px]/[16px] font-medium text-foreground underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring">Preview merged PDF</button>
        </ToolResult>
      )}
      <InspectorNote>PDF reading and merging run in a local worker. Originals stay unchanged. Forms, bookmarks and digital signatures are not guaranteed to be preserved.</InspectorNote>
    </InspectorPanel>
  )

  return (
    <ToolPage eyebrow={route.section} title={route.title} description={route.description} wide={hasFiles}>
      {passwordDialog}
      <input ref={inputRef} type="file" accept="application/pdf,.pdf" multiple disabled={busy} className="sr-only" tabIndex={-1} aria-label="Choose PDFs to merge" onChange={(event) => { if (event.target.files) addFiles(event.target.files); event.target.value = "" }} />
      <ToolColumns wide={hasFiles} inspector={hasFiles ? (
        <PdfPreview source={preview} paused={busy} controls={previewSources.length > 0 ? (
          <select aria-label="Preview document" value={preview?.key ?? ""} onChange={(event) => selectPreview(event.target.value)} className="h-8 max-w-[200px] min-w-0 rounded-lg border border-border bg-background px-2 text-[11px] text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {previewSources.map((source) => <option key={source.key} value={source.key}>{source.title} · {source.expectedPageCount} {source.expectedPageCount === 1 ? "page" : "pages"}</option>)}
          </select>
        ) : undefined} />
      ) : inspector}>
        <div className={hasFiles ? "min-w-0 space-y-4" : "contents"}>
          <ToolPanel
            id="merge-files-heading"
            title="Your PDFs"
            busy={busy}
            bodyClassName={hasFiles ? "max-h-[420px] overflow-y-auto p-3 sm:p-4" : undefined}
            description={state.sources.length
              ? `${plural(state.sources.length, "file")} · ${unreadCount ? `${unreadCount} need reading` : plural(totalPages, "page")} · ${formatBytes(totalSize)}`
              : "Add two or more PDFs, then arrange them in the exact order you want."}
            actions={hasFiles && <ActionButton tone="secondary" size="md" disabled={busy} onClick={choose}><PiPlus className="size-4" aria-hidden="true" /> Add PDFs</ActionButton>}
          >
            {!hasFiles ? (
              <DropZone title="Drop PDFs here" hint="or choose up to 30 files from this device" action="Choose PDFs" limits="250 MB per file · 500 MB combined" onChoose={choose} onFiles={(list) => addFiles(list)} />
            ) : (
              <>
                <FileList aria-label="Merge order">
                  {state.sources.map((source, index) => (
                    <FileRow
                      key={source.id}
                      name={source.file.name}
                      selected={preview?.key === source.id}
                      error={source.error?.message}
                      actions={<>
                        <RowAction label={`Move file ${index + 1} up`} disabled={busy || index === 0} onClick={() => moveSource(source.id, -1)}><PiArrowUp aria-hidden="true" /></RowAction>
                        <RowAction label={`Move file ${index + 1} down`} disabled={busy || index === state.sources.length - 1} onClick={() => moveSource(source.id, 1)}><PiArrowDown aria-hidden="true" /></RowAction>
                        <RowAction label={`Remove file ${index + 1}: ${source.file.name}`} tone="danger" disabled={busy} onClick={() => removeSource(source.id)}><PiTrash aria-hidden="true" /></RowAction>
                      </>}
                    >
                      <button type="button" aria-label={`Preview file ${index + 1}: ${source.file.name}`} aria-pressed={preview?.key === source.id} disabled={source.pageCount === null} onClick={() => selectPreview(source.id)} className="flex min-w-0 flex-1 items-center gap-3 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default">
                        <SourceThumbnail blob={source.file} label={`First page of file ${index + 1}`} enabled={!busy && source.pageCount !== null} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13px]/[18px] font-medium" title={source.file.name}>{source.file.name}</span>
                          <span className="mt-0.5 block text-[11px] text-muted-foreground">{source.pageCount === null ? (source.error ? "Needs attention" : "Not read yet") : `${source.pageCount} page${source.pageCount === 1 ? "" : "s"}`} · {formatBytes(source.file.size)}</span>
                          {source.pageCount !== null && <span className="mt-1.5 block text-[11px] font-medium text-muted-foreground">{preview?.key === source.id ? "Viewing original" : "Open preview"}</span>}
                        </span>
                      </button>
                    </FileRow>
                  ))}
                </FileList>
                {state.sources.length < 2 && !busy && <AddMoreButton onClick={choose}><PiPlus aria-hidden="true" /> Add one more PDF</AddMoreButton>}
              </>
            )}
          </ToolPanel>
          {hasFiles && inspector}
        </div>
      </ToolColumns>
    </ToolPage>
  )
}
