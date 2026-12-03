"use client"

import * as React from "react"
import { Copy, Eye, EyeOff, Film, Lock, LockOpen, Minus, Music, Plus, Scissors, SquareSplitHorizontal, Trash2, Volume2, VolumeX, X } from "lucide-react"

import { cn } from "@/lib/utils"

import {
  addClip, addTrack, clipEnd, createMediaClip, findClip, moveClip, projectDuration, removeTrack, trackFor, trackTakes, trimEnd, trimStart, updateTrack,
  type Clip, type Track, type VideoProject,
} from "../model/document"
import { SNAP_PX, snapMove, snapPoints, snapTime } from "../model/snapping"
import { clampZoom, DEFAULT_ZOOM, pxToTime, rulerLabel, rulerTicks, timeToPx, zoomAround, zoomToFit } from "../model/timeline-scale"
import type { VideoEditor } from "../hooks/use-video-editor"
import type { PreviewPlayer } from "../lib/preview-player"

/** The drag type for media dragged from the bin. */
export const MEDIA_DRAG = "application/x-hellyeah-media"

// Lane and ruler heights are CSS variables set on the timeline: taller below the editor's @4xl width, where every
// control is a 40px touch target, and compact once the panels sit side by side.
const SIZES = "[--lane:64px] [--ruler:40px] @4xl:[--lane:48px] @4xl:[--ruler:28px]"

const noop = () => () => undefined
const zero = () => 0

/** The playhead time, re-rendering only what reads it. */
export function usePlayhead(player: PreviewPlayer | null) {
  return React.useSyncExternalStore(player?.subscribe ?? noop, player?.getTime ?? zero, zero)
}

export function usePlaying(player: PreviewPlayer | null) {
  return React.useSyncExternalStore(player?.subscribe ?? noop, player?.getRate ?? zero, zero) !== 0
}

const KIND_STYLE: Record<Clip["kind"], string> = {
  video: "border-sky-500/60 bg-sky-500/20 text-sky-950 dark:text-sky-100",
  image: "border-amber-500/60 bg-amber-500/20 text-amber-950 dark:text-amber-100",
  text: "border-violet-500/60 bg-violet-500/20 text-violet-950 dark:text-violet-100",
  audio: "border-emerald-500/60 bg-emerald-500/20 text-emerald-950 dark:text-emerald-100",
}

export function clipLabel(doc: VideoProject, clip: Clip) {
  return clip.kind === "text" ? clip.text.split("\n")[0] || "Title" : doc.assets[clip.assetId]?.name ?? "Missing file"
}

type Drag = {
  kind: "move" | "start" | "end"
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
    <div
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      aria-label={`${label}, ${clip.start.toFixed(2)} to ${clipEnd(clip).toFixed(2)} seconds`}
      data-clip-id={clip.id}
      data-clip-name={label}
      data-start={clip.start.toFixed(3)}
      data-duration={clip.duration.toFixed(3)}
      data-transition={clip.transition ? `${clip.transition.kind}:${clip.transition.duration}` : undefined}
      onPointerDown={(event) => onPointerDown(event, clip, "move")}
      className={cn(
        "absolute top-1 bottom-1 flex touch-none items-center overflow-hidden rounded-md border text-[10px] leading-3 outline-none select-none focus-visible:ring-2 focus-visible:ring-ring",
        KIND_STYLE[clip.kind],
        selected && "ring-2 ring-primary",
        locked ? "cursor-not-allowed opacity-70" : "cursor-grab active:cursor-grabbing",
      )}
      style={{ left: timeToPx(clip.start, zoom), width }}
    >
      {clip.transition && (
        <span className="absolute inset-y-0 left-0 flex w-3 items-center justify-center bg-foreground/25 text-[8px]" title={`${clip.transition.kind === "dip" ? "Dip to black" : "Crossfade"}, ${clip.transition.duration} s`} aria-hidden="true">⧓</span>
      )}
      <span className={cn("min-w-0 truncate px-2", clip.transition && "pl-4")}>{label}</span>
      {!locked && width > 18 && (
        <>
          <span aria-hidden="true" data-trim="start" onPointerDown={(event) => { event.stopPropagation(); onPointerDown(event, clip, "start") }} className="absolute inset-y-0 left-0 w-2 cursor-ew-resize bg-foreground/0 hover:bg-foreground/30" />
          <span aria-hidden="true" data-trim="end" onPointerDown={(event) => { event.stopPropagation(); onPointerDown(event, clip, "end") }} className="absolute inset-y-0 right-0 w-2 cursor-ew-resize bg-foreground/0 hover:bg-foreground/30" />
        </>
      )}
    </div>
  )
})

function Playhead({ player, zoom, follow }: { player: PreviewPlayer | null; zoom: number; follow: (x: number) => void }) {
  const time = usePlayhead(player)
  const playing = usePlaying(player)
  const x = timeToPx(time, zoom)
  React.useEffect(() => { if (playing) follow(x) }, [x, playing, follow])
  return (
    <div className="pointer-events-none absolute top-0 bottom-0 z-20 w-px bg-red-500" style={{ left: x }} data-testid="playhead" data-time={time.toFixed(3)}>
      <span className="absolute -top-0 -left-[5px] block size-[11px] rotate-45 rounded-[2px] bg-red-500" />
    </div>
  )
}

/**
 * The ruler is also the playhead's slider: click or drag it, or focus it and use the arrow keys (a frame, or a second
 * with Shift), Home and End, which the editor's shortcuts handle.
 */
function Ruler({ player, duration, zoom, from, to, onScrub }: { player: PreviewPlayer | null; duration: number; zoom: number; from: number; to: number; onScrub: (event: React.PointerEvent<HTMLDivElement>) => void }) {
  const time = usePlayhead(player)
  return (
    <div
      className="sticky top-0 z-10 cursor-text border-b border-border bg-card outline-none touch-none select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      style={{ height: "var(--ruler)" }}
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
    >
      <RulerTicks zoom={zoom} from={from} to={to} />
    </div>
  )
}

const RulerTicks = React.memo(function RulerTicks({ zoom, from, to }: { zoom: number; from: number; to: number }) {
  const { major, ticks } = rulerTicks(from, to, zoom)
  return ticks.map((tick) => (
    <span key={tick.time} className={cn("absolute bottom-0 w-px bg-border", tick.major ? "h-3 bg-muted-foreground/50" : "h-1.5")} style={{ left: timeToPx(tick.time, zoom) }}>
      {tick.major && <span className="absolute -top-3.5 left-1 text-[9px] whitespace-nowrap text-muted-foreground tabular-nums">{rulerLabel(tick.time, major)}</span>}
    </span>
  ))
})

function TrackHeader({ track, canRemove, onChange, onRemove }: { track: Track; canRemove: boolean; onChange: (change: Partial<Track>) => void; onRemove: () => void }) {
  const button = "flex size-10 shrink-0 items-center @4xl:size-5 justify-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-pressed:text-primary"
  return (
    <div className="flex flex-col justify-center border-b border-border px-1.5" style={{ height: "var(--lane)" }} data-track-header={track.name}>
      <span className="flex min-w-0 items-center gap-1 px-0.5" title={track.name}>
        {track.kind === "video" ? <Film className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" /> : <Music className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />}
        <span className="min-w-0 truncate text-[10px] font-medium">{track.name}</span>
      </span>
      <span className="flex items-center @4xl:gap-0.5">
      <button type="button" className={button} aria-pressed={track.muted} aria-label={`${track.muted ? "Unmute" : "Mute"} ${track.name}`} title={track.muted ? "Unmute" : "Mute"} onClick={() => onChange({ muted: !track.muted })}>
        {track.muted ? <VolumeX className="size-3" aria-hidden="true" /> : <Volume2 className="size-3" aria-hidden="true" />}
      </button>
      {track.kind === "video" && (
        <button type="button" className={button} aria-pressed={track.hidden} aria-label={`${track.hidden ? "Show" : "Hide"} ${track.name}`} title={track.hidden ? "Show" : "Hide"} onClick={() => onChange({ hidden: !track.hidden })}>
          {track.hidden ? <EyeOff className="size-3" aria-hidden="true" /> : <Eye className="size-3" aria-hidden="true" />}
        </button>
      )}
      <button type="button" className={button} aria-pressed={track.locked} aria-label={`${track.locked ? "Unlock" : "Lock"} ${track.name}`} title={track.locked ? "Unlock" : "Lock"} onClick={() => onChange({ locked: !track.locked })}>
        {track.locked ? <Lock className="size-3" aria-hidden="true" /> : <LockOpen className="size-3" aria-hidden="true" />}
      </button>
      {canRemove && (
        <button type="button" className={button} aria-label={`Remove ${track.name}`} title="Remove track" onClick={onRemove}><X className="size-3" aria-hidden="true" /></button>
      )}
      </span>
    </div>
  )
}

export type TimelineActions = { split: () => void; remove: (ripple: boolean) => void; duplicate: () => void }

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
  const contentWidth = Math.max(view.width, timeToPx(duration + 30, zoom))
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

  // Ctrl/⌘ + wheel zooms around the pointer; the browser's page zoom is left alone elsewhere.
  React.useEffect(() => {
    const element = scroller.current
    if (!element) return
    const onWheel = (event: WheelEvent) => {
      if (!(event.ctrlKey || event.metaKey)) return
      event.preventDefault()
      const anchor = event.clientX - element.getBoundingClientRect().left
      setZoom((current) => {
        const next = zoomAround(current, current * Math.exp(-event.deltaY / 300), element.scrollLeft, anchor)
        requestAnimationFrame(() => { element.scrollLeft = next.scrollLeft })
        return next.zoom
      })
    }
    element.addEventListener("wheel", onWheel, { passive: false })
    return () => element.removeEventListener("wheel", onWheel)
  }, [])

  // Keeps the playhead in view while playing.
  const follow = React.useCallback((x: number) => {
    const element = scroller.current
    if (element && (x > element.scrollLeft + element.clientWidth - 24 || x < element.scrollLeft)) element.scrollLeft = Math.max(0, x - 24)
  }, [])

  const zoomBy = (factor: number) => {
    const element = scroller.current
    if (!element) return setZoom((current) => clampZoom(current * factor))
    const playhead = timeToPx(player?.time ?? 0, zoom) - element.scrollLeft
    const anchor = playhead >= 0 && playhead <= element.clientWidth ? playhead : element.clientWidth / 2
    const next = zoomAround(zoom, zoom * factor, element.scrollLeft, anchor)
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
    drag.current = { kind, clipId: clip.id, pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, base: doc, grab: pxToTime(event.clientX - left, zoom) - clip.start, moved: false, last: null }
  }, [doc, select, zoom])

  React.useEffect(() => {
    const onMove = (event: PointerEvent) => {
      const current = drag.current
      if (!current || event.pointerId !== current.pointerId) return
      if (!current.moved && Math.hypot(event.clientX - current.startX, event.clientY - current.startY) < 3) return
      current.moved = true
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

  const visibleFrom = pxToTime(view.left, zoom)
  const visibleTo = pxToTime(view.left + view.width, zoom)
  const kinds = { video: doc.tracks.filter((track) => track.kind === "video").length, audio: doc.tracks.filter((track) => track.kind === "audio").length }
  const tool = "flex h-10 min-w-10 shrink-0 items-center justify-center gap-1 rounded-lg px-2 @4xl:h-7 @4xl:min-w-0 text-[11px] font-medium text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-30"
  const selectedLocked = selectedId ? findClip(doc, selectedId)?.track.locked : true

  return (
    <section className={cn("flex min-w-0 flex-col border-t border-border bg-card/30", SIZES)} aria-label="Timeline">
      <div className="flex flex-wrap items-center gap-0.5 border-b border-border px-2 py-1" role="toolbar" aria-label="Timeline tools">
        <button type="button" className={tool} onClick={actions.split} title="Split at the playhead (S)" aria-keyshortcuts="S"><Scissors className="size-3.5" aria-hidden="true" /> Split</button>
        <button type="button" className={tool} onClick={() => actions.remove(false)} disabled={!selectedId || selectedLocked} title="Delete the clip (Delete)" aria-keyshortcuts="Delete"><Trash2 className="size-3.5" aria-hidden="true" /> Delete</button>
        <button type="button" className={tool} onClick={() => actions.remove(true)} disabled={!selectedId || selectedLocked} title="Delete and close the gap (Shift Delete)" aria-keyshortcuts="Shift+Delete"><SquareSplitHorizontal className="size-3.5" aria-hidden="true" /> Ripple delete</button>
        <button type="button" className={tool} onClick={actions.duplicate} disabled={!selectedId || selectedLocked} title="Duplicate (Ctrl D)" aria-keyshortcuts="Control+D"><Copy className="size-3.5" aria-hidden="true" /> Duplicate</button>
        <span className="mx-1 h-4 w-px bg-border" aria-hidden="true" />
        <button type="button" className={tool} onClick={() => commit(addTrack(doc, "video"))} title="Add a video track"><Plus className="size-3.5" aria-hidden="true" /> Video track</button>
        <button type="button" className={tool} onClick={() => commit(addTrack(doc, "audio"))} title="Add an audio track"><Plus className="size-3.5" aria-hidden="true" /> Audio track</button>
        <div className="ml-auto flex items-center gap-0.5">
          <span className="hidden px-1 text-[10px] text-muted-foreground @3xl:inline">Hold Alt to drag without snapping</span>
          <button type="button" className={tool} onClick={() => zoomBy(1 / 1.5)} aria-label="Zoom out"><Minus className="size-3.5" aria-hidden="true" /></button>
          <span className="w-12 text-center text-[10px] text-muted-foreground tabular-nums" data-testid="timeline-zoom">{Math.round(zoom)} px/s</span>
          <button type="button" className={tool} onClick={() => zoomBy(1.5)} aria-label="Zoom in"><Plus className="size-3.5" aria-hidden="true" /></button>
          <button type="button" className={tool} onClick={() => { const element = scroller.current; setZoom(zoomToFit(duration || 10, element?.clientWidth ?? 800)); if (element) element.scrollLeft = 0 }}>Fit</button>
        </div>
      </div>
      <div className="flex min-w-0">
        <div className="w-[176px] shrink-0 border-r border-border bg-card/60 @4xl:w-[150px]">
          <div className="border-b border-border" style={{ height: "var(--ruler)" }} />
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
        <div ref={scroller} className="relative min-w-0 flex-1 overflow-x-auto overflow-y-hidden" onScroll={(event) => setView({ left: event.currentTarget.scrollLeft, width: event.currentTarget.clientWidth })} data-testid="timeline-scroller" data-zoom={zoom}>
          <div ref={content} className="relative" style={{ width: contentWidth }}>
            <Ruler player={player} duration={duration} zoom={zoom} from={visibleFrom} to={visibleTo} onScrub={scrub} />
            {doc.tracks.map((track) => (
              <div
                key={track.id}
                className={cn("relative border-b border-border", track.kind === "audio" ? "bg-emerald-500/[0.03]" : "bg-background/40", track.locked && "bg-[repeating-linear-gradient(135deg,transparent,transparent_6px,var(--color-border)_6px,var(--color-border)_7px)]", track.hidden && "opacity-50")}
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
                {track.clips.map((clip) => (
                  <ClipBlock key={clip.id} clip={clip} label={clipLabel(doc, clip)} zoom={zoom} selected={clip.id === selectedId} locked={track.locked} onPointerDown={onClipPointerDown} />
                ))}
              </div>
            ))}
            {guide !== null && <div className="pointer-events-none absolute top-0 bottom-0 z-10 w-px bg-primary" style={{ left: timeToPx(guide, zoom) }} data-testid="snap-guide" />}
            <Playhead player={player} zoom={zoom} follow={follow} />
          </div>
        </div>
      </div>
    </section>
  )
}
