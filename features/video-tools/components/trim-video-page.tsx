"use client"

import * as React from "react"
import { FlipHorizontal2, FlipVertical2, RotateCcw, RotateCw, Scissors } from "lucide-react"

import { labelClass, Note, NumberField, Segmented } from "@/components/media-tools/controls"
import type { EditJob, QuarterTurn, Rect } from "@/lib/media/model/edit-types"
import { formatBytes, formatTime } from "@/lib/media/model/formats"
import { applyAspect, ASPECT_PRESETS, ASPECT_RATIO, clampRect, fullRect, planFrame, type AspectPreset } from "@/lib/media/model/geometry"
import { clampRange } from "@/lib/media/model/timing"
import type { MediaProbe } from "@/lib/media/model/types"
import { chooseEditPath, outputFps } from "@/lib/media/model/video-edit"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { useToolMemory } from "@/lib/workspace/tool-memory"
import { cn } from "@/lib/utils"

import { useVideoBatch, type VideoBatch, type VideoItem } from "../hooks/use-video-batch"
import { TRIM_DEFAULTS, trimCutAvailability, trimJob, trimLayout, trimSize, type TrimOptions } from "../model/edit-jobs"
import { formatPath } from "../model/jobs"
import { CropOverlay, EditStage, FramePreview, ResultVideo, seek, Timeline } from "./edit-stage"
import { BatchActions, EngineNote, SettingsPanel, VideoFilesPanel, VideoToolLayout } from "./video-tool-ui"

function detail(item: VideoItem) {
  if (!item.output || !item.edited) return null
  const { width, height, duration, cut, start } = item.edited
  return (
    <>
      {width}×{height} · {formatTime(duration, { tenths: true })} · <span className="font-medium text-foreground">{formatBytes(item.output.size)}</span>
      {cut === "keyframe" && <> · copied from the keyframe at {formatTime(start, { tenths: true })}</>}
    </>
  )
}

const turn = (rotate: QuarterTurn, by: 90 | -90) => (((rotate + by + 360) % 360) as QuarterTurn)

function TrimEditor({ item, batch, options, videoRef }: { item: VideoItem & { probe: MediaProbe }; batch: VideoBatch; options: TrimOptions; videoRef: React.RefObject<HTMLVideoElement | null> }) {
  const video = item.probe.video!
  const size = { width: video.width, height: video.height }
  const duration = item.probe.duration
  const range = clampRange(item.range, duration)
  const [time, setTime] = React.useState(0)
  const crop = item.crop ?? fullRect(size)
  const layout = trimLayout(item.probe, item.crop, options)
  const plan = planFrame(size, layout ?? { width: size.width, height: size.height, fit: "fill" })

  // Playing stops at the out point.
  const onTime = React.useCallback((now: number) => {
    setTime(now)
    const player = videoRef.current
    if (player && !player.paused && now >= range.end) { player.pause(); player.currentTime = range.end }
  }, [range.end, videoRef, setTime])

  const togglePlay = () => {
    const player = videoRef.current
    if (!player) return
    if (!player.paused) return player.pause()
    if (player.currentTime >= range.end - 0.05 || player.currentTime < range.start) player.currentTime = range.start
    void player.play().catch(() => undefined)
  }

  return (
    <div className="space-y-3">
      <div className="grid items-start gap-3 @2xl:grid-cols-[minmax(0,1fr)_auto]">
        <EditStage
          file={item.file}
          size={size}
          label={`Preview of ${item.file.name}`}
          videoRef={videoRef}
          onTime={onTime}
          overlay={<CropOverlay size={size} crop={crop} ratio={ASPECT_RATIO[options.aspect]} disabled={batch.running} onChange={(rect) => { batch.patch(item.id, { crop: rect }); batch.reset(item.id) }} />}
        />
        {layout && <FramePreview videoRef={videoRef} plan={plan} label="Preview of the cropped, turned output" time={time} />}
      </div>
      <div className="rounded-2xl border border-border bg-card/60 p-3">
        <Timeline
          duration={duration}
          fps={outputFps(video.fps)}
          time={time}
          onSeek={(next) => { seek(videoRef, next); setTime(next) }}
          onTogglePlay={togglePlay}
          range={range}
          disabled={batch.running}
          onRange={(next) => { batch.patch(item.id, { range: next }); batch.reset(item.id) }}
        />
        <div className="mt-3 grid gap-3 @lg:grid-cols-2">
          <div className="min-w-0">
            <NumberField label="In (seconds)" value={range.start} min={0} max={Math.max(0, range.end - 0.1)} step={0.01} onChange={(start) => { batch.patch(item.id, { range: { start: start ?? 0, end: range.end } }); batch.reset(item.id) }} />
            <button type="button" disabled={batch.running} onClick={() => { batch.patch(item.id, { range: { start: Math.min(time, range.end - 0.1), end: range.end } }); batch.reset(item.id) }} className="mt-1.5 text-[11px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">Set in at playhead</button>
          </div>
          <div className="min-w-0">
            <NumberField label="Out (seconds)" value={range.end} min={0.1} max={duration} step={0.01} onChange={(end) => { batch.patch(item.id, { range: { start: range.start, end: end ?? duration } }); batch.reset(item.id) }} />
            <button type="button" disabled={batch.running} onClick={() => { batch.patch(item.id, { range: { start: range.start, end: Math.max(time, range.start + 0.1) } }); batch.reset(item.id) }} className="mt-1.5 text-[11px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">Set out at playhead</button>
          </div>
        </div>
        <p className="mt-2 text-[11px] text-muted-foreground" data-testid="trim-range">Keeping {formatTime(range.start, { tenths: true })} – {formatTime(range.end, { tenths: true })} · {(range.end - range.start).toFixed(2)} s of {formatTime(duration, { tenths: true })}</p>
      </div>
    </div>
  )
}

function CropFields({ item, batch, aspect }: { item: VideoItem & { probe: MediaProbe }; batch: VideoBatch; aspect: AspectPreset }) {
  const size = { width: item.probe.video!.width, height: item.probe.video!.height }
  const crop = item.crop ?? fullRect(size)
  const set = (change: Partial<Rect>) => {
    const next = clampRect({ ...crop, ...change }, size)
    batch.patch(item.id, { crop: applyAspect(next, aspect === "free" || change.x !== undefined || change.y !== undefined ? null : ASPECT_RATIO[aspect], size) })
    batch.reset(item.id)
  }
  return (
    <fieldset disabled={batch.running} className="grid grid-cols-2 gap-2">
      <legend className={cn(labelClass, "mb-2")}>Crop of {item.file.name} (pixels)</legend>
      <NumberField label="X" value={crop.x} min={0} max={size.width} onChange={(x) => set({ x: x ?? 0 })} />
      <NumberField label="Y" value={crop.y} min={0} max={size.height} onChange={(y) => set({ y: y ?? 0 })} />
      <NumberField label="Width" value={crop.width} min={16} max={size.width} onChange={(width) => width && set({ width })} />
      <NumberField label="Height" value={crop.height} min={16} max={size.height} onChange={(height) => height && set({ height })} />
      <button type="button" onClick={() => { batch.patch(item.id, { crop: undefined }); batch.reset(item.id) }} className="col-span-2 justify-self-start text-[11px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">Reset crop</button>
    </fieldset>
  )
}

function IconToggle({ label, pressed, onClick, children }: { label: string; pressed?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} aria-pressed={pressed} onClick={onClick} className={cn("flex h-9 items-center justify-center rounded-xl border text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring", pressed ? "border-primary/40 bg-primary/10 text-foreground" : "border-border bg-background/30")}>
      {children}
    </button>
  )
}

export function TrimVideoPage({ route }: { route: WorkspaceRoute }) {
  const batch = useVideoBatch("trim")
  const videoRef = React.useRef<HTMLVideoElement | null>(null)
  const [options, setOptionsState] = useToolMemory<TrimOptions>("video-trim:options", TRIM_DEFAULTS)
  const setOptions = (change: Partial<TrimOptions>) => {
    setOptionsState((current) => ({ ...current, ...change }))
    batch.reset()
  }
  const selected = batch.selected?.probe?.video ? (batch.selected as VideoItem & { probe: MediaProbe }) : null
  const setAspect = (aspect: AspectPreset) => {
    setOptions({ aspect })
    const ratio = ASPECT_RATIO[aspect]
    if (selected && ratio) {
      const size = { width: selected.probe.video!.width, height: selected.probe.video!.height }
      batch.patch(selected.id, { crop: applyAspect(selected.crop ?? fullRect(size), ratio, size) })
    }
  }
  const cut = selected ? trimCutAvailability(selected.probe, selected.crop, options) : { ok: true as const }
  const planned = selected ? trimJob(options, selected.probe, selected.range, selected.crop, selected.file.name) : null
  const engine = planned && "job" in planned && batch.caps ? chooseEditPath(planned.job as EditJob, [selected!.probe], batch.caps) : batch.caps ? formatPath(options.format, batch.caps) : null
  const out = selected ? trimSize(selected.probe, selected.crop, options) : null
  const range = selected ? clampRange(selected.range, selected.probe.duration) : null

  return (
    <VideoToolLayout
      route={route}
      aside={
        <SettingsPanel icon={<Scissors className="size-5" aria-hidden="true" />} title="Trim & crop">
          <Segmented<AspectPreset> label="Crop shape" value={options.aspect} options={ASPECT_PRESETS} onChange={setAspect} columns={5} />
          {selected && <CropFields item={selected} batch={batch} aspect={options.aspect} />}
          <div>
            <p className={labelClass}>Turn and flip</p>
            <div className="mt-2 grid grid-cols-4 gap-1.5">
              <IconToggle label="Rotate left" onClick={() => setOptions({ rotate: turn(options.rotate, -90) })}><RotateCcw className="size-4" aria-hidden="true" /></IconToggle>
              <IconToggle label="Rotate right" onClick={() => setOptions({ rotate: turn(options.rotate, 90) })}><RotateCw className="size-4" aria-hidden="true" /></IconToggle>
              <IconToggle label="Flip horizontally" pressed={options.flipH} onClick={() => setOptions({ flipH: !options.flipH })}><FlipHorizontal2 className="size-4" aria-hidden="true" /></IconToggle>
              <IconToggle label="Flip vertically" pressed={options.flipV} onClick={() => setOptions({ flipV: !options.flipV })}><FlipVertical2 className="size-4" aria-hidden="true" /></IconToggle>
            </div>
            <p className="mt-1.5 text-[10px] text-muted-foreground" data-testid="turn-state">Turned {options.rotate}°{options.flipH ? " · flipped left–right" : ""}{options.flipV ? " · flipped upside down" : ""}</p>
          </div>
          <Segmented<TrimOptions["format"]> label="Save as" value={options.format} options={(["mp4", "webm"] as const).map((value) => {
            const path = batch.caps ? formatPath(value, batch.caps).path : "webcodecs"
            return { value, label: value === "mp4" ? "MP4" : "WebM", disabled: !path, title: path ? undefined : "This browser can’t make this format" }
          })} onChange={(format) => setOptions({ format })} />
          <Segmented<TrimOptions["cut"]>
            label="Cut"
            value={cut.ok ? options.cut : "exact"}
            options={[{ value: "exact", label: "Exact (re-encode)" }, { value: "keyframe", label: "Fast (keyframes)", disabled: !cut.ok, title: cut.ok ? undefined : cut.reason }]}
            onChange={(value) => setOptions({ cut: value })}
          />
          <Note>
            <span data-testid="trim-summary">
              {selected && out && range ? <>Output {out.width}×{out.height}, {(range.end - range.start).toFixed(2)} s. </> : null}
              {!cut.ok
                ? <>Exact cut: every frame is re-encoded, so it starts and ends on the frame you chose. A fast cut isn’t possible here: {cut.reason.charAt(0).toLowerCase() + cut.reason.slice(1)}</>
                : options.cut === "keyframe"
                  ? <>Fast cut: the original frames are copied with no quality loss, so it has to start on a keyframe; it starts at the last keyframe at or before your in point, which can be a little earlier.</>
                  : <>Exact cut: every frame is re-encoded, so it starts and ends on the frame you chose.</>}
            </span>
          </Note>
          <p className="text-[10px] leading-4 text-muted-foreground">The crop and in/out are set for each video; turning, flipping and the format apply to all of them.</p>
          {engine && <EngineNote {...engine} />}
          <BatchActions batch={batch} verb="Export" workingVerb="Exporting" zipName="trimmed-videos.zip" disabled={!batch.caps} onRun={() => void batch.run((item) => {
              // A file that can't be cut on keyframes is cut exactly; its result says which it got.
              const fast = options.cut === "keyframe" && trimCutAvailability(item.probe, item.crop, options).ok
              return trimJob({ ...options, cut: fast ? "keyframe" : "exact" }, item.probe, item.range, item.crop, item.file.name)
            })} />
        </SettingsPanel>
      }
    >
      <VideoFilesPanel
        batch={batch}
        heading="Videos to trim and crop"
        detail={detail}
        workingLabel="Exporting"
        playerRef={videoRef}
        preview={(item) => <TrimEditor item={item as VideoItem & { probe: MediaProbe }} batch={batch} options={options} videoRef={videoRef} />}
        result={(item) => item.output && <ResultVideo file={item.output} caption={detail(item)} />}
      />
    </VideoToolLayout>
  )
}
