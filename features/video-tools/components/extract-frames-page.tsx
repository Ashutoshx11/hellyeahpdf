"use client"

import * as React from "react"
import { Download, Images } from "lucide-react"

import { labelClass, NumberField, Segmented, Slider } from "@/components/media-tools/controls"
import { formatBytes, formatTime } from "@/lib/media/model/formats"
import { frameCount, MAX_FRAMES } from "@/lib/media/model/timing"
import type { FrameFormat } from "@/lib/media/model/types"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { useToolMemory } from "@/lib/workspace/tool-memory"

import { useVideoBatch, type VideoBatch, type VideoFrame, type VideoItem } from "../hooks/use-video-batch"
import { FRAMES_DEFAULTS, framesJob, type FramesOptions } from "../model/jobs"
import { BatchActions, SettingsPanel, useBlobSource, VideoFilesPanel, VideoToolLayout } from "./video-tool-ui"

function detail(item: VideoItem) {
  const frames = item.frames ?? []
  if (!frames.length) return null
  const total = frames.reduce((sum, frame) => sum + frame.file.size, 0)
  return <>{frames.length} frame{frames.length === 1 ? "" : "s"} · {frames[0].width}×{frames[0].height} · <span className="font-medium text-foreground">{formatBytes(total)}</span></>
}

function FrameThumb({ frame, onDownload }: { frame: VideoFrame; onDownload: () => void }) {
  const ref = useBlobSource<HTMLImageElement>(frame.file)
  return (
    <li className="group relative overflow-hidden rounded-xl border border-border bg-muted/40" data-frame-time={frame.time}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a local blob, not something next/image can optimise */}
      <img ref={ref} alt={`Frame at ${formatTime(frame.time, { tenths: true })}`} decoding="async" className="aspect-video w-full object-cover" />
      <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1.5 py-0.5 font-mono text-[11px] text-white">{formatTime(frame.time, { tenths: true })}</span>
      <button type="button" aria-label={`Download ${frame.file.name}`} title={`Download ${frame.file.name}`} onClick={onDownload} className="absolute top-1 right-1 flex size-7 items-center justify-center rounded-lg bg-black/60 text-white hover:bg-black/80">
        <Download className="size-3.5" aria-hidden="true" />
      </button>
    </li>
  )
}

function FramesResult({ item, batch }: { item: VideoItem; batch: VideoBatch }) {
  const frames = item.frames ?? []
  const base = item.file.name.replace(/\.[^.]+$/, "")
  return (
    <div className="space-y-2 rounded-2xl border border-border bg-card/60 p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[12px]/[16px] font-medium">{frames.length} frame{frames.length === 1 ? "" : "s"} from {item.file.name}</p>
        {frames.length > 1 && <button type="button" onClick={() => void batch.downloadZip(frames.map((frame) => frame.file), `${base}-frames.zip`)} className="text-[11px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">Download these as ZIP</button>}
      </div>
      <ul className="grid max-h-[360px] grid-cols-2 gap-2 overflow-y-auto @lg:grid-cols-3 @3xl:grid-cols-4" aria-label="Extracted frames">
        {frames.map((frame) => <FrameThumb key={frame.file.name} frame={frame} onDownload={() => batch.download(frame.file)} />)}
      </ul>
    </div>
  )
}

function Scrubber({ item, batch, playerRef }: { item: VideoItem; batch: VideoBatch; playerRef: React.RefObject<HTMLVideoElement | null> }) {
  const duration = item.probe?.duration ?? 0
  const at = Math.min(item.at ?? 0, duration)
  const set = (time: number) => {
    batch.patch(item.id, { at: time })
    batch.reset(item.id)
  }
  return (
    <div className="rounded-2xl border border-border bg-card/60 p-3">
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor="frame-scrubber" className={labelClass}>Frame at</label>
        <span className="font-mono text-[11px] tabular-nums">{formatTime(at, { tenths: true })}</span>
      </div>
      <input
        id="frame-scrubber"
        type="range"
        min={0}
        max={Math.max(0.01, duration - 0.01)}
        step={0.01}
        value={at}
        disabled={batch.running}
        onChange={(event) => {
          const time = Number(event.target.value)
          set(time)
          if (playerRef.current) playerRef.current.currentTime = time
        }}
        className="mt-2.5 w-full accent-foreground"
      />
      <button type="button" disabled={batch.running} onClick={() => set(Math.round((playerRef.current?.currentTime ?? 0) * 100) / 100)} className="mt-1 text-[11px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">Use the player’s position</button>
    </div>
  )
}

export function ExtractFramesPage({ route }: { route: WorkspaceRoute }) {
  const batch = useVideoBatch("frames")
  const playerRef = React.useRef<HTMLVideoElement | null>(null)
  const [options, setOptionsState] = useToolMemory<FramesOptions>("video-frames:options", FRAMES_DEFAULTS)
  const setOptions = (change: Partial<FramesOptions>) => {
    setOptionsState((current) => ({ ...current, ...change }))
    batch.reset()
  }
  const [webp, setWebp] = React.useState(true)
  React.useEffect(() => {
    // Safari's canvas quietly saves PNG when asked for WebP; only offer formats that really come out.
    const canvas = Object.assign(document.createElement("canvas"), { width: 2, height: 2 })
    canvas.toBlob((blob) => setWebp(blob?.type === "image/webp"), "image/webp", 0.8)
  }, [])
  const duration = batch.selected?.probe?.duration ?? 0
  const count = duration ? frameCount(options.mode, options.mode === "count" ? options.count : options.interval, { start: 0, end: duration }) : null

  return (
    <VideoToolLayout
      route={route}
      aside={
        <SettingsPanel icon={<Images className="size-5" aria-hidden="true" />} title="Frames">
          <Segmented<FramesOptions["mode"]> label="Take" value={options.mode} options={[{ value: "interval", label: "Every N sec" }, { value: "count", label: "N frames" }, { value: "single", label: "One frame" }]} onChange={(mode) => setOptions({ mode })} />
          {options.mode === "interval" && <NumberField label="Seconds between frames" value={options.interval} min={0.1} max={3600} step={0.1} suffix="s" onChange={(interval) => setOptions({ interval: interval ?? FRAMES_DEFAULTS.interval })} />}
          {options.mode === "count" && <NumberField label="Number of frames" value={options.count} min={1} max={MAX_FRAMES} suffix="frames" onChange={(value) => setOptions({ count: value ?? FRAMES_DEFAULTS.count })} />}
          {options.mode === "single" && <p className="text-[11px] leading-5 text-muted-foreground">Pick the moment with the slider under the player.</p>}
          <Segmented<FrameFormat> label="Save as" value={options.format} options={[{ value: "png", label: "PNG" }, { value: "jpeg", label: "JPG" }, { value: "webp", label: "WebP", disabled: !webp, title: webp ? undefined : "This browser can’t save WebP images" }]} onChange={(format) => setOptions({ format })} />
          {options.format !== "png" && <Slider label="Quality" value={options.quality} min={40} max={100} suffix="%" onChange={(quality) => setOptions({ quality })} />}
          {count !== null && <p className="text-[11px] text-muted-foreground" data-testid="frame-count">{count} frame{count === 1 ? "" : "s"} from the selected video{options.mode === "interval" && count >= MAX_FRAMES ? ` (the most in one go)` : ""}.</p>}
          <BatchActions batch={batch} verb="Extract frames from" workingVerb="Extracting frames from" zipName="frames.zip" onRun={() => void batch.run((item) => framesJob(options, item.probe, item.at))} />
        </SettingsPanel>
      }
    >
      <VideoFilesPanel
        batch={batch}
        heading="Videos to take frames from"
        detail={detail}
        workingLabel="Extracting"
        playerRef={playerRef}
        controls={(item) => options.mode === "single" && <Scrubber item={item} batch={batch} playerRef={playerRef} />}
        result={(item) => <FramesResult item={item} batch={batch} />}
      />
    </VideoToolLayout>
  )
}
