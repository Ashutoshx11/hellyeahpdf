"use client"

import * as React from "react"
import { Minimize2 } from "lucide-react"

import { NumberField, Note, Segmented, Toggle } from "@/components/media-tools/controls"
import { PRESETS, type CompressPreset } from "@/lib/media/model/bitrate"
import { formatBytes, sizeChange } from "@/lib/media/model/formats"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { useToolMemory } from "@/lib/workspace/tool-memory"

import { useVideoBatch, type VideoItem } from "../hooks/use-video-batch"
import { COMPRESS_DEFAULTS, compressJob, formatPath, type CompressOptions, type ResolutionCap } from "../model/jobs"
import { BatchActions, EngineNote, SettingsPanel, VideoFilesPanel, VideoToolLayout } from "./video-tool-ui"

function detail(item: VideoItem) {
  if (!item.output) return null
  if (item.keptOriginal) return <>Already well compressed, so the original is kept ({formatBytes(item.file.size)}).</>
  return <>{formatBytes(item.file.size)} → <span className="font-medium text-foreground">{formatBytes(item.output.size)}</span> ({sizeChange(item.file.size, item.output.size)})</>
}

const PRESET_HINT: Record<CompressPreset, string> = {
  smaller: "Smaller gives the smallest file; fine detail and fast motion get softer.",
  balanced: "Balanced looks close to the original at a fraction of the size.",
  high: "High quality keeps fine detail; the file stays bigger than with Balanced.",
}

export function CompressVideoPage({ route }: { route: WorkspaceRoute }) {
  const batch = useVideoBatch("compress")
  const [options, setOptionsState] = useToolMemory<CompressOptions>("video-compress:options", COMPRESS_DEFAULTS)
  const setOptions = (change: Partial<CompressOptions>) => {
    setOptionsState((current) => ({ ...current, ...change }))
    batch.reset()
  }
  const done = batch.finished
  const before = done.reduce((sum, item) => sum + item.file.size, 0)
  const after = done.reduce((sum, item) => sum + item.output!.size, 0)
  const engine = batch.caps ? formatPath(batch.caps.videoEncode.includes("avc") || !batch.caps.videoEncode.includes("vp9") ? "mp4" : "webm", batch.caps) : null

  return (
    <VideoToolLayout
      route={route}
      aside={
        <SettingsPanel icon={<Minimize2 className="size-5" aria-hidden="true" />} title="Compression">
          <Segmented label="Aim for" value={options.mode} options={[{ value: "preset", label: "Quality" }, { value: "size", label: "File size" }]} onChange={(mode) => setOptions({ mode })} />
          {options.mode === "preset" ? (
            <Segmented<CompressPreset> label="Quality" value={options.preset} options={(Object.keys(PRESETS) as CompressPreset[]).map((value) => ({ value, label: PRESETS[value].label }))} onChange={(preset) => setOptions({ preset })} />
          ) : (
            <NumberField label="Target size" value={options.targetMb} min={0.5} max={10_000} step={0.5} suffix="MB" onChange={(targetMb) => setOptions({ targetMb: targetMb ?? COMPRESS_DEFAULTS.targetMb })} />
          )}
          <Segmented<ResolutionCap>
            label="Max resolution"
            value={options.resolution}
            options={[{ value: "keep", label: "Keep" }, { value: "1080", label: "1080p" }, { value: "720", label: "720p" }, { value: "480", label: "480p" }]}
            onChange={(resolution) => setOptions({ resolution })}
          />
          <Toggle label="Remove audio" description="Drop the soundtrack for a smaller, silent video." checked={options.removeAudio} onChange={(removeAudio) => setOptions({ removeAudio })} />
          <Note>{options.mode === "size"
            ? "The bitrate is worked out from the length so the file lands just under the target. Very small targets look blocky."
            : `${PRESET_HINT[options.preset]} Videos are saved as MP4 (WebM stays WebM).`}</Note>
          {engine && <EngineNote {...engine} />}
          <BatchActions
            batch={batch}
            verb="Compress"
            workingVerb="Compressing"
            zipName="compressed-videos.zip"
            disabled={!batch.caps}
            onRun={() => void batch.run(
              (item) => compressJob(options, item.probe, batch.caps!, item.file.name),
              (item, result, name) => {
                if (result.kind !== "transcode") return {}
                // Bigger than before (an already efficient file): keep the original instead.
                if (result.blob.size >= item.file.size) return { output: item.file, keptOriginal: true }
                return { output: new File([result.blob], name, { type: result.blob.type }) }
              },
            )}
            summary={done.length > 0 && (
              <p className="rounded-xl border border-border bg-background/30 px-3 py-2.5 text-[11px] leading-5 text-muted-foreground" data-testid="compress-total">
                Total {formatBytes(before)} → <span className="font-medium text-foreground">{formatBytes(after)}</span> ({sizeChange(before, after)}) for {done.length} video{done.length === 1 ? "" : "s"}
              </p>
            )}
          />
        </SettingsPanel>
      }
    >
      <VideoFilesPanel batch={batch} heading="Videos to compress" detail={detail} workingLabel="Compressing" />
    </VideoToolLayout>
  )
}
