"use client"

import * as React from "react"
import { AlertTriangle, Flag, LoaderCircle, Mic, Music, Plus, Sparkles, Trash2 } from "lucide-react"

import { peakSpan } from "@/components/media-tools/waveform-peaks"
import { formatTime } from "@/lib/media/model/formats"
import { cn } from "@/lib/utils"

import {
  clipEnd, clipsOn, dbToGain, moveClip, onGrid, removeTrack, setTrack, snap, snapMove, snapTargets, trimClip,
  type Clip, type PodcastDocument, type Track, type TrackKind,
} from "../model/document"
import type { MediaState, PodcastEditor } from "../hooks/use-podcast-editor"

/** Peaks per second the worker keeps (one per 10 ms). */
const PEAKS_PER_SECOND = 100
// Row and ruler heights. A narrow timeline (phones, tablets) gets taller rows so every track control is a 40px target.
const ROW = 72
const RULER = 28
const NARROW_ROW = 100
const NARROW_RULER = 40
export const MIN_ZOOM = 0.5
export const MAX_ZOOM = 400

const KIND_ICON: Record<TrackKind, typeof Mic> = { voice: Mic, music: Music, sfx: Sparkles }
/** Clip colours by kind: text-* sets the waveform colour (currentColor), bg/border the box. */
const KIND_STYLE: Record<TrackKind, string> = {
  voice: "border-sky-500/50 bg-sky-500/12 text-sky-700 dark:text-sky-300",
  music: "border-violet-500/50 bg-violet-500/12 text-violet-700 dark:text-violet-300",
  sfx: "border-amber-500/50 bg-amber-500/12 text-amber-700 dark:text-amber-300",
}

const TICKS = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600]

type Drag = {
  mode: "move" | "start" | "end"
  clip: Clip
  pointerX: number
  pointerY: number
  moved: boolean
  next: PodcastDocument | null
}

export type TimelineHandle = { zoomBy: (factor: number) => void; fit: () => void }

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
  const [view, setView] = React.useState({ left: 0, width: 800 })
  const drag = React.useRef<Drag | null>(null)
  const narrow = view.width < 560
  const header = narrow ? 144 : 168
  const row = narrow ? NARROW_ROW : ROW
  const ruler = narrow ? NARROW_RULER : RULER
  const laneView = Math.max(1, view.width - header)
  const duration = editor.duration
  const laneWidth = Math.max(laneView, Math.ceil((Math.max(duration, 10) + 30) * zoom))
  const pps = zoom

  React.useEffect(() => {
    const element = scroller.current
    if (!element) return
    const update = () => setView({ left: element.scrollLeft, width: element.clientWidth })
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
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
    zoomBy: (factor) => zoomTo(zoom * factor),
    fit: () => {
      const element = scroller.current
      setZoom(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, (laneView - 24) / Math.max(1, duration || 10))))
      if (element) element.scrollLeft = 0
    },
  }), [zoomTo, zoom, setZoom, laneView, duration])

  // While playing, the view follows the playhead.
  React.useEffect(() => {
    const element = scroller.current
    if (!editor.playing || !element) return
    const x = editor.playhead * pps
    if (x < element.scrollLeft || x > element.scrollLeft + laneView - 40) element.scrollLeft = Math.max(0, x - 40)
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
    if (state.mode === "move") {
      const start = snapMove(Math.max(0, state.clip.start + delta), state.clip.duration, targets, tolerance)
      next = moveClip(present, state.clip.id, start, trackAt(event.clientY) ?? state.clip.trackId)
    } else {
      const edge = state.mode === "start" ? state.clip.start : clipEnd(state.clip)
      next = trimClip(present, state.clip.id, state.mode, snap(edge + delta, targets, tolerance))
    }
    state.next = next
    editor.preview(next)
  }

  function endDrag() {
    const state = drag.current
    drag.current = null
    if (!state) return
    if (state.moved && state.next) editor.commit(state.next)
    else editor.cancelPreview()
  }

  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && drag.current) {
        drag.current = null
        editor.cancelPreview()
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [editor])

  const step = TICKS.find((tick) => tick * pps >= 70) ?? 3600
  const firstTick = Math.floor(Math.max(0, view.left / pps) / step) * step
  const ticks: number[] = []
  for (let time = firstTick; time * pps <= view.left + laneView + step * pps; time += step) ticks.push(Math.round(time * 1000) / 1000)

  return (
    <div
      ref={scroller}
      className="relative h-full overflow-auto overscroll-contain bg-background/40"
      role="region"
      aria-label="Timeline"
      data-testid="timeline"
      // Focusing a clip scrolls it into view past the sticky track headers and ruler, not under them.
      style={{ scrollPaddingLeft: header, scrollPaddingTop: ruler }}
    >
      <div className="relative" style={{ width: header + laneWidth, minHeight: "100%" }}>
        {/* Ruler */}
        <div className="sticky top-0 z-30 flex border-b border-border bg-card" style={{ height: ruler }}>
          <div className="sticky left-0 z-40 flex shrink-0 items-center border-r border-border bg-card px-2 font-mono text-[10px] text-muted-foreground tabular-nums" style={{ width: header }}>
            {formatTime(editor.playhead, { tenths: true })}
          </div>
          {/* Also the playhead's slider: the editor's arrow-key shortcuts move it (Shift for 5 s), Home and End jump. */}
          <div
            className="relative cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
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
            {ticks.map((time) => (
              <span key={time} className="absolute top-0 bottom-0 border-l border-border pl-1 font-mono text-[9px] leading-none text-muted-foreground" style={{ left: time * pps, paddingTop: 4 }}>
                {formatTime(time, { tenths: step < 1 })}
              </span>
            ))}
            {doc.chapters.map((chapter) => (
              <span key={chapter.id} title={chapter.title} className="absolute bottom-0 flex max-w-40 -translate-x-px items-center gap-0.5 truncate rounded-tr-md border-l-2 border-primary bg-primary/15 pr-1 pl-0.5 text-[9px] font-medium text-foreground" style={{ left: chapter.time * pps, height: 13 }} data-testid="chapter-marker">
                <Flag className="size-2.5 shrink-0" aria-hidden="true" />{chapter.title}
              </span>
            ))}
          </div>
        </div>

        {doc.tracks.map((track) => (
          <div key={track.id} className="flex border-b border-border" style={{ height: row }}>
            <TrackHeader editor={editor} track={track} width={header} compact={narrow} onAddAudio={() => onAddAudio(track.id)} canRemove={doc.tracks.length > 1} />
            <div
              className={cn("relative", editor.selectedTrack === track.id && "bg-primary/[0.03]")}
              style={{ width: laneWidth }}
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
              <LaneWaveform doc={doc} track={track} media={editor.media} pps={pps} left={view.left} width={laneView} row={row} />
              {clipsOn(doc, track.id).map((clip) => (
                <ClipBox
                  key={clip.id}
                  clip={clip}
                  doc={doc}
                  kind={track.kind}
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
                <button type="button" onClick={() => onAddAudio(track.id)} className="sticky left-2 my-3 ml-2 flex h-[calc(100%-1.5rem)] w-fit items-center gap-2 rounded-xl border border-dashed border-border px-3 text-[11px] text-muted-foreground outline-none hover:border-primary/40 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
                  <Plus className="size-3.5" aria-hidden="true" /> Add or drop audio
                </button>
              )}
            </div>
          </div>
        ))}

        <div className="sticky left-0 flex flex-wrap items-center gap-1.5 p-2" style={{ width: Math.min(view.width, header + laneWidth) }}>
          <span className="text-[10px] text-muted-foreground">Add track:</span>
          {(["voice", "music", "sfx"] as const).map((kind) => {
            const Icon = KIND_ICON[kind]
            return (
              <button key={kind} type="button" onClick={() => onAddTrack(kind)} disabled={doc.tracks.length >= 16} className={cn("flex items-center gap-1 rounded-lg border border-border bg-card/60 px-2 text-[10px] font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40", narrow ? "h-10 px-3" : "h-7")}>
                <Icon className="size-3" aria-hidden="true" /> {{ voice: "Voice", music: "Music", sfx: "Effects" }[kind]}
              </button>
            )
          })}
        </div>

        {/* Playhead */}
        <div className="pointer-events-none absolute top-0 bottom-0 z-[25] w-px bg-red-500" style={{ left: header + editor.playhead * pps }} data-testid="playhead" data-time={editor.playhead.toFixed(3)} aria-hidden="true">
          <span className="absolute -top-px -left-[5px] size-[11px] rotate-45 bg-red-500" />
        </div>
      </div>
    </div>
  )
})

function TrackHeader({ editor, track, width, compact, onAddAudio, canRemove }: { editor: PodcastEditor; track: Track; width: number; compact: boolean; onAddAudio: () => void; canRemove: boolean }) {
  const Icon = KIND_ICON[track.kind]
  const small = cn("flex shrink-0 items-center justify-center rounded-md border text-[10px] font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring", compact ? "size-10" : "size-6")
  return (
    <div
      className={cn("sticky left-0 z-20 flex shrink-0 flex-col justify-center gap-1.5 border-r border-border bg-card px-2", editor.selectedTrack === track.id && "bg-accent")}
      style={{ width }}
      onPointerDown={() => editor.selectTrack(track.id)}
      data-testid="track-header"
    >
      <div className="flex min-w-0 items-center gap-1">
        <Icon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <input
          aria-label={`Track name: ${track.name}`}
          defaultValue={track.name}
          key={track.name}
          onBlur={(event) => { if (event.target.value.trim() && event.target.value !== track.name) editor.commit((doc) => setTrack(doc, track.id, { name: event.target.value.trim() })) }}
          onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur() }}
          className={cn("min-w-0 flex-1 truncate rounded bg-transparent text-[11px] font-medium outline-none focus:bg-background focus:ring-1 focus:ring-ring", compact && "h-10 px-1")}
        />
        {canRemove && (
          <button type="button" className={cn("flex shrink-0 items-center justify-center rounded text-muted-foreground outline-none hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring", compact ? "size-10" : "p-0.5")} aria-label={`Remove ${track.name} track`} title="Remove track and its clips"
            onClick={() => editor.commit((doc) => removeTrack(doc, track.id))}>
            <Trash2 className="size-3" aria-hidden="true" />
          </button>
        )}
      </div>
      <div className="flex items-center gap-1">
        <button type="button" aria-pressed={track.muted} aria-label={`Mute ${track.name}`} title="Mute"
          className={cn(small, track.muted ? "border-amber-500 bg-amber-500 text-white" : "border-border text-muted-foreground hover:text-foreground")}
          onClick={() => editor.commit((doc) => setTrack(doc, track.id, { muted: !track.muted }))}>M</button>
        <button type="button" aria-pressed={track.solo} aria-label={`Solo ${track.name}`} title="Solo"
          className={cn(small, track.solo ? "border-emerald-500 bg-emerald-500 text-white" : "border-border text-muted-foreground hover:text-foreground")}
          onClick={() => editor.commit((doc) => setTrack(doc, track.id, { solo: !track.solo }))}>S</button>
        <button type="button" aria-label={`Add audio to ${track.name}`} title="Add audio" className={cn(small, "border-border text-muted-foreground hover:text-foreground")} onClick={onAddAudio}>
          <Plus className="size-3" aria-hidden="true" />
        </button>
        {!compact && (
          <input
            type="range" min={-30} max={12} step={0.5} value={track.volume}
            aria-label={`${track.name} volume`} aria-valuetext={`${track.volume} dB`} title={`Volume ${track.volume} dB`}
            onChange={(event) => editor.commit((doc) => setTrack(doc, track.id, { volume: Number(event.target.value) }), `volume-${track.id}`)}
            className="h-1 min-w-0 flex-1 accent-foreground"
          />
        )}
      </div>
    </div>
  )
}

function ClipBox({ clip, doc, kind, pps, state, selected, onPointerDown, onPointerMove, onPointerUp, onFocus }: {
  clip: Clip
  doc: PodcastDocument
  kind: TrackKind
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
  const handle = "absolute inset-y-0 z-10 w-2 cursor-ew-resize touch-none hover:bg-foreground/20"
  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={`${name}, ${formatTime(clip.start, { tenths: true })} to ${formatTime(clipEnd(clip), { tenths: true })}`}
      aria-pressed={selected}
      data-testid="clip"
      data-clip={clip.id}
      data-start={clip.start.toFixed(4)}
      data-duration={clip.duration.toFixed(4)}
      data-track={clip.trackId}
      className={cn("absolute top-1.5 bottom-1.5 cursor-grab touch-none overflow-hidden rounded-lg border outline-none select-none focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing", KIND_STYLE[kind], selected && "ring-2 ring-primary")}
      style={{ left: clip.start * pps, width }}
      onPointerDown={(event) => onPointerDown(event, "move")}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onFocus={onFocus}
    >
      <span className="pointer-events-none absolute top-0.5 left-1.5 z-10 max-w-[calc(100%-12px)] truncate text-[10px] font-medium text-foreground/80">{name}</span>
      {clip.gain !== 0 && width > 90 && <span className="pointer-events-none absolute top-0.5 right-2 z-10 font-mono text-[9px] text-foreground/70">{clip.gain > 0 ? "+" : ""}{clip.gain} dB</span>}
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
      <span className={cn(handle, "left-0")} onPointerDown={(event) => onPointerDown(event, "start")} aria-hidden="true" data-edge="start" />
      <span className={cn(handle, "right-0")} onPointerDown={(event) => onPointerDown(event, "end")} aria-hidden="true" data-edge="end" />
    </div>
  )
}

/** Fades drawn as lines from the corners. */
function FadeLines({ clip, pps }: { clip: Clip; pps: number }) {
  if (!clip.fadeIn && !clip.fadeOut) return null
  const width = clip.duration * pps
  return (
    <svg className="pointer-events-none absolute inset-0 z-[5] h-full w-full" viewBox={`0 0 ${Math.max(1, width)} 100`} preserveAspectRatio="none" aria-hidden="true">
      {clip.fadeIn > 0 && <path d={`M0 100 L${clip.fadeIn * pps} 0 L0 0 Z`} className="fill-background/45 stroke-foreground/50" vectorEffect="non-scaling-stroke" />}
      {clip.fadeOut > 0 && <path d={`M${width} 100 L${width - clip.fadeOut * pps} 0 L${width} 0 Z`} className="fill-background/45 stroke-foreground/50" vectorEffect="non-scaling-stroke" />}
    </svg>
  )
}

/**
 * One track's waveforms, drawn on a canvas the size of the visible part of the lane (whatever the zoom), from each
 * recording's peaks. Heights follow clip gain and track volume, so level changes show.
 */
function LaneWaveform({ doc, track, media, pps, left, width, row }: { doc: PodcastDocument; track: Track; media: Record<string, MediaState>; pps: number; left: number; width: number; row: number }) {
  const canvas = React.useRef<HTMLCanvasElement>(null)
  const colour = React.useRef<HTMLSpanElement>(null)
  React.useEffect(() => {
    const element = canvas.current
    if (!element) return
    const ratio = window.devicePixelRatio || 1
    const height = row - 12
    element.width = Math.round(width * ratio)
    element.height = Math.round(height * ratio)
    const context = element.getContext("2d")
    if (!context) return
    context.setTransform(ratio, 0, 0, ratio, 0, 0)
    context.clearRect(0, 0, width, height)
    context.fillStyle = colour.current ? getComputedStyle(colour.current).color : "#888"
    const middle = height / 2 + 4
    const scale = (height / 2 - 8) * dbToGain(track.volume)
    for (const clip of clipsOn(doc, track.id)) {
      const state = media[clip.assetId]
      if (state?.status !== "ready") continue
      const from = Math.max(0, Math.floor(clip.start * pps - left))
      const to = Math.min(width, Math.ceil(clipEnd(clip) * pps - left))
      const gain = dbToGain(clip.gain) * scale
      for (let x = from; x < to; x++) {
        const t = (x + left) / pps - clip.start + clip.offset
        const [low, high] = peakSpan(state.analysis.peaks, PEAKS_PER_SECOND, t, t + 1 / pps)
        const top = middle - Math.min(1.2, high * gain / scale) * scale
        const bottom = middle - Math.max(-1.2, low * gain / scale) * scale
        context.fillRect(x, top, 1, Math.max(1, bottom - top))
      }
    }
  }, [doc, track, media, pps, left, width, row])
  return (
    <>
      <span ref={colour} className={cn("hidden", KIND_STYLE[track.kind])} aria-hidden="true" />
      <canvas ref={canvas} className="pointer-events-none absolute top-1.5 z-[6] opacity-80" style={{ left, width, height: row - 12 }} aria-hidden="true" />
    </>
  )
}
