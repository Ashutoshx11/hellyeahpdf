"use client"

import * as React from "react"
import { CircleAlert, Smartphone } from "lucide-react"

import { labelClass, Note, Segmented } from "@/components/media-tools/controls"
import type { EditJob } from "@/lib/media/model/edit-types"
import { formatBytes, formatTime } from "@/lib/media/model/formats"
import { planFrame } from "@/lib/media/model/geometry"
import type { MediaProbe } from "@/lib/media/model/types"
import { chooseEditPath, outputFps } from "@/lib/media/model/video-edit"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { useToolMemory } from "@/lib/workspace/tool-memory"

import { useVideoBatch, type VideoBatch, type VideoItem } from "../hooks/use-video-batch"
import { estimateEditBytes, SOCIAL_DEFAULTS, SOCIAL_PRESETS, socialJob, socialLayout, socialWarnings, type SocialFit, type SocialOptions, type SocialPresetId } from "../model/edit-jobs"
import { formatPath } from "../model/jobs"
import { EditStage, FocusOverlay, FramePreview, ResultVideo, seek, Timeline } from "./edit-stage"
import { BatchActions, EngineNote, SettingsPanel, VideoFilesPanel, VideoToolLayout } from "./video-tool-ui"

function detail(item: VideoItem) {
  if (!item.output || !item.edited) return null
  return <>{item.edited.width}×{item.edited.height} · {formatTime(item.edited.duration)} · <span className="font-medium text-foreground">{formatBytes(item.output.size)}</span></>
}

function SocialEditor({ item, batch, options, videoRef }: { item: VideoItem & { probe: MediaProbe }; batch: VideoBatch; options: SocialOptions; videoRef: React.RefObject<HTMLVideoElement | null> }) {
  const video = item.probe.video!
  const size = { width: video.width, height: video.height }
  const [time, setTime] = React.useState(0)
  const focus = item.focus ?? { x: 0.5, y: 0.5 }
  const layout = socialLayout(options, focus)
  const plan = planFrame(size, layout)
  const togglePlay = () => {
    const player = videoRef.current
    if (player) void (player.paused ? player.play().catch(() => undefined) : player.pause())
  }
  return (
    <div className="space-y-3">
      <div className="grid items-start gap-3 @2xl:grid-cols-[minmax(0,1fr)_auto]">
        <EditStage
          file={item.file}
          size={size}
          label={`Preview of ${item.file.name}`}
          videoRef={videoRef}
          onTime={setTime}
          overlay={options.fit === "crop" && <FocusOverlay size={size} ratio={layout.width / layout.height} focus={focus} disabled={batch.running} onChange={(next) => { batch.patch(item.id, { focus: next }); batch.reset(item.id) }} />}
        />
        <FramePreview videoRef={videoRef} plan={plan} label={`Preview of the ${SOCIAL_PRESETS[options.preset].label} frame`} time={time} />
      </div>
      <div className="rounded-2xl border border-border bg-card/60 p-3">
        <Timeline duration={item.probe.duration} fps={outputFps(video.fps)} time={time} onSeek={(next) => { seek(videoRef, next); setTime(next) }} onTogglePlay={togglePlay} />
        {options.fit === "crop" && <p className="mt-2 text-[11px] text-muted-foreground">Drag the bright box (or use the arrow keys on it) to choose what stays in the frame.</p>}
      </div>
    </div>
  )
}

export function SocialResizePage({ route }: { route: WorkspaceRoute }) {
  const batch = useVideoBatch("social")
  const videoRef = React.useRef<HTMLVideoElement | null>(null)
  const [options, setOptionsState] = useToolMemory<SocialOptions>("video-social:options", SOCIAL_DEFAULTS)
  const setOptions = (change: Partial<SocialOptions>) => {
    setOptionsState((current) => ({ ...current, ...change }))
    batch.reset()
  }
  const selected = batch.selected?.probe?.video ? (batch.selected as VideoItem & { probe: MediaProbe }) : null
  const preset = SOCIAL_PRESETS[options.preset]
  const planned = selected ? socialJob(options, selected.probe, selected.focus, selected.file.name) : null
  const engine = planned && "job" in planned && batch.caps ? chooseEditPath(planned.job as EditJob, [selected!.probe], batch.caps) : batch.caps ? formatPath(options.format, batch.caps) : null
  const warnings = selected ? socialWarnings(options.preset, selected.probe.duration, estimateEditBytes(preset, outputFps(selected.probe.video!.fps), selected.probe.duration, Boolean(selected.probe.audio))) : []

  return (
    <VideoToolLayout
      route={route}
      aside={
        <SettingsPanel icon={<Smartphone className="size-5" aria-hidden="true" />} title="Social format">
          <Segmented<SocialPresetId>
            label="Format"
            value={options.preset}
            columns={2}
            options={(Object.keys(SOCIAL_PRESETS) as SocialPresetId[]).map((value) => ({ value, label: `${SOCIAL_PRESETS[value].label} · ${SOCIAL_PRESETS[value].detail}` }))}
            onChange={(value) => setOptions({ preset: value })}
          />
          <Segmented<SocialFit> label="Fit" value={options.fit} options={[{ value: "crop", label: "Crop to fill" }, { value: "blur", label: "Blur behind" }, { value: "color", label: "Colour behind" }]} onChange={(fit) => setOptions({ fit })} />
          {options.fit === "color" && (
            <label className="flex items-center justify-between gap-3">
              <span className={labelClass}>Background colour</span>
              <input type="color" value={options.color} onChange={(event) => setOptions({ color: event.target.value })} aria-label="Background colour" className="h-9 w-14 cursor-pointer rounded-lg border border-border bg-background/30 p-1" />
            </label>
          )}
          <Segmented<SocialOptions["format"]> label="Save as" value={options.format} options={(["mp4", "webm"] as const).map((value) => {
            const path = batch.caps ? formatPath(value, batch.caps).path : "webcodecs"
            return { value, label: value === "mp4" ? "MP4" : "WebM", disabled: !path, title: path ? undefined : "This browser can’t make this format" }
          })} onChange={(format) => setOptions({ format })} />
          <Note>
            <span data-testid="social-summary">
              {preset.width}×{preset.height}. {options.fit === "crop" ? "The video is cropped to fill the frame; you choose which part stays." : options.fit === "blur" ? "The whole video fits inside, over a blurred copy of itself." : "The whole video fits inside, on a solid colour."}
              {" "}Instagram and most phones expect MP4.
            </span>
          </Note>
          {warnings.length > 0 && (
            <div className="space-y-1.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-[11px] leading-5 text-foreground" role="status" data-testid="social-warnings">
              {warnings.map((warning) => <p key={warning} className="flex items-start gap-1.5"><CircleAlert className="mt-1 size-3 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />{warning}</p>)}
              <p className="text-[11px] text-muted-foreground">Limits as each platform publishes them; they change, so check before posting.</p>
            </div>
          )}
          {engine && <EngineNote {...engine} />}
          <BatchActions batch={batch} verb="Reframe" workingVerb="Reframing" zipName="social-videos.zip" disabled={!batch.caps} onRun={() => void batch.run((item) => socialJob(options, item.probe, item.focus, item.file.name))} />
        </SettingsPanel>
      }
    >
      <VideoFilesPanel
        batch={batch}
        heading="Videos to reframe"
        detail={detail}
        workingLabel="Reframing"
        playerRef={videoRef}
        preview={(item) => <SocialEditor item={item as VideoItem & { probe: MediaProbe }} batch={batch} options={options} videoRef={videoRef} />}
        result={(item) => item.output && <ResultVideo file={item.output} caption={detail(item)} />}
      />
    </VideoToolLayout>
  )
}
