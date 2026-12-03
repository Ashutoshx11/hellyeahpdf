"use client"

import * as React from "react"
import { ChevronLeft, ChevronRight, Copy, Eye, EyeOff, ImageIcon, ListMusic, ListVideo, Lock, LockOpen, Pause, Play, Plus, Scissors, SkipBack, SkipForward, SquareSplitHorizontal, Trash2, Type, Volume2, VolumeX, X, ZoomIn } from "lucide-react"

import { ClipHandle, ClipLabel, Lane, Playhead as PlayheadLine, Ruler as TimeRuler, SnapGuide, TIMELINE_GUTTER, TimelineClip, ZoomControl, useTimelineZoomGestures, type ClipTone } from "@/components/media-tools/timeline"
import { cn } from "@/lib/utils"

import {
  addClip, addTrack, clipEnd, createMediaClip, findClip, findZoom, moveClip, moveZoom, projectDuration, removeTrack, trackFor, trackTakes, trimEnd,
  trimStart, trimZoomEnd, trimZoomStart, updateTrack, zoomEnd,
  type Clip, type Track, type TransitionKind, type VideoProject, type ZoomRegion,
} from "../model/document"
import { SNAP_PX, snapMove, snapPoints, snapTime } from "../model/snapping"
import { clampZoom, DEFAULT_ZOOM, pxToTime, stepFrames, timecode, timeToPx, zoomAround, zoomToFit, ZOOM_RANGE } from "../model/timeline-scale"
import type { VideoEditor } from "../hooks/use-video-editor"
import type { PreviewPlayer } from "../lib/preview-player"
import { divider, toolButton } from "./ui"
import styles from "./video-editor.module.css"

/** The drag type for media dragged from the bin. */
export const MEDIA_DRAG = "application/x-hellyeah-media"

// Lane and ruler heights are CSS variables set on the timeline: every lane the same height, taller below the editor's
// @4xl width, where the track buttons are 44 px touch targets under the track's name, and compact (one row) once the
// panels sit side by side.
const SIZES = "[--lane:64px] [--ruler:40px] @4xl:[--lane:40px] @4xl:[--ruler:36px]"
/** Space before time zero (see the shared timeline parts). */
const GUTTER = TIMELINE_GUTTER

const noop = () => () => undefined
const zero = () => 0

/** The playhead time, re-rendering only what reads it. */
export function usePlayhead(player: PreviewPlayer | null) {
  return React.useSyncExternalStore(player?.subscribe ?? noop, player?.getTime ?? zero, zero)
}

export function usePlaying(player: PreviewPlayer | null) {
  return React.useSyncExternalStore(player?.subscribe ?? noop, player?.getRate ?? zero, zero) !== 0
}

/** One hue per lane kind (video.module.css): pictures on video tracks, titles, sound, and the Zoom lane. */
const KIND_TONE: Record<Clip["kind"], ClipTone> = { video: "mint", image: "mint", text: "violet", audio: "mint" }
const KIND_COLOR: Record<Clip["kind"], string> = { video: "var(--ve-video)", image: "var(--ve-video)", text: "var(--ve-title)", audio: "var(--ve-audio)" }

export function clipLabel(doc: VideoProject, clip: Clip) {
  return clip.kind === "text" ? clip.text.split("\n")[0] || "Title" : doc.assets[clip.assetId]?.name ?? "Missing file"
}

export const TRANSITION_NAMES: Record<TransitionKind, string> = { crossfade: "Crossfade", dip: "Dip to black", zoom: "Zoom through" }
export const EASING_NAMES = { linear: "Linear", ease: "Ease", smooth: "Smooth", spring: "Spring" } as const

/** A zoom region's name on the timeline and in labels. */
export const zoomLabel = (zoom: ZoomRegion) => `${zoom.depth.toFixed(1).replace(/\.0$/, "")}× zoom`

type Drag = {
  kind: "move" | "start" | "end"
  /** What's dragged: a clip on a track, or a region on the Zoom lane. */
  target: "clip" | "zoom"
  clipId: string
  pointerId: number
  startX: number
  startY: number
  base: VideoProject
  /** Seconds from the clip's start to where it was grabbed. */
  grab: number
  moved: boolean
  last: VideoProject | null
}

const ClipBlock = React.memo(function ClipBlock({ clip, label, zoom, selected, locked, onPointerDown }: {
  clip: Clip
  label: string
  zoom: number
  selected: boolean
  locked: boolean
  onPointerDown: (event: React.PointerEvent, clip: Clip, kind: Drag["kind"]) => void
}) {
  const width = Math.max(4, timeToPx(clip.duration, zoom))
  return (
    <TimelineClip
      role="button"
      tabIndex={0}
      tone={KIND_TONE[clip.kind]}
      left={timeToPx(clip.start, zoom)}
      width={width}
      selected={selected}
      locked={locked}
      aria-label={`${label}, ${clip.start.toFixed(2)} to ${clipEnd(clip).toFixed(2)} seconds`}
      data-clip-id={clip.id}
      data-clip-name={label}
      data-start={clip.start.toFixed(3)}
      data-duration={clip.duration.toFixed(3)}
      data-transition={clip.transition ? `${clip.transition.kind}:${clip.transition.duration}` : undefined}
      onPointerDown={(event) => onPointerDown(event, clip, "move")}
      className="flex items-center"
      style={{ "--clip": KIND_COLOR[clip.kind] } as React.CSSProperties}
    >
      {clip.transition && (
        <span
          className="absolute inset-y-0 left-0 w-3 bg-[linear-gradient(90deg,color-mix(in_oklab,var(--timeline-ink)_28%,transparent),transparent)]"
          title={`${TRANSITION_NAMES[clip.transition.kind]}, ${clip.transition.duration} s`}
          aria-hidden="true"
        />
      )}
      <ClipLabel className={cn("flex items-center gap-1", clip.transition && "pl-3.5")}>
        {clip.kind === "image" && <ImageIcon className="size-3 shrink-0 opacity-70" aria-hidden="true" />}
        {clip.kind === "text" && <Type className="size-3 shrink-0 opacity-70" aria-hidden="true" />}
        <span className="min-w-0 truncate">{label}</span>
      </ClipLabel>
      {clip.kind !== "text" && clip.motion.filter((key) => key.time >= 0 && key.time <= clip.duration).map((key) => (
        <span
          key={key.time}
          aria-hidden="true"
          data-keyframe={key.time}
          className="pointer-events-none absolute bottom-1 size-[7px] -translate-x-1/2 rotate-45 rounded-[1.5px] bg-[var(--timeline-ink)] opacity-50"
          style={{ left: Math.min(width - 4, Math.max(4, timeToPx(key.time, zoom))) }}
        />
      ))}
      {!locked && width > 18 && (
        <>
          <ClipHandle edge="start" data-trim="start" onPointerDown={(event) => { event.stopPropagation(); onPointerDown(event, clip, "start") }} />
          <ClipHandle edge="end" data-trim="end" onPointerDown={(event) => { event.stopPropagation(); onPointerDown(event, clip, "end") }} />
        </>
      )}
    </TimelineClip>
  )
})

const ZoomBlock = React.memo(function ZoomBlock({ region, zoom, selected, onPointerDown }: {
  region: ZoomRegion
  zoom: number
  selected: boolean
  onPointerDown: (event: React.PointerEvent, region: ZoomRegion, kind: Drag["kind"]) => void
}) {
  const width = Math.max(4, timeToPx(region.duration, zoom))
  const label = zoomLabel(region)
  // The eases show as soft ramps at each end, so the hold reads at a glance.
  const ramp = (seconds: number) => Math.min(width / 2, timeToPx(seconds, zoom))
  return (
    <TimelineClip
      role="button"
      tabIndex={0}
      tone="sky"
      left={timeToPx(region.start, zoom)}
      width={width}
      selected={selected}
      aria-label={`${label} at ${Math.round(region.focus.x * 100)}% across, ${Math.round(region.focus.y * 100)}% down, ${region.start.toFixed(2)} to ${zoomEnd(region).toFixed(2)} seconds`}
      data-zoom-id={region.id}
      data-start={region.start.toFixed(3)}
      data-duration={region.duration.toFixed(3)}
      onPointerDown={(event) => onPointerDown(event, region, "move")}
      className="flex items-center"
      style={{ "--clip": "var(--ve-zoom)" } as React.CSSProperties}
    >
      <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-0 bg-[linear-gradient(90deg,color-mix(in_oklab,var(--timeline-ink)_16%,transparent),transparent)]" style={{ width: ramp(region.easeIn) }} />
      <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 bg-[linear-gradient(270deg,color-mix(in_oklab,var(--timeline-ink)_16%,transparent),transparent)]" style={{ width: ramp(region.easeOut) }} />
      <ClipLabel className="flex items-center gap-1"><ZoomIn className="size-3 shrink-0 opacity-70" aria-hidden="true" /><span className="min-w-0 truncate">{label}</span></ClipLabel>
      {width > 18 && (
        <>
          <ClipHandle edge="start" data-trim="start" onPointerDown={(event) => { event.stopPropagation(); onPointerDown(event, region, "start") }} />
          <ClipHandle edge="end" data-trim="end" onPointerDown={(event) => { event.stopPropagation(); onPointerDown(event, region, "end") }} />
        </>
      )}
    </TimelineClip>
  )
})

function Playhead({ player, zoom, follow }: { player: PreviewPlayer | null; zoom: number; follow: (x: number) => void }) {
  const time = usePlayhead(player)
  const playing = usePlaying(player)
  const x = timeToPx(time, zoom)
  React.useEffect(() => { if (playing) follow(x) }, [x, playing, follow])
  return <PlayheadLine x={x} time={time} />
}

/**
 * The ruler is also the playhead's slider: click or drag it, or focus it and use the arrow keys (a frame, or a second
 * with Shift), Home and End, which the editor's shortcuts handle.
 */
function Ruler({ player, duration, zoom, from, to, onScrub }: { player: PreviewPlayer | null; duration: number; zoom: number; from: number; to: number; onScrub: (event: React.PointerEvent<HTMLDivElement>) => void }) {
  const time = usePlayhead(player)
  return (
    <TimeRuler
      zoom={zoom}
      from={from}
      to={to}
      className="sticky top-0 z-10"
      onPointerDown={onScrub}
      onPointerMove={(event) => { if (event.buttons & 1) onScrub(event) }}
      role="slider"
      tabIndex={0}
      aria-label="Playhead"
      aria-description="Click or drag the ruler, or use the arrow keys, to move the playhead"
      aria-valuemin={0}
      aria-valuemax={Math.max(duration, time)}
      aria-valuenow={Number(time.toFixed(2))}
      aria-valuetext={`${time.toFixed(2)} seconds`}
      data-testid="time-ruler"
    />
  )
}

/**
 * A lane's name and buttons, left of the lane. Side by side: one row (a hue dot, the name, then 24 px buttons).
 * Stacked: the name over a row of 44 px buttons.
 */
function LaneHeader({ name, hue, children, testName }: { name: string; hue: string; children: React.ReactNode; testName: string }) {
  return (
    <div className={cn(hue, "flex flex-col justify-center gap-0.5 px-3 @4xl:flex-row @4xl:items-center @4xl:justify-start @4xl:gap-2 @4xl:pr-1.5")} style={{ height: "var(--lane)" }} data-track-header={testName}>
      <span className="flex min-w-0 items-center gap-2 @4xl:flex-1" title={name}>
        <span className={styles.dot} aria-hidden="true" />
        <span className="min-w-0 truncate text-[11px] font-medium text-muted-foreground">{name}</span>
      </span>
      <span className="-ml-3 flex items-center @4xl:ml-0">{children}</span>
    </div>
  )
}

const laneButton = "flex size-11 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-pressed:text-foreground @4xl:size-6"

function TrackHeader({ track, canRemove, onChange, onRemove }: { track: Track; canRemove: boolean; onChange: (change: Partial<Track>) => void; onRemove: () => void }) {
  return (
    <LaneHeader name={track.name} hue={track.kind === "video" ? styles.videoLane : styles.audioLane} testName={track.name}>
      <button type="button" className={laneButton} aria-pressed={track.muted} aria-label={`${track.muted ? "Unmute" : "Mute"} ${track.name}`} title={track.muted ? "Unmute" : "Mute"} onClick={() => onChange({ muted: !track.muted })}>
        {track.muted ? <VolumeX className="size-3" aria-hidden="true" /> : <Volume2 className="size-3" aria-hidden="true" />}
      </button>
      {track.kind === "video" && (
        <button type="button" className={laneButton} aria-pressed={track.hidden} aria-label={`${track.hidden ? "Show" : "Hide"} ${track.name}`} title={track.hidden ? "Show" : "Hide"} onClick={() => onChange({ hidden: !track.hidden })}>
          {track.hidden ? <EyeOff className="size-3" aria-hidden="true" /> : <Eye className="size-3" aria-hidden="true" />}
        </button>
      )}
      <button type="button" className={laneButton} aria-pressed={track.locked} aria-label={`${track.locked ? "Unlock" : "Lock"} ${track.name}`} title={track.locked ? "Unlock" : "Lock"} onClick={() => onChange({ locked: !track.locked })}>
        {track.locked ? <Lock className="size-3" aria-hidden="true" /> : <LockOpen className="size-3" aria-hidden="true" />}
      </button>
      {canRemove
        ? <button type="button" className={laneButton} aria-label={`Remove ${track.name}`} title="Remove track" onClick={onRemove}><X className="size-3" aria-hidden="true" /></button>
        : <span className="hidden size-6 shrink-0 @4xl:block" aria-hidden="true" />}
    </LaneHeader>
  )
}

function ZoomHeader({ onAdd }: { onAdd: () => void }) {
  return (
    <LaneHeader name="Zoom" hue={styles.zoomLane} testName="Zoom">
      <button type="button" className={cn(laneButton, "w-auto gap-1 px-2 text-[11px] @4xl:w-auto @4xl:px-1.5")} onClick={onAdd} aria-label="Add a zoom region at the playhead" title="Add a zoom region at the playhead (Z)" aria-keyshortcuts="Z"><Plus className="size-3" aria-hidden="true" /> Add</button>
    </LaneHeader>
  )
}

/** Play, frame steps, start and end, and where the playhead is. */
function Transport({ player, doc, className }: { player: PreviewPlayer | null; doc: VideoProject; className?: string }) {
  const time = usePlayhead(player)
  const playing = usePlaying(player)
  const duration = projectDuration(doc)
  return (
    <div className={cn("flex min-w-0 items-center gap-0.5", className)} role="group" aria-label="Playback">
      <button type="button" className={toolButton} aria-label="Go to start" title="Start (Home)" onClick={() => player?.seek(0)}><SkipBack className="size-3.5" aria-hidden="true" /></button>
      <button type="button" className={toolButton} aria-label="Previous frame" title="Previous frame (←)" onClick={() => { player?.pause(); player?.seek(stepFrames(player?.time ?? 0, doc.fps, -1)) }}><ChevronLeft className="size-4" aria-hidden="true" /></button>
      <button type="button" className="mx-1 flex size-11 shrink-0 items-center justify-center rounded-full bg-foreground text-background outline-none transition-transform hover:scale-105 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card disabled:opacity-30 disabled:hover:scale-100 @4xl:size-8"
        aria-label={playing ? "Pause" : "Play"} title={playing ? "Pause (Space or K)" : "Play (Space or L)"} disabled={duration <= 0} onClick={() => player?.toggle()} data-testid="play-toggle">
        {playing ? <Pause className="size-3.5" fill="currentColor" aria-hidden="true" /> : <Play className="ml-0.5 size-3.5" fill="currentColor" aria-hidden="true" />}
      </button>
      <button type="button" className={toolButton} aria-label="Next frame" title="Next frame (→)" onClick={() => { player?.pause(); player?.seek(stepFrames(player?.time ?? 0, doc.fps, 1)) }}><ChevronRight className="size-4" aria-hidden="true" /></button>
      <button type="button" className={toolButton} aria-label="Go to end" title="End (End)" onClick={() => player?.seek(duration)}><SkipForward className="size-3.5" aria-hidden="true" /></button>
      <span className="pl-2 font-mono text-[11px] whitespace-nowrap text-muted-foreground tabular-nums">
        <span className="text-foreground" data-testid="timecode">{timecode(time, doc.fps)}</span> / {timecode(duration, doc.fps)}
      </span>
    </div>
  )
}

export type TimelineActions = { split: () => void; remove: (ripple: boolean) => void; duplicate: () => void; addZoom: (at?: number) => void }

export function Timeline({ editor, doc, player, actions, onNotice }: {
  editor: VideoEditor
  doc: VideoProject
  player: PreviewPlayer | null
  actions: TimelineActions
  onNotice: (text: string) => void
}) {
  const [zoom, setZoom] = React.useState(DEFAULT_ZOOM)
  const [view, setView] = React.useState({ left: 0, width: 800 })
  const [guide, setGuide] = React.useState<number | null>(null)
  const scroller = React.useRef<HTMLDivElement>(null)
  const content = React.useRef<HTMLDivElement>(null)
  const drag = React.useRef<Drag | null>(null)
  const duration = projectDuration(doc)
  const contentWidth = Math.max(view.width - GUTTER, timeToPx(duration + 30, zoom))
  const selectedId = editor.selectedId
  const { commit, preview, select } = editor

  React.useEffect(() => {
    const element = scroller.current
    if (!element) return
    const update = () => setView({ left: element.scrollLeft, width: element.clientWidth })
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  // Ctrl/⌘ + wheel (or a pinch) zooms around the pointer; the browser's page zoom is left alone elsewhere.
  useTimelineZoomGestures(scroller, (factor, clientX) => {
    const element = scroller.current
    if (!element) return
    const anchor = clientX - element.getBoundingClientRect().left - GUTTER
    setZoom((current) => {
      const next = zoomAround(current, current * factor, element.scrollLeft, anchor)
      requestAnimationFrame(() => { element.scrollLeft = next.scrollLeft })
      return next.zoom
    })
  })

  // Keeps the playhead in view while playing.
  const follow = React.useCallback((x: number) => {
    const element = scroller.current
    if (element && (x + GUTTER > element.scrollLeft + element.clientWidth - 24 || x + GUTTER < element.scrollLeft)) element.scrollLeft = Math.max(0, x - 24)
  }, [])

  // Buttons and the slider zoom around the playhead when it's in view, else around the middle.
  const zoomTo = (target: number) => {
    const element = scroller.current
    if (!element) return setZoom(clampZoom(target))
    const playhead = timeToPx(player?.time ?? 0, zoom) + GUTTER - element.scrollLeft
    const anchor = (playhead >= 0 && playhead <= element.clientWidth ? playhead : element.clientWidth / 2) - GUTTER
    const next = zoomAround(zoom, target, element.scrollLeft, anchor)
    setZoom(next.zoom)
    requestAnimationFrame(() => { element.scrollLeft = next.scrollLeft })
  }

  const timeAt = (clientX: number) => pxToTime(clientX - (content.current?.getBoundingClientRect().left ?? 0), zoom)
  const trackAt = (clientY: number) => {
    const lanes = [...(content.current?.querySelectorAll<HTMLElement>("[data-track-id]") ?? [])]
    if (!lanes.length) return doc.tracks[0]
    const top = lanes[0].getBoundingClientRect().top
    const index = Math.floor((clientY - top) / lanes[0].offsetHeight)
    return doc.tracks[Math.max(0, Math.min(doc.tracks.length - 1, index))]
  }

  const onClipPointerDown = React.useCallback((event: React.PointerEvent, clip: Clip, kind: Drag["kind"]) => {
    if (event.button !== 0) return
    select(clip.id)
    // The clip takes the focus (so Delete, S and the arrows act on it), even from a text field.
    ;(event.target as HTMLElement).closest<HTMLElement>("[data-clip-id]")?.focus({ preventScroll: true })
    const found = findClip(doc, clip.id)
    if (!found || found.track.locked) return
    event.preventDefault()
    ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
    const left = content.current?.getBoundingClientRect().left ?? 0
    drag.current = { kind, target: "clip", clipId: clip.id, pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, base: doc, grab: pxToTime(event.clientX - left, zoom) - clip.start, moved: false, last: null }
  }, [doc, select, zoom])

  const onZoomPointerDown = React.useCallback((event: React.PointerEvent, region: ZoomRegion, kind: Drag["kind"]) => {
    if (event.button !== 0) return
    select(region.id)
    ;(event.target as HTMLElement).closest<HTMLElement>("[data-zoom-id]")?.focus({ preventScroll: true })
    event.preventDefault()
    ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
    const left = content.current?.getBoundingClientRect().left ?? 0
    drag.current = { kind, target: "zoom", clipId: region.id, pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, base: doc, grab: pxToTime(event.clientX - left, zoom) - region.start, moved: false, last: null }
  }, [doc, select, zoom])

  React.useEffect(() => {
    const onMove = (event: PointerEvent) => {
      const current = drag.current
      if (!current || event.pointerId !== current.pointerId) return
      if (!current.moved && Math.hypot(event.clientX - current.startX, event.clientY - current.startY) < 3) return
      current.moved = true
      if (current.target === "zoom") {
        const region = findZoom(current.base, current.clipId)
        if (!region) return
        const time = timeAt(event.clientX)
        const points = event.altKey ? [] : snapPoints(current.base, player?.time ?? null, [current.clipId])
        const threshold = SNAP_PX / zoom
        let next: VideoProject
        let snapped: number | null
        if (current.kind === "move") {
          const moved = snapMove(time - current.grab, region.duration, points, threshold)
          snapped = moved.snapped
          next = moveZoom(current.base, current.clipId, moved.start)
        } else {
          const edge = snapTime(time, points, threshold)
          snapped = edge.snapped
          next = current.kind === "start" ? trimZoomStart(current.base, current.clipId, edge.time) : trimZoomEnd(current.base, current.clipId, edge.time)
        }
        current.last = next
        setGuide(snapped)
        preview(next)
        return
      }
      const found = findClip(current.base, current.clipId)
      if (!found) return
      const time = timeAt(event.clientX)
      const threshold = SNAP_PX / zoom
      const points = event.altKey ? [] : snapPoints(current.base, player?.time ?? null, [current.clipId])
      let next: VideoProject
      let snapped: number | null = null
      if (current.kind === "move") {
        const target = trackAt(event.clientY)
        const moved = snapMove(time - current.grab, found.clip.duration, points, threshold)
        snapped = moved.snapped
        next = moveClip(current.base, current.clipId, moved.start, target && trackTakes(target, found.clip.kind) ? target.id : found.track.id)
      } else {
        const edge = snapTime(time, points, threshold)
        snapped = edge.snapped
        next = current.kind === "start" ? trimStart(current.base, current.clipId, edge.time) : trimEnd(current.base, current.clipId, edge.time)
      }
      current.last = next
      setGuide(snapped)
      preview(next)
    }
    const onUp = (event: PointerEvent) => {
      const current = drag.current
      if (!current || event.pointerId !== current.pointerId) return
      drag.current = null
      setGuide(null)
      if (current.moved && current.last && current.last !== current.base) commit(current.last)
      else preview(null)
    }
    window.addEventListener("pointermove", onMove)
    window.addEventListener("pointerup", onUp)
    window.addEventListener("pointercancel", onUp)
    return () => {
      window.removeEventListener("pointermove", onMove)
      window.removeEventListener("pointerup", onUp)
      window.removeEventListener("pointercancel", onUp)
    }
  })

  const scrub = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.type === "pointerdown") event.currentTarget.setPointerCapture(event.pointerId)
    player?.seek(timeAt(event.clientX))
  }

  function dropMedia(event: React.DragEvent, track: Track) {
    const assetId = event.dataTransfer.getData(MEDIA_DRAG)
    const asset = doc.assets[assetId]
    if (!asset) return
    event.preventDefault()
    const at = event.altKey ? timeAt(event.clientX) : snapTime(timeAt(event.clientX), snapPoints(doc, player?.time ?? null), SNAP_PX / zoom).time
    const clip = createMediaClip(asset, at)
    const target = trackTakes(track, clip.kind) && !track.locked ? track : trackFor(doc, clip.kind)
    const next = target ? addClip(doc, target.id, clip) : null
    if (!next || !target) return onNotice(`There’s no unlocked ${clip.kind === "audio" ? "audio" : "video"} track for “${asset.name}”.`)
    commit(next)
    select(clip.id)
  }

  const visibleFrom = pxToTime(view.left - GUTTER, zoom)
  const visibleTo = pxToTime(view.left + view.width - GUTTER, zoom)
  const kinds = { video: doc.tracks.filter((track) => track.kind === "video").length, audio: doc.tracks.filter((track) => track.kind === "audio").length }
  const selectedLocked = selectedId ? (findZoom(doc, selectedId) ? false : findClip(doc, selectedId)?.track.locked) : true
  /** A timeline tool: its name shows when the timeline is wide enough, else it's an icon with a tooltip. */
  const tool = (label: string, icon: React.ReactNode, run: () => void, title: string, options: { keys?: string; disabled?: boolean } = {}) => (
    <button type="button" className={toolButton} onClick={run} disabled={options.disabled} aria-label={label} title={title} aria-keyshortcuts={options.keys}>
      {icon}<span className="hidden @[88rem]:inline" aria-hidden="true">{label}</span>
    </button>
  )
  /** What an empty lane is for, kept at the left of the visible part of the lane. */
  const hint = (text: string, short: string) => (
    <span className={styles.hint} style={{ left: Math.max(0, view.left - GUTTER) + 12 }}>
      <span className="hidden @xl:inline">{text}</span><span className="@xl:hidden">{short}</span>
    </span>
  )

  return (
    <section className={cn("flex min-w-0 flex-col border-t border-border bg-card", SIZES)} aria-label="Timeline">
      {/* Side by side, one row: edit tools, the transport in the middle, timeline zoom on the right. Stacked: the
          transport first, then the tools in a strip that scrolls sideways, with the zoom beside it. */}
      <div className="flex flex-wrap items-center gap-x-2 border-b border-border px-2 py-1 @4xl:grid @4xl:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
        <Transport player={player} doc={doc} className="order-1 -mx-2 basis-[calc(100%+16px)] border-b border-border px-2 py-1 @4xl:order-none @4xl:mx-0 @4xl:basis-auto @4xl:border-b-0 @4xl:p-0" />
        <div className="order-2 -ml-2 flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto py-1 pr-6 pl-2 [mask-image:linear-gradient(to_right,black_calc(100%-24px),transparent)] [scrollbar-width:none] @4xl:order-first @4xl:ml-0 @4xl:overflow-visible @4xl:p-0 @4xl:[mask-image:none]" role="toolbar" aria-label="Timeline tools">
          {tool("Split", <Scissors className="size-3.5" aria-hidden="true" />, actions.split, "Split at the playhead (S)", { keys: "S" })}
          {tool("Delete", <Trash2 className="size-3.5" aria-hidden="true" />, () => actions.remove(false), "Delete the clip (Delete)", { keys: "Delete", disabled: !selectedId || selectedLocked })}
          {tool("Ripple delete", <SquareSplitHorizontal className="size-3.5" aria-hidden="true" />, () => actions.remove(true), "Delete and close the gap (Shift Delete)", { keys: "Shift+Delete", disabled: !selectedId || selectedLocked })}
          {tool("Duplicate", <Copy className="size-3.5" aria-hidden="true" />, actions.duplicate, "Duplicate (Ctrl D)", { keys: "Control+D", disabled: !selectedId || selectedLocked })}
          {divider}
          {tool("Video track", <ListVideo className="size-3.5" aria-hidden="true" />, () => commit(addTrack(doc, "video")), "Add a video track")}
          {tool("Audio track", <ListMusic className="size-3.5" aria-hidden="true" />, () => commit(addTrack(doc, "audio")), "Add an audio track")}
        </div>
        <ZoomControl
          className="order-2 shrink-0 @4xl:order-none @4xl:justify-self-end"
          zoom={zoom}
          range={ZOOM_RANGE}
          onZoom={zoomTo}
          onFit={() => { const element = scroller.current; setZoom(zoomToFit(duration || 10, (element?.clientWidth ?? 800) - GUTTER)); if (element) element.scrollLeft = 0 }}
          fit="Fit"
          buttonClassName={toolButton}
        />
      </div>
      <div className="flex min-w-0">
        <div className="w-[176px] shrink-0 border-r border-border/70 pb-2 @4xl:w-[168px]">
          <div className="border-b border-border/70" style={{ height: "var(--ruler)" }} />
          <ZoomHeader onAdd={() => actions.addZoom()} />
          {doc.tracks.map((track) => (
            <TrackHeader
              key={track.id}
              track={track}
              canRemove={kinds[track.kind] > 1 && !track.locked}
              onChange={(change) => commit(updateTrack(doc, track.id, change))}
              onRemove={() => {
                if (track.clips.length && !window.confirm(`Remove ${track.name} and its ${track.clips.length} clip${track.clips.length === 1 ? "" : "s"}?`)) return
                commit(removeTrack(doc, track.id))
              }}
            />
          ))}
        </div>
        <div ref={scroller} className="relative min-w-0 flex-1 touch-pan-x touch-pan-y overflow-x-auto overflow-y-hidden pb-2" onScroll={(event) => setView({ left: event.currentTarget.scrollLeft, width: event.currentTarget.clientWidth })} data-testid="timeline-scroller" data-zoom={zoom}>
          <div ref={content} className="relative" style={{ width: contentWidth, marginLeft: GUTTER }}>
            <Ruler player={player} duration={duration} zoom={zoom} from={visibleFrom} to={visibleTo} onScrub={scrub} />
            <Lane
              style={{ height: "var(--lane)" }}
              data-zoom-lane=""
              role="group"
              aria-label="Zoom lane"
              title="Double-click to add a zoom region"
              className={cn(styles.zoomLane, styles.band)}
              onPointerDown={(event) => {
                if (event.target !== event.currentTarget || event.button !== 0) return
                select(null)
                player?.seek(timeAt(event.clientX))
              }}
              onDoubleClick={(event) => { if (event.target === event.currentTarget) actions.addZoom(timeAt(event.clientX)) }}
            >
              {doc.zooms.length ? doc.zooms.map((region) => (
                <ZoomBlock key={region.id} region={region} zoom={zoom} selected={region.id === selectedId} onPointerDown={onZoomPointerDown} />
              )) : hint("Press Z or double-click to zoom in here", "Press Z to zoom in here")}
            </Lane>
            {doc.tracks.map((track) => (
              <Lane
                key={track.id}
                locked={track.locked}
                dimmed={track.hidden}
                className={cn(track.kind === "video" ? styles.videoLane : styles.audioLane, styles.band)}
                style={{ height: "var(--lane)" }}
                data-track-id={track.id}
                data-track-name={track.name}
                onPointerDown={(event) => {
                  if (event.target !== event.currentTarget || event.button !== 0) return
                  select(null)
                  player?.seek(timeAt(event.clientX))
                }}
                onDragOver={(event) => { if (event.dataTransfer.types.includes(MEDIA_DRAG)) { event.preventDefault(); event.dataTransfer.dropEffect = "copy" } }}
                onDrop={(event) => dropMedia(event, track)}
              >
                {track.clips.length ? track.clips.map((clip) => (
                  <ClipBlock key={clip.id} clip={clip} label={clipLabel(doc, clip)} zoom={zoom} selected={clip.id === selectedId} locked={track.locked} onPointerDown={onClipPointerDown} />
                )) : (track.kind === "video" ? hint("Drag a video or image here, or press T for a title", "Drag media here, T for a title") : hint("Drag music or sound here", "Drag sound here"))}
              </Lane>
            ))}
            {guide !== null && <SnapGuide x={timeToPx(guide, zoom)} />}
            <Playhead player={player} zoom={zoom} follow={follow} />
          </div>
        </div>
      </div>
    </section>
  )
}
