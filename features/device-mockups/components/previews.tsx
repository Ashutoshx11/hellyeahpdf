"use client"

import * as React from "react"

import { cn } from "@/lib/utils"
import { drawWallpaper, wallpaperUrl, type Wallpaper } from "@/lib/graphics/wallpapers"

import { renderMockup, type RenderInput, type ShotSource } from "../lib/render"
import { TILT_LIMITS } from "../model/settings"
import type { Tilt } from "../model/geometry"
import { useElementSize } from "./ui"

/**
 * The pictures inside the panels' preset tiles. Frames, finishes and angles are drawn by the real renderer at tile
 * size, with your first screenshot (or a plain sample screen before you add one), so a tile shows what you'll get.
 */

/* ---------------------------------------------------------------- samples */

const samples = new Map<"wide" | "tall", ShotSource>()

/** A plain made-up app screen for previews before any screenshot is added: our own neutral drawing. */
function sampleShot(kind: "wide" | "tall"): ShotSource {
  const cached = samples.get(kind)
  if (cached) return cached
  const width = kind === "wide" ? 1440 : 780
  const height = kind === "wide" ? 900 : 1688
  const canvas = document.createElement("canvas")
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext("2d")!
  const unit = Math.min(width, height) / 60
  ctx.fillStyle = "#f5f6f8"
  ctx.fillRect(0, 0, width, height)
  ctx.fillStyle = "#ffffff"
  ctx.fillRect(0, 0, width, unit * 5)
  ctx.fillStyle = "#6366f1"
  ctx.beginPath(); ctx.roundRect(unit * 1.5, unit * 1.4, unit * 2.2, unit * 2.2, unit * 0.6); ctx.fill()
  const side = kind === "wide" ? width * 0.17 : 0
  if (side) {
    ctx.fillStyle = "#eceef3"
    ctx.fillRect(0, unit * 5, side, height)
    for (let row = 0; row < 8; row++) {
      ctx.fillStyle = row === 1 ? "#6366f1" : "#cfd3dc"
      ctx.beginPath(); ctx.roundRect(unit * 1.5, unit * (8 + row * 3.4), side - unit * 4, unit * 1.2, unit * 0.6); ctx.fill()
    }
  }
  const cols = kind === "wide" ? 3 : 1
  const rows = kind === "wide" ? 2 : 4
  const gap = unit * 1.5
  const cardWidth = (width - side - gap * (cols + 1)) / cols
  const cardHeight = (height - unit * 5 - gap * (rows + 1)) / rows
  const accents = ["#6366f1", "#14b8a6", "#f59e0b", "#ec4899"]
  for (let index = 0; index < cols * rows; index++) {
    const x = side + gap + (index % cols) * (cardWidth + gap)
    const y = unit * 5 + gap + Math.floor(index / cols) * (cardHeight + gap)
    ctx.fillStyle = "#ffffff"
    ctx.beginPath(); ctx.roundRect(x, y, cardWidth, cardHeight, unit); ctx.fill()
    ctx.fillStyle = "#1f2937"
    ctx.beginPath(); ctx.roundRect(x + unit * 1.5, y + unit * 1.5, cardWidth * 0.35, unit * 1.1, unit * 0.5); ctx.fill()
    ctx.strokeStyle = accents[index % accents.length]
    ctx.lineWidth = unit * 0.45
    ctx.lineJoin = "round"
    ctx.beginPath()
    for (let step = 0; step <= 10; step++) {
      const px = x + unit * 1.5 + ((cardWidth - unit * 3) * step) / 10
      const py = y + cardHeight - unit * 2 - Math.abs(Math.sin(step * 0.8 + index)) * (cardHeight - unit * 7)
      if (step) ctx.lineTo(px, py); else ctx.moveTo(px, py)
    }
    ctx.stroke()
  }
  const sample = { image: canvas, size: { width, height } }
  samples.set(kind, sample)
  return sample
}

/* ------------------------------------------------------------ mini mockup */

/**
 * The mockup drawn small, filling its tile. `shot` is the screenshot to show (a sample screen when null, wide or
 * tall to suit `prefer`). Redraws a moment after its input settles, so dragging a slider stays smooth.
 */
export function MiniMockup({ input, shot, prefer = "wide" }: { input: Omit<RenderInput, "shots">; shot: ShotSource | null; prefer?: "wide" | "tall" }) {
  const [boxRef, box] = useElementSize<HTMLSpanElement>()
  const canvasRef = React.useRef<HTMLCanvasElement>(null)
  React.useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || box.width < 2) return
    const timer = window.setTimeout(() => {
      const density = Math.min(2, window.devicePixelRatio || 1)
      canvas.width = Math.round(box.width * density)
      canvas.height = Math.round(box.height * density)
      renderMockup(canvas, { ...input, shots: [shot ?? sampleShot(prefer)] })
    }, 40)
    return () => window.clearTimeout(timer)
  }, [input, shot, prefer, box.width, box.height])
  return (
    <span ref={boxRef} className="absolute inset-0">
      <canvas ref={canvasRef} className="block size-full" />
    </span>
  )
}

/* ------------------------------------------------------------ backgrounds */

/** A wallpaper's thumbnail: its small picture, or for the older drawn ones the same drawing on a tiny canvas. */
export function WallpaperThumb({ paper }: { paper: Wallpaper }) {
  const ref = React.useRef<HTMLCanvasElement>(null)
  const thumb = wallpaperUrl(paper, "thumb")
  React.useEffect(() => {
    const canvas = ref.current
    const context = canvas?.getContext("2d")
    if (canvas && context) drawWallpaper(context, paper, canvas.width, canvas.height)
  }, [paper])
  return thumb
    // eslint-disable-next-line @next/next/no-img-element -- a tiny static thumbnail; next/image adds nothing here
    ? <img src={thumb} alt="" width={160} height={100} loading="lazy" decoding="async" draggable={false} className="absolute inset-0 size-full object-cover" style={{ background: paper.base }} />
    : <canvas ref={ref} width={160} height={100} className="absolute inset-0 size-full" />
}

/* ----------------------------------------------------------------- glyphs */

/** A canvas shape drawn to its proportions. */
export function ShapeGlyph({ width, height }: { width: number; height: number }) {
  const ratio = width / height
  return (
    <span className="flex size-full items-center justify-center p-3">
      <span className="block rounded-[5px] border-[1.5px] border-foreground/55 bg-foreground/[0.06]"
        style={ratio >= 1 ? { width: "100%", aspectRatio: `${width} / ${height}` } : { height: "100%", aspectRatio: `${width} / ${height}` }} />
    </span>
  )
}

/** A small white card with this much shadow. */
export function ShadowGlyph({ strength }: { strength: number }) {
  const s = strength / 100
  return (
    <span className="flex size-full items-center justify-center bg-gradient-to-b from-foreground/[0.02] to-foreground/[0.07]">
      <span className="block h-[46%] w-[58%] rounded-md bg-white ring-1 ring-black/5"
        style={{ boxShadow: s ? `0 ${1 + s * 2}px ${2 + s * 3}px rgb(8 10 20 / ${0.1 + s * 0.12}), 0 ${s * 10}px ${s * 22}px -${s * 4}px rgb(8 10 20 / ${s * 0.55})` : "none" }} />
    </span>
  )
}

/** Three devices in a row, or fanned in toward the middle. */
export function ArrangeGlyph({ fan }: { fan: boolean }) {
  const card = "block h-[46%] w-[24%] rounded-[4px] border-[1.5px] border-foreground/55 bg-foreground/[0.08]"
  return (
    <span className="flex size-full items-center justify-center gap-[5%] [perspective:120px]">
      <span className={card} style={fan ? { transform: "rotateY(38deg)" } : undefined} />
      <span className={card} />
      <span className={card} style={fan ? { transform: "rotateY(-38deg)" } : undefined} />
    </span>
  )
}

/* --------------------------------------------------------------- tilt pad */

const clampUnit = (value: number) => Math.max(-1, Math.min(1, value))

/** Where a tilt sits on the pad, -1…1 each way; straight on is the middle. Turning left moves the knob left. */
function toPad(tilt: Tilt) {
  return {
    u: clampUnit(-tilt.y / TILT_LIMITS.y[1]),
    v: clampUnit(tilt.x >= 0 ? -tilt.x / TILT_LIMITS.x[1] : tilt.x / TILT_LIMITS.x[0]),
  }
}

function fromPad(u: number, v: number) {
  return {
    y: Math.round(-clampUnit(u) * TILT_LIMITS.y[1]),
    x: Math.round(v <= 0 ? -clampUnit(v) * TILT_LIMITS.x[1] : clampUnit(v) * TILT_LIMITS.x[0]) || 0,
  }
}

/**
 * A 2D pad for the angle: drag sideways to turn, up and down to lean back or forward. Arrow keys nudge it (Shift for
 * bigger steps), Home or a double click sets it straight again. A small card in the middle shows the tilt.
 */
export function TiltPad({ tilt, onChange }: { tilt: Tilt; onChange: (change: Partial<Tilt>) => void }) {
  const ref = React.useRef<HTMLDivElement>(null)
  const dragging = React.useRef(false)
  const { u, v } = toPad(tilt)
  const fromPointer = (event: React.PointerEvent) => {
    const box = ref.current!.getBoundingClientRect()
    onChange(fromPad(((event.clientX - box.left) / box.width) * 2 - 1, ((event.clientY - box.top) / box.height) * 2 - 1))
  }
  const onKey = (event: React.KeyboardEvent) => {
    const step = event.shiftKey ? 10 : 2
    const clampTo = (value: number, [min, max]: readonly [number, number]) => Math.max(min, Math.min(max, value))
    if (event.key === "ArrowLeft") onChange({ y: clampTo(tilt.y + step, TILT_LIMITS.y) })
    else if (event.key === "ArrowRight") onChange({ y: clampTo(tilt.y - step, TILT_LIMITS.y) })
    else if (event.key === "ArrowUp") onChange({ x: clampTo(tilt.x + step, TILT_LIMITS.x) })
    else if (event.key === "ArrowDown") onChange({ x: clampTo(tilt.x - step, TILT_LIMITS.x) })
    else if (event.key === "Home") onChange({ x: 0, y: 0 })
    else return
    event.preventDefault()
  }
  const description = React.useId()
  return (
    <div className="space-y-1.5">
      <div ref={ref} role="group" tabIndex={0} aria-label="Angle pad" aria-describedby={description} data-testid="tilt-pad"
        onPointerDown={(event) => { dragging.current = true; event.currentTarget.setPointerCapture(event.pointerId); fromPointer(event) }}
        onPointerMove={(event) => { if (dragging.current) fromPointer(event) }}
        onPointerUp={() => { dragging.current = false }}
        onPointerCancel={() => { dragging.current = false }}
        onDoubleClick={() => onChange({ x: 0, y: 0 })}
        onKeyDown={onKey}
        className="relative aspect-[4/3] w-full cursor-crosshair touch-none overflow-hidden rounded-xl border border-border bg-foreground/[0.03] outline-none select-none focus-visible:ring-2 focus-visible:ring-ring [perspective:240px]">
        {/* The grid, then the centre lines a little stronger. */}
        <span aria-hidden="true" className="absolute inset-0 [background-image:linear-gradient(to_right,color-mix(in_oklab,var(--foreground)_7%,transparent)_1px,transparent_1px),linear-gradient(to_bottom,color-mix(in_oklab,var(--foreground)_7%,transparent)_1px,transparent_1px)] [background-position:center] [background-size:25%_33.333%]" />
        <span aria-hidden="true" className="absolute inset-y-0 left-1/2 w-px bg-foreground/15" />
        <span aria-hidden="true" className="absolute inset-x-0 top-1/2 h-px bg-foreground/15" />
        <span aria-hidden="true" className="absolute top-1/2 left-1/2 block h-[34%] w-[38%] rounded-md border border-foreground/25 bg-foreground/[0.07] shadow-sm"
          style={{ transform: `translate(-50%, -50%) rotateX(${tilt.x}deg) rotateY(${tilt.y}deg) rotateZ(${tilt.z}deg)` }} />
        <span aria-hidden="true"
          className={cn("pointer-events-none absolute size-5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-black/15 bg-white shadow-[0_1px_4px_rgb(0_0_0/0.35)] ring-4 ring-white/25 transition-[left,top] duration-75")}
          style={{ left: `${50 + u * 50}%`, top: `${50 + v * 50}%` }} />
      </div>
      <p id={description} className="flex justify-between text-[11px] text-muted-foreground tabular-nums">
        <span>Turn {tilt.y}°</span><span>Lean {tilt.x}°</span>
      </p>
    </div>
  )
}
