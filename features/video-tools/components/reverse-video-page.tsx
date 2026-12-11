"use client"

import * as React from "react"
import { History } from "lucide-react"

import { Note, Segmented } from "@/components/media-tools/controls"
import type { EditJob } from "@/lib/media/model/edit-types"
import { formatBytes, formatTime } from "@/lib/media/model/formats"
import { chooseEditPath } from "@/lib/media/model/video-edit"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { useToolMemory } from "@/lib/workspace/tool-memory"

import { useVideoBatch, type VideoItem } from "../hooks/use-video-batch"
import { REVERSE_DEFAULTS, reverseJob, type ReverseOptions } from "../model/edit-jobs"
import { formatPath } from "../model/jobs"
import { ResultVideo } from "./edit-stage"
import { BatchActions, EngineNote, SettingsPanel, VideoFilesPanel, VideoToolLayout } from "./video-tool-ui"

function detail(item: VideoItem) {
  if (!item.output || !item.edited) return null
  return <>Reversed · {formatTime(item.edited.duration, { tenths: true })} · <span className="font-medium text-foreground">{formatBytes(item.output.size)}</span></>
}

export function ReverseVideoPage({ route }: { route: WorkspaceRoute }) {
  const batch = useVideoBatch("reverse")
  const [options, setOptionsState] = useToolMemory<ReverseOptions>("video-reverse:options", REVERSE_DEFAULTS)
  const setOptions = (change: Partial<ReverseOptions>) => {
    setOptionsState((current) => ({ ...current, ...change }))
    batch.reset()
  }
  const selected = batch.selected?.probe ? batch.selected : null
  const planned = selected?.probe ? reverseJob(options, selected.probe, selected.file.name) : null
  const engine = planned && "job" in planned && batch.caps ? chooseEditPath(planned.job as EditJob, [selected!.probe!], batch.caps) : batch.caps ? formatPath(options.format, batch.caps) : null

  return (
    <VideoToolLayout
      route={route}
      aside={
        <SettingsPanel icon={<History className="size-5" aria-hidden="true" />} title="Reverse">
          <Segmented<ReverseOptions["audio"]> label="Sound" value={options.audio} options={[{ value: "reverse", label: "Play backwards" }, { value: "mute", label: "Mute" }]} onChange={(audio) => setOptions({ audio })} />
          <Segmented<ReverseOptions["format"]> label="Save as" value={options.format} options={(["mp4", "webm"] as const).map((value) => {
            const path = batch.caps ? formatPath(value, batch.caps).path : "webcodecs"
            return { value, label: value === "mp4" ? "MP4" : "WebM", disabled: !path, title: path ? undefined : "This browser can’t make this format" }
          })} onChange={(format) => setOptions({ format })} />
          <Note>
            The whole video plays from its last frame to its first, at the same size and frame rate. Reversing takes
            about twice as long as a normal edit: the clip is prepared first, then read backwards.
            {planned && "error" in planned ? <span className="mt-1 block text-destructive">{planned.error}</span> : null}
          </Note>
          {engine && <EngineNote {...engine} />}
          <BatchActions batch={batch} verb="Reverse" workingVerb="Reversing" zipName="reversed-videos.zip" disabled={!batch.caps} onRun={() => void batch.run((item) => reverseJob(options, item.probe, item.file.name))} />
        </SettingsPanel>
      }
    >
      <VideoFilesPanel batch={batch} heading="Videos to reverse" detail={detail} workingLabel="Reversing" result={(item) => item.output && <ResultVideo file={item.output} caption={detail(item)} />} />
    </VideoToolLayout>
  )
}
