"use client"

import * as React from "react"
import { Repeat } from "lucide-react"

import { Note, NumberField, Segmented } from "@/components/media-tools/controls"
import { formatBytes, formatTime } from "@/lib/media/model/formats"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { useToolMemory } from "@/lib/workspace/tool-memory"

import { useVideoBatch, type VideoItem } from "../hooks/use-video-batch"
import { clampLoops, LOOP_DEFAULTS, loopJob, MAX_LOOPS, type LoopOptions } from "../model/edit-jobs"
import { formatPath } from "../model/jobs"
import { ResultVideo } from "./edit-stage"
import { BatchActions, EngineNote, SettingsPanel, VideoFilesPanel, VideoToolLayout } from "./video-tool-ui"

const PRESETS = ["2", "3", "5", "10"] as const

function detail(item: VideoItem) {
  if (!item.output || !item.edited) return null
  return <>{formatTime(item.probe?.duration ?? 0, { tenths: true })} → {formatTime(item.edited.duration, { tenths: true })} · <span className="font-medium text-foreground">{formatBytes(item.output.size)}</span></>
}

export function LoopVideoPage({ route }: { route: WorkspaceRoute }) {
  const batch = useVideoBatch("loop")
  const [options, setOptionsState] = useToolMemory<LoopOptions>("video-loop:options", LOOP_DEFAULTS)
  const setOptions = (change: Partial<LoopOptions>) => {
    setOptionsState((current) => ({ ...current, ...change }))
    batch.reset()
  }
  const times = clampLoops(options.times)
  const selected = batch.selected?.probe ? batch.selected : null
  const engine = batch.caps ? formatPath(options.format, batch.caps) : null

  return (
    <VideoToolLayout
      route={route}
      aside={
        <SettingsPanel icon={<Repeat className="size-5" aria-hidden="true" />} title="Loop">
          <Segmented label="Play it" value={(PRESETS as readonly string[]).includes(String(times)) ? String(times) : "custom"} columns={4} options={PRESETS.map((value) => ({ value, label: `${value}×` }))} onChange={(value) => setOptions({ times: Number(value) })} />
          <NumberField label="Times in a row" value={times} min={1} max={MAX_LOOPS} suffix="×" onChange={(value) => value !== undefined && setOptions({ times: clampLoops(value) })} />
          <Segmented<LoopOptions["format"]> label="Save as" value={options.format} options={(["mp4", "webm"] as const).map((value) => {
            const path = batch.caps ? formatPath(value, batch.caps).path : "webcodecs"
            return { value, label: value === "mp4" ? "MP4" : "WebM", disabled: !path, title: path ? undefined : "This browser can’t make this format" }
          })} onChange={(format) => setOptions({ format })} />
          <Note>
            <span data-testid="loop-summary">
              {selected?.probe ? <>{selected.file.name}: {formatTime(selected.probe.duration, { tenths: true })} → {formatTime(selected.probe.duration * times, { tenths: true })}, played {times} time{times === 1 ? "" : "s"}. </> : null}
              Good for short clips, GIF-style videos and background loops. Up to {MAX_LOOPS} times and one hour.
            </span>
          </Note>
          {engine && <EngineNote {...engine} />}
          <BatchActions batch={batch} verb="Loop" workingVerb="Looping" zipName="looped-videos.zip" disabled={!batch.caps} onRun={() => void batch.run((item) => loopJob(options, item.file, item.probe, `${clampLoops(options.times)}x`))} />
        </SettingsPanel>
      }
    >
      <VideoFilesPanel batch={batch} heading="Videos to loop" detail={detail} workingLabel="Looping" result={(item) => item.output && <ResultVideo file={item.output} caption={detail(item)} />} />
    </VideoToolLayout>
  )
}
