"use client"

import { useRef, useState } from "react"
import {
  PiArrowClockwise, PiCheckCircle, PiDownloadSimple, PiInfo, PiLockKey,
  PiShieldCheck, PiSpinnerGap, PiTrash, PiUploadSimple, PiWarningCircle, PiX,
} from "react-icons/pi"

import { PdfPreview } from "@/components/document-preview/pdf-preview"
import { SourceThumbnail } from "@/components/document-preview/source-thumbnail"
import { chooseRotatePreview, rotatePreviewSources, selectedRotatePreview, type RotatePreviewChoice } from "../model/rotate-preview"

import { SoftPillButton } from "@/components/ui/soft-pill-button"
import { useRotatePdf } from "../hooks/use-rotate-pdf"
import type { PdfRotation } from "@/lib/document-runtime/contracts"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"

const angles: PdfRotation[] = [90, 180, 270]

function formatBytes(bytes: number) {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function RotatePdfPage({ route }: { route: WorkspaceRoute }) {
  const [dragging, setDragging] = useState(false)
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

      <div className={`mt-8 grid items-start gap-5 ${source ? "lg:grid-cols-[minmax(310px,0.8fr)_minmax(0,1.5fr)]" : "lg:grid-cols-[minmax(0,1fr)_310px]"}`}>
        <div className={source ? "min-w-0 space-y-4" : "contents"}>
        <section className="placeholder-panel overflow-hidden rounded-3xl" aria-labelledby="rotate-file-heading" aria-busy={busy}>
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border px-5 py-4">
            <div>
              <h2 id="rotate-file-heading" className="text-sm font-medium">Your PDF</h2>
              <p className="mt-1 text-xs text-muted-foreground">{source
                ? `${source.pageCount === null ? "Not read yet" : `${source.pageCount} page${source.pageCount === 1 ? "" : "s"}`} · ${formatBytes(source.file.size)}`
                : "Choose one PDF, then pick how far to turn every page."}</p>
            </div>
            {source && <button type="button" disabled={busy} onClick={() => inputRef.current?.click()} className="flex h-9 items-center gap-2 rounded-xl border border-border bg-card px-3 text-xs font-medium hover:bg-accent disabled:cursor-not-allowed disabled:opacity-40"><PiArrowClockwise className="size-4" aria-hidden="true" /> Replace</button>}
          </div>
          <input ref={inputRef} type="file" accept="application/pdf,.pdf" disabled={busy} className="sr-only" aria-label="Choose a PDF to rotate" onChange={(event) => { if (event.target.files) void selectFile(event.target.files); event.target.value = "" }} />

          {!source ? (
            <div className="p-5">
              <button
                type="button" onClick={() => inputRef.current?.click()}
                onDragEnter={(event) => { event.preventDefault(); setDragging(true) }}
                onDragOver={(event) => event.preventDefault()}
                onDragLeave={() => setDragging(false)}
                onDrop={(event) => { event.preventDefault(); setDragging(false); void selectFile(event.dataTransfer.files) }}
                className={`group flex min-h-[430px] w-full items-center justify-center rounded-2xl border border-dashed px-6 text-center transition-colors ${dragging ? "border-primary bg-primary/[0.07]" : "border-border bg-background/20 hover:border-primary/50 hover:bg-primary/[0.025]"}`}
              >
                <span className="flex flex-col items-center">
                  <span className="flex size-16 items-center justify-center rounded-2xl border border-border bg-card text-muted-foreground shadow-sm group-hover:text-primary"><PiUploadSimple className="size-6" aria-hidden="true" /></span>
                  <span className="mt-5 text-base font-medium text-foreground">Drop a PDF here</span>
                  <span className="mt-2 text-sm leading-6 text-muted-foreground">or choose one file from this device</span>
                  <span className="mt-5 rounded-full bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground">Choose PDF</span>
                  <span className="mt-4 text-[10px] text-muted-foreground">250 MB maximum</span>
                </span>
              </button>
            </div>
          ) : (
            <div className="p-3 sm:p-4">
              <div className={`rounded-xl border bg-card p-3 shadow-sm ${preview?.kind === "source" ? "border-foreground/35" : "border-border"}`}>
                <div className="flex items-center gap-2 sm:gap-3">
                  <button type="button" aria-label={`Preview file: ${source.file.name}`} aria-pressed={preview?.key === source.id} disabled={source.pageCount === null} onClick={() => selectPreview(source.id)} className="flex min-w-0 flex-1 items-center gap-3 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-foreground/30 disabled:cursor-default">
                    <SourceThumbnail blob={source.file} label="First page of the selected PDF" enabled={!busy && source.pageCount !== null} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-medium" title={source.file.name}>{source.file.name}</span>
                      <span className="mt-1 block text-[10px] text-muted-foreground">{source.pageCount === null ? (source.error ? "Needs attention" : "Not read yet") : `${source.pageCount} page${source.pageCount === 1 ? "" : "s"}`} · {formatBytes(source.file.size)}</span>
                      {source.pageCount !== null && <span className="mt-2 block text-[10px] font-medium text-muted-foreground">{preview?.key === source.id ? "Viewing original" : "Open preview"}</span>}
                    </span>
                  </button>
                  <button type="button" aria-label={`Remove file: ${source.file.name}`} title="Remove file" disabled={busy} onClick={clear} className="flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-20 [&_svg]:size-3.5 [&_svg]:shrink-0"><PiTrash /></button>
                </div>
                {source.error && <p className="mt-3 flex items-start gap-2 text-xs leading-5 text-foreground [overflow-wrap:anywhere]"><PiWarningCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />{source.error.message}</p>}
              </div>
              <fieldset className="mt-4" disabled={busy}>
                <legend className="text-[10px] font-medium tracking-[0.08em] text-muted-foreground uppercase">Clockwise rotation</legend>
                <div className="mt-2 grid grid-cols-3 gap-2">
                  {angles.map((angle) => <button key={angle} type="button" aria-pressed={state.angle === angle} onClick={() => setAngle(angle)} className={`h-10 rounded-xl border text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-foreground/30 disabled:cursor-not-allowed disabled:opacity-40 ${state.angle === angle ? "border-foreground/35 bg-accent text-foreground" : "border-border bg-card text-muted-foreground hover:bg-accent"}`}>{angle}°</button>)}
                </div>
              </fieldset>
            </div>
          )}
        </section>

        <aside className="h-fit min-w-0 rounded-3xl border border-border bg-card/70 p-5 shadow-sm">
          {!source && <span className="flex size-10 items-center justify-center rounded-2xl bg-primary/10 text-primary"><PiArrowClockwise className="size-5" aria-hidden="true" /></span>}
          <p className={`${source ? "" : "mt-5"} text-[10px] font-medium tracking-[0.1em] text-primary uppercase`}>Correct orientation</p>
          <h2 className="mt-1 text-base font-semibold">{source ? `${state.angle}° clockwise` : "Output settings"}</h2>
          <p className="mt-2 text-xs leading-5 text-muted-foreground">Every page turns clockwise by the chosen angle. Changing the file or angle clears the old result.</p>

          {busy && <div className="mt-5" role="status" aria-live="polite">
            <p className="flex items-center gap-2 text-xs text-foreground"><PiSpinnerGap className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />{progressText}</p>
            {progressPercent !== null && <progress value={progressPercent} max={100} aria-label={progressText} className="mt-3 h-1.5 w-full overflow-hidden rounded-full accent-current" />}
            <p className="mt-2 text-[10px] leading-4 text-muted-foreground">The file and angle are locked until this job finishes or you cancel.</p>
          </div>}

          <SoftPillButton type="button" variant="primary" roundedClassName="rounded-xl" className="mt-6 w-full text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-35" contentClassName="flex h-11 items-center justify-center gap-2 px-4" disabled={!canRotate} onClick={rotate}><PiArrowClockwise className="size-4" aria-hidden="true" />{state.job?.operation === "pdf.rotate" ? "Rotating…" : "Rotate & download"}</SoftPillButton>
          {busy && <SoftPillButton type="button" roundedClassName="rounded-xl" className="mt-2 w-full text-sm font-medium" contentClassName="flex h-11 items-center justify-center gap-2 px-4" onClick={cancel}><PiX className="size-4" aria-hidden="true" />Cancel</SoftPillButton>}
          {!busy && unread && <button type="button" onClick={retryReading} className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-border px-3 py-2.5 text-xs font-medium hover:bg-accent"><PiArrowClockwise className="size-4" aria-hidden="true" />Retry reading PDF</button>}

          {state.error && <p role="alert" className="mt-3 rounded-xl border border-foreground/20 bg-foreground/[0.04] px-3 py-2.5 text-xs leading-5 text-foreground [overflow-wrap:anywhere]">{state.error}</p>}
          {state.notice && !state.error && <p role="status" className="mt-3 flex items-start gap-2 rounded-xl border border-border bg-background/30 px-3 py-2.5 text-[11px] leading-5 text-muted-foreground">{state.output ? <PiCheckCircle className="mt-0.5 size-4 shrink-0 text-foreground" aria-hidden="true" /> : <PiInfo className="mt-0.5 size-4 shrink-0" aria-hidden="true" />}{state.notice}</p>}
          {state.output && <button type="button" className="mt-3 flex items-center gap-1.5 text-xs font-semibold text-foreground hover:underline" onClick={downloadAgain}><PiDownloadSimple className="size-4" aria-hidden="true" />Download again · {formatBytes(state.output.blob.size)}</button>}

          {state.output && <button type="button" aria-pressed={preview?.kind === "result"} onClick={() => selectPreview(state.output!.jobId)} className="mt-3 block text-xs font-medium text-foreground underline underline-offset-4">Preview rotated PDF</button>}

          <div className="mt-5 flex items-start gap-2 border-t border-border pt-4 text-[10px] leading-4 text-muted-foreground"><PiShieldCheck className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" /><p>PDF reading and rotation run in a local worker. The original file stays unchanged.</p></div>
        </aside>
        </div>
        {source && <PdfPreview source={preview} paused={busy} controls={previewSources.length > 0 ? (
          <select aria-label="Preview document" value={preview?.key ?? ""} onChange={(event) => selectPreview(event.target.value)} className="h-8 max-w-[200px] min-w-0 rounded-lg border border-border bg-background px-2 text-[11px] text-foreground outline-none focus-visible:ring-2 focus-visible:ring-foreground/25">
            {previewSources.map((item) => <option key={item.key} value={item.key}>{item.title} · {item.expectedPageCount} {item.expectedPageCount === 1 ? "page" : "pages"}</option>)}
          </select>
        ) : undefined} />}
      </div>
    </div>
  )
}
