"use client"

import * as React from "react"
import { Clapperboard } from "lucide-react"

import { Note, NumberField, Segmented } from "@/components/media-tools/controls"
import { formatBytes, formatTime } from "@/lib/media/model/formats"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { useToolMemory } from "@/lib/workspace/tool-memory"

import { useVideoBatch, type VideoItem } from "../hooks/use-video-batch"
import { clampLoops, loopJob, MAX_LOOPS, type LoopOptions } from "../model/edit-jobs"
import { formatPath } from "../model/jobs"
import { ResultVideo } from "./edit-stage"
import { BatchActions, EngineNote, SettingsPanel, useBlobSource, VideoFilesPanel, VideoToolLayout } from "./video-tool-ui"

const DEFAULTS: LoopOptions = { times: 1, format: "mp4" }

const GIF_ACCEPT = { types: "image/gif,.gif", hint: "Animated GIFs, as many as you like.", noun: "GIF" } as const

function detail(item: VideoItem) {
  if (!item.output || !item.edited) return null
  return <>{item.edited.width} × {item.edited.height} · {formatTime(item.edited.duration, { tenths: true })} · <span className="font-medium text-foreground">{formatBytes(item.output.size)}</span>{item.file.size ? ` (GIF was ${formatBytes(item.file.size)})` : ""}</>
}

function GifPreview({ file }: { file: File }) {
  const ref = useBlobSource<HTMLImageElement>(file)
  // eslint-disable-next-line @next/next/no-img-element -- a local blob, not something next/image can optimise
  return <img ref={ref} alt={`Preview of ${file.name}`} className="mx-auto block max-h-72 max-w-full rounded-2xl border border-border bg-[conic-gradient(var(--muted)_25%,transparent_0_50%,var(--muted)_0_75%,transparent_0)] bg-[length:16px_16px]" />
}

export function GifToVideoPage({ route }: { route: WorkspaceRoute }) {
  const batch = useVideoBatch("gif-video", { reject: (probe) => (probe.video ? undefined : "This file has no picture.") })
  const [options, setOptionsState] = useToolMemory<LoopOptions>("video-gif-video:options", DEFAULTS)
  const setOptions = (change: Partial<LoopOptions>) => {
    setOptionsState((current) => ({ ...current, ...change }))
    batch.reset()
  }
  const times = clampLoops(options.times)
  // GIFs are always read by ffmpeg, whatever the browser can encode.
  const engine = batch.caps ? { path: batch.caps.webassembly ? "ffmpeg" as const : null, reason: batch.caps.webassembly ? "GIFs are read with ffmpeg, which downloads once." : "This browser can’t run the WebAssembly engine that reads GIFs." } : null

  return (
    <VideoToolLayout
      route={route}
      aside={
        <SettingsPanel icon={<Clapperboard className="size-5" aria-hidden="true" />} title="GIF to video">
          <Segmented<LoopOptions["format"]> label="Save as" value={options.format} options={(["mp4", "webm"] as const).map((value) => {
            const path = batch.caps ? formatPath(value, batch.caps).path : "webcodecs"
            return { value, label: value === "mp4" ? "MP4 (H.264)" : "WebM (VP9)", disabled: !path, title: path ? undefined : "This browser can’t make this format" }
          })} onChange={(format) => setOptions({ format })} />
          <NumberField label="Play the GIF" value={times} min={1} max={MAX_LOOPS} suffix="×" onChange={(value) => value !== undefined && setOptions({ times: clampLoops(value) })} />
          <Note>
            Videos are usually many times smaller than the same GIF, and X, Instagram and WhatsApp take them where they
            don’t take GIFs. A GIF has no sound, so neither does the video. Transparent parts become black.
          </Note>
          {engine && <EngineNote {...engine} />}
          <BatchActions batch={batch} noun="GIF" verb="Convert" workingVerb="Converting" zipName="gif-videos.zip" disabled={!batch.caps} onRun={() => void batch.run((item) => loopJob(options, item.file, item.probe, times > 1 ? `${times}x` : ""))} />
        </SettingsPanel>
      }
    >
      <VideoFilesPanel
        batch={batch}
        heading="GIFs to convert"
        accept={GIF_ACCEPT}
        detail={detail}
        workingLabel="Converting"
        preview={(item) => <GifPreview file={item.file} />}
        result={(item) => item.output && <ResultVideo file={item.output} caption={detail(item)} />}
      />
    </VideoToolLayout>
  )
}
