"use client"

import * as React from "react"

import { cn } from "@/lib/utils"

import { CROP_HANDLES, DEFAULT_LOOK, dragCrop, FULL_CROP, lookOf, type Crop, type CropHandle } from "../model/look"
import { withLook } from "../model/look-presets"
import type { ScreenProject } from "../model/project"
import { screenRect } from "../render/draw"
import type { ScreenEditor } from "../hooks/use-screen-editor"

type Frame = { left: number; top: number; width: number; height: number }

/** The project as the crop editor shows it: the whole recording, flat, with no frame, crop or inset. */
export function uncropped(doc: ScreenProject): ScreenProject {
  return { ...doc, style: { ...withLook(doc.style, { frame: "none", camera3d: DEFAULT_LOOK.camera3d, crop: FULL_CROP }), inset: 0 } }
}

const HANDLE_CURSOR: Record<CropHandle, string> = { move: "cursor-move", n: "cursor-ns-resize", s: "cursor-ns-resize", e: "cursor-ew-resize", w: "cursor-ew-resize", ne: "cursor-nesw-resize", sw: "cursor-nesw-resize", nw: "cursor-nwse-resize", se: "cursor-nwse-resize" }
const HANDLE_LABEL: Record<CropHandle, string> = { move: "Move the crop", n: "Top edge", s: "Bottom edge", e: "Right edge", w: "Left edge", ne: "Top right corner", nw: "Top left corner", se: "Bottom right corner", sw: "Bottom left corner" }

/**
 * Crop handles over the preview, which shows the whole recording while this is open. Drag an edge, a corner or the
 * middle; arrow keys nudge the focused handle by 1 px of the recording (Shift: 10 px).
 */
export function CropOverlay({ editor, doc, frame }: { editor: ScreenEditor; doc: ScreenProject; frame: Frame }) {
  const W = 1000
  const H = W / (frame.width / frame.height)
  const rect = screenRect(uncropped(doc), W, H)
  const crop = lookOf(doc.style).crop
  const drag = React.useRef<{ handle: CropHandle; x: number; y: number; start: Crop; pointer: number } | null>(null)
  const last = React.useRef<ScreenProject | null>(null)
  const source = doc.sources.screen
  const box = {
    left: frame.left + ((rect.x + crop.x * rect.width) / W) * frame.width,
    top: frame.top + ((rect.y + crop.y * rect.height) / H) * frame.height,
    width: ((crop.width * rect.width) / W) * frame.width,
    height: ((crop.height * rect.height) / H) * frame.height,
  }
  const pxPerFraction = { x: (rect.width / W) * frame.width, y: (rect.height / H) * frame.height }

  const apply = (next: Crop, commit: boolean) => {
    const base = editor.present ?? doc
    const updated = { ...base, style: withLook(base.style, { crop: next }) }
    if (commit) editor.commit(updated)
    else { last.current = updated; editor.preview(updated) }
  }

  const handleOf = (target: EventTarget) => ((target as HTMLElement).closest?.("[data-handle]") as HTMLElement | null)?.dataset.handle as CropHandle | undefined
  // One set of listeners on the overlay; each handle says which it is in data-handle.
  const handlers = {
    onPointerDown: (event: React.PointerEvent<HTMLElement>) => {
      const handle = handleOf(event.target)
      if (event.button !== 0 || !handle) return
      event.stopPropagation()
      event.preventDefault()
      event.currentTarget.setPointerCapture?.(event.pointerId)
      drag.current = { handle, x: event.clientX, y: event.clientY, start: crop, pointer: event.pointerId }
    },
    onPointerMove: (event: React.PointerEvent<HTMLElement>) => {
      const active = drag.current
      if (!active || active.pointer !== event.pointerId) return
      apply(dragCrop(active.start, active.handle, (event.clientX - active.x) / pxPerFraction.x, (event.clientY - active.y) / pxPerFraction.y), false)
    },
    onPointerUp: (event: React.PointerEvent<HTMLElement>) => {
      if (drag.current?.pointer !== event.pointerId) return
      drag.current = null
      if (last.current) editor.commit(last.current)
      last.current = null
    },
    onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => {
      const handle = handleOf(event.target)
      if (!handle) return
      const step = (event.shiftKey ? 10 : 1)
      const dx = event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0
      const dy = event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0
      if (!dx && !dy) return
      event.preventDefault()
      event.stopPropagation()
      apply(dragCrop(crop, handle, dx / (source?.width || 1920), dy / (source?.height || 1080)), true)
    },
  }

  const position = (handle: Exclude<CropHandle, "move">) => ({
    left: handle.includes("w") ? 0 : handle.includes("e") ? "100%" : "50%",
    top: handle.includes("n") ? 0 : handle.includes("s") ? "100%" : "50%",
  })
  const outside = `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${box.left - frame.left}px ${box.top - frame.top}px, ${box.left - frame.left}px ${box.top - frame.top + box.height}px, ${box.left - frame.left + box.width}px ${box.top - frame.top + box.height}px, ${box.left - frame.left + box.width}px ${box.top - frame.top}px, ${box.left - frame.left}px ${box.top - frame.top}px)`
  return (
    <div className="absolute inset-0" data-testid="crop-overlay" role="group" aria-label="Crop the recording" {...handlers}>
      <div className="pointer-events-none absolute bg-black/55" style={{ ...frame, clipPath: outside }} />
      <div className={cn("absolute touch-none outline-none focus-visible:ring-2 focus-visible:ring-ring", HANDLE_CURSOR.move)} style={box} tabIndex={0} aria-label={HANDLE_LABEL.move} data-testid="crop-box" data-handle="move">
        <div className="pointer-events-none absolute inset-0 border border-white shadow-[0_0_0_1px_rgba(0,0,0,0.4)]" />
        {/* Thirds, to line things up. */}
        <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3 opacity-40">
          {Array.from({ length: 9 }, (_, index) => <span key={index} className="border-[0.5px] border-white/70" />)}
        </div>
        {CROP_HANDLES.map((handle) => (
          <span key={handle} role="slider" tabIndex={0} aria-label={HANDLE_LABEL[handle]} aria-valuetext={HANDLE_LABEL[handle]} data-testid={`crop-${handle}`}
            className={cn("absolute flex size-7 -translate-x-1/2 -translate-y-1/2 touch-none items-center justify-center outline-none focus-visible:[&>span]:ring-2 focus-visible:[&>span]:ring-ring", HANDLE_CURSOR[handle])}
            style={position(handle)} data-handle={handle}>
            <span className={cn("block rounded-[3px] border border-black/30 bg-white shadow-[0_1px_4px_rgba(0,0,0,0.45)]", handle.length === 2 ? "size-3" : handle === "n" || handle === "s" ? "h-1.5 w-5" : "h-5 w-1.5")} />
          </span>
        ))}
      </div>
    </div>
  )
}
