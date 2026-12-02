"use client"

import * as React from "react"
import { RefreshCw } from "lucide-react"

import { Note, Segmented } from "@/components/media-tools/controls"
import { formatBytes } from "@/lib/media/model/formats"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { useToolMemory } from "@/lib/workspace/tool-memory"

import { useVideoBatch, type VideoItem } from "../hooks/use-video-batch"
import { CONVERT_DEFAULTS, convertJob, formatPath, type ConvertOptions } from "../model/jobs"
import { BatchActions, EngineNote, SettingsPanel, VideoFilesPanel, VideoToolLayout } from "./video-tool-ui"

function detail(item: VideoItem) {
  if (!item.output) return null
  return <>{item.output.name} · <span className="font-medium text-foreground">{formatBytes(item.output.size)}</span></>
}

export function ConvertVideoPage({ route }: { route: WorkspaceRoute }) {
  const batch = useVideoBatch("convert")
  const [options, setOptionsState] = useToolMemory<ConvertOptions>("video-convert:options", CONVERT_DEFAULTS)
  const setOptions = (change: Partial<ConvertOptions>) => {
    setOptionsState((current) => ({ ...current, ...change }))
    batch.reset()
  }
  const engine = batch.caps ? formatPath(options.format, batch.caps) : null

  return (
    <VideoToolLayout
      route={route}
      aside={
        <SettingsPanel icon={<RefreshCw className="size-5" aria-hidden="true" />} title="Conversion">
          <Segmented<ConvertOptions["format"]>
            label="Convert to"
            value={options.format}
            options={(["mp4", "webm"] as const).map((value) => {
              const path = batch.caps ? formatPath(value, batch.caps).path : "webcodecs"
              return { value, label: value === "mp4" ? "MP4 (H.264)" : "WebM (VP9)", disabled: !path, title: path ? undefined : "This browser can’t make this format" }
            })}
            onChange={(format) => setOptions({ format })}
          />
          <Note>{options.format === "mp4"
            ? "MP4 plays everywhere: phones, TVs, editors and every browser. Video that’s already H.264 (most MOV files) is copied without re-encoding."
            : "WebM with VP9 and Opus is smaller for the same quality and plays in every current browser."}</Note>
          {engine && <EngineNote {...engine} />}
          <BatchActions batch={batch} verb="Convert" workingVerb="Converting" zipName="converted-videos.zip" disabled={!batch.caps} onRun={() => void batch.run((item) => convertJob(options, item.probe, item.file.name))} />
        </SettingsPanel>
      }
    >
      <VideoFilesPanel batch={batch} heading="Videos to convert" detail={detail} workingLabel="Converting" />
    </VideoToolLayout>
  )
}
