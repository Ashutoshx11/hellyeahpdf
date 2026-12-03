"use client"

import * as React from "react"
import { CircleAlert, Download, GripVertical, LoaderCircle, Music, Pause, Play, Scissors, Square, Trash2, Upload, X } from "lucide-react"

import { NumberField, Note, Segmented } from "@/components/media-tools/controls"
import { Waveform } from "@/components/media-tools/waveform"
import { ActionButton } from "@/components/ui/action-button"
import { MediaJobError } from "@/lib/media/model/errors"
import { AUDIO_ACCEPT, CONTAINER, formatBytes, formatTime, outputName } from "@/lib/media/model/formats"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { cn } from "@/lib/utils"
import { useToolMemory } from "@/lib/workspace/tool-memory"

import { useAudioClips, type AudioClips, type Clip } from "../hooks/use-audio-clips"
import { useSelectionPlayer } from "../hooks/use-selection-player"
import { renderToBlob } from "../lib/pipeline"
import { AUDIO_FORMAT_LABEL, AUDIO_FORMATS, audioFormatPath, audioOutputName, BITRATE_PRESETS, isLossless, pcmLimitError } from "../model/jobs"
import { clipSpan, MERGE_DEFAULTS, planMerge, type JoinMode, type MergeOptions } from "../model/merge"
import { AudioResult, AudioToolLayout, describeAudio, DropZone, EngineNote, NoticeLine, PathTag, PrivacyLine, ProgressBar, SettingsPanel } from "./audio-tool-ui"
import { exportStageLabel } from "./export-stage"

export function TrimAudioPage({ route }: { route: WorkspaceRoute }) {
  const clips = useAudioClips("trim")
  const [options, setOptionsState] = useToolMemory<MergeOptions>("audio-trim:options", MERGE_DEFAULTS)
  const setOptions = (change: Partial<MergeOptions>) => {
    setOptionsState((current) => ({ ...current, ...change }))
    clips.setResult(null)
  }
  const ready = clips.ready
  const waiting = clips.clips.some((clip) => clip.status === "reading")
  const plan = ready.length ? planMerge(ready.map((clip) => ({ sampleRate: clip.analysis.sampleRate, channels: clip.analysis.channels, duration: clip.probe.duration, range: clip.range })), options) : null
  const limit = plan ? pcmLimitError(plan.seconds, plan.sampleRate, plan.channels) : null
  const engine = clips.caps ? audioFormatPath(options.format, clips.caps) : null
  const merging = ready.length > 1

  function exportAudio() {
    if (!plan) return
    void clips.run(async (job, report) => {
      if (limit) throw new MediaJobError(limit)
      if (!plan.layout.frames) throw new MediaJobError("There’s nothing to export: every clip’s part is empty.")
      const sources = ready.map((clip, index) => ({
        file: clip.file,
        ...clipSpan({ duration: clip.probe.duration, range: clip.range }),
        sampleRate: clip.analysis.sampleRate,
        placements: plan.layout.placements.filter((placement) => placement.source === index),
      })).filter((source) => source.placements.length)
      const { blob, path, seconds } = await renderToBlob(job, { frames: plan.layout.frames, channels: plan.channels, sampleRate: plan.sampleRate, format: options.format, bitrate: options.bitrate }, sources, report)
      const first = ready[0].file.name
      const name = merging ? outputName(first, "merged", CONTAINER[options.format].extension) : audioOutputName(first, options.format, "trimmed")
      return { file: new File([blob], name, { type: blob.type }), path, seconds }
    })
  }

  return (
    <AudioToolLayout
      route={route}
      aside={
        <SettingsPanel icon={<Scissors className="size-5" aria-hidden="true" />} title={merging ? "Merge" : "Trim"}>
          {merging && (
            <div className="space-y-3">
              <Segmented<JoinMode> label="Between clips" value={options.join} options={[{ value: "none", label: "Straight cut" }, { value: "crossfade", label: "Crossfade" }, { value: "gap", label: "Gap" }]} onChange={(join) => setOptions({ join })} />
              {options.join !== "none" && (
                <NumberField label={options.join === "crossfade" ? "Crossfade length" : "Gap length"} value={options.joinSeconds} min={0.05} max={30} step={0.05} suffix="s" onChange={(joinSeconds) => setOptions({ joinSeconds: joinSeconds ?? 1 })} />
              )}
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <NumberField label="Fade in" value={options.fadeIn} min={0} max={60} step={0.1} suffix="s" onChange={(fadeIn) => setOptions({ fadeIn: fadeIn ?? 0 })} />
            <NumberField label="Fade out" value={options.fadeOut} min={0} max={60} step={0.1} suffix="s" onChange={(fadeOut) => setOptions({ fadeOut: fadeOut ?? 0 })} />
          </div>
          <Segmented
            label="Save as"
            columns={3}
            value={options.format}
            options={AUDIO_FORMATS.map((value) => {
              const path = clips.caps ? audioFormatPath(value, clips.caps).path : "webcodecs"
              return { value, label: AUDIO_FORMAT_LABEL[value], disabled: !path, title: path ? undefined : "This browser can’t make this format" }
            })}
            onChange={(format) => setOptions({ format })}
          />
          {!isLossless(options.format) && (
            <Segmented label="Bitrate" columns={3} value={String(options.bitrate)} options={BITRATE_PRESETS.map((value) => ({ value: String(value), label: `${value / 1000} kb/s` }))} onChange={(bitrate) => setOptions({ bitrate: Number(bitrate) })} />
          )}
          {engine && <EngineNote {...engine} />}
          <ExportActions
            clips={clips}
            verb={merging ? `Merge ${ready.length} clips` : "Export clip"}
            onRun={exportAudio}
            disabled={!plan || !clips.caps || waiting || Boolean(limit)}
            summary={plan && (
              <p className="rounded-xl border border-border bg-background/30 px-3 py-2.5 text-[11px] leading-5 text-muted-foreground" data-testid="output-length">
                Output <span className="font-medium text-foreground">{formatTime(plan.seconds, { tenths: true })}</span>
                {merging ? ` from ${ready.length} clips` : ""} · {(plan.sampleRate / 1000).toFixed(plan.sampleRate % 1000 ? 1 : 0)} kHz {plan.channels === 1 ? "mono" : "stereo"}
              </p>
            )}
            limit={limit}
          />
        </SettingsPanel>
      }
    >
      <ClipsPanel clips={clips} options={options} />
    </AudioToolLayout>
  )
}

function ClipsPanel({ clips, options }: { clips: AudioClips; options: MergeOptions }) {
  const inputRef = React.useRef<HTMLInputElement>(null)
  const { selected, busy } = clips
  const choose = () => inputRef.current?.click()
  const [announcement, setAnnouncement] = React.useState("")
  const [dragId, setDragId] = React.useState<string | null>(null)
  const list = clips.clips

  function moveTo(clip: Clip, to: number) {
    if (to < 0 || to >= list.length) return
    clips.move(clip.id, to)
    setAnnouncement(`${clip.file.name} moved to position ${to + 1} of ${list.length}.`)
  }

  return (
    <section
      className="placeholder-panel min-w-0 overflow-hidden rounded-3xl"
      aria-labelledby="clips-heading"
      onDragOver={(event) => { if (list.length && !dragId) event.preventDefault() }}
      onDrop={(event) => { if (list.length && !dragId && event.dataTransfer.files.length) { event.preventDefault(); clips.add(event.dataTransfer.files) } }}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
        <div className="min-w-0">
          <h2 id="clips-heading" className="text-[13px]/[18px] font-medium">Clips</h2>
          <p className="mt-1 text-[12px]/[16px] text-muted-foreground">{list.length ? `${list.length} clip${list.length === 1 ? "" : "s"}. ${list.length > 1 ? "They’re joined in this order." : "Add more to merge them."}` : "Trim one file, or add several to join them."}</p>
        </div>
        {list.length > 0 && (
          <div className="flex gap-2">
            <ActionButton tone="secondary" size="md" onClick={clips.clear} disabled={busy} aria-label="Remove all clips"><X className="size-4" aria-hidden="true" /> Clear</ActionButton>
            <ActionButton tone="secondary" size="md" onClick={choose} disabled={busy}><Upload className="size-4" aria-hidden="true" /> Add clips</ActionButton>
          </div>
        )}
      </div>
      <input ref={inputRef} className="sr-only" type="file" accept={AUDIO_ACCEPT} multiple aria-label="Choose audio files" tabIndex={-1} onChange={(event) => { if (event.target.files) clips.add(event.target.files); event.target.value = "" }} />

      {list.length === 0 ? (
        <div className="p-4 sm:p-5">
          <DropZone onChoose={choose} onFiles={(files) => clips.add(files)} title="Drop audio here" hint="One file to trim, or several to join. Videos work too: their sound is used." button="Choose audio" />
        </div>
      ) : (
        <div className="space-y-5 p-3 sm:p-5">
          {selected && <ClipEditor key={`${selected.id}-${selected.status}`} clip={selected} clips={clips} options={options} index={list.findIndex((clip) => clip.id === selected.id)} />}
          <ol className="space-y-2" aria-label="Clips, in merge order">
            {list.map((clip, index) => {
              const isSelected = clip.id === selected?.id
              const span = clip.probe ? clipSpan({ duration: clip.probe.duration, range: clip.range }) : null
              return (
                <li
                  key={clip.id}
                  data-clip-name={clip.file.name}
                  data-clip-status={clip.status}
                  draggable={!busy}
                  onDragStart={(event) => { setDragId(clip.id); event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", clip.id) }}
                  onDragOver={(event) => { if (dragId) event.preventDefault() }}
                  onDrop={(event) => { if (dragId) { event.preventDefault(); const dragged = list.find((item) => item.id === dragId); if (dragged) moveTo(dragged, index); setDragId(null) } }}
                  onDragEnd={() => setDragId(null)}
                  className={cn("flex items-center gap-2 rounded-2xl border bg-card p-2.5 shadow-sm sm:gap-3 sm:p-3", isSelected && list.length > 1 ? "border-primary/50 ring-1 ring-primary/30" : "border-border", dragId === clip.id && "opacity-50")}
                >
                  {list.length > 1 && (
                    <button
                      type="button"
                      aria-label={`Reorder ${clip.file.name}, position ${index + 1} of ${list.length}. Use the up and down arrow keys to move it.`}
                      title="Drag, or use the arrow keys, to reorder"
                      disabled={busy}
                      onKeyDown={(event) => {
                        const to = { ArrowUp: index - 1, ArrowDown: index + 1, Home: 0, End: list.length - 1 }[event.key]
                        if (to === undefined) return
                        event.preventDefault()
                        moveTo(clip, to)
                      }}
                      className="flex size-8 shrink-0 cursor-grab items-center justify-center rounded-lg text-muted-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                      data-reorder={clip.file.name}
                    >
                      <GripVertical className="size-4" aria-hidden="true" />
                    </button>
                  )}
                  <button type="button" aria-pressed={isSelected} aria-label={`Edit ${clip.file.name}`} onClick={() => clips.select(clip.id)} className="flex min-w-0 flex-1 items-center gap-3 rounded-xl text-left outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-border bg-muted/40 text-[12px]/[16px] font-medium text-muted-foreground tabular-nums">{list.length > 1 ? index + 1 : <Music className="size-4" aria-hidden="true" />}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px]/[18px] font-medium" title={clip.file.name}>{clip.file.name}</span>
                      {clip.status === "reading" ? (
                        <span className="mt-1.5 flex items-center gap-2 text-[11px] text-muted-foreground"><LoaderCircle className="size-3 shrink-0 animate-spin" aria-hidden="true" /> Reading <ProgressBar value={clip.progress} label={`Reading ${clip.file.name}`} className="max-w-32" /></span>
                      ) : clip.status === "failed" ? (
                        <span className="mt-0.5 flex items-start gap-1 text-[11px] leading-4 text-destructive" role="status"><CircleAlert className="mt-0.5 size-3 shrink-0" aria-hidden="true" /> {clip.error}</span>
                      ) : (
                        <span className="mt-0.5 block text-[11px] leading-4 break-words text-muted-foreground" data-testid="clip-details">{span && `${formatTime(span.start, { tenths: true })}–${formatTime(span.end, { tenths: true })} · `}{describeAudio(clip.file, clip.probe)}</span>
                      )}
                    </span>
                  </button>
                  <button type="button" aria-label={`Remove ${clip.file.name}`} title="Remove" disabled={busy} onClick={() => clips.remove(clip.id)} className="flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-25"><Trash2 className="size-3.5" aria-hidden="true" /></button>
                </li>
              )
            })}
          </ol>
          <p className="sr-only" aria-live="polite">{announcement}</p>
        </div>
      )}
    </section>
  )
}

/** The selected clip: its waveform with start and end handles, the same as numbers, and playback of the part kept. */
function ClipEditor({ clip, clips, options, index }: { clip: Clip; clips: AudioClips; options: MergeOptions; index: number }) {
  const { audioRef, playing, playhead, unplayable, play, stop } = useSelectionPlayer(clip.file)
  const ready = clip.status === "ready" && clip.analysis && clip.probe
  if (!ready) {
    return (
      <div className="flex h-36 items-center justify-center rounded-2xl border border-dashed border-border text-[12px]/[16px] text-muted-foreground">
        {clip.status === "failed" ? "This clip can’t be used." : <><LoaderCircle className="mr-2 size-3.5 animate-spin" aria-hidden="true" /> Drawing the waveform…</>}
        <audio ref={audioRef} className="hidden" />
      </div>
    )
  }
  const duration = clip.probe!.duration
  const span = clipSpan({ duration, range: clip.range })
  const isFirst = index === 0
  const isLast = index === clips.clips.length - 1
  const setSpan = (next: { start: number; end: number }) => clips.setRange(clip.id, next)

  return (
    <div className="space-y-3" data-testid="clip-editor">
      <Waveform
        peaks={clip.analysis!.peaks}
        duration={duration}
        label={`Waveform of ${clip.file.name}`}
        selection={span}
        onSelectionChange={setSpan}
        playhead={playhead}
        disabled={clips.busy}
      />
      <div className="grid gap-3 @lg:grid-cols-[1fr_1fr_auto] @lg:items-end">
        <NumberField label="Start (seconds)" value={Math.round(span.start * 1000) / 1000} min={0} max={Math.max(0, span.end - 0.05)} step={0.01} onChange={(start) => setSpan({ start: Math.min(start ?? 0, span.end - 0.05), end: span.end })} />
        <NumberField label="End (seconds)" value={Math.round(span.end * 1000) / 1000} min={0.05} max={duration} step={0.01} onChange={(end) => setSpan({ start: span.start, end: Math.max(end ?? duration, span.start + 0.05) })} />
        <ActionButton
          tone="secondary"
          size="md"
          disabled={unplayable}
          onClick={() => (playing ? stop() : void play(span.start, span.end, isFirst ? options.fadeIn : 0, isLast ? options.fadeOut : 0))}
          aria-label={playing ? "Stop playback" : "Play selection"}
        >
          {playing ? <Pause className="size-4" aria-hidden="true" /> : <Play className="size-4" aria-hidden="true" />} {playing ? "Stop" : "Play"}
        </ActionButton>
      </div>
      <p className="text-[11px] text-muted-foreground">
        Keeping {formatTime(span.start, { tenths: true })} – {formatTime(span.end, { tenths: true })} · {(span.end - span.start).toFixed(2)} s of {formatTime(duration)}. Drag the handles, or focus one and use the arrow keys (Shift for whole seconds).
      </p>
      {unplayable && <Note>This browser can’t play this format here, but it can still be trimmed and merged.</Note>}
      <audio ref={audioRef} className="hidden" />
    </div>
  )
}

/** Export, progress and cancel, then the result to play and download. */
export function ExportActions({ clips, verb, onRun, disabled, summary, limit }: { clips: AudioClips; verb: string; onRun: () => void; disabled?: boolean; summary?: React.ReactNode; limit?: string | null }) {
  const { exporting, result, notice } = clips
  return (
    <div className="mt-6 space-y-3 border-t border-border pt-5">
      {summary}
      {limit && <p className="rounded-xl border border-destructive/20 bg-destructive/10 px-3 py-2.5 text-[11px] leading-4 text-destructive" role="alert">{limit}</p>}
      {exporting ? (
        <>
          <div className="space-y-2" aria-live="polite">
            <p className="flex items-center justify-between text-[11px] text-muted-foreground"><span>{exportStageLabel(exporting.stage)}</span><span className="tabular-nums">{Math.round(exporting.progress * 100)}%</span></p>
            <ProgressBar value={exporting.progress} label="Export progress" />
          </div>
          <ActionButton tone="secondary" onClick={clips.cancel} className="w-full"><Square className="size-3.5" aria-hidden="true" /> Cancel</ActionButton>
        </>
      ) : (
        <ActionButton tone={result ? "secondary" : "primary"} onClick={onRun} disabled={disabled} className="w-full">{verb}</ActionButton>
      )}
      {result && !exporting && (
        <div className="space-y-2 rounded-2xl border border-border bg-background/30 p-3" data-testid="export-result">
          <p className="text-[11px] leading-5 text-muted-foreground"><span className="font-medium text-foreground">{result.file.name}</span> · {formatTime(result.seconds, { tenths: true })} · {formatBytes(result.file.size)} <PathTag path={result.path} /></p>
          <AudioResult key={result.file.name + result.file.size} file={result.file} label={`Result: ${result.file.name}`} />
          <ActionButton tone="primary" onClick={() => clips.download(result.file)} className="w-full" aria-label={`Download ${result.file.name}`}><Download className="size-4" aria-hidden="true" /> Download</ActionButton>
        </div>
      )}
      {!clips.clips.length && <p className="text-[11px] leading-5 text-muted-foreground">Add audio to start.</p>}
      <NoticeLine notice={notice} />
      <PrivacyLine />
    </div>
  )
}
