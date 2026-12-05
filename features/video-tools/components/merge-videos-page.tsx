"use client"

import * as React from "react"
import { ArrowDown, ArrowUp, CircleAlert, Combine, Download, Film, GripVertical, LoaderCircle, ShieldCheck, Square, Trash2, Upload, X } from "lucide-react"

import { Note, Segmented } from "@/components/media-tools/controls"
import { ActionButton } from "@/components/ui/action-button"
import { MediaEngine } from "@/lib/media/engine"
import { MediaCancelledError } from "@/lib/media/model/errors"
import { formatBytes, formatTime, VIDEO_ACCEPT } from "@/lib/media/model/formats"
import { PATH_LABEL, STAGE_LABEL, type MediaPath, type MediaProbe, type MediaProgress } from "@/lib/media/model/types"
import { chooseEditPath } from "@/lib/media/model/video-edit"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { useToolMemory } from "@/lib/workspace/tool-memory"
import { cn } from "@/lib/utils"

import { useVideoBatch, type VideoBatch } from "../hooks/use-video-batch"
import { MERGE_DEFAULTS, MERGE_FPS, MERGE_SIZES, mergeJob, mergeName, mergeSize, type MergeOptions, type MergeSize } from "../model/edit-jobs"
import { formatPath } from "../model/jobs"
import { ResultVideo } from "./edit-stage"
import { BatchNotice, describeVideo, DropZone, EngineNote, PathTag, ProgressBar, SettingsPanel, VideoPlayer, VideoToolLayout } from "./video-tool-ui"

type MergeResult = { file: File; path: MediaPath; width: number; height: number; duration: number; fps: number; hasAudio: boolean }

/** A merged video is kept after a reload only up to this size, like the other video tools. */
const PERSIST_LIMIT = 256 * 1024 * 1024

/** A clip needs a picture; a sound-only file is turned down when it's read rather than left out of the merge unseen. */
const needsVideo = (probe: MediaProbe) => (probe.video ? undefined : "This file has no video track.")

function ClipList({ batch, disabled, onChange }: { batch: VideoBatch; disabled: boolean; onChange: () => void }) {
  const [dragging, setDragging] = React.useState<string | null>(null)
  const [announcement, setAnnouncement] = React.useState("")
  const items = batch.items
  const move = (id: string, index: number) => {
    if (disabled || index < 0 || index >= items.length) return
    batch.move(id, index)
    onChange()
    const item = items.find((entry) => entry.id === id)
    if (item) setAnnouncement(`${item.file.name} moved to position ${index + 1} of ${items.length}.`)
  }
  return (
    <>
      <ol className="space-y-2" aria-label="Clips in order">
        {items.map((item, index) => {
          const isSelected = item.id === batch.selected?.id
          return (
            <li
              key={item.id}
              data-video-status={item.status}
              data-video-name={item.file.name}
              draggable={!disabled}
              onDragStart={(event) => { setDragging(item.id); event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", item.id) }}
              onDragEnd={() => setDragging(null)}
              onDragOver={(event) => { if (dragging) { event.preventDefault(); event.dataTransfer.dropEffect = "move" } }}
              onDrop={(event) => { if (dragging) { event.preventDefault(); event.stopPropagation(); move(dragging, index); setDragging(null) } }}
              className={cn("flex items-center gap-2 rounded-2xl border bg-card p-2.5 shadow-sm sm:gap-3 sm:p-3", isSelected && items.length > 1 ? "border-primary/50 ring-1 ring-primary/30" : "border-border", dragging === item.id && "opacity-50")}
            >
              <button
                type="button"
                aria-label={`Reorder ${item.file.name}, position ${index + 1} of ${items.length}. Use Alt and the arrow keys.`}
                title="Drag, or Alt+↑/↓"
                disabled={disabled}
                onKeyDown={(event) => {
                  if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return
                  event.preventDefault()
                  move(item.id, index + (event.key === "ArrowUp" ? -1 : 1))
                }}
                className="flex size-8 shrink-0 cursor-grab items-center justify-center rounded-lg text-muted-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:opacity-40"
              >
                <GripVertical className="size-4" aria-hidden="true" />
              </button>
              <span className="w-5 shrink-0 text-center font-mono text-[11px] text-muted-foreground tabular-nums">{index + 1}</span>
              <button type="button" aria-pressed={isSelected} aria-label={`Preview ${item.file.name}`} onClick={() => batch.select(item.id)} className="flex min-w-0 flex-1 items-center gap-3 rounded-xl text-left outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <span className="hidden size-10 shrink-0 items-center justify-center rounded-xl border border-border bg-muted/40 text-muted-foreground @md:flex"><Film className="size-4" aria-hidden="true" /></span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px]/[18px] font-medium">{item.file.name}</span>
                  {item.status === "probing"
                    ? <span className="mt-1 flex items-center gap-2 text-[11px] text-muted-foreground"><LoaderCircle className="size-3 animate-spin" aria-hidden="true" /> Reading</span>
                    : item.status === "failed"
                      ? <span className="mt-0.5 flex items-start gap-1 text-[11px] leading-4 text-destructive" role="status"><CircleAlert className="mt-0.5 size-3 shrink-0" aria-hidden="true" /> {item.error}</span>
                      : <span className="mt-0.5 block truncate text-[11px] leading-4 text-muted-foreground">{describeVideo(item)}{item.probe && !item.probe.audio ? " · no sound" : ""}</span>}
                </span>
              </button>
              <button type="button" aria-label={`Move ${item.file.name} up`} title="Move up" disabled={disabled || index === 0} onClick={() => move(item.id, index - 1)} className="flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-25"><ArrowUp className="size-3.5" aria-hidden="true" /></button>
              <button type="button" aria-label={`Move ${item.file.name} down`} title="Move down" disabled={disabled || index === items.length - 1} onClick={() => move(item.id, index + 1)} className="flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-25"><ArrowDown className="size-3.5" aria-hidden="true" /></button>
              <button type="button" aria-label={`Remove ${item.file.name}`} title="Remove" disabled={disabled} onClick={() => { batch.remove(item.id); onChange() }} className="flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-25"><Trash2 className="size-3.5" aria-hidden="true" /></button>
            </li>
          )
        })}
      </ol>
      <p className="sr-only" aria-live="polite">{announcement}</p>
    </>
  )
}

export function MergeVideosPage({ route }: { route: WorkspaceRoute }) {
  const batch = useVideoBatch("merge", { reject: needsVideo })
  const [options, setOptionsState] = useToolMemory<MergeOptions>("video-merge:options", MERGE_DEFAULTS)
  const [result, setResult] = useToolMemory<MergeResult | null>("video-merge:result", null, { persist: (value) => !value || value.file.size <= PERSIST_LIMIT })
  const [progress, setProgress] = React.useState<MediaProgress | null>(null)
  const [notice, setNotice] = React.useState<{ tone: "info" | "error"; text: string } | null>(null)
  const engine = React.useRef<MediaEngine | null>(null)
  const inputRef = React.useRef<HTMLInputElement>(null)
  const working = progress !== null

  // Leaving the page stops a merge in progress and frees its worker.
  React.useEffect(() => () => engine.current?.dispose(), [])

  const changed = () => { setResult(null); setNotice(null) }
  const setOptions = (change: Partial<MergeOptions>) => {
    setOptionsState((current) => ({ ...current, ...change }))
    changed()
  }

  const clips = batch.items.filter((item): item is typeof item & { probe: MediaProbe } => Boolean(item.probe?.video) && item.status !== "failed")
  const probing = batch.items.some((item) => item.status === "probing")
  const planned = mergeJob(options, clips)
  const size = mergeSize(options, clips[0]?.probe)
  const total = clips.reduce((sum, clip) => sum + clip.probe.duration, 0)
  const silent = clips.filter((clip) => !clip.probe.audio).length
  const skipped = batch.items.filter((item) => item.status === "failed").length
  const engineChoice = "job" in planned && batch.caps ? chooseEditPath(planned.job, clips.map((clip) => clip.probe), batch.caps) : batch.caps ? formatPath(options.format, batch.caps) : null

  async function merge() {
    if (working || !("job" in planned)) return
    setNotice(null)
    setResult(null)
    setProgress({ value: 0, stage: "reading" })
    const worker = (engine.current = new MediaEngine())
    try {
      const done = await worker.run(null, planned.job, { onProgress: setProgress })
      setResult({ file: new File([done.blob], mergeName(clips, options.format), { type: done.blob.type }), path: done.path, width: done.width, height: done.height, duration: done.duration, fps: done.fps, hasAudio: done.hasAudio })
    } catch (error) {
      if (error instanceof MediaCancelledError) setNotice({ tone: "info", text: "Stopped. Nothing was saved; your clips and their order are unchanged." })
      else setNotice({ tone: "error", text: error instanceof Error ? error.message : String(error) })
    } finally {
      worker.dispose()
      engine.current = null
      setProgress(null)
    }
  }

  const add = (files: FileList | File[]) => { if (!working) { batch.add(files); changed() } }

  return (
    <VideoToolLayout
      route={route}
      aside={
        <SettingsPanel icon={<Combine className="size-5" aria-hidden="true" />} title="Merge">
          <Segmented<MergeSize> label="Frame size" value={options.size} columns={3} options={(Object.keys(MERGE_SIZES) as MergeSize[]).map((value) => ({ value, label: MERGE_SIZES[value].label }))} onChange={(value) => setOptions({ size: value })} />
          <Segmented<MergeOptions["fit"]> label="Clips of another shape" value={options.fit} options={[{ value: "contain", label: "Letterbox" }, { value: "cover", label: "Fill (crop)" }]} onChange={(fit) => setOptions({ fit })} />
          <Segmented label="Frame rate" value={String(options.fps)} options={MERGE_FPS.map((fps) => ({ value: String(fps), label: `${fps} fps` }))} onChange={(fps) => setOptions({ fps: Number(fps) })} />
          <Segmented<MergeOptions["format"]> label="Save as" value={options.format} options={(["mp4", "webm"] as const).map((value) => {
            const path = batch.caps ? formatPath(value, batch.caps).path : "webcodecs"
            return { value, label: value === "mp4" ? "MP4" : "WebM", disabled: !path, title: path ? undefined : "This browser can’t make this format" }
          })} onChange={(format) => setOptions({ format })} />
          <Note>
            <span data-testid="merge-summary">
              {clips.length ? <>{clips.length} clip{clips.length === 1 ? "" : "s"}, {formatTime(total, { tenths: true })} in all, joined at {size.width}×{size.height} and {options.fps} fps. </> : null}
              {options.fit === "contain" ? "Clips of another shape get black bars." : "Clips of another shape are cropped to fill."}
              {silent > 0 && clips.length > silent ? ` ${silent} clip${silent === 1 ? " has" : "s have"} no sound; silence fills ${silent === 1 ? "its" : "their"} part.` : ""}
            </span>
          </Note>
          {engineChoice && <EngineNote {...engineChoice} />}
          <div className="mt-6 space-y-3 border-t border-border pt-5">
            {progress ? (
              <>
                <div className="space-y-2" aria-live="polite">
                  <p className="flex items-center justify-between text-[11px] text-muted-foreground"><span>{progress.stage === "processing" ? "Merging" : STAGE_LABEL[progress.stage]}</span><span className="tabular-nums">{Math.round(progress.value * 100)}%</span></p>
                  <ProgressBar value={progress.value} label="Merge progress" />
                </div>
                <ActionButton tone="secondary" onClick={() => engine.current?.dispose()} className="w-full"><Square className="size-3.5" aria-hidden="true" /> Cancel</ActionButton>
              </>
            ) : (
              <ActionButton tone={result ? "secondary" : "primary"} onClick={() => void merge()} disabled={!("job" in planned) || probing || !batch.caps} className="w-full">
                {probing ? <><LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> Reading videos</> : clips.length < 2 ? "Add two or more videos" : `Merge ${clips.length} videos`}
              </ActionButton>
            )}
            {result && !working && (
              <ActionButton tone="primary" onClick={() => batch.download(result.file)} className="w-full"><Download className="size-4" aria-hidden="true" /> Download</ActionButton>
            )}
            {batch.notice && <BatchNotice notice={batch.notice} />}
            {notice && <BatchNotice notice={notice} />}
            <div className="flex items-start gap-2 pt-1 text-[11px] leading-4 text-muted-foreground">
              <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
              Everything happens in this browser tab. Nothing is uploaded.
            </div>
          </div>
        </SettingsPanel>
      }
    >
      <section
        className="placeholder-panel min-w-0 overflow-hidden rounded-3xl"
        aria-labelledby="merge-clips-heading"
        onDragOver={(event) => { if (batch.items.length && event.dataTransfer.types.includes("Files")) event.preventDefault() }}
        onDrop={(event) => { if (batch.items.length && event.dataTransfer.files.length) { event.preventDefault(); add(event.dataTransfer.files) } }}
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
          <div className="min-w-0">
            <h2 id="merge-clips-heading" className="text-[13px]/[18px] font-medium">Clips to merge, in order</h2>
            <p className="mt-1 text-[12px]/[16px] text-muted-foreground" data-testid="merge-count">{batch.items.length ? `${clips.length} video${clips.length === 1 ? "" : "s"} · ${formatTime(total, { tenths: true })}${skipped ? ` · ${skipped} can’t be merged` : ""}` : "MP4, MOV, WebM, MKV, AVI and more."}</p>
          </div>
          {batch.items.length > 0 && (
            <div className="flex gap-2">
              <ActionButton tone="secondary" size="md" onClick={() => { batch.clear(); changed() }} disabled={working} aria-label="Remove all videos"><X className="size-4" aria-hidden="true" /> Clear</ActionButton>
              <ActionButton tone="secondary" size="md" onClick={() => inputRef.current?.click()} disabled={working}><Upload className="size-4" aria-hidden="true" /> Add videos</ActionButton>
            </div>
          )}
        </div>
        <input ref={inputRef} className="sr-only" type="file" accept={VIDEO_ACCEPT} multiple aria-label="Choose videos" tabIndex={-1} onChange={(event) => { if (event.target.files) add(event.target.files); event.target.value = "" }} />
        {batch.items.length === 0 ? (
          <div className="p-4 sm:p-5"><DropZone onChoose={() => inputRef.current?.click()} onFiles={add} /></div>
        ) : (
          <div className="space-y-4 p-3 sm:p-5">
            {result && !working ? (
              <ResultVideo file={result.file} caption={<span data-testid="merge-result">{result.width}×{result.height} · {formatTime(result.duration, { tenths: true })} · {result.fps} fps{result.hasAudio ? "" : " · no sound"} <PathTag path={result.path} /></span>} />
            ) : batch.selected && batch.selected.status !== "failed" ? (
              <VideoPlayer key={batch.selected.id} file={batch.selected.file} label={`Preview of ${batch.selected.file.name}`} />
            ) : null}
            <ClipList batch={batch} disabled={working} onChange={changed} />
            <p className="text-[11px] text-muted-foreground">Drag clips to reorder them, or use the arrows (Alt+↑/↓ on the handle).</p>
            {result && <p className="text-[11px] text-muted-foreground">{result.file.name} · {formatBytes(result.file.size)} · {PATH_LABEL[result.path]}</p>}
          </div>
        )}
      </section>
    </VideoToolLayout>
  )
}
