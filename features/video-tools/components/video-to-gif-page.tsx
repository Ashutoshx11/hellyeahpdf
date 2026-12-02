"use client"

import * as React from "react"
import { ImagePlay } from "lucide-react"

import { Note, Segmented, Slider, Toggle } from "@/components/media-tools/controls"
import { formatBytes } from "@/lib/media/model/formats"
import { estimateGifBytes, planGif } from "@/lib/media/model/timing"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { useToolMemory } from "@/lib/workspace/tool-memory"

import { useVideoBatch, type VideoItem } from "../hooks/use-video-batch"
import { GIF_DEFAULTS, gifJob, gifRange, type GifToolOptions } from "../model/jobs"
import { BatchActions, RangeFields, SettingsPanel, useBlobSource, VideoFilesPanel, VideoToolLayout } from "./video-tool-ui"

const WIDTHS = [320, 480, 640, 800] as const

function detail(item: VideoItem) {
  if (!item.output || !item.gif) return null
  return <>{item.gif.frames} frames · {item.gif.width}×{item.gif.height} · <span className="font-medium text-foreground">{formatBytes(item.output.size)}</span></>
}

function GifResult({ file }: { file: File }) {
  const ref = useBlobSource<HTMLImageElement>(file)
  return (
    <figure className="rounded-2xl border border-border bg-card/60 p-3">
      {/* eslint-disable-next-line @next/next/no-img-element -- a local blob, not something next/image can optimise */}
      <img ref={ref} alt={`GIF made from the video: ${file.name}`} className="mx-auto max-h-80 max-w-full rounded-lg" />
      <figcaption className="mt-2 text-center text-[11px] text-muted-foreground">Your GIF · {formatBytes(file.size)}</figcaption>
    </figure>
  )
}

export function VideoToGifPage({ route }: { route: WorkspaceRoute }) {
  const batch = useVideoBatch("gif")
  const playerRef = React.useRef<HTMLVideoElement | null>(null)
  const [options, setOptionsState] = useToolMemory<GifToolOptions>("video-gif:options", GIF_DEFAULTS)
  const setOptions = (change: Partial<GifToolOptions>) => {
    setOptionsState((current) => ({ ...current, ...change }))
    batch.reset()
  }
  const selected = batch.selected
  const probe = selected?.probe
  const plan = probe?.video ? planGif({ ...gifRange(selected.range, probe.duration), ...options }, { width: probe.video.width, height: probe.video.height, duration: probe.duration }) : null

  return (
    <VideoToolLayout
      route={route}
      aside={
        <SettingsPanel icon={<ImagePlay className="size-5" aria-hidden="true" />} title="GIF">
          <Slider label="Frames per second" value={options.fps} min={5} max={30} suffix=" fps" onChange={(fps) => setOptions({ fps })} hint="10–15 looks smooth for most clips; more frames make a bigger file." />
          <Segmented label="Width" value={String(options.width)} options={WIDTHS.map((width) => ({ value: String(width), label: `${width}px` }))} onChange={(width) => setOptions({ width: Number(width) })} />
          <Toggle label="Loop forever" description="Off plays the GIF once and stops on the last frame." checked={options.loop} onChange={(loop) => setOptions({ loop })} />
          {plan && ("error" in plan
            ? <p className="rounded-xl border border-destructive/20 bg-destructive/10 px-3 py-2.5 text-[11px] leading-5 text-destructive" role="alert">{plan.error}</p>
            : <Note><span data-testid="gif-estimate">{plan.timestamps.length} frames at {plan.width}×{plan.height}, about {formatBytes(estimateGifBytes(plan))}</span>. Each frame gets its own 256-colour palette.</Note>)}
          <BatchActions batch={batch} verb="Make GIF from" workingVerb="Making GIF from" zipName="gifs.zip" disabled={Boolean(plan && "error" in plan)} onRun={() => void batch.run((item) => gifJob(options, item.probe, item.range, item.file.name))} />
        </SettingsPanel>
      }
    >
      <VideoFilesPanel
        batch={batch}
        heading="Videos to turn into GIFs"
        detail={detail}
        workingLabel="Making GIF"
        playerRef={playerRef}
        controls={(item) => item.probe && (
          <RangeFields
            range={gifRange(item.range, item.probe.duration)}
            duration={item.probe.duration}
            playerRef={playerRef}
            disabled={batch.running}
            onChange={(range) => { batch.patch(item.id, { range }); batch.reset(item.id) }}
          />
        )}
        result={(item) => item.output && <GifResult file={item.output} />}
      />
    </VideoToolLayout>
  )
}
