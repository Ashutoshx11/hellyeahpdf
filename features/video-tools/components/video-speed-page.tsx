"use client"

import * as React from "react"
import { Timer } from "lucide-react"

import { Note, NumberField, Segmented } from "@/components/media-tools/controls"
import type { EditJob } from "@/lib/media/model/edit-types"
import { formatBytes, formatTime } from "@/lib/media/model/formats"
import { chooseEditPath, clampSpeed, MAX_SPEED, MIN_SPEED, SPEED_PRESETS } from "@/lib/media/model/video-edit"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { useToolMemory } from "@/lib/workspace/tool-memory"

import { useVideoBatch, type VideoItem } from "../hooks/use-video-batch"
import { SPEED_DEFAULTS, speedJob, speedLabel, type SpeedOptions } from "../model/edit-jobs"
import { formatPath } from "../model/jobs"
import { ResultVideo } from "./edit-stage"
import { BatchActions, EngineNote, SettingsPanel, VideoFilesPanel, VideoToolLayout } from "./video-tool-ui"

function detail(item: VideoItem) {
  if (!item.output || !item.edited) return null
  return <>{formatTime(item.probe?.duration ?? 0, { tenths: true })} → {formatTime(item.edited.duration, { tenths: true })} · <span className="font-medium text-foreground">{formatBytes(item.output.size)}</span></>
}

export function VideoSpeedPage({ route }: { route: WorkspaceRoute }) {
  const batch = useVideoBatch("speed")
  const [options, setOptionsState] = useToolMemory<SpeedOptions>("video-speed:options", SPEED_DEFAULTS)
  const setOptions = (change: Partial<SpeedOptions>) => {
    setOptionsState((current) => ({ ...current, ...change }))
    batch.reset()
  }
  const speed = clampSpeed(options.speed)
  const selected = batch.selected?.probe ? batch.selected : null
  const planned = selected?.probe ? speedJob(options, selected.probe, selected.file.name) : null
  const engine = planned && "job" in planned && batch.caps ? chooseEditPath(planned.job as EditJob, [selected!.probe!], batch.caps) : batch.caps ? formatPath(options.format, batch.caps) : null
  const preset = (SPEED_PRESETS as readonly number[]).includes(speed) ? String(speed) : "custom"

  return (
    <VideoToolLayout
      route={route}
      aside={
        <SettingsPanel icon={<Timer className="size-5" aria-hidden="true" />} title="Speed">
          <Segmented
            label="Speed"
            value={preset}
            columns={4}
            options={SPEED_PRESETS.map((value) => ({ value: String(value), label: `${value}×` }))}
            onChange={(value) => setOptions({ speed: Number(value) })}
          />
          <NumberField label="Custom speed" value={speed} min={MIN_SPEED} max={MAX_SPEED} step={0.05} suffix="×" onChange={(value) => value !== undefined && setOptions({ speed: clampSpeed(value) })} />
          <Segmented<SpeedOptions["audio"]> label="Sound" value={options.audio} options={[{ value: "keep", label: "Keep pitch" }, { value: "mute", label: "Mute" }]} onChange={(audio) => setOptions({ audio })} />
          <Segmented<SpeedOptions["format"]> label="Save as" value={options.format} options={(["mp4", "webm"] as const).map((value) => {
            const path = batch.caps ? formatPath(value, batch.caps).path : "webcodecs"
            return { value, label: value === "mp4" ? "MP4" : "WebM", disabled: !path, title: path ? undefined : "This browser can’t make this format" }
          })} onChange={(format) => setOptions({ format })} />
          <Note>
            <span data-testid="speed-summary">
              {selected?.probe ? <>{selected.file.name}: {formatTime(selected.probe.duration, { tenths: true })} → {formatTime(selected.probe.duration / speed, { tenths: true })} at {speedLabel(speed)}. </> : null}
              {options.audio === "keep" ? "The sound is time-stretched, so voices keep their pitch." : "The sound is left out."}
              {speed < 1 ? " Slow motion repeats frames; it doesn’t invent new ones." : speed > 1 ? " Frames are dropped to keep the original frame rate." : ""}
            </span>
          </Note>
          {engine && <EngineNote {...engine} />}
          <BatchActions batch={batch} verb="Change speed of" workingVerb="Changing speed of" zipName="speed-changed-videos.zip" disabled={!batch.caps} onRun={() => void batch.run((item) => speedJob(options, item.probe, item.file.name))} />
        </SettingsPanel>
      }
    >
      <VideoFilesPanel batch={batch} heading="Videos to speed up or slow down" detail={detail} workingLabel="Changing speed" result={(item) => item.output && <ResultVideo file={item.output} caption={detail(item)} />} />
    </VideoToolLayout>
  )
}
