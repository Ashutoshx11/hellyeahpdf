"use client"

import * as React from "react"
import { RotateCcw } from "lucide-react"

import { cn } from "@/lib/utils"

import { centeredCrop, moveRect, resizeRect, toPixels, toRelative, type Corner, type Rect, type RelativeRect, type Size } from "../model/geometry"
import { useBlobImage } from "./image-tool-ui"

const CORNERS: { corner: Corner; label: string; className: string }[] = [
  { corner: "nw", label: "top-left", className: "-top-3 -left-3 cursor-nwse-resize" },
  { corner: "ne", label: "top-right", className: "-top-3 -right-3 cursor-nesw-resize" },
  { corner: "sw", label: "bottom-left", className: "-bottom-3 -left-3 cursor-nesw-resize" },
  { corner: "se", label: "bottom-right", className: "-bottom-3 -right-3 cursor-nwse-resize" },
]

const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }

type Drag = { pointer: number; corner: Corner | null; startX: number; startY: number; start: Rect; scale: number }

/**
 * A crop box over a preview of one image: drag it to move, drag a corner to resize, or use the arrow keys
 * (Shift for bigger steps) on the box or a corner. Changes are reported when a drag ends, as fractions.
 */
export function CropEditor({ file, aspect, box, onChange }: { file: File; aspect: number | null; box?: RelativeRect; onChange: (box: RelativeRect | undefined) => void }) {
  const [natural, setNatural] = React.useState<Size | null>(null)
  const [broken, setBroken] = React.useState(false)
  const [dragRect, setDragRect] = React.useState<Rect | null>(null)
  // Keyed by image in the page, so a new file always starts with a fresh preview.
  const imageRef = useBlobImage(file)
  const drag = React.useRef<Drag | null>(null)

  const committed = natural ? (box ? toPixels(box, natural) : centeredCrop(natural, aspect)) : null
  const rect = dragRect ?? committed
  const minSide = natural ? Math.max(1, Math.min(16, Math.round(Math.min(natural.width, natural.height) / 20))) : 1

  const commit = (next: Rect) => {
    if (natural) onChange(toRelative(next, natural))
  }

  const step = (event: React.KeyboardEvent) => (natural ? Math.max(1, Math.round(Math.max(natural.width, natural.height) * (event.shiftKey ? 0.05 : 0.005))) : 1)

  const startDrag = (event: React.PointerEvent, corner: Corner | null) => {
    if (!rect || !natural || !imageRef.current || event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
    drag.current = { pointer: event.pointerId, corner, startX: event.clientX, startY: event.clientY, start: rect, scale: natural.width / imageRef.current.getBoundingClientRect().width }
  }
  const moveDrag = (event: React.PointerEvent) => {
    const current = drag.current
    if (!current || current.pointer !== event.pointerId || !natural) return
    const dx = (event.clientX - current.startX) * current.scale
    const dy = (event.clientY - current.startY) * current.scale
    setDragRect(current.corner ? resizeRect(current.start, current.corner, dx, dy, natural, aspect, minSide) : moveRect(current.start, dx, dy, natural))
  }
  const endDrag = (event: React.PointerEvent) => {
    if (!drag.current || drag.current.pointer !== event.pointerId) return
    drag.current = null
    if (dragRect) commit(dragRect)
    setDragRect(null)
  }

  const keyMove = (event: React.KeyboardEvent) => {
    const arrow = ARROWS[event.key]
    if (!arrow || !rect || !natural) return
    event.preventDefault()
    commit(moveRect(rect, arrow[0] * step(event), arrow[1] * step(event), natural))
  }
  const keyResize = (event: React.KeyboardEvent, corner: Corner) => {
    const arrow = ARROWS[event.key]
    if (!arrow || !rect || !natural) return
    event.preventDefault()
    event.stopPropagation()
    commit(resizeRect(rect, corner, arrow[0] * step(event), arrow[1] * step(event), natural, aspect, minSide))
  }

  const percent = (value: number, total: number) => `${(value / total) * 100}%`

  return (
    <div className="mb-4 rounded-2xl border border-border bg-background/30 p-3 sm:p-4">
      <div className="flex items-center justify-center overflow-hidden rounded-xl bg-[conic-gradient(var(--muted)_25%,transparent_0_50%,var(--muted)_0_75%,transparent_0)] bg-[length:16px_16px] p-4 sm:p-6">
        {broken && <p className="py-16 text-center text-[12px]/[16px] text-muted-foreground">This browser can’t show a preview of {file.name}. A centred crop will still be tried.</p>}
        {!broken && (
          <div className="relative inline-block max-w-full touch-none select-none">
            {/* eslint-disable-next-line @next/next/no-img-element -- a local blob preview */}
            <img
              ref={imageRef}
              alt={`Preview of ${file.name}`}
              draggable={false}
              onLoad={(event) => setNatural({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })}
              onError={() => setBroken(true)}
              className="block max-h-[min(55vh,440px)] max-w-full"
            />
            {natural && rect && (
              <div className="absolute inset-0">
                {/* The parts cut away, dimmed */}
                <div className="pointer-events-none absolute inset-x-0 top-0 bg-black/55" style={{ height: percent(rect.y, natural.height) }} />
                <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-black/55" style={{ height: percent(natural.height - rect.y - rect.height, natural.height) }} />
                <div className="pointer-events-none absolute left-0 bg-black/55" style={{ top: percent(rect.y, natural.height), height: percent(rect.height, natural.height), width: percent(rect.x, natural.width) }} />
                <div className="pointer-events-none absolute right-0 bg-black/55" style={{ top: percent(rect.y, natural.height), height: percent(rect.height, natural.height), width: percent(natural.width - rect.x - rect.width, natural.width) }} />
                <div
                  role="group"
                  tabIndex={0}
                  aria-label={`Crop area, ${Math.round(rect.width)} by ${Math.round(rect.height)} pixels. Arrow keys move it; Shift moves further.`}
                  data-testid="crop-box"
                  onPointerDown={(event) => startDrag(event, null)}
                  onPointerMove={moveDrag}
                  onPointerUp={endDrag}
                  onPointerCancel={endDrag}
                  onKeyDown={keyMove}
                  className="absolute cursor-move border border-white outline-none focus-visible:ring-2 focus-visible:ring-white/80"
                  style={{ left: percent(rect.x, natural.width), top: percent(rect.y, natural.height), width: percent(rect.width, natural.width), height: percent(rect.height, natural.height) }}
                >
                  {/* Rule-of-thirds guides */}
                  <span className="pointer-events-none absolute inset-y-0 left-1/3 w-px bg-white/35" />
                  <span className="pointer-events-none absolute inset-y-0 left-2/3 w-px bg-white/35" />
                  <span className="pointer-events-none absolute inset-x-0 top-1/3 h-px bg-white/35" />
                  <span className="pointer-events-none absolute inset-x-0 top-2/3 h-px bg-white/35" />
                  {CORNERS.map(({ corner, label, className }) => (
                    <button
                      key={corner}
                      type="button"
                      aria-label={`Resize crop from the ${label} corner`}
                      onPointerDown={(event) => startDrag(event, corner)}
                      onPointerMove={moveDrag}
                      onPointerUp={endDrag}
                      onPointerCancel={endDrag}
                      onKeyDown={(event) => keyResize(event, corner)}
                      className={cn("absolute flex size-6 items-center justify-center outline-none focus-visible:[&>span]:ring-2 focus-visible:[&>span]:ring-white", className)}
                    >
                      <span className="size-3 rounded-[3px] border border-black/40 bg-white shadow" />
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
        <span className="truncate">
          {natural && rect ? <><span className="font-medium text-foreground tabular-nums" data-testid="crop-size">{Math.round(rect.width)} × {Math.round(rect.height)} px</span> of {natural.width} × {natural.height}</> : "Loading preview…"}
        </span>
        <button type="button" onClick={() => onChange(undefined)} disabled={!box} className="flex items-center gap-1.5 rounded-lg px-2 py-1 font-medium hover:bg-accent hover:text-foreground disabled:opacity-40">
          <RotateCcw className="size-3" aria-hidden="true" /> Centre again
        </button>
      </div>
    </div>
  )
}
