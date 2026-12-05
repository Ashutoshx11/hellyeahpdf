"use client"

import * as React from "react"

import { cn } from "@/lib/utils"

/**
 * The dot grid behind a drop target. At rest it is a faint, even grid. When the pointer is over it, the dots under
 * the pointer swell a little. While a file is dragged over it, they swell into a halftone spot that follows the file.
 * On a drop, a ring of larger dots runs out from where the file landed.
 * One canvas drawn in the text colour, only while something moves. With reduced motion it stays a still grid.
 *
 * Put it as the first child of a `relative` drop target (or of a drop overlay) and pass `dragging` from the target's
 * drag events. It follows the mouse over its parent, and a dragged file anywhere in the window, so it also works in
 * an overlay that ignores the pointer.
 */
export function HalftoneField({ dragging, className, gap = 14 }: { dragging: boolean; className?: string; gap?: number }) {
  const canvas = React.useRef<HTMLCanvasElement>(null)
  const state = React.useRef({ x: 0.5, y: 0.5, tx: 0.5, ty: 0.5, hover: 0, drag: 0, targetHover: 0, targetDrag: 0, ripple: -1, rx: 0.5, ry: 0.5, frame: 0, draw: () => {} })

  React.useEffect(() => {
    const element = canvas.current
    const parent = element?.parentElement
    if (!element || !parent) return
    const context = element.getContext("2d")
    if (!context) return
    const s = state.current
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    let width = 0
    let height = 0
    let ink = "currentColor"

    const resize = () => {
      const rect = parent.getBoundingClientRect()
      const ratio = Math.min(2, window.devicePixelRatio || 1)
      width = rect.width
      height = rect.height
      element.width = Math.max(1, Math.round(width * ratio))
      element.height = Math.max(1, Math.round(height * ratio))
      context.setTransform(ratio, 0, 0, ratio, 0, 0)
      ink = getComputedStyle(element).color
      paint()
    }

    const paint = () => {
      context.clearRect(0, 0, width, height)
      context.fillStyle = ink
      const px = s.x * width
      const py = s.y * height
      const reach = Math.max(90, Math.min(width, height) * 0.42)
      const ringAt = s.ripple < 0 ? -1 : s.ripple * Math.hypot(width, height)
      const rpx = s.rx * width
      const rpy = s.ry * height
      const columns = Math.floor(width / gap)
      const rows = Math.floor(height / gap)
      const offsetX = (width - columns * gap) / 2 + gap / 2
      const offsetY = (height - rows * gap) / 2 + gap / 2
      for (let row = 0; row < rows; row++) {
        for (let column = 0; column < columns; column++) {
          const x = offsetX + column * gap
          const y = offsetY + row * gap
          const near = Math.max(0, 1 - Math.hypot(x - px, y - py) / reach)
          // Smooth falloff, strongest under the pointer: the halftone spot.
          const spot = near * near * (3 - 2 * near)
          let radius = 0.75 + spot * (s.hover * 1.1 + s.drag * (gap * 0.36 - 0.75))
          let alpha = 0.14 + spot * (s.hover * 0.18 + s.drag * 0.5)
          if (ringAt >= 0) {
            const band = Math.max(0, 1 - Math.abs(Math.hypot(x - rpx, y - rpy) - ringAt) / 28) * (1 - s.ripple)
            radius += band * gap * 0.3
            alpha += band * 0.5
          }
          if (radius < 0.4) continue
          context.globalAlpha = Math.min(1, alpha)
          context.beginPath()
          context.arc(x, y, radius, 0, Math.PI * 2)
          context.fill()
        }
      }
      context.globalAlpha = 1
    }

    const tick = () => {
      s.frame = 0
      const ease = 0.18
      s.x += (s.tx - s.x) * 0.25
      s.y += (s.ty - s.y) * 0.25
      s.hover += (s.targetHover - s.hover) * ease
      s.drag += (s.targetDrag - s.drag) * ease
      if (s.ripple >= 0) s.ripple = s.ripple + 0.022 > 1 ? -1 : s.ripple + 0.022
      paint()
      const settled = Math.abs(s.tx - s.x) < 0.001 && Math.abs(s.ty - s.y) < 0.001 && Math.abs(s.targetHover - s.hover) < 0.005 && Math.abs(s.targetDrag - s.drag) < 0.005 && s.ripple < 0
      if (settled) {
        s.hover = s.targetHover
        s.drag = s.targetDrag
        paint()
      } else s.frame = requestAnimationFrame(tick)
    }
    s.draw = () => {
      if (still) {
        s.x = s.tx = 0.5
        s.y = s.ty = 0.5
        s.hover = 0
        s.drag = s.targetDrag
        s.ripple = -1
        paint()
      } else if (!s.frame) s.frame = requestAnimationFrame(tick)
    }

    const at = (event: PointerEvent | DragEvent) => {
      const rect = parent.getBoundingClientRect()
      if (!rect.width || !rect.height) return
      s.tx = (event.clientX - rect.left) / rect.width
      s.ty = (event.clientY - rect.top) / rect.height
      if (s.hover === 0 && s.drag === 0) {
        s.x = s.tx
        s.y = s.ty
      }
    }
    const move = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return
      at(event)
      s.targetHover = 1
      s.draw()
    }
    const leave = () => { s.targetHover = 0; s.draw() }
    const over = (event: DragEvent) => { at(event); s.draw() }
    const drop = (event: DragEvent) => {
      const rect = parent.getBoundingClientRect()
      const x = (event.clientX - rect.left) / rect.width
      const y = (event.clientY - rect.top) / rect.height
      if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1)) return
      s.rx = x
      s.ry = y
      s.ripple = 0
      s.draw()
    }

    const observer = new ResizeObserver(resize)
    observer.observe(parent)
    // The text colour changes with the theme.
    const themes = new MutationObserver(() => { ink = getComputedStyle(element).color; paint() })
    themes.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style", "data-theme"] })
    parent.addEventListener("pointermove", move)
    parent.addEventListener("pointerleave", leave)
    window.addEventListener("dragover", over, true)
    window.addEventListener("drop", drop, true)
    resize()
    return () => {
      observer.disconnect()
      themes.disconnect()
      parent.removeEventListener("pointermove", move)
      parent.removeEventListener("pointerleave", leave)
      window.removeEventListener("dragover", over, true)
      window.removeEventListener("drop", drop, true)
      cancelAnimationFrame(s.frame)
      s.frame = 0
    }
  }, [gap])

  React.useEffect(() => {
    state.current.targetDrag = dragging ? 1 : 0
    state.current.draw()
  }, [dragging])

  return <canvas ref={canvas} aria-hidden="true" className={cn("pointer-events-none absolute inset-0 size-full text-foreground", className)} />
}
