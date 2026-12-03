"use client"

import * as React from "react"
import { Move } from "lucide-react"

import type { ScreenProject } from "../model/project"
import { captionLook, legacyCaptionStyle } from "../model/captions-style"
import type { ScreenEditor } from "../hooks/use-screen-editor"

type Frame = { left: number; top: number; width: number; height: number }

const round = (value: number) => Math.round(value * 1000) / 1000

/** A handle on the preview that drags burned-in captions with a custom position (the middle of the caption block). */
export function CaptionHandle({ editor, doc, frame }: { editor: ScreenEditor; doc: ScreenProject; frame: Frame }) {
  const look = captionLook(doc)
  const pointer = React.useRef<number | null>(null)
  const last = React.useRef<ScreenProject | null>(null)
  if (!doc.style.captions.burn || !doc.transcript || look.position !== "custom") return null
  const lift = look.fontSize * 0.9 + 16 / Math.max(1, frame.height)

  const move = (event: React.PointerEvent<HTMLElement>) => {
    const stage = event.currentTarget.closest("[data-testid=stage]")
    if (!stage) return
    const rect = stage.getBoundingClientRect()
    const x = round(Math.min(1, Math.max(0, (event.clientX - rect.left - frame.left) / frame.width)))
    // The handle sits `lift` above the captions' middle, so the pointer is that far above where they go.
    const y = round(Math.min(1, Math.max(0, (event.clientY - rect.top - frame.top) / frame.height + lift)))
    const base = editor.present ?? doc
    const next = { ...captionLook(base), x, y }
    last.current = { ...base, style: { ...base.style, captions: { ...base.style.captions, look: next, style: legacyCaptionStyle(next) } } }
    editor.preview(last.current)
  }
  const nudge = (dx: number, dy: number) => {
    const base = editor.present ?? doc
    const current = captionLook(base)
    const next = { ...current, x: round(Math.min(1, Math.max(0, current.x + dx))), y: round(Math.min(1, Math.max(0, current.y + dy))) }
    editor.commit({ ...base, style: { ...base.style, captions: { ...base.style.captions, look: next, style: legacyCaptionStyle(next) } } }, "caption-look")
  }

  return (
    <button
      type="button"
      className="absolute flex h-7 -translate-x-1/2 -translate-y-1/2 cursor-move touch-none items-center gap-1 rounded-full border border-white/90 bg-black/60 px-2 text-[11px] font-semibold text-white shadow-[0_1px_6px_rgba(0,0,0,0.4)] outline-none focus-visible:ring-2 focus-visible:ring-ring"
      // Just above the caption block's middle line, so it doesn't hide the words.
      style={{ left: frame.left + look.x * frame.width, top: Math.max(14, frame.top + (look.y - lift) * frame.height) }}
      aria-label="Captions position: drag, or use the arrow keys"
      data-testid="caption-handle"
      onPointerDown={(event) => {
        if (event.button !== 0) return
        event.preventDefault()
        event.stopPropagation()
        pointer.current = event.pointerId
        event.currentTarget.setPointerCapture?.(event.pointerId)
      }}
      onPointerMove={(event) => { if (pointer.current === event.pointerId) move(event) }}
      onPointerUp={(event) => {
        if (pointer.current !== event.pointerId) return
        pointer.current = null
        if (last.current) editor.commit(last.current, "caption-look")
        last.current = null
      }}
      onKeyDown={(event) => {
        const step = event.shiftKey ? 0.05 : 0.01
        const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
        const delta = moves[event.key]
        if (!delta) return
        event.preventDefault()
        event.stopPropagation()
        nudge(...delta)
      }}
    >
      <Move className="size-3" aria-hidden="true" /> Captions
    </button>
  )
}
