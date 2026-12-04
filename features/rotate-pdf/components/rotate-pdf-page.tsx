"use client"

import { useRef, useState } from "react"
import { PiArrowClockwise, PiTrash, PiX } from "react-icons/pi"

import { PdfPreview } from "@/components/document-preview/pdf-preview"
import { SourceThumbnail } from "@/components/document-preview/source-thumbnail"
import { chooseRotatePreview, rotatePreviewSources, selectedRotatePreview, type RotatePreviewChoice } from "../model/rotate-preview"

import { useRotatePdf } from "../hooks/use-rotate-pdf"
import type { PdfRotation } from "@/lib/document-runtime/contracts"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { ActionButton } from "@/components/ui/action-button"
import { DropZone, FileRow, InspectorNote, InspectorSection, RowAction, SegmentedField, ToolAction, ToolAlert, ToolColumns, ToolPanel, ToolProgress, ToolResult } from "@/components/workspace/tool-kit"
import { ToolPage, InspectorPanel, InspectorHeader } from "@/components/workspace/page-layout"

const angles: PdfRotation[] = [90, 180, 270]

function formatBytes(bytes: number) {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function RotatePdfPage({ route }: { route: WorkspaceRoute }) {
  const [previewChoice, setPreviewChoice] = useState<RotatePreviewChoice | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const {
    state, busy, passwordDialog, unread, canRotate, progressText, progressPercent,
    selectFile, clear, setAngle, cancel, rotate, retryReading, downloadAgain,
  } = useRotatePdf()
  const previewSources = rotatePreviewSources(state)
  const preview = selectedRotatePreview(state, previewChoice)
  const source = state.source
  const selectPreview = (key: string) => setPreviewChoice(chooseRotatePreview(state, key))

  const choose = () => inputRef.current?.click()

  const inspector = (
    <InspectorPanel>
      <InspectorHeader icon={<PiArrowClockwise aria-hidden="true" />} eyebrow="Correct orientation" title={source ? `${state.angle}° clockwise` : "Output settings"} description="Every page turns clockwise by the chosen angle. Changing the file or angle clears the old result." />
      <InspectorSection>
        <SegmentedField label="Clockwise rotation" value={String(state.angle)} disabled={busy} options={angles.map((angle) => ({ value: String(angle), label: `${angle}°` }))} onChange={(value) => setAngle(Number(value) as PdfRotation)} />
      </InspectorSection>
      {busy && <ToolProgress label={progressText} percent={progressPercent} note="The file and angle are locked until this job finishes or you cancel." />}
      <ToolAction disabled={!canRotate} onClick={rotate} busy={state.job?.operation === "pdf.rotate"} busyLabel="Rotating…" icon={<PiArrowClockwise className="size-4" aria-hidden="true" />}>Rotate & download</ToolAction>
      {busy && <ActionButton tone="secondary" onClick={cancel} className="mt-2 w-full"><PiX className="size-4" aria-hidden="true" /> Cancel</ActionButton>}
      {!busy && unread && <ActionButton tone="secondary" size="md" onClick={retryReading} className="mt-3 w-full"><PiArrowClockwise className="size-4" aria-hidden="true" />Retry reading PDF</ActionButton>}
      {state.error && <ToolAlert>{state.error}</ToolAlert>}
      {state.notice && !state.error && !state.output && <ToolAlert tone="info">{state.notice}</ToolAlert>}
      {state.output && !state.error && (
        <ToolResult title={state.notice ?? "Done"} fileName={state.output.fileName} size={state.output.blob.size} onDownload={downloadAgain} onStartOver={clear}>
          <button type="button" aria-pressed={preview?.kind === "result"} onClick={() => selectPreview(state.output!.jobId)} className="mt-2 ml-6 block rounded text-[12px]/[16px] font-medium text-foreground underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring">Preview rotated PDF</button>
        </ToolResult>
      )}
      <InspectorNote>PDF reading and rotation run in a local worker. The original file stays unchanged.</InspectorNote>
    </InspectorPanel>
  )

  return (
    <ToolPage eyebrow={route.section} title={route.title} description={route.description} wide={Boolean(source)}>
      {passwordDialog}
      <input ref={inputRef} type="file" accept="application/pdf,.pdf" disabled={busy} className="sr-only" tabIndex={-1} aria-label="Choose a PDF to rotate" onChange={(event) => { if (event.target.files) void selectFile(event.target.files); event.target.value = "" }} />
      <ToolColumns wide={Boolean(source)} inspector={source ? (
        <PdfPreview source={preview} paused={busy} controls={previewSources.length > 0 ? (
          <select aria-label="Preview document" value={preview?.key ?? ""} onChange={(event) => selectPreview(event.target.value)} className="h-8 max-w-[200px] min-w-0 rounded-lg border border-border bg-background px-2 text-[11px] text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {previewSources.map((item) => <option key={item.key} value={item.key}>{item.title} · {item.expectedPageCount} {item.expectedPageCount === 1 ? "page" : "pages"}</option>)}
          </select>
        ) : undefined} />
      ) : inspector}>
        <div className={source ? "min-w-0 space-y-4" : "contents"}>
          <ToolPanel
            id="rotate-file-heading"
            title="Your PDF"
            busy={busy}
            description={source
              ? `${source.pageCount === null ? "Not read yet" : `${source.pageCount} page${source.pageCount === 1 ? "" : "s"}`} · ${formatBytes(source.file.size)}`
              : "Choose one PDF, then pick how far to turn every page."}
            actions={source && <ActionButton tone="secondary" size="md" disabled={busy} onClick={choose}><PiArrowClockwise className="size-4" aria-hidden="true" /> Replace</ActionButton>}
          >
            {!source ? (
              <DropZone title="Drop a PDF here" hint="or choose one file from this device" action="Choose PDF" limits="250 MB maximum" onChoose={choose} onFiles={(list) => void selectFile(list)} />
            ) : (
              <FileRow as="div" selected={preview?.kind === "source"} error={source.error?.message} actions={<RowAction label={`Remove file: ${source.file.name}`} disabled={busy} onClick={clear}><PiTrash aria-hidden="true" /></RowAction>} name={source.file.name}>
                <button type="button" aria-label={`Preview file: ${source.file.name}`} aria-pressed={preview?.key === source.id} disabled={source.pageCount === null} onClick={() => selectPreview(source.id)} className="flex min-w-0 flex-1 items-center gap-3 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default">
                  <SourceThumbnail blob={source.file} label="First page of the selected PDF" enabled={!busy && source.pageCount !== null} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px]/[18px] font-medium" title={source.file.name}>{source.file.name}</span>
                    <span className="mt-0.5 block text-[11px] text-muted-foreground">{source.pageCount === null ? (source.error ? "Needs attention" : "Not read yet") : `${source.pageCount} page${source.pageCount === 1 ? "" : "s"}`} · {formatBytes(source.file.size)}</span>
                    {source.pageCount !== null && <span className="mt-1.5 block text-[11px] font-medium text-muted-foreground">{preview?.key === source.id ? "Viewing original" : "Open preview"}</span>}
                  </span>
                </button>
              </FileRow>
            )}
          </ToolPanel>
          {source && inspector}
        </div>
      </ToolColumns>
    </ToolPage>
  )
}
