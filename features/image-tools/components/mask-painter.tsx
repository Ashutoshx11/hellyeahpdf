"use client"

import * as React from "react"

import type { Point, Stroke } from "../model/ai-mask"
import type { Size } from "../model/geometry"
import { useBlobImage } from "./image-tool-ui"

/** Masks need to show on any photo, so this one colour is used whatever the theme. */
const MASK_COLOR = "rgb(255, 45, 85)"

type Props = {
  image: Blob
  size: Size
  strokes: Stroke[]
  /** Brush diameter in screen pixels. */
  brush: number
  disabled?: boolean
  onStroke: (stroke: Stroke) => void
  describedBy?: string
}

/**
 * The photo with a paint layer over it. Strokes are recorded in image pixels, so the mask is the same whatever
 * size the photo is shown at; the layer is redrawn from them whenever it resizes.
 */
export function MaskPainter({ image, size, strokes, brush, disabled, onStroke, describedBy }: Props) {
  const imageRef = useBlobImage(image)
  const canvasRef = React.useRef<HTMLCanvasElement>(null)
  const current = React.useRef<Stroke | null>(null)
  const hover = React.useRef<Point | null>(null)
  const frame = React.useRef(0)
  const latest = React.useRef({ strokes, brush })
  React.useEffect(() => { latest.current = { strokes, brush } })

  const draw = React.useCallback(() => {
    cancelAnimationFrame(frame.current)
    frame.current = requestAnimationFrame(() => {
      const canvas = canvasRef.current
      const context = canvas?.getContext("2d")
      if (!canvas || !context) return
      const scale = canvas.width / size.width
      context.clearRect(0, 0, canvas.width, canvas.height)
      context.fillStyle = MASK_COLOR
      context.strokeStyle = MASK_COLOR
      context.lineCap = "round"
      context.lineJoin = "round"
      const all = current.current ? [...latest.current.strokes, current.current] : latest.current.strokes
      for (const stroke of all) {
        const radius = stroke.radius * scale
        if (stroke.points.length === 1) {
          context.beginPath()
          context.arc(stroke.points[0][0] * scale, stroke.points[0][1] * scale, radius, 0, Math.PI * 2)
          context.fill()
          continue
        }
        context.lineWidth = radius * 2
        context.beginPath()
        context.moveTo(stroke.points[0][0] * scale, stroke.points[0][1] * scale)
        for (const [x, y] of stroke.points.slice(1)) context.lineTo(x * scale, y * scale)
        context.stroke()
      }
      // The brush outline under the pointer.
      if (hover.current && !disabled) {
        const dpr = canvas.width / canvas.getBoundingClientRect().width || 1
        context.lineWidth = 1.5 * dpr
        context.strokeStyle = "#fff"
        context.beginPath()
        context.arc(hover.current[0] * scale, hover.current[1] * scale, (latest.current.brush / 2) * dpr, 0, Math.PI * 2)
        context.stroke()
      }
    })
  }, [size.width, disabled])

  // Keeps the layer's pixels matched to its size on screen.
  React.useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const fit = () => {
      const box = canvas.getBoundingClientRect()
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      canvas.width = Math.max(1, Math.round(box.width * dpr))
      canvas.height = Math.max(1, Math.round(box.height * dpr))
      draw()
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(canvas)
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame.current)
    }
  }, [draw])

  React.useEffect(() => { draw() }, [strokes, brush, draw])

  const toImage = (event: React.PointerEvent): Point => {
    const box = event.currentTarget.getBoundingClientRect()
    return [((event.clientX - box.left) / box.width) * size.width, ((event.clientY - box.top) / box.height) * size.height]
  }
  const radiusInImage = (event: React.PointerEvent) => (brush / 2) * (size.width / event.currentTarget.getBoundingClientRect().width)

  return (
    <div className="relative mx-auto overflow-hidden rounded-2xl border border-border bg-muted" style={{ aspectRatio: `${size.width} / ${size.height}`, maxWidth: `min(100%, ${Math.round(560 * size.width / size.height)}px)` }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a local blob */}
      <img ref={imageRef} alt="The image being edited" className="absolute inset-0 size-full object-fill select-none" draggable={false} />
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={`Mask: ${strokes.length} stroke${strokes.length === 1 ? "" : "s"} painted`}
        aria-describedby={describedBy}
        data-testid="mask-canvas"
        // Focusable so its keyboard shortcuts (undo, redo, brush size) work after clicking or tabbing to it.
        tabIndex={0}
        className="absolute inset-0 size-full touch-none opacity-55 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        style={{ cursor: disabled ? "not-allowed" : "crosshair" }}
        data-disabled={disabled}
        onPointerDown={(event) => {
          if (disabled || event.button !== 0) return
          event.currentTarget.focus({ preventScroll: true })
          event.currentTarget.setPointerCapture(event.pointerId)
          current.current = { radius: radiusInImage(event), points: [toImage(event)] }
          draw()
        }}
        onPointerMove={(event) => {
          const point = toImage(event)
          hover.current = event.pointerType === "mouse" ? point : null
          const stroke = current.current
          if (stroke) {
            const [lastX, lastY] = stroke.points.at(-1)!
            if (Math.hypot(point[0] - lastX, point[1] - lastY) >= stroke.radius / 4) stroke.points.push(point)
          }
          draw()
        }}
        onPointerUp={() => {
          const stroke = current.current
          current.current = null
          if (stroke) onStroke(stroke)
          draw()
        }}
        onPointerCancel={() => { current.current = null; draw() }}
        onPointerLeave={() => { hover.current = null; draw() }}
      />
    </div>
  )
}
