"use client"

import * as React from "react"
import { AlertTriangle, Flag, LoaderCircle, Mic, Music, Plus, Sparkles, Trash2 } from "lucide-react"

import { ClipHandle, ClipLabel, drawLevels, Lane, Playhead, Ruler, SnapGuide, TIMELINE_GUTTER, TimelineClip, useTimelineZoomGestures, waveformStyle, zoomAroundPoint, type ClipTone } from "@/components/media-tools/timeline"
import { peakSpan } from "@/components/media-tools/waveform-peaks"
import { formatTime } from "@/lib/media/model/formats"
import { cn } from "@/lib/utils"

import styles from "./podcast-editor.module.css"

import {
  clipEnd, clipsOn, dbToGain, moveClip, onGrid, removeTrack, setTrack, snap, snapMove, snapTargets, trimClip,
  type Clip, type PodcastDocument, type Track, type TrackKind,
} from "../model/document"
import type { MediaState, PodcastEditor } from "../hooks/use-podcast-editor"

/** Peaks per second the worker keeps (one per 10 ms). */
const PEAKS_PER_SECOND = 100
// Row and ruler heights. A narrow timeline (phones, tablets) gets taller rows so every track control is a 40px target.
const ROW = 64
const RULER = 32
const NARROW_ROW = 100
const NARROW_RULER = 44
/** Space before time zero (see the shared timeline parts). */
const GUTTER = TIMELINE_GUTTER
/** Pixels between the waveform's samples; the curve is smoothed between them. */
const WAVE_STEP = 3
export const MIN_ZOOM = 0.5
export const MAX_ZOOM = 400

const KIND_ICON: Record<TrackKind, typeof Mic> = { voice: Mic, music: Music, sfx: Sparkles }
/**
 * Each track takes its own calm hue from the timeline family, in order (Host sky, Guest violet, Music amber, …), so
 * tracks are easy to tell apart. Clip text is the timeline's dark ink, which reads on every hue in both themes.
 */
const TRACK_TONES: ClipTone[] = ["sky", "violet", "amber", "mint", "coral"]
export const trackTone = (doc: PodcastDocument, trackId: string): ClipTone => TRACK_TONES[Math.max(0, doc.tracks.findIndex((track) => track.id === trackId)) % TRACK_TONES.length]

type Drag = {
  mode: "move" | "start" | "end"
  clip: Clip
  pointerX: number
  pointerY: number
  moved: boolean
  next: PodcastDocument | null
}

export type TimelineHandle = { zoomTo: (zoom: number) => void; zoomBy: (factor: number) => void; fit: () => void }

type Props = {
  editor: PodcastEditor
  doc: PodcastDocument
  zoom: number
  setZoom: (zoom: number) => void
  snapping: boolean
  onAddAudio: (trackId: string) => void
  onDropFiles: (files: File[], trackId: string, at: number) => void
  onAddTrack: (kind: TrackKind) => void
}

export const Timeline = React.forwardRef<TimelineHandle, Props>(function Timeline({ editor, doc, zoom, setZoom, snapping, onAddAudio, onDropFiles, onAddTrack }, ref) {
  const scroller = React.useRef<HTMLDivElement>(null)
  const [view, setView] = React.useState({ left: 0, width: 800, stacked: false })
  const drag = React.useRef<Drag | null>(null)
  const [guide, setGuide] = React.useState<number | null>(null)
  // Touch-sized rows whenever the editor is stacked (as its other controls are), or the lanes are narrow anyway.
  const narrow = view.stacked || view.width < 560
  const header = narrow ? 152 : 176
  const row = narrow ? NARROW_ROW : ROW
  const ruler = narrow ? NARROW_RULER : RULER
  const laneView = Math.max(1, view.width - header - GUTTER)
  const duration = editor.duration
  const laneWidth = Math.max(laneView, Math.ceil((Math.max(duration, 10) + 30) * zoom))
  const pps = zoom

  React.useEffect(() => {
    const element = scroller.current
    if (!element) return
    // The editor stacks below its `@4xl` container width (56rem), like the rest of its controls.
    const container = element.closest<HTMLElement>(".\\@container")
    const update = () => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
      const stacked = container ? container.clientWidth < 56 * rem : false
      setView({ left: element.scrollLeft, width: element.clientWidth, stacked })
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    if (container) observer.observe(container)
    let frame = 0
    const onScroll = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(update) }
    element.addEventListener("scroll", onScroll, { passive: true })
    return () => {
      observer.disconnect()
      element.removeEventListener("scroll", onScroll)
      cancelAnimationFrame(frame)
    }
  }, [])

  // Zooming keeps the playhead where it is on screen.
  const zoomTo = React.useCallback((next: number) => {
    const element = scroller.current
    const value = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next))
    if (element) {
      const onScreen = editor.playhead * zoom - element.scrollLeft
      requestAnimationFrame(() => { element.scrollLeft = Math.max(0, editor.playhead * value - onScreen) })
    }
    setZoom(value)
  }, [editor.playhead, zoom, setZoom])

  React.useImperativeHandle(ref, () => ({
    zoomTo,
    zoomBy: (factor) => zoomTo(zoom * factor),
    fit: () => {
      const element = scroller.current
      setZoom(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, (laneView - 24) / Math.max(1, duration || 10))))
      if (element) element.scrollLeft = 0
    },
  }), [zoomTo, zoom, setZoom, laneView, duration])

  // Ctrl/⌘ + wheel (or a pinch) zooms around the pointer. The latest zoom is kept here so a burst of wheel events
  // within one frame builds on each other.
  const latestZoom = React.useRef(zoom)
  React.useEffect(() => { latestZoom.current = zoom }, [zoom])
  useTimelineZoomGestures(scroller, (factor, clientX) => {
    const element = scroller.current
    if (!element) return
    const current = latestZoom.current
    const target = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, current * factor))
    const next = zoomAroundPoint(current, target, element.scrollLeft, clientX - element.getBoundingClientRect().left - header - GUTTER)
    latestZoom.current = next.zoom
    setZoom(next.zoom)
    requestAnimationFrame(() => { element.scrollLeft = next.scrollLeft })
  })

  // While playing, the view follows the playhead.
  React.useEffect(() => {
    const element = scroller.current
    if (!editor.playing || !element) return
    const x = editor.playhead * pps
    const visible = element.scrollLeft - GUTTER
    if (x < visible || x > visible + laneView - 40) element.scrollLeft = Math.max(0, x + GUTTER - 40)
  }, [editor.playhead, editor.playing, pps, laneView])

  const present = editor.present ?? doc
  const secondsAt = (clientX: number, lane: HTMLElement) => Math.max(0, (clientX - lane.getBoundingClientRect().left) / pps)
  const trackAt = (clientY: number) => {
    const rows = scroller.current?.querySelectorAll<HTMLElement>("[data-lane]")
    if (!rows) return null
    for (const row of rows) {
      const rect = row.getBoundingClientRect()
      if (clientY >= rect.top && clientY < rect.bottom) return row.dataset.lane ?? null
    }
    return null
  }

  function startDrag(event: React.PointerEvent, clip: Clip, mode: Drag["mode"]) {
    if (event.button !== 0) return
    event.stopPropagation()
    editor.selectClip(clip.id)
    editor.selectTrack(clip.trackId)
    ;(event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId)
    drag.current = { mode, clip, pointerX: event.clientX, pointerY: event.clientY, moved: false, next: null }
  }

  function onDragMove(event: React.PointerEvent) {
    const state = drag.current
    if (!state) return
    const dx = event.clientX - state.pointerX
    if (!state.moved && Math.abs(dx) < 3 && Math.abs(event.clientY - state.pointerY) < 6) return
    state.moved = true
    const delta = dx / pps
    const tolerance = snapping ? 8 / pps : 0
    const targets = snapping ? snapTargets(present, state.clip.id, editor.playhead) : []
    let next: PodcastDocument
    let snapped: number | null = null
    if (state.mode === "move") {
      const free = Math.max(0, state.clip.start + delta)
      const start = snapMove(free, state.clip.duration, targets, tolerance)
      if (start !== free) snapped = targets.includes(start) ? start : start + state.clip.duration
      next = moveClip(present, state.clip.id, start, trackAt(event.clientY) ?? state.clip.trackId)
    } else {
      const edge = state.mode === "start" ? state.clip.start : clipEnd(state.clip)
      const time = snap(edge + delta, targets, tolerance)
      if (time !== edge + delta) snapped = time
      next = trimClip(present, state.clip.id, state.mode, time)
    }
    setGuide(snapped)
    state.next = next
    editor.preview(next)
  }

  function endDrag() {
    const state = drag.current
    drag.current = null
    setGuide(null)
    if (!state) return
    if (state.moved && state.next) editor.commit(state.next)
    else editor.cancelPreview()
  }

  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && drag.current) {
        drag.current = null
        setGuide(null)
        editor.cancelPreview()
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [editor])

  const visibleFrom = Math.max(0, (view.left - GUTTER) / pps)
  const visibleTo = (view.left - GUTTER + laneView) / pps

  return (
    <div
      ref={scroller}
      className="relative h-full touch-pan-x touch-pan-y overflow-auto overscroll-contain bg-background/40"
      role="region"
      aria-label="Timeline"
      data-testid="timeline"
      // Focusing a clip scrolls it into view past the sticky track headers and ruler, not under them.
      style={{ scrollPaddingLeft: header + GUTTER, scrollPaddingTop: ruler, "--ruler": `${ruler}px` } as React.CSSProperties}
    >
      <div className="relative pb-1" style={{ width: header + GUTTER + laneWidth, minHeight: "100%" }}>
        {/* Ruler */}
        <div className="sticky top-0 z-30 flex bg-card" style={{ height: ruler }}>
          <div className="sticky left-0 z-40 flex shrink-0 items-center justify-between gap-2 border-r border-b border-border/70 bg-card px-3 text-[11px] text-muted-foreground" style={{ width: header }}>
            <span>Tracks</span>
            <span className="tabular-nums">{doc.tracks.length} of 16</span>
          </div>
          <span className="shrink-0 border-b border-border/70" style={{ width: GUTTER }} aria-hidden="true" />
          {/* Also the playhead's slider: the editor's arrow-key shortcuts move it (Shift for 5 s), Home and End jump. */}
          <Ruler
            zoom={pps}
            from={visibleFrom}
            to={visibleTo}
            className="shrink-0 cursor-pointer"
            style={{ width: laneWidth }}
            onPointerDown={(event) => { if (event.button === 0) editor.seek(secondsAt(event.clientX, event.currentTarget)) }}
            onKeyDown={(event) => {
              if (event.key !== "Home" && event.key !== "End") return
              event.preventDefault()
              editor.seek(event.key === "Home" ? 0 : duration)
            }}
            role="slider"
            tabIndex={0}
            aria-label="Playhead"
            aria-valuemin={0}
            aria-valuemax={Math.max(duration, editor.playhead)}
            aria-valuenow={Number(editor.playhead.toFixed(1))}
            aria-valuetext={formatTime(editor.playhead, { tenths: true })}
            data-testid="ruler"
          >
            {doc.chapters.map((chapter) => (
              <span key={chapter.id} title={chapter.title} className="absolute bottom-1 z-10 flex h-3.5 max-w-40 items-center gap-1 truncate rounded-r-full border-l-2 border-[var(--timeline-playhead)] bg-card pr-1.5 pl-1 text-[9px] font-semibold text-foreground shadow-[inset_0_0_0_100px_color-mix(in_oklab,var(--timeline-playhead)_14%,transparent)]" style={{ left: chapter.time * pps }} data-testid="chapter-marker">
                <Flag className="size-2.5 shrink-0" aria-hidden="true" />{chapter.title}
              </span>
            ))}
            {/* The playhead's pin stays with the ruler as the lanes scroll under it. */}
            <Playhead x={editor.playhead * pps} time={editor.playhead} testId={null} />
          </Ruler>
        </div>

        {/* The lanes hold the playhead line, so it ends at the last track instead of running through Add track. */}
        <div className="relative">
        {doc.tracks.map((track) => (
          <div key={track.id} className="flex" style={{ height: row }}>
            <TrackHeader editor={editor} track={track} tone={trackTone(doc, track.id)} width={header} compact={narrow} onAddAudio={() => onAddAudio(track.id)} canRemove={doc.tracks.length > 1} />
            <Lane
              active={editor.selectedTrack === track.id}
              dimmed={track.muted}
              style={{ width: laneWidth, marginLeft: GUTTER }}
              data-lane={track.id}
              aria-label={`${track.name} track`}
              onPointerDown={(event) => {
                if (event.button !== 0 || event.target !== event.currentTarget) return
                editor.selectClip(null)
                editor.selectTrack(track.id)
                editor.seek(secondsAt(event.clientX, event.currentTarget))
              }}
              onDragOver={(event) => { if (event.dataTransfer.types.includes("Files")) { event.preventDefault(); event.stopPropagation() } }}
              onDrop={(event) => {
                const files = [...event.dataTransfer.files]
                if (!files.length) return
                event.preventDefault()
                event.stopPropagation()
                onDropFiles(files, track.id, onGrid(secondsAt(event.clientX, event.currentTarget)))
              }}
            >
              <LaneWaveform doc={doc} track={track} media={editor.media} pps={pps} left={view.left - GUTTER} width={laneView} row={row} />
              {clipsOn(doc, track.id).map((clip) => (
                <ClipBox
                  key={clip.id}
                  clip={clip}
                  doc={doc}
                  tone={trackTone(doc, track.id)}
                  pps={pps}
                  state={editor.media[clip.assetId]}
                  selected={editor.selectedClip === clip.id}
                  onPointerDown={(event, mode) => startDrag(event, clip, mode)}
                  onPointerMove={onDragMove}
                  onPointerUp={endDrag}
                  onFocus={() => { editor.selectClip(clip.id); editor.selectTrack(clip.trackId) }}
                />
              ))}
              {!clipsOn(doc, track.id).length && (
                <button type="button" onClick={() => onAddAudio(track.id)} className="sticky left-0 z-[1] my-1.5 flex h-[calc(100%-12px)] w-fit max-w-full items-center gap-2 rounded-[9px] px-3 text-[12px] text-muted-foreground outline-none transition-colors hover:bg-foreground/[0.04] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
                  <Plus className="size-3.5 shrink-0" aria-hidden="true" /><span className="truncate">Drop audio here, or choose a file</span>
                </button>
              )}
            </Lane>
          </div>
        ))}
          {guide !== null && <SnapGuide x={header + GUTTER + guide * pps} className="z-[24]" />}
          <Playhead x={header + GUTTER + editor.playhead * pps} time={editor.playhead} head={false} className="z-[25]" />
        </div>

        <div className="sticky left-0 flex flex-wrap items-center gap-1 px-2 py-2" style={{ width: Math.min(view.width, header + GUTTER + laneWidth) }}>
          <span className="px-1 text-[11px] text-muted-foreground">Add track</span>
          {(["voice", "music", "sfx"] as const).map((kind) => {
            const Icon = KIND_ICON[kind]
            return (
              <button key={kind} type="button" onClick={() => onAddTrack(kind)} disabled={doc.tracks.length >= 16} className={cn("flex items-center gap-1.5 rounded-lg px-2.5 text-[12px] font-medium text-muted-foreground outline-none transition-colors hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40", narrow ? "h-11 px-3" : "h-8")}>
                <Icon className="size-3.5" aria-hidden="true" /> {{ voice: "Voice", music: "Music", sfx: "Effects" }[kind]}
              </button>
            )
          })}
        </div>

      </div>
    </div>
  )
})

function TrackHeader({ editor, track, tone, width, compact, onAddAudio, canRemove }: { editor: PodcastEditor; track: Track; tone: ClipTone; width: number; compact: boolean; onAddAudio: () => void; canRemove: boolean }) {
  const Icon = KIND_ICON[track.kind]
  const small = cn("flex shrink-0 items-center justify-center rounded-md text-[11px] font-semibold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring", compact ? "size-11" : "size-6")
  const toggle = (on: boolean) => cn(small, on ? "bg-foreground text-background" : "bg-foreground/[0.05] text-muted-foreground hover:bg-foreground/[0.09] hover:text-foreground")
  return (
    <div
      className={cn("sticky left-0 z-20 flex shrink-0 flex-col justify-center gap-1 border-r border-border/70 bg-card pr-2 pl-2.5 transition-colors", editor.selectedTrack === track.id && "bg-accent/60")}
      style={{ width, "--track": `var(--timeline-${tone})` } as React.CSSProperties}
      onPointerDown={() => editor.selectTrack(track.id)}
      data-testid="track-header"
      data-tone={tone}
    >
      <div className="flex min-w-0 items-center gap-1.5">
        {/* The track's hue, the same as its clips'. */}
        <span className="flex size-5 shrink-0 items-center justify-center rounded-md bg-[var(--track)] text-[var(--timeline-ink)]" aria-hidden="true"><Icon className="size-3" /></span>
        <input
          aria-label={`Track name: ${track.name}`}
          defaultValue={track.name}
          key={track.name}
          onBlur={(event) => { if (event.target.value.trim() && event.target.value !== track.name) editor.commit((doc) => setTrack(doc, track.id, { name: event.target.value.trim() })) }}
          onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur() }}
          className={cn("h-6 min-w-0 flex-1 truncate rounded bg-transparent px-1 text-[12px] font-medium outline-none focus:bg-background focus:ring-1 focus:ring-ring", compact && "h-11")}
        />
        {canRemove && (
          <button type="button" className={cn("flex shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring", compact ? "size-11" : "size-6")} aria-label={`Remove ${track.name} track`} title="Remove track and its clips"
            onClick={() => editor.commit((doc) => removeTrack(doc, track.id))}>
            <Trash2 className="size-3" aria-hidden="true" />
          </button>
        )}
      </div>
      <div className="flex items-center gap-1">
        <button type="button" aria-pressed={track.muted} aria-label={`Mute ${track.name}`} title="Mute" className={toggle(track.muted)}
          onClick={() => editor.commit((doc) => setTrack(doc, track.id, { muted: !track.muted }))}>M</button>
        <button type="button" aria-pressed={track.solo} aria-label={`Solo ${track.name}`} title="Solo" className={toggle(track.solo)}
          onClick={() => editor.commit((doc) => setTrack(doc, track.id, { solo: !track.solo }))}>S</button>
        <button type="button" aria-label={`Add audio to ${track.name}`} title="Add audio" className={toggle(false)} onClick={onAddAudio}>
          <Plus className="size-3" aria-hidden="true" />
        </button>
        {!compact && (
          <input
            type="range" min={-30} max={12} step={0.5} value={track.volume}
            aria-label={`${track.name} volume`} aria-valuetext={`${track.volume} dB`} title={`Volume ${track.volume} dB`}
            onChange={(event) => editor.commit((doc) => setTrack(doc, track.id, { volume: Number(event.target.value) }), `volume-${track.id}`)}
            className={cn(styles.slider, "ml-1.5 h-6 min-w-0 flex-1 cursor-pointer appearance-none bg-transparent")}
            style={{ "--fill": `${((track.volume + 30) / 42) * 100}%` } as React.CSSProperties}
          />
        )}
      </div>
    </div>
  )
}

function ClipBox({ clip, doc, tone, pps, state, selected, onPointerDown, onPointerMove, onPointerUp, onFocus }: {
  clip: Clip
  doc: PodcastDocument
  tone: ClipTone
  pps: number
  state: MediaState | undefined
  selected: boolean
  onPointerDown: (event: React.PointerEvent, mode: Drag["mode"]) => void
  onPointerMove: (event: React.PointerEvent) => void
  onPointerUp: () => void
  onFocus: () => void
}) {
  const width = Math.max(2, clip.duration * pps)
  const name = doc.assets[clip.assetId]?.name ?? "Recording"
  return (
    <TimelineClip
      role="button"
      tabIndex={0}
      tone={tone}
      left={clip.start * pps}
      width={width}
      selected={selected}
      aria-label={`${name}, ${formatTime(clip.start, { tenths: true })} to ${formatTime(clipEnd(clip), { tenths: true })}`}
      data-testid="clip"
      data-clip={clip.id}
      data-start={clip.start.toFixed(4)}
      data-duration={clip.duration.toFixed(4)}
      data-track={clip.trackId}
      onPointerDown={(event) => onPointerDown(event, "move")}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onFocus={onFocus}
    >
      <ClipLabel className={cn("pt-1.5", clip.gain !== 0 && width > 90 && "pr-14")}>{name}</ClipLabel>
      {clip.gain !== 0 && width > 90 && <span className="pointer-events-none absolute top-1.5 right-2.5 z-10 text-[11px] leading-4 font-medium tabular-nums opacity-75">{clip.gain > 0 ? "+" : ""}{clip.gain} dB</span>}
      <FadeLines clip={clip} pps={pps} />
      {state?.status === "loading" && (
        <span className="absolute inset-0 z-10 flex items-center justify-center gap-1.5 bg-background/60 text-[10px] text-muted-foreground" data-testid="clip-loading">
          <LoaderCircle className="size-3 animate-spin" aria-hidden="true" /> {Math.round(state.progress * 100)}%
        </span>
      )}
      {state?.status === "error" && (
        <span className="absolute inset-0 z-10 flex items-center justify-center gap-1.5 bg-destructive/15 px-2 text-[10px] text-destructive" title={state.message}>
          <AlertTriangle className="size-3 shrink-0" aria-hidden="true" /> <span className="truncate">Can’t read</span>
        </span>
      )}
      <ClipHandle edge="start" onPointerDown={(event) => onPointerDown(event, "start")} data-edge="start" />
      <ClipHandle edge="end" onPointerDown={(event) => onPointerDown(event, "end")} data-edge="end" />
    </TimelineClip>
  )
}

/** Fades drawn as lines from the corners. */
function FadeLines({ clip, pps }: { clip: Clip; pps: number }) {
  if (!clip.fadeIn && !clip.fadeOut) return null
  const width = clip.duration * pps
  const shape = "fill-[color-mix(in_oklab,var(--timeline-ink)_12%,transparent)] stroke-[color-mix(in_oklab,var(--timeline-ink)_45%,transparent)]"
  return (
    <svg className="pointer-events-none absolute inset-0 z-[7] h-full w-full" viewBox={`0 0 ${Math.max(1, width)} 100`} preserveAspectRatio="none" aria-hidden="true">
      {clip.fadeIn > 0 && <path d={`M0 100 L${clip.fadeIn * pps} 0 L0 0 Z`} className={shape} vectorEffect="non-scaling-stroke" />}
      {clip.fadeOut > 0 && <path d={`M${width} 100 L${width - clip.fadeOut * pps} 0 L${width} 0 Z`} className={shape} vectorEffect="non-scaling-stroke" />}
    </svg>
  )
}

/**
 * One track's waveforms, drawn on a canvas the size of the visible part of the lane (whatever the zoom), from each
 * recording's peaks: a smooth shape standing on each clip's bottom edge. Heights follow clip gain and track volume,
 * so level changes show.
 */
function LaneWaveform({ doc, track, media, pps, left, width, row }: { doc: PodcastDocument; track: Track; media: Record<string, MediaState>; pps: number; left: number; width: number; row: number }) {
  const canvas = React.useRef<HTMLCanvasElement>(null)
  // The lane's visible part, from its own left edge (the gutter before time zero can be on screen).
  const from = Math.max(0, left)
  const span = Math.max(1, width - (from - left))
  React.useEffect(() => {
    const element = canvas.current
    if (!element) return
    const ratio = window.devicePixelRatio || 1
    const height = row - 12
    element.width = Math.round(span * ratio)
    element.height = Math.round(height * ratio)
    const context = element.getContext("2d")
    if (!context) return
    context.setTransform(ratio, 0, 0, ratio, 0, 0)
    context.clearRect(0, 0, span, height)
    const style = waveformStyle(element)
    const volume = dbToGain(track.volume)
    // Under the clip's name, a little more than half the clip's height on a tall row.
    const waveHeight = height - 20
    for (const clip of clipsOn(doc, track.id)) {
      const state = media[clip.assetId]
      if (state?.status !== "ready") continue
      const clipX = clip.start * pps - from
      const clipWidth = clip.duration * pps
      const start = Math.max(0, Math.floor(clipX))
      const end = Math.min(span, Math.ceil(clipX + clipWidth))
      if (end - start < 2) continue
      const gain = dbToGain(clip.gain) * volume
      const levels: number[] = []
      for (let x = start; x <= end; x += WAVE_STEP) {
        const t = (Math.min(x, end) - clipX) / pps + clip.offset
        const [low, high] = peakSpan(state.analysis.peaks, PEAKS_PER_SECOND, t, t + WAVE_STEP / pps)
        levels.push(Math.max(0.03, Math.min(1, Math.max(Math.abs(low), Math.abs(high)) * gain)))
      }
      context.save()
      context.beginPath()
      context.roundRect(clipX, 0, clipWidth, height, 9)
      context.clip()
      drawLevels(context, levels, { x: start, step: WAVE_STEP, baseline: height, height: waveHeight, style })
      context.restore()
    }
  }, [doc, track, media, pps, from, span, row])
  return <canvas ref={canvas} className="pointer-events-none absolute top-1.5 z-[6]" style={{ left: from, width: span, height: row - 12 }} aria-hidden="true" />
}
