"use client"

import * as React from "react"
import { Check, CircleAlert, Download, LoaderCircle, Music, Square, Trash2, Upload, X } from "lucide-react"

import { ActionButton } from "@/components/ui/action-button"
import { AUDIO_ACCEPT, formatBytes } from "@/lib/media/model/formats"
import { STAGE_LABEL } from "@/lib/media/model/types"
import { cn } from "@/lib/utils"

import type { AudioBatch, AudioItem } from "../hooks/use-audio-batch"
import { AudioResult, describeAudio, DropZone, NoticeLine, PathTag, PrivacyLine, ProgressBar } from "./audio-tool-ui"

export const stageLabel = (stage: AudioItem["stage"], working: string) =>
  stage === "loading-engine" ? "Loading compatibility engine" : stage === "analysing" ? "Measuring loudness" : stage === "processing" || stage === "encoding" ? working : STAGE_LABEL[stage === "mixing" ? "processing" : stage ?? "reading"]

/** The drop zone, then the selected file's player and the list of files with their status. */
export function AudioFilesPanel({ batch, heading, detail, workingLabel }: { batch: AudioBatch; heading: string; detail: (item: AudioItem) => React.ReactNode; workingLabel: string }) {
  const inputRef = React.useRef<HTMLInputElement>(null)
  const { items, running, selected } = batch
  const total = items.reduce((sum, item) => sum + item.file.size, 0)
  const choose = () => inputRef.current?.click()

  return (
    <section
      className="placeholder-panel min-w-0 overflow-hidden rounded-3xl"
      aria-labelledby="audio-files-heading"
      onDragOver={(event) => { if (items.length) event.preventDefault() }}
      onDrop={(event) => { if (items.length) { event.preventDefault(); if (!running) batch.add(event.dataTransfer.files) } }}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
        <div className="min-w-0">
          <h2 id="audio-files-heading" className="text-[13px]/[18px] font-medium">{heading}</h2>
          <p className="mt-1 text-[12px]/[16px] text-muted-foreground">{items.length ? `${items.length} file${items.length === 1 ? "" : "s"} · ${formatBytes(total)}` : "MP3, M4A, WAV, OGG, FLAC, and the sound of videos."}</p>
        </div>
        {items.length > 0 && (
          <div className="flex gap-2">
            <ActionButton tone="secondary" size="md" onClick={batch.clear} disabled={running} aria-label="Remove all files"><X className="size-4" aria-hidden="true" /> Clear</ActionButton>
            <ActionButton tone="secondary" size="md" onClick={choose} disabled={running}><Upload className="size-4" aria-hidden="true" /> Add files</ActionButton>
          </div>
        )}
      </div>
      <input ref={inputRef} className="sr-only" type="file" accept={AUDIO_ACCEPT} multiple aria-label="Choose audio files" tabIndex={-1} onChange={(event) => { if (event.target.files) batch.add(event.target.files); event.target.value = "" }} />

      {items.length === 0 ? (
        <div className="p-4 sm:p-5">
          <DropZone onChoose={choose} onFiles={(files) => { if (!running) batch.add(files) }} title="Drop audio here" hint="or choose files from this device. Videos work too: their sound is used." button="Choose audio" />
        </div>
      ) : (
        <div className="space-y-4 p-3 sm:p-5">
          {selected && (
            <div className="space-y-2">
              <AudioResult key={`${selected.id}-source`} file={selected.file} label={`Original: ${selected.file.name}`} />
              {selected.status === "done" && selected.output && selected.output !== selected.file && (
                <div>
                  <p className="mb-1 text-[11px] text-muted-foreground">Result</p>
                  <AudioResult key={`${selected.id}-result`} file={selected.output} label={`Result: ${selected.output.name}`} />
                </div>
              )}
            </div>
          )}
          <ol className="space-y-2" aria-label="Audio files">
            {items.map((item) => {
              const isSelected = item.id === selected?.id
              return (
                <li key={item.id} data-audio-status={item.status} data-audio-name={item.file.name} className={cn("flex items-center gap-2 rounded-2xl border bg-card p-2.5 shadow-sm sm:gap-3 sm:p-3", isSelected && items.length > 1 ? "border-primary/50 ring-1 ring-primary/30" : "border-border")}>
                  <button type="button" aria-pressed={isSelected} aria-label={`Preview ${item.file.name}`} onClick={() => batch.select(item.id)} className="flex min-w-0 flex-1 items-center gap-3 rounded-xl text-left outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <span className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-border bg-muted/40 text-muted-foreground"><Music className="size-[18px]" aria-hidden="true" /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px]/[18px] font-medium">{item.file.name}</span>
                      <RowStatus item={item} detail={detail} workingLabel={workingLabel} />
                    </span>
                  </button>
                  {item.status === "done" && item.output && (
                    <button type="button" aria-label={`Download ${item.output.name}`} title={`Download ${item.output.name}`} onClick={() => batch.download(item.output!)} className="flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"><Download className="size-3.5" aria-hidden="true" /></button>
                  )}
                  <button type="button" aria-label={`Remove ${item.file.name}`} title="Remove" disabled={running} onClick={() => batch.remove(item.id)} className="flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-25"><Trash2 className="size-3.5" aria-hidden="true" /></button>
                </li>
              )
            })}
          </ol>
        </div>
      )}
    </section>
  )
}

function RowStatus({ item, detail, workingLabel }: { item: AudioItem; detail: (item: AudioItem) => React.ReactNode; workingLabel: string }) {
  if (item.status === "working" || item.status === "probing") {
    const label = item.status === "probing" ? "Reading" : stageLabel(item.stage, workingLabel)
    return (
      <span className="mt-1.5 flex items-center gap-2 text-[11px] text-muted-foreground">
        <LoaderCircle className="size-3 shrink-0 animate-spin" aria-hidden="true" />
        <span className="shrink-0">{label}</span>
        {item.status === "working" && <ProgressBar value={item.progress} label={`${label} ${item.file.name}`} className="max-w-40" />}
      </span>
    )
  }
  if (item.status === "failed") {
    return <span className="mt-0.5 flex items-start gap-1 text-[11px] leading-4 text-destructive" role="status"><CircleAlert className="mt-0.5 size-3 shrink-0" aria-hidden="true" /> {item.error}</span>
  }
  if (item.status === "done") {
    return <span className="mt-0.5 flex items-start gap-1 text-[11px] leading-4 text-muted-foreground"><Check className="mt-0.5 size-3 shrink-0 text-primary" aria-hidden="true" /> <span className="min-w-0">{detail(item)} <PathTag path={item.path} /></span></span>
  }
  return <span className="mt-0.5 block truncate text-[11px] leading-4 text-muted-foreground">{describeAudio(item.file, item.probe)}</span>
}

/** Run, cancel, overall progress and downloads, at the bottom of the settings panel. */
export function BatchActions({ batch, verb, workingVerb, onRun, zipName, summary, disabled }: { batch: AudioBatch; verb: string; workingVerb: string; onRun: () => void; zipName: string; summary?: React.ReactNode; disabled?: boolean }) {
  const { items, running, finished, notice, zipping, outputs } = batch
  const runnable = items.filter((item) => (item.status === "ready" || item.status === "failed") && item.probe?.audio).length
  const probing = items.some((item) => item.status === "probing")
  const onlyFailed = runnable > 0 && items.every((item) => item.status === "done" || item.status === "failed" || !item.probe)
  const working = items.find((item) => item.status === "working")
  const queueTotal = running ? items.filter((item) => item.status === "working" || item.status === "ready" || item.status === "done" || (item.status === "failed" && item.probe?.audio)).length : 0
  const settled = items.filter((item) => item.status === "done" || (item.status === "failed" && item.probe?.audio)).length
  const overall = queueTotal ? (settled + (working?.progress ?? 0)) / queueTotal : 0

  return (
    <div className="mt-6 space-y-3 border-t border-border pt-5">
      {summary}
      {running ? (
        <>
          <div className="space-y-2" aria-live="polite">
            <p className="flex items-center justify-between text-[11px] text-muted-foreground"><span>{workingVerb} file {Math.min(queueTotal, settled + 1)} of {queueTotal}</span><span className="tabular-nums">{Math.round(overall * 100)}%</span></p>
            <ProgressBar value={overall} label="Overall progress" />
          </div>
          <ActionButton tone="secondary" onClick={batch.cancel} className="w-full"><Square className="size-3.5" aria-hidden="true" /> Cancel</ActionButton>
        </>
      ) : runnable > 0 ? (
        <ActionButton tone={onlyFailed && finished.length ? "secondary" : "primary"} onClick={onRun} disabled={disabled || probing} className="w-full">
          {onlyFailed ? "Retry" : verb} {runnable} file{runnable === 1 ? "" : "s"}
        </ActionButton>
      ) : probing ? (
        <ActionButton tone="primary" disabled className="w-full"><LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> Reading files</ActionButton>
      ) : null}
      {!running && outputs.length > 0 && (
        <ActionButton tone={runnable > 0 && !onlyFailed ? "secondary" : "primary"} onClick={() => void batch.downloadZip(outputs, zipName)} disabled={zipping} className="w-full">
          {zipping ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : <Download className="size-4" aria-hidden="true" />}
          {outputs.length > 1 ? `Download all ${outputs.length} (ZIP)` : "Download"}
        </ActionButton>
      )}
      {!items.length && <p className="text-[11px] leading-5 text-muted-foreground">Add audio files to start.</p>}
      <NoticeLine notice={notice} />
      <PrivacyLine />
    </div>
  )
}
