"use client"

import { useRef, useState } from "react"
import {
  PiArrowClockwise, PiArrowDown, PiArrowUp, PiCheckCircle, PiDownloadSimple,
  PiFiles, PiInfo, PiLockKey, PiPlus, PiShieldCheck, PiSpinnerGap,
  PiTrash, PiUploadSimple, PiWarningCircle, PiX,
} from "react-icons/pi"

import { PdfPreview } from "@/components/document-preview/pdf-preview"
import { SourceThumbnail } from "@/components/document-preview/source-thumbnail"
import { chooseMergePreview, mergePreviewSources, selectedMergePreview, type MergePreviewChoice } from "../model/merge-preview"

import { SoftPillButton } from "@/components/ui/soft-pill-button"
import { useMergePdfs } from "../hooks/use-merge-pdfs"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"

function formatBytes(bytes: number) {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function MergePdfsPage({ route }: { route: WorkspaceRoute }) {
  const [dragging, setDragging] = useState(false)
  const [previewChoice, setPreviewChoice] = useState<MergePreviewChoice | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const {
    state, busy, unreadCount, totalPages, totalSize, canMerge, progressText, progressPercent,
    addFiles, cancel, merge, retryReading, moveSource, removeSource, downloadAgain,
    passwordDialog,
  } = useMergePdfs()
  const previewSources = mergePreviewSources(state)
  const preview = selectedMergePreview(state, previewChoice)
  const hasFiles = state.sources.length > 0
  const selectPreview = (key: string) => setPreviewChoice(chooseMergePreview(state, key))

  return (
    <div className="mx-auto min-h-full w-full max-w-[1440px] px-5 py-10 sm:px-7 md:py-16">
      {passwordDialog}
      <header className="flex flex-col gap-5 border-b border-border pb-8 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-medium tracking-[0.1em] text-primary uppercase">Page Management</p>
          <h1 className="mt-3 text-4xl font-semibold tracking-[-0.055em] text-foreground sm:text-5xl">{route.title}</h1>
          <p className="mt-3 max-w-xl text-sm leading-6 text-muted-foreground">{route.description}</p>
        </div>
        <span className="flex w-fit items-center gap-2 rounded-full border border-border bg-card/60 px-3 py-1.5 text-[11px] text-muted-foreground">
          <PiLockKey className="size-3.5 text-primary" aria-hidden="true" /> Files stay on this device
        </span>
      </header>

      <div className={`mt-8 grid items-start gap-5 ${hasFiles ? "lg:grid-cols-[minmax(310px,0.8fr)_minmax(0,1.5fr)]" : "lg:grid-cols-[minmax(0,1fr)_310px]"}`}>
        <div className={hasFiles ? "min-w-0 space-y-4" : "contents"}>
        <section className="placeholder-panel overflow-hidden rounded-3xl" aria-labelledby="merge-files-heading" aria-busy={busy}>
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border px-5 py-4">
            <div>
              <h2 id="merge-files-heading" className="text-sm font-medium">Your PDFs</h2>
              <p className="mt-1 text-xs text-muted-foreground">{state.sources.length
                ? `${state.sources.length} ${state.sources.length === 1 ? "file" : "files"} · ${unreadCount ? `${unreadCount} need reading` : `${totalPages} pages`} · ${formatBytes(totalSize)}`
                : "Add two or more PDFs, then arrange them in the exact order you want."}</p>
            </div>
            {state.sources.length > 0 && <button type="button" disabled={busy} onClick={() => inputRef.current?.click()} className="flex h-9 items-center gap-2 rounded-xl border border-border bg-card px-3 text-xs font-medium hover:bg-accent disabled:cursor-not-allowed disabled:opacity-40"><PiPlus className="size-4" aria-hidden="true" /> Add PDFs</button>}
          </div>
          <input ref={inputRef} type="file" accept="application/pdf,.pdf" multiple disabled={busy} className="sr-only" aria-label="Choose PDFs to merge" onChange={(event) => { if (event.target.files) addFiles(event.target.files); event.target.value = "" }} />

          {state.sources.length === 0 ? (
            <div className="p-5">
              <button
                type="button" onClick={() => inputRef.current?.click()}
                onDragEnter={(event) => { event.preventDefault(); setDragging(true) }}
                onDragOver={(event) => event.preventDefault()}
                onDragLeave={() => setDragging(false)}
                onDrop={(event) => { event.preventDefault(); setDragging(false); addFiles(event.dataTransfer.files) }}
                className={`group flex min-h-[430px] w-full items-center justify-center rounded-2xl border border-dashed px-6 text-center transition-colors ${dragging ? "border-primary bg-primary/[0.07]" : "border-border bg-background/20 hover:border-primary/50 hover:bg-primary/[0.025]"}`}
              >
                <span className="flex flex-col items-center">
                  <span className="flex size-16 items-center justify-center rounded-2xl border border-border bg-card text-muted-foreground shadow-sm group-hover:text-primary"><PiUploadSimple className="size-6" aria-hidden="true" /></span>
                  <span className="mt-5 text-base font-medium text-foreground">Drop PDFs here</span>
                  <span className="mt-2 text-sm leading-6 text-muted-foreground">or choose up to 30 files from this device</span>
                  <span className="mt-5 rounded-full bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground">Choose PDFs</span>
                  <span className="mt-4 text-[10px] text-muted-foreground">250 MB per file · 500 MB combined</span>
                </span>
              </button>
            </div>
          ) : (
            <div className="max-h-[420px] overflow-y-auto p-3 sm:p-4" aria-label="Selected PDF files">
              <ol className="space-y-2" aria-label="Merge order">
                {state.sources.map((source, index) => (
                  <li key={source.id} className={`rounded-xl border bg-card p-3 shadow-sm ${preview?.key === source.id ? "border-foreground/35" : "border-border"}`}>
                    <div className="flex items-center gap-2 sm:gap-3">
                      <button type="button" aria-label={`Preview file ${index + 1}: ${source.file.name}`} aria-pressed={preview?.key === source.id} disabled={source.pageCount === null} onClick={() => selectPreview(source.id)} className="flex min-w-0 flex-1 items-center gap-3 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-foreground/30 disabled:cursor-default">
                        <SourceThumbnail blob={source.file} label={`First page of file ${index + 1}`} enabled={!busy && source.pageCount !== null} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-xs font-medium" title={source.file.name}>{source.file.name}</span>
                          <span className="mt-1 block text-[10px] text-muted-foreground">{source.pageCount === null ? (source.error ? "Needs attention" : "Not read yet") : `${source.pageCount} page${source.pageCount === 1 ? "" : "s"}`} · {formatBytes(source.file.size)}</span>
                          {source.pageCount !== null && <span className="mt-2 block text-[10px] font-medium text-muted-foreground">{preview?.key === source.id ? "Viewing original" : "Open preview"}</span>}
                        </span>
                      </button>
                      <div className="flex shrink-0 items-center gap-0.5">
                        <FileAction label={`Move file ${index + 1} up`} disabled={busy || index === 0} onClick={() => moveSource(source.id, -1)}><PiArrowUp /></FileAction>
                        <FileAction label={`Move file ${index + 1} down`} disabled={busy || index === state.sources.length - 1} onClick={() => moveSource(source.id, 1)}><PiArrowDown /></FileAction>
                        <FileAction label={`Remove file ${index + 1}: ${source.file.name}`} disabled={busy} onClick={() => removeSource(source.id)}><PiTrash /></FileAction>
                      </div>
                    </div>
                    {source.error && <p className="mt-3 flex items-start gap-2 text-xs leading-5 text-foreground [overflow-wrap:anywhere]"><PiWarningCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />{source.error.message}</p>}
                  </li>
                ))}
              </ol>
              {state.sources.length < 2 && !busy && <button type="button" onClick={() => inputRef.current?.click()} className="mt-3 flex w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-border px-4 py-5 text-xs font-medium text-muted-foreground hover:border-primary/40 hover:text-primary"><PiPlus className="size-4" aria-hidden="true" /> Add one more PDF</button>}
            </div>
          )}
        </section>

        <aside className="h-fit min-w-0 rounded-3xl border border-border bg-card/70 p-5 shadow-sm">
          {!hasFiles && <span className="flex size-10 items-center justify-center rounded-2xl bg-primary/10 text-primary"><PiFiles className="size-5" aria-hidden="true" /></span>}
          <p className={`${hasFiles ? "" : "mt-5"} text-[10px] font-medium tracking-[0.1em] text-primary uppercase`}>Combine documents</p>
          <h2 className="mt-1 text-base font-semibold">{hasFiles ? `${totalPages} pages · ${formatBytes(totalSize)}` : "Output settings"}</h2>
          <p className="mt-2 text-xs leading-5 text-muted-foreground">Files merge from top to bottom. Changing the list clears the old result and its preview.</p>

          {busy && <div className="mt-5" role="status" aria-live="polite">
            <p className="flex items-center gap-2 text-xs text-foreground"><PiSpinnerGap className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />{progressText}</p>
            {progressPercent !== null && <progress value={progressPercent} max={100} aria-label={progressText} className="mt-3 h-1.5 w-full overflow-hidden rounded-full accent-current" />}
            <p className="mt-2 text-[10px] leading-4 text-muted-foreground">The file list is locked until this job finishes or you cancel.</p>
          </div>}

          <SoftPillButton type="button" variant="primary" roundedClassName="rounded-xl" className="mt-6 w-full text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-35" contentClassName="flex h-11 items-center justify-center gap-2 px-4" disabled={!canMerge} onClick={merge}><PiDownloadSimple className="size-4" aria-hidden="true" />{state.job?.operation === "pdf.merge" ? "Merging…" : "Merge & download"}</SoftPillButton>
          {busy && <SoftPillButton type="button" roundedClassName="rounded-xl" className="mt-2 w-full text-sm font-medium" contentClassName="flex h-11 items-center justify-center gap-2 px-4" onClick={cancel}><PiX className="size-4" aria-hidden="true" />Cancel</SoftPillButton>}
          {!busy && unreadCount > 0 && <button type="button" onClick={retryReading} className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-border px-3 py-2.5 text-xs font-medium hover:bg-accent"><PiArrowClockwise className="size-4" aria-hidden="true" />Retry reading PDFs</button>}

          {state.error && <p role="alert" className="mt-3 rounded-xl border border-foreground/20 bg-foreground/[0.04] px-3 py-2.5 text-xs leading-5 text-foreground [overflow-wrap:anywhere]">{state.error}</p>}
          {state.notice && !state.error && <p role="status" className="mt-3 flex items-start gap-2 rounded-xl border border-border bg-background/30 px-3 py-2.5 text-[11px] leading-5 text-muted-foreground">{state.output ? <PiCheckCircle className="mt-0.5 size-4 shrink-0 text-foreground" aria-hidden="true" /> : <PiInfo className="mt-0.5 size-4 shrink-0" aria-hidden="true" />}{state.notice}</p>}
          {state.output && <button type="button" className="mt-3 flex items-center gap-1.5 text-xs font-semibold text-foreground hover:underline" onClick={downloadAgain}><PiDownloadSimple className="size-4" aria-hidden="true" />Download again · {formatBytes(state.output.blob.size)}</button>}

          {state.output && <button type="button" aria-pressed={preview?.kind === "result"} onClick={() => selectPreview(state.output!.jobId)} className="mt-3 block text-xs font-medium text-foreground underline underline-offset-4">Preview merged PDF</button>}

          <div className="mt-5 flex items-start gap-2 border-t border-border pt-4 text-[10px] leading-4 text-muted-foreground"><PiShieldCheck className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" /><p>PDF reading and merging run in a local worker. Originals stay unchanged. Forms, bookmarks and digital signatures are not guaranteed to be preserved.</p></div>
        </aside>
        </div>
        {hasFiles && <PdfPreview source={preview} paused={busy} controls={previewSources.length > 0 ? (
          <select aria-label="Preview document" value={preview?.key ?? ""} onChange={(event) => selectPreview(event.target.value)} className="h-8 max-w-[200px] min-w-0 rounded-lg border border-border bg-background px-2 text-[11px] text-foreground outline-none focus-visible:ring-2 focus-visible:ring-foreground/25">
            {previewSources.map((source) => <option key={source.key} value={source.key}>{source.title} · {source.expectedPageCount} {source.expectedPageCount === 1 ? "page" : "pages"}</option>)}
          </select>
        ) : undefined} />}
      </div>
    </div>
  )
}

function FileAction({ label, disabled, onClick, children }: { label: string; disabled: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick} className="flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-20 [&_svg]:size-3.5 [&_svg]:shrink-0">{children}</button>
}
