"use client"

import * as React from "react"
import { Clapperboard, Pause, Play } from "lucide-react"

import { dragRect, focusCrop, focusFor, type DragHandle, type FramePlan, type Size } from "@/lib/media/model/geometry"
import { formatBytes, formatTime } from "@/lib/media/model/formats"
import type { Rect } from "@/lib/media/model/types"
import { cn } from "@/lib/utils"

import { useBlobSource } from "./video-tool-ui"

/* ------------------------------------------------------------ the stage */

/** The video at its own shape (up to 420 px tall) with whatever is drawn over it, and play/pause. No native controls: they'd sit under the overlay. */
export function EditStage({ file, size, label, videoRef, overlay, onTime }: {
  file: Blob
  size: Size
  label: string
  videoRef: React.RefObject<HTMLVideoElement | null>
  overlay?: React.ReactNode
  onTime?: (time: number) => void
}) {
  const ref = useBlobSource<HTMLVideoElement>(file)
  const [playing, setPlaying] = React.useState(false)
  const [broken, setBroken] = React.useState(false)
  React.useImperativeHandle(videoRef, () => ref.current!, [ref])
  const ratio = size.width / Math.max(1, size.height)

  // The playhead follows every frame while playing, not just the few timeupdate events a second.
  React.useEffect(() => {
    const video = ref.current
    if (!video || !playing || !onTime) return
    let frame = requestAnimationFrame(function tick() {
      onTime(video.currentTime)
      frame = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(frame)
  }, [playing, onTime, ref])

  const toggle = () => {
    const video = ref.current
    if (!video) return
    if (video.paused) void video.play().catch(() => undefined)
    else video.pause()
  }

  return (
    <div className="rounded-2xl border border-border bg-black/90 p-2 sm:p-3">
      {broken && (
        <p className="flex aspect-video items-center justify-center gap-2 px-6 text-center text-[12px] leading-5 text-white/70">
          <Clapperboard className="size-4 shrink-0" aria-hidden="true" /> This browser can’t play this format here, but the tool can still process it.
        </p>
      )}
      <div className={cn("relative mx-auto select-none", broken && "hidden")} style={{ aspectRatio: `${size.width} / ${size.height}`, width: `min(100%, ${Math.round(420 * ratio)}px)` }}>
        <video
          ref={ref}
          playsInline
          preload="auto"
          aria-label={label}
          onError={() => setBroken(true)}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onTimeUpdate={(event) => onTime?.(event.currentTarget.currentTime)}
          onSeeked={(event) => onTime?.(event.currentTarget.currentTime)}
          className="absolute inset-0 size-full bg-black object-fill"
        />
        {overlay}
      </div>
      <div className="mt-2 flex items-center gap-2">
        <button type="button" onClick={toggle} aria-label={playing ? "Pause" : "Play"} className="flex size-8 items-center justify-center rounded-lg text-white/80 outline-none hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-ring">
          {playing ? <Pause className="size-4" aria-hidden="true" /> : <Play className="size-4" aria-hidden="true" />}
        </button>
        <span className="text-[11px] text-white/60">{size.width}×{size.height}</span>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------ timeline */

const round3 = (value: number) => Math.round(value * 1000) / 1000

/** A thumb on the timeline: arrows step one frame, Shift+arrows a second; it can be dragged. */
function Thumb({ label, value, min, max, step, duration, onChange, trackRef, disabled, className, children }: {
  label: string
  duration: number
  value: number
  min: number
  max: number
  step: number
  onChange: (value: number) => void
  trackRef: React.RefObject<HTMLDivElement | null>
  disabled?: boolean
  className?: string
  children?: React.ReactNode
}) {
  const clamp = (next: number) => round3(Math.min(max, Math.max(min, next)))
  const fromPointer = (event: React.PointerEvent) => {
    const rect = trackRef.current!.getBoundingClientRect()
    return clamp(((event.clientX - rect.left) / rect.width) * duration)
  }
  return (
    <span
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={label}
      aria-valuemin={round3(min)}
      aria-valuemax={round3(max)}
      aria-valuenow={round3(value)}
      aria-valuetext={formatTime(value, { tenths: true })}
      aria-disabled={disabled || undefined}
      onKeyDown={(event) => {
        if (disabled) return
        const by = event.shiftKey ? 1 : step
        const next = event.key === "ArrowRight" || event.key === "ArrowUp" ? value + by : event.key === "ArrowLeft" || event.key === "ArrowDown" ? value - by : event.key === "Home" ? min : event.key === "End" ? max : null
        if (next === null) return
        event.preventDefault()
        event.stopPropagation()
        onChange(clamp(next))
      }}
      onPointerDown={(event) => {
        if (disabled) return
        event.preventDefault()
        event.stopPropagation()
        event.currentTarget.setPointerCapture(event.pointerId)
        event.currentTarget.focus()
      }}
      onPointerMove={(event) => { if (!disabled && event.currentTarget.hasPointerCapture(event.pointerId)) onChange(fromPointer(event)) }}
      className={cn("absolute top-0 bottom-0 -translate-x-1/2 cursor-ew-resize outline-none focus-visible:ring-2 focus-visible:ring-ring", className)}
      style={{ left: `${(Math.min(max, Math.max(min, value)) / Math.max(0.001, duration)) * 100}%` }}
    >
      {children}
    </span>
  )
}

/**
 * The clip's timeline: a playhead and, when a range is given, in and out handles with the kept part lit. Keys while
 * it has focus: , and . step one frame, I and O set the in and out at the playhead, K or Space plays.
 */
export function Timeline({ duration, fps, time, onSeek, range, onRange, onTogglePlay, disabled }: {
  duration: number
  fps: number
  time: number
  onSeek: (time: number) => void
  range?: { start: number; end: number }
  onRange?: (range: { start: number; end: number }) => void
  onTogglePlay?: () => void
  disabled?: boolean
}) {
  const trackRef = React.useRef<HTMLDivElement>(null)
  const frame = 1 / Math.max(1, fps)
  const minClip = Math.max(frame, 0.1)
  const at = (value: number) => `${(Math.min(duration, Math.max(0, value)) / Math.max(0.001, duration)) * 100}%`
  return (
    <div
      className="space-y-1.5"
      onKeyDown={(event) => {
        const key = event.key.toLowerCase()
        if (key === "," || key === ".") { event.preventDefault(); onSeek(round3(Math.min(duration, Math.max(0, time + (key === "." ? frame : -frame))))) }
        else if (key === "k" || key === " ") { event.preventDefault(); onTogglePlay?.() }
        else if (range && onRange && !disabled && key === "i") { event.preventDefault(); onRange({ start: round3(Math.min(time, range.end - minClip)), end: range.end }) }
        else if (range && onRange && !disabled && key === "o") { event.preventDefault(); onRange({ start: range.start, end: round3(Math.max(time, range.start + minClip)) }) }
      }}
    >
      <div
        ref={trackRef}
        className="relative h-11 touch-none rounded-xl border border-border bg-muted/50"
        onPointerDown={(event) => {
          if (event.target !== event.currentTarget) return
          const rect = event.currentTarget.getBoundingClientRect()
          onSeek(round3(((event.clientX - rect.left) / rect.width) * duration))
        }}
      >
        {range && <div className="pointer-events-none absolute inset-y-0 rounded-lg border-y-2 border-primary bg-primary/15" style={{ left: at(range.start), width: `calc(${at(range.end)} - ${at(range.start)})` }} />}
        {range && onRange && (
          <>
            <Thumb label="In point" value={range.start} min={0} max={Math.max(0, range.end - minClip)} step={frame} duration={duration} trackRef={trackRef} disabled={disabled} onChange={(start) => onRange({ start, end: range.end })} className="z-10 w-4">
              <span className="absolute inset-y-0 left-1/2 w-1.5 -translate-x-1/2 rounded-full bg-primary" />
            </Thumb>
            <Thumb label="Out point" value={range.end} min={Math.min(duration, range.start + minClip)} max={duration} step={frame} duration={duration} trackRef={trackRef} disabled={disabled} onChange={(end) => onRange({ start: range.start, end })} className="z-10 w-4">
              <span className="absolute inset-y-0 left-1/2 w-1.5 -translate-x-1/2 rounded-full bg-primary" />
            </Thumb>
          </>
        )}
        <Thumb label="Playhead" value={time} min={0} max={duration} step={frame} duration={duration} trackRef={trackRef} onChange={onSeek} className="z-20 w-3">
          <span className="absolute -inset-y-1 left-1/2 w-0.5 -translate-x-1/2 bg-foreground" />
        </Thumb>
      </div>
      <p className="flex flex-wrap justify-between gap-x-3 text-[11px] text-muted-foreground">
        <span className="font-mono tabular-nums" data-testid="playhead-time">{formatTime(time, { tenths: true })} / {formatTime(duration, { tenths: true })}</span>
        <span>, . frame · Shift+arrows 1 s{range && onRange ? " · I / O set in and out" : ""}</span>
      </p>
    </div>
  )
}

/** Seeks a video and reports the new time. */
export function seek(videoRef: React.RefObject<HTMLVideoElement | null>, time: number) {
  const video = videoRef.current
  if (video) video.currentTime = time
}

/* ------------------------------------------------------------ crop and focus boxes */

/** Dragging over the video: pointer moves become picture-pixel offsets from where the drag began, with the rect it began from. */
function useDrag(areaRef: React.RefObject<HTMLDivElement | null>, size: Size, onMove: (handle: DragHandle, dx: number, dy: number, origin: Rect) => void) {
  const drag = React.useRef<{ handle: DragHandle; x: number; y: number; origin: Rect } | null>(null)
  const begin = (event: React.PointerEvent<HTMLElement>, handle: DragHandle, origin: Rect) => {
    event.preventDefault()
    event.stopPropagation()
    areaRef.current?.setPointerCapture(event.pointerId)
    drag.current = { handle, x: event.clientX, y: event.clientY, origin }
  }
  const move = (event: React.PointerEvent<HTMLElement>) => {
    const start = drag.current
    const area = areaRef.current?.getBoundingClientRect()
    if (!start || !area) return
    onMove(start.handle, ((event.clientX - start.x) * size.width) / area.width, ((event.clientY - start.y) * size.height) / area.height, start.origin)
  }
  const end = () => { drag.current = null }
  return { begin, move, end }
}

const percent = (rect: Rect, size: Size) => ({ left: `${(rect.x / size.width) * 100}%`, top: `${(rect.y / size.height) * 100}%`, width: `${(rect.width / size.width) * 100}%`, height: `${(rect.height / size.height) * 100}%` })

/** The crop box over the video: drag inside to move, drag a corner to resize; arrows move it (Shift: 10 px). */
export function CropOverlay({ size, crop, ratio, onChange, disabled }: { size: Size; crop: Rect; ratio: number | null; onChange: (rect: Rect) => void; disabled?: boolean }) {
  const areaRef = React.useRef<HTMLDivElement>(null)
  const { begin, move, end } = useDrag(areaRef, size, (handle, dx, dy, origin) => onChange(dragRect(origin, handle, dx, dy, ratio, size)))
  return (
    <div ref={areaRef} className="absolute inset-0 touch-none overflow-hidden" onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
      <div
        role="group"
        tabIndex={disabled ? -1 : 0}
        aria-label={`Crop area, ${crop.width}×${crop.height} at ${crop.x}, ${crop.y}`}
        data-testid="crop-box"
        onPointerDown={(event) => { if (!disabled) begin(event, "move", crop) }}
        onKeyDown={(event) => {
          if (disabled) return
          const by = event.shiftKey ? 10 : 1
          const delta = { ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, -by], ArrowDown: [0, by] }[event.key]
          if (!delta) return
          event.preventDefault()
          onChange(dragRect(crop, "move", delta[0], delta[1], ratio, size))
        }}
        className="absolute cursor-move border-2 border-white shadow-[0_0_0_9999px_rgba(0,0,0,0.55)] outline-none focus-visible:border-primary"
        style={percent(crop, size)}
      >
        {/* Thirds, to help framing. */}
        <span className="pointer-events-none absolute inset-y-0 left-1/3 w-px bg-white/35" />
        <span className="pointer-events-none absolute inset-y-0 left-2/3 w-px bg-white/35" />
        <span className="pointer-events-none absolute inset-x-0 top-1/3 h-px bg-white/35" />
        <span className="pointer-events-none absolute inset-x-0 top-2/3 h-px bg-white/35" />
        {(["nw", "ne", "sw", "se"] as const).map((handle) => (
          <span
            key={handle}
            aria-hidden="true"
            data-handle={handle}
            onPointerDown={(event) => { if (!disabled) begin(event, handle, crop) }}
            className={cn("absolute flex size-6 items-center justify-center", handle[0] === "n" ? "-top-3" : "-bottom-3", handle[1] === "w" ? "-left-3" : "-right-3", handle === "nw" || handle === "se" ? "cursor-nwse-resize" : "cursor-nesw-resize")}
          >
            <span className="size-3 rounded-sm border border-black/30 bg-white" />
          </span>
        ))}
      </div>
    </div>
  )
}

/** The part a crop-to-fill keeps, which slides over the video; dragging it sets the focus. Arrows nudge it. */
export function FocusOverlay({ size, ratio, focus, onChange, disabled }: { size: Size; ratio: number; focus: { x: number; y: number }; onChange: (focus: { x: number; y: number }) => void; disabled?: boolean }) {
  const areaRef = React.useRef<HTMLDivElement>(null)
  const rect = focusCrop(size, ratio, focus)
  const moved = (dx: number, dy: number, from: Rect) => {
    const x = Math.min(size.width - from.width, Math.max(0, from.x + dx))
    const y = Math.min(size.height - from.height, Math.max(0, from.y + dy))
    const next = focusFor(size, { ...from, x, y })
    return { x: Math.round(next.x * 1000) / 1000, y: Math.round(next.y * 1000) / 1000 }
  }
  const { begin, move, end } = useDrag(areaRef, size, (_, dx, dy, origin) => onChange(moved(dx, dy, origin)))
  return (
    <div ref={areaRef} className="absolute inset-0 touch-none overflow-hidden" onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
      <div
        role="group"
        tabIndex={disabled ? -1 : 0}
        aria-label={`Kept part, ${Math.round(focus.x * 100)}% across and ${Math.round(focus.y * 100)}% down`}
        data-testid="focus-box"
        onPointerDown={(event) => { if (!disabled) begin(event, "move", rect) }}
        onKeyDown={(event) => {
          if (disabled) return
          const by = (event.shiftKey ? 0.1 : 0.02) * Math.max(size.width, size.height)
          const delta = { ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, -by], ArrowDown: [0, by] }[event.key]
          if (!delta) return
          event.preventDefault()
          onChange(moved(delta[0], delta[1], rect))
        }}
        className="absolute cursor-move border-2 border-white shadow-[0_0_0_9999px_rgba(0,0,0,0.55)] outline-none focus-visible:border-primary"
        style={percent(rect, size)}
      >
        <span className="pointer-events-none absolute top-1/2 left-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white" />
      </div>
    </div>
  )
}

/* ------------------------------------------------------------ the output, previewed */

/** Draws one frame of a plan from a video element, at `scale` of the output size. Mirrors the worker's renderer. */
function paintPlan(context: CanvasRenderingContext2D, video: HTMLVideoElement, plan: FramePlan, scale: number, small: HTMLCanvasElement) {
  const { source } = plan
  const draw = (target: CanvasRenderingContext2D, dx: number, dy: number, dw: number, dh: number) => target.drawImage(video, source.x, source.y, source.width, source.height, dx, dy, dw, dh)
  const width = plan.width * scale
  const height = plan.height * scale
  context.setTransform(1, 0, 0, 1, 0, 0)
  context.fillStyle = plan.background?.kind === "color" ? plan.background.color : "#000"
  context.fillRect(0, 0, width, height)
  if (plan.background?.kind === "blur") {
    small.width = Math.max(2, Math.round(plan.width / 24))
    small.height = Math.max(2, Math.round(plan.height / 24))
    const smallContext = small.getContext("2d")!
    const fit = Math.max(small.width / source.width, small.height / source.height)
    draw(smallContext, (small.width - source.width * fit) / 2, (small.height - source.height * fit) / 2, source.width * fit, source.height * fit)
    context.drawImage(small, 0, 0, width, height)
    context.fillStyle = "rgba(0, 0, 0, 0.25)"
    context.fillRect(0, 0, width, height)
  }
  const dest = plan.dest
  context.translate((dest.x + dest.width / 2) * scale, (dest.y + dest.height / 2) * scale)
  context.scale(plan.flipH ? -1 : 1, plan.flipV ? -1 : 1)
  context.rotate((plan.rotate * Math.PI) / 180)
  const turned = plan.rotate % 180 !== 0
  const dw = (turned ? dest.height : dest.width) * scale
  const dh = (turned ? dest.width : dest.height) * scale
  draw(context, -dw / 2, -dh / 2, dw, dh)
  context.setTransform(1, 0, 0, 1, 0, 0)
}

/** A small live picture of the output frame, drawn from the player with the same plan the engine will use. */
export function FramePreview({ videoRef, plan, label, time }: { videoRef: React.RefObject<HTMLVideoElement | null>; plan: FramePlan; label: string; time: number }) {
  const canvasRef = React.useRef<HTMLCanvasElement>(null)
  const smallRef = React.useRef<HTMLCanvasElement | null>(null)
  const scale = Math.min(1, 240 / plan.width, 240 / plan.height)
  const paint = React.useCallback(() => {
    const canvas = canvasRef.current
    const video = videoRef.current
    if (!canvas || !video || video.readyState < 2) return
    smallRef.current ??= document.createElement("canvas")
    const context = canvas.getContext("2d")
    if (context) paintPlan(context, video, plan, scale, smallRef.current)
  }, [plan, scale, videoRef])
  React.useEffect(() => {
    paint()
    const video = videoRef.current
    video?.addEventListener("loadeddata", paint)
    video?.addEventListener("seeked", paint)
    return () => {
      video?.removeEventListener("loadeddata", paint)
      video?.removeEventListener("seeked", paint)
    }
  }, [paint, videoRef, time])
  return (
    <figure className="flex flex-col items-center gap-1.5 rounded-2xl border border-border bg-card/60 p-3">
      <canvas ref={canvasRef} width={Math.round(plan.width * scale)} height={Math.round(plan.height * scale)} role="img" aria-label={label} className="max-w-full rounded-md bg-black" data-testid="frame-preview" />
      <figcaption className="text-[11px] text-muted-foreground">Output {plan.width}×{plan.height}</figcaption>
    </figure>
  )
}

/* ------------------------------------------------------------ results */

/** The finished video, playable, with what it is. */
export function ResultVideo({ file, caption }: { file: File; caption: React.ReactNode }) {
  const ref = useBlobSource<HTMLVideoElement>(file)
  return (
    <figure className="rounded-2xl border border-border bg-card/60 p-3" data-testid="edit-result">
      <video ref={ref} controls playsInline preload="metadata" aria-label={`Result: ${file.name}`} className="mx-auto block max-h-72 max-w-full rounded-lg bg-black" />
      <figcaption className="mt-2 text-center text-[11px] text-muted-foreground">{caption} · {formatBytes(file.size)}</figcaption>
    </figure>
  )
}
