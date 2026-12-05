"use client"

import * as React from "react"
import { Minus, Plus, RotateCcw } from "lucide-react"

import { cn } from "@/lib/utils"

import type { Size } from "../model/geometry"
import { CENTERED, panPlacement, placedRect, zoomPlacement, type Placement, type PlacementLimits } from "../model/placement"
import { useBlobImage } from "./image-tool-ui"

const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
const ZOOM_STEP = 1.1

type Drag = { pointer: number; x: number; y: number; start: Placement; frame: Size }

type Props = Omit<React.HTMLAttributes<HTMLDivElement>, "onChange"> & {
  file: Blob
  /** Width ÷ height of the frame. The frame's own size comes from its CSS. */
  aspect: number
  placement: Placement
  limits: PlacementLimits
  onChange: (placement: Placement) => void
  /** CSS filter for the photo only, such as the passport tool's brightness and contrast. */
  filter?: string
  /** Read once the photo has loaded. */
  onNatural?: (size: Size) => void
  label: string
  disabled?: boolean
  children?: React.ReactNode
}

/**
 * A photo inside a frame that people can move and zoom: drag it, use the mouse wheel, or focus it and use
 * the arrow keys (Shift for bigger steps), + and − to zoom and 0 to centre. Shows exactly what the renderer
 * draws, because both use the same placement maths.
 */
export function PlacedPhoto({ file, aspect, placement, limits, onChange, filter, onNatural, label, disabled, children, className, ...rest }: Props) {
  const frameRef = React.useRef<HTMLDivElement>(null)
  const imageRef = useBlobImage(file)
  const [natural, setNatural] = React.useState<Size | null>(null)
  const [dragPlacement, setDragPlacement] = React.useState<Placement | null>(null)
  const drag = React.useRef<Drag | null>(null)
  const latest = React.useRef({ placement, natural, limits, onChange, disabled })
  React.useEffect(() => { latest.current = { placement, natural, limits, onChange, disabled } })

  const shown = dragPlacement ?? placement
  const frameUnits = { width: aspect, height: 1 }
  const rect = natural ? placedRect(natural, frameUnits, shown) : null

  const frameSize = (): Size => {
    const box = frameRef.current?.getBoundingClientRect()
    return { width: box?.width || aspect, height: box?.height || 1 }
  }

  // Wheel zoom needs a non-passive listener so the page doesn't scroll at the same time.
  React.useEffect(() => {
    const frame = frameRef.current
    if (!frame) return
    const wheel = (event: WheelEvent) => {
      const { placement: current, natural: size, limits: bounds, onChange: change, disabled: off } = latest.current
      if (!size || off) return
      event.preventDefault()
      change(zoomPlacement(current, event.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP, size, frameSize(), bounds))
    }
    frame.addEventListener("wheel", wheel, { passive: false })
    return () => frame.removeEventListener("wheel", wheel)
    // frameSize reads the ref at call time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const start = (event: React.PointerEvent<HTMLDivElement>) => {
    rest.onPointerDown?.(event)
    if (!natural || disabled || event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, start: placement, frame: frameSize() }
  }
  const move = (event: React.PointerEvent<HTMLDivElement>) => {
    const current = drag.current
    if (!current || current.pointer !== event.pointerId || !natural) return
    setDragPlacement(panPlacement(current.start, event.clientX - current.x, event.clientY - current.y, natural, current.frame, limits))
  }
  const end = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!drag.current || drag.current.pointer !== event.pointerId) return
    drag.current = null
    if (dragPlacement) onChange(dragPlacement)
    setDragPlacement(null)
  }
  const key = (event: React.KeyboardEvent<HTMLDivElement>) => {
    rest.onKeyDown?.(event)
    if (event.defaultPrevented || !natural || disabled) return
    const frame = frameSize()
    const arrow = ARROWS[event.key]
    let next: Placement | null = null
    if (arrow) {
      const distance = Math.min(frame.width, frame.height) * (event.shiftKey ? 0.1 : 0.02)
      // Arrow keys move the photo, the way dragging does.
      next = panPlacement(placement, arrow[0] * distance, arrow[1] * distance, natural, frame, limits)
    } else if (event.key === "+" || event.key === "=") next = zoomPlacement(placement, ZOOM_STEP, natural, frame, limits)
    else if (event.key === "-" || event.key === "_") next = zoomPlacement(placement, 1 / ZOOM_STEP, natural, frame, limits)
    else if (event.key === "0") next = CENTERED
    if (!next) return
    event.preventDefault()
    onChange(next)
  }

  return (
    <div
      {...rest}
      ref={frameRef}
      role="group"
      tabIndex={0}
      aria-label={`${label}. Drag or use the arrow keys to move the photo; + and − zoom, 0 centres it.`}
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      onKeyDown={key}
      className={cn("relative touch-none overflow-hidden outline-none select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background", natural && !disabled ? (dragPlacement ? "cursor-grabbing" : "cursor-grab") : "", className)}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- a local blob preview */}
      <img
        ref={imageRef}
        alt=""
        draggable={false}
        onLoad={(event) => {
          const size = { width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight }
          setNatural(size)
          onNatural?.(size)
        }}
        className={cn("pointer-events-none absolute block", !rect && "invisible")}
        style={rect ? { left: `${(rect.x / aspect) * 100}%`, top: `${rect.y * 100}%`, width: `${(rect.width / aspect) * 100}%`, height: `${rect.height * 100}%`, maxWidth: "none", filter } : undefined}
      />
      {children}
    </div>
  )
}

/** Zoom out, a zoom slider, zoom in and centre: the pointer-free way to frame a photo. */
export function ZoomControls({ placement, limits, natural, frame, onChange, disabled, label = "Zoom" }: {
  placement: Placement
  limits: PlacementLimits
  natural: Size | null
  /** Any size with the frame's shape. */
  frame: Size
  onChange: (placement: Placement) => void
  disabled?: boolean
  label?: string
}) {
  const id = React.useId()
  const off = disabled || !natural
  const zoomTo = (zoom: number) => natural && onChange(zoomPlacement(placement, zoom / placement.zoom, natural, frame, limits))
  const button = "flex size-11 @4xl:size-8 shrink-0 items-center justify-center rounded-lg border border-border bg-background/30 text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40"
  return (
    <div className="flex min-w-0 items-center gap-2">
      <button type="button" className={button} disabled={off || placement.zoom <= limits.minZoom + 1e-6} onClick={() => zoomTo(placement.zoom / ZOOM_STEP)} aria-label="Zoom out"><Minus className="size-3.5" aria-hidden="true" /></button>
      <label htmlFor={id} className="sr-only">{label}</label>
      <input
        id={id}
        type="range"
        min={Math.round(limits.minZoom * 100)}
        max={Math.round(limits.maxZoom * 100)}
        value={Math.round(placement.zoom * 100)}
        disabled={off}
        onChange={(event) => zoomTo(Number(event.target.value) / 100)}
        className="studio-range h-11 min-w-0 flex-1 cursor-pointer appearance-none bg-transparent outline-none @4xl:h-8"
        style={{ "--fill": `${limits.maxZoom === limits.minZoom ? 0 : ((placement.zoom - limits.minZoom) / (limits.maxZoom - limits.minZoom)) * 100}%` } as React.CSSProperties}
        aria-valuetext={`${Math.round(placement.zoom * 100)}%`}
      />
      <button type="button" className={button} disabled={off || placement.zoom >= limits.maxZoom - 1e-6} onClick={() => zoomTo(placement.zoom * ZOOM_STEP)} aria-label="Zoom in"><Plus className="size-3.5" aria-hidden="true" /></button>
      <button type="button" className={button} disabled={off} onClick={() => onChange(CENTERED)} aria-label="Centre and reset zoom" title="Centre and reset zoom"><RotateCcw className="size-3.5" aria-hidden="true" /></button>
    </div>
  )
}
