"use client"

import * as React from "react"

import { formatTime } from "@/lib/media/model/formats"
import { cn } from "@/lib/utils"

import { fractionOf, peaksForWidth, type WaveformPeaks } from "./waveform-peaks"

export type { WaveformPeaks }

/** A marked stretch on the waveform, such as a silence that will be cut (active) or kept (not). */
export type WaveformRegion = { start: number; end: number; active: boolean }

type Selection = { start: number; end: number }

type Props = {
  peaks: WaveformPeaks
  /** Seconds the peaks cover. */
  duration: number
  /** What the waveform shows, for screen readers ("Waveform of talk.mp3"). */
  label: string
  /** A start and end people can drag, or nudge with the arrow keys (Shift for whole seconds). */
  selection?: Selection
  onSelectionChange?: (selection: Selection) => void
  /** Shortest selection, seconds. */
  minLength?: number
  regions?: WaveformRegion[]
  onToggleRegion?: (index: number) => void
  /** What a region button says ("Silence 3: 1.2 s, will be cut"). */
  regionLabel?: (region: WaveformRegion, index: number) => string
  /** The playback position, drawn as a line. */
  playhead?: number | null
  /** Clicking the waveform (outside a handle or region) asks to play from there. */
  onSeek?: (seconds: number) => void
  disabled?: boolean
  className?: string
}

const STEP = 0.1

/**
 * A waveform drawn from precomputed peaks (on a canvas, sharp at any pixel ratio), with an optional draggable
 * selection, toggleable regions and a playhead. Used by Trim & Merge and Remove Silence, and meant for the
 * Podcast Editor next.
 */
export function Waveform({ peaks, duration, label, selection, onSelectionChange, minLength = 0.05, regions, onToggleRegion, regionLabel, playhead, onSeek, disabled, className }: Props) {
  const boxRef = React.useRef<HTMLDivElement>(null)
  const canvasRef = React.useRef<HTMLCanvasElement>(null)
  const accentRef = React.useRef<HTMLSpanElement>(null)
  const [width, setWidth] = React.useState(0)
  const [theme, setTheme] = React.useState(0)

  React.useEffect(() => {
    const box = boxRef.current
    if (!box) return
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)))
    observer.observe(box)
    // Colours come from the theme; redraw when it changes.
    const themeObserver = new MutationObserver(() => setTheme((value) => value + 1))
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style", "data-theme"] })
    return () => {
      observer.disconnect()
      themeObserver.disconnect()
    }
  }, [])

  React.useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !width) return
    const ratio = window.devicePixelRatio || 1
    const height = canvas.clientHeight
    canvas.width = Math.round(width * ratio)
    canvas.height = Math.round(height * ratio)
    const context = canvas.getContext("2d")
    if (!context) return
    context.setTransform(ratio, 0, 0, ratio, 0, 0)
    context.clearRect(0, 0, width, height)
    const muted = getComputedStyle(canvas).color
    const accent = accentRef.current ? getComputedStyle(accentRef.current).color : muted
    const columns = peaksForWidth(peaks, width)
    const middle = height / 2
    const from = selection ? fractionOf(selection.start, duration) * width : 0
    const to = selection ? fractionOf(selection.end, duration) * width : width
    for (let x = 0; x < columns.min.length; x++) {
      const top = middle - Math.min(1, columns.max[x]) * (middle - 2)
      const bottom = middle - Math.max(-1, columns.min[x]) * (middle - 2)
      context.fillStyle = selection && (x < from || x >= to) ? muted : accent
      context.fillRect(x, top, 1, Math.max(1, bottom - top))
    }
  }, [peaks, width, duration, selection, theme])

  const secondsAt = React.useCallback((clientX: number) => {
    const rect = boxRef.current!.getBoundingClientRect()
    return Math.min(duration, Math.max(0, ((clientX - rect.left) / Math.max(1, rect.width)) * duration))
  }, [duration])

  const move = React.useCallback((edge: "start" | "end", seconds: number) => {
    if (!selection || !onSelectionChange) return
    const rounded = Math.round(seconds * 1000) / 1000
    if (edge === "start") onSelectionChange({ start: Math.min(Math.max(0, rounded), selection.end - minLength), end: selection.end })
    else onSelectionChange({ start: selection.start, end: Math.max(Math.min(duration, rounded), selection.start + minLength) })
  }, [selection, onSelectionChange, minLength, duration])

  const [dragging, setDragging] = React.useState<"start" | "end" | null>(null)

  function startDrag(edge: "start" | "end", event: React.PointerEvent) {
    if (disabled) return
    event.preventDefault()
    event.stopPropagation()
    ;(event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId)
    setDragging(edge)
  }

  function onBackgroundDown(event: React.PointerEvent<HTMLDivElement>) {
    if (disabled || event.button !== 0) return
    const seconds = secondsAt(event.clientX)
    if (selection && onSelectionChange) {
      // The nearer handle jumps here and follows the pointer.
      const edge = Math.abs(seconds - selection.start) <= Math.abs(seconds - selection.end) ? "start" : "end"
      move(edge, seconds)
      event.currentTarget.setPointerCapture?.(event.pointerId)
      setDragging(edge)
    } else onSeek?.(seconds)
  }

  function onPointerMove(event: React.PointerEvent) {
    if (dragging) move(dragging, secondsAt(event.clientX))
  }

  function onKey(edge: "start" | "end", event: React.KeyboardEvent) {
    if (!selection || disabled) return
    const step = event.shiftKey ? 1 : event.altKey ? 0.01 : STEP
    const value = selection[edge]
    const next = { ArrowLeft: value - step, ArrowDown: value - step, ArrowRight: value + step, ArrowUp: value + step, PageDown: value - 10, PageUp: value + 10, Home: 0, End: duration }[event.key]
    if (next === undefined) return
    event.preventDefault()
    move(edge, next)
  }

  const [focusRegion, setFocusRegion] = React.useState(0)
  const regionRefs = React.useRef<(HTMLButtonElement | null)[]>([])
  const regionCount = regions?.length ?? 0
  const focusable = Math.min(focusRegion, Math.max(0, regionCount - 1))

  function onRegionKey(index: number, event: React.KeyboardEvent) {
    const next = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: regionCount - 1 }[event.key]
    if (next === undefined) return
    event.preventDefault()
    const target = Math.max(0, Math.min(regionCount - 1, next))
    setFocusRegion(target)
    regionRefs.current[target]?.focus()
  }

  const handle = (edge: "start" | "end") => {
    if (!selection) return null
    const value = selection[edge]
    return (
      <div
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={edge === "start" ? "Start" : "End"}
        aria-valuemin={edge === "start" ? 0 : Math.round((selection.start + minLength) * 1000) / 1000}
        aria-valuemax={edge === "start" ? Math.round((selection.end - minLength) * 1000) / 1000 : Math.round(duration * 1000) / 1000}
        aria-valuenow={Math.round(value * 1000) / 1000}
        aria-valuetext={formatTime(value, { tenths: true })}
        aria-disabled={disabled || undefined}
        data-edge={edge}
        onPointerDown={(event) => startDrag(edge, event)}
        onKeyDown={(event) => onKey(edge, event)}
        className={cn(
          "group absolute top-0 bottom-0 z-20 flex w-5 -translate-x-1/2 cursor-ew-resize touch-none justify-center outline-none",
          disabled && "pointer-events-none opacity-50",
        )}
        style={{ left: `${fractionOf(value, duration) * 100}%` }}
      >
        <span className="h-full w-0.5 bg-primary group-focus-visible:w-1" />
        <span className={cn("absolute top-1/2 h-8 w-3 -translate-y-1/2 rounded-full border-2 border-primary bg-background shadow-sm group-focus-visible:ring-2 group-focus-visible:ring-ring", dragging === edge && "bg-primary")} />
      </div>
    )
  }

  return (
    <div className={cn("select-none", className)}>
      <div
        ref={boxRef}
        role="group"
        aria-label={label}
        className={cn("relative h-28 overflow-hidden rounded-2xl border border-border bg-background/40", !disabled && (selection || onSeek) && "cursor-pointer")}
        onPointerDown={onBackgroundDown}
        onPointerMove={onPointerMove}
        onPointerUp={() => setDragging(null)}
        onPointerCancel={() => setDragging(null)}
      >
        <span ref={accentRef} className="hidden text-primary" aria-hidden="true" />
        <canvas ref={canvasRef} className="absolute inset-0 h-full w-full text-muted-foreground/45" aria-hidden="true" />
        <span className="pointer-events-none absolute inset-x-0 top-1/2 h-px bg-border" aria-hidden="true" />
        {selection && (
          <>
            <span className="pointer-events-none absolute inset-y-0 left-0 bg-background/45" style={{ width: `${fractionOf(selection.start, duration) * 100}%` }} aria-hidden="true" />
            <span className="pointer-events-none absolute inset-y-0 right-0 bg-background/45" style={{ width: `${(1 - fractionOf(selection.end, duration)) * 100}%` }} aria-hidden="true" />
          </>
        )}
        {regions && regions.length > 0 && (
          <div role="group" aria-label="Silent stretches. Arrow keys move between them; Enter turns one on or off.">
            {regions.map((region, index) => (
              <button
                key={`${region.start}-${region.end}`}
                ref={(element) => { regionRefs.current[index] = element }}
                type="button"
                tabIndex={index === focusable ? 0 : -1}
                aria-pressed={region.active}
                aria-label={regionLabel?.(region, index) ?? `${formatTime(region.start, { tenths: true })} to ${formatTime(region.end, { tenths: true })}`}
                data-region={index}
                disabled={disabled}
                onPointerDown={(event) => event.stopPropagation()}
                onFocus={() => setFocusRegion(index)}
                onKeyDown={(event) => onRegionKey(index, event)}
                onClick={() => onToggleRegion?.(index)}
                className={cn(
                  "absolute inset-y-0 z-10 min-w-[3px] border-x outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                  // Hatched where it will be cut, an outline where it's kept: readable in every theme, colour or not.
                  region.active
                    ? "border-foreground/45 bg-background/55 text-foreground/35 [background-image:repeating-linear-gradient(135deg,currentColor_0,currentColor_1px,transparent_1px,transparent_6px)] hover:bg-background/30"
                    : "border-dashed border-muted-foreground/60 bg-transparent hover:bg-muted/40",
                )}
                style={{ left: `${fractionOf(region.start, duration) * 100}%`, width: `${(fractionOf(region.end, duration) - fractionOf(region.start, duration)) * 100}%` }}
              />
            ))}
          </div>
        )}
        {handle("start")}
        {handle("end")}
        {playhead !== null && playhead !== undefined && (
          <span className="pointer-events-none absolute inset-y-0 z-20 w-px bg-foreground" style={{ left: `${fractionOf(playhead, duration) * 100}%` }} data-testid="waveform-playhead" aria-hidden="true" />
        )}
      </div>
      <div className="mt-1.5 flex justify-between font-mono text-[11px] text-muted-foreground tabular-nums" aria-hidden="true">
        <span>0:00</span>
        <span>{formatTime(duration / 2)}</span>
        <span>{formatTime(duration, { tenths: duration < 60 })}</span>
      </div>
    </div>
  )
}
