"use client"

import * as React from "react"
import { Minus, Plus } from "lucide-react"

import { cn } from "@/lib/utils"

import { sliderToZoom, zoomToSlider, type ZoomRange } from "@/lib/media/model/timeline-scale"

/**
 * Zooming a timeline from its scroll area: Ctrl/⌘ + wheel (which is also what a trackpad pinch sends) and a two-finger
 * pinch on touch screens, each anchored where it happens. `onZoom` gets the factor and the screen x to keep still.
 * Shift + wheel pans sideways, which the browser already does.
 */
export function useTimelineZoomGestures(ref: React.RefObject<HTMLElement | null>, onZoom: (factor: number, clientX: number) => void) {
  const callback = React.useRef(onZoom)
  React.useEffect(() => { callback.current = onZoom })

  React.useEffect(() => {
    const element = ref.current
    if (!element) return
    const onWheel = (event: WheelEvent) => {
      if (!(event.ctrlKey || event.metaKey)) return
      event.preventDefault()
      callback.current(Math.exp(-event.deltaY / 300), event.clientX)
    }
    let pinch: { distance: number } | null = null
    const spread = (touches: TouchList) => Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY)
    const onTouchStart = (event: TouchEvent) => { pinch = event.touches.length === 2 ? { distance: spread(event.touches) } : null }
    const onTouchMove = (event: TouchEvent) => {
      if (!pinch || event.touches.length !== 2) return
      event.preventDefault()
      const distance = spread(event.touches)
      if (distance < 1 || pinch.distance < 1) return
      callback.current(distance / pinch.distance, (event.touches[0].clientX + event.touches[1].clientX) / 2)
      pinch.distance = distance
    }
    const onTouchEnd = (event: TouchEvent) => { if (event.touches.length < 2) pinch = null }
    element.addEventListener("wheel", onWheel, { passive: false })
    element.addEventListener("touchstart", onTouchStart, { passive: true })
    element.addEventListener("touchmove", onTouchMove, { passive: false })
    element.addEventListener("touchend", onTouchEnd)
    element.addEventListener("touchcancel", onTouchEnd)
    return () => {
      element.removeEventListener("wheel", onWheel)
      element.removeEventListener("touchstart", onTouchStart)
      element.removeEventListener("touchmove", onTouchMove)
      element.removeEventListener("touchend", onTouchEnd)
      element.removeEventListener("touchcancel", onTouchEnd)
    }
  }, [ref])
}

/** Zoom out, a zoom slider (equal ratios per step), zoom in, and fit. Buttons take the toolbar's own button style. */
export function ZoomControl({ zoom, range, onZoom, onFit, fit, fitLabel, buttonClassName, className }: {
  zoom: number
  range: ZoomRange
  onZoom: (zoom: number) => void
  onFit: () => void
  /** What the fit button shows; `fitLabel` names it when that's an icon. */
  fit: React.ReactNode
  fitLabel?: string
  buttonClassName: string
  className?: string
}) {
  return (
    <div className={cn("flex items-center gap-0.5", className)} role="group" aria-label="Timeline zoom">
      <button type="button" className={buttonClassName} onClick={() => onZoom(zoom / 1.5)} disabled={zoom <= range.min} aria-label="Zoom out" title="Zoom out (Ctrl scroll or pinch)"><Minus className="size-3.5" aria-hidden="true" /></button>
      <input
        type="range"
        min={0}
        max={1000}
        step={1}
        value={zoomToSlider(zoom, range)}
        onChange={(event) => onZoom(sliderToZoom(Number(event.target.value), range))}
        aria-label="Zoom"
        aria-valuetext={`${Math.round(zoom * 10) / 10} pixels per second`}
        data-testid="timeline-zoom"
        className={cn(
          // Hidden on phone-width editors, where it would push the zoom buttons onto a row of their own; pinch zooms there.
          "hidden h-6 w-20 shrink-0 cursor-pointer appearance-none bg-transparent outline-none @md:block @4xl:w-24",
          "[&::-webkit-slider-runnable-track]:h-1 [&::-webkit-slider-runnable-track]:rounded-full [&::-webkit-slider-runnable-track]:bg-[var(--timeline-tick)]",
          "[&::-webkit-slider-thumb]:-mt-1 [&::-webkit-slider-thumb]:size-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-foreground [&::-webkit-slider-thumb]:shadow-sm",
          "[&::-moz-range-track]:h-1 [&::-moz-range-track]:rounded-full [&::-moz-range-track]:bg-[var(--timeline-tick)]",
          "[&::-moz-range-thumb]:size-3 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-foreground",
          "focus-visible:[&::-webkit-slider-thumb]:ring-2 focus-visible:[&::-webkit-slider-thumb]:ring-ring focus-visible:[&::-webkit-slider-thumb]:ring-offset-2 focus-visible:[&::-webkit-slider-thumb]:ring-offset-background",
        )}
      />
      <button type="button" className={buttonClassName} onClick={() => onZoom(zoom * 1.5)} disabled={zoom >= range.max} aria-label="Zoom in" title="Zoom in (Ctrl scroll or pinch)"><Plus className="size-3.5" aria-hidden="true" /></button>
      <button type="button" className={buttonClassName} onClick={onFit} aria-label={fitLabel} title={fitLabel ?? "Fit the whole timeline"}>{fit}</button>
    </div>
  )
}
