"use client"

import * as React from "react"
import { ChevronLeft, ChevronRight, Pause, Play, SkipBack, SkipForward } from "lucide-react"

import { projectDuration, zoomEnd, type FocusPoint, type VideoProject, type ZoomRegion } from "../model/document"
import { stepFrames, timecode } from "../model/timeline-scale"
import { PreviewPlayer } from "../lib/preview-player"
import type { MediaStore } from "../lib/media-store"
import { usePlayhead, usePlaying } from "./timeline"

/** The longest side the preview draws at; the export draws at full size. */
const PREVIEW_SIDE = 960

/**
 * The canvas the timeline plays on, and the transport under it. Hands its player to the page once made. While a zoom
 * region is selected and playback is paused, the preview shows the whole frame with the region's view on it, to aim.
 */
export function Preview({ doc, media, onPlayer, aiming, onAim }: {
  doc: VideoProject
  media: MediaStore
  onPlayer: (player: PreviewPlayer | null) => void
  /** The selected zoom region, if any. */
  aiming?: ZoomRegion | null
  onAim?: (focus: FocusPoint, phase: "move" | "end") => void
}) {
  const canvas = React.useRef<HTMLCanvasElement>(null)
  const [player, setPlayer] = React.useState<PreviewPlayer | null>(null)
  const latest = React.useRef(doc)
  React.useEffect(() => { latest.current = doc })

  React.useEffect(() => {
    const element = canvas.current
    if (!element) return
    const made = new PreviewPlayer(element, latest.current, media)
    setPlayer(made)
    onPlayer(made)
    made.refresh()
    return () => {
      made.dispose()
      onPlayer(null)
    }
  }, [media, onPlayer])

  // The canvas draws at the project's shape, at most PREVIEW_SIDE on its longer side.
  const scale = Math.min(1, PREVIEW_SIDE / Math.max(doc.width, doc.height))
  const width = Math.max(2, Math.round(doc.width * scale))
  const height = Math.max(2, Math.round(doc.height * scale))
  React.useLayoutEffect(() => {
    const element = canvas.current
    if (!element || !player) return
    if (element.width !== width || element.height !== height) {
      element.width = width
      element.height = height
      player.refresh()
    }
  }, [width, height, player])

  React.useEffect(() => { player?.setDoc(doc) }, [player, doc])

  const playing = usePlaying(player)
  const showAim = !!aiming && !playing && !!onAim
  React.useEffect(() => { player?.setCamera(!showAim) }, [player, showAim])
  // Aiming a region that's off the playhead: the preview jumps to the middle of its hold, so the aim is over its picture.
  const aimingId = aiming?.id
  React.useEffect(() => {
    if (!player || !aiming) return
    if (player.time < aiming.start || player.time >= zoomEnd(aiming)) player.seek(aiming.start + Math.min(aiming.duration / 2, aiming.easeIn + 0.05))
    // Only when another region is selected, not as this one changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player, aimingId])

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="relative flex min-h-0 flex-1 items-center justify-center bg-[repeating-conic-gradient(var(--color-muted)_0%_25%,transparent_0%_50%)] bg-[length:16px_16px] p-2 @3xl:p-4">
        {showAim && aiming && onAim && <AimOverlay canvas={canvas} region={aiming} onAim={onAim} />}
        <canvas
          ref={canvas}
          width={width}
          height={height}
          data-testid="preview-canvas"
          aria-label={`Preview of ${doc.name}, ${doc.width} by ${doc.height}`}
          role="img"
          className="block max-h-full max-w-full rounded-md shadow-sm"
          style={{ aspectRatio: `${doc.width} / ${doc.height}`, maxHeight: "min(100%, 62svh)" }}
        />
      </div>
      <Transport player={player} doc={doc} />
    </div>
  )
}

/** Where the canvas sits in its (positioned) container, kept up to date as it resizes. */
function useBox(canvas: React.RefObject<HTMLCanvasElement | null>) {
  const [box, setBox] = React.useState({ left: 0, top: 0, width: 0, height: 0 })
  React.useLayoutEffect(() => {
    const element = canvas.current
    if (!element) return
    const update = () => setBox({ left: element.offsetLeft, top: element.offsetTop, width: element.offsetWidth, height: element.offsetHeight })
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    if (element.parentElement) observer.observe(element.parentElement)
    return () => observer.disconnect()
  }, [canvas])
  return box
}

/**
 * The selected zoom region's view over the whole frame: the part that will fill the picture stays clear, the rest is
 * dimmed, and a dot marks the target. Click or drag anywhere to aim; the arrow keys nudge it (Shift for more).
 */
function AimOverlay({ canvas, region, onAim }: { canvas: React.RefObject<HTMLCanvasElement | null>; region: ZoomRegion; onAim: (focus: FocusPoint, phase: "move" | "end") => void }) {
  const box = useBox(canvas)
  const overlay = React.useRef<HTMLDivElement>(null)
  const dragging = React.useRef(false)
  const size = 1 / region.depth
  const half = size / 2
  const view = { x: Math.min(1 - half, Math.max(half, region.focus.x)) - half, y: Math.min(1 - half, Math.max(half, region.focus.y)) - half }
  const pointAt = (event: React.PointerEvent) => {
    const rect = overlay.current!.getBoundingClientRect()
    return { x: Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)), y: Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height)) }
  }
  const percent = (value: number) => `${Math.round(value * 100)}%`
  return (
    <div
      ref={overlay}
      role="slider"
      tabIndex={0}
      aria-label="Zoom target"
      aria-description="Click or drag on the picture, or use the arrow keys, to aim the zoom"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(region.focus.x * 100)}
      aria-valuetext={`${percent(region.focus.x)} across, ${percent(region.focus.y)} down`}
      data-testid="zoom-aim"
      className="absolute z-10 cursor-crosshair touch-none overflow-hidden rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
      style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
      onPointerDown={(event) => {
        if (event.button !== 0) return
        event.currentTarget.setPointerCapture(event.pointerId)
        dragging.current = true
        onAim(pointAt(event), "move")
      }}
      onPointerMove={(event) => { if (dragging.current) onAim(pointAt(event), "move") }}
      onPointerUp={(event) => { if (!dragging.current) return; dragging.current = false; onAim(pointAt(event), "end") }}
      onPointerCancel={() => { dragging.current = false }}
      onKeyDown={(event) => {
        const step = event.shiftKey ? 0.1 : 0.01
        const move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key]
        if (!move) return
        // Handled here, so the editor's arrow-key shortcuts (frame steps) leave it alone.
        event.preventDefault()
        onAim({ x: Math.min(1, Math.max(0, region.focus.x + move[0])), y: Math.min(1, Math.max(0, region.focus.y + move[1])) }, "end")
      }}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute rounded-[3px] border border-white/90 shadow-[0_0_0_1px_rgb(0_0_0/0.35),0_0_0_100vmax_rgb(0_0_0/0.42)] transition-[left,top,width,height] duration-75"
        style={{ left: `${view.x * 100}%`, top: `${view.y * 100}%`, width: `${size * 100}%`, height: `${size * 100}%` }}
        data-testid="zoom-view"
      >
        <span className="absolute top-1.5 left-1.5 rounded-full bg-black/55 px-2 py-0.5 text-[10px] font-medium whitespace-nowrap text-white backdrop-blur-sm">{region.depth.toFixed(1)}×</span>
      </div>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-[var(--timeline-coral)] shadow-[0_0_0_1px_rgb(0_0_0/0.4)]"
        style={{ left: `${region.focus.x * 100}%`, top: `${region.focus.y * 100}%` }}
      />
    </div>
  )
}

function Transport({ player, doc }: { player: PreviewPlayer | null; doc: VideoProject }) {
  const time = usePlayhead(player)
  const playing = usePlaying(player)
  const duration = projectDuration(doc)
  const button = "flex size-11 items-center @4xl:size-8 justify-center rounded-lg text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-30"
  return (
    <div className="flex items-center gap-1 border-t border-border px-2 py-1" role="group" aria-label="Playback">
      <button type="button" className={button} aria-label="Go to start" title="Start (Home)" onClick={() => player?.seek(0)}><SkipBack className="size-3.5" aria-hidden="true" /></button>
      <button type="button" className={button} aria-label="Previous frame" title="Previous frame (←)" onClick={() => { player?.pause(); player?.seek(stepFrames(player?.time ?? 0, doc.fps, -1)) }}><ChevronLeft className="size-4" aria-hidden="true" /></button>
      <button type="button" className={button} aria-label={playing ? "Pause" : "Play"} title={playing ? "Pause (Space or K)" : "Play (Space or L)"} disabled={duration <= 0} onClick={() => player?.toggle()} data-testid="play-toggle">
        {playing ? <Pause className="size-4" aria-hidden="true" /> : <Play className="size-4" aria-hidden="true" />}
      </button>
      <button type="button" className={button} aria-label="Next frame" title="Next frame (→)" onClick={() => { player?.pause(); player?.seek(stepFrames(player?.time ?? 0, doc.fps, 1)) }}><ChevronRight className="size-4" aria-hidden="true" /></button>
      <button type="button" className={button} aria-label="Go to end" title="End (End)" onClick={() => player?.seek(duration)}><SkipForward className="size-3.5" aria-hidden="true" /></button>
      <span className="ml-2 font-mono text-[11px] tabular-nums" data-testid="timecode">{timecode(time, doc.fps)}</span>
      <span className="font-mono text-[11px] text-muted-foreground tabular-nums">/ {timecode(duration, doc.fps)}</span>
    </div>
  )
}
