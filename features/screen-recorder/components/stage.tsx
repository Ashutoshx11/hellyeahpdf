"use client"

import * as React from "react"

import { cn } from "@/lib/utils"

import type { Annotation, ClickMark, ScreenProject, ZoomRegion } from "../model/project"
import { segments, sourceToProgram } from "../model/timeline"
import { CaptionHandle } from "./caption-handle"
import { cameraAt, cameraTransform, programZooms, type Rect } from "../model/zoom"
import { annotationFont, noteTransform, pinPoint, screenRect, unpinPoint, type NoteTransform } from "../render/draw"
import type { ScreenEditor } from "../hooks/use-screen-editor"
import { ScreenPlayer } from "../lib/player"
import { CropOverlay, uncropped } from "./crop-overlay"
import { useCropping } from "./look-store"
import { usePlayhead, usePlaying } from "./timeline"
import styles from "./screen-recorder.module.css"

const ASPECT_RATIO = (doc: ScreenProject) => {
  const [w, h] = doc.style.aspect.split(":").map(Number)
  return w / h
}

/**
 * The preview: the finished frame drawn live on a canvas, as big as fits. With a zoom selected (and paused) it shows
 * the whole frame and a box for what the zoom will show: drag it, or click, to pick the target. A selected
 * annotation gets handles to move it (and an arrow's two ends); a note that sticks to the screen gets them where the
 * zoom at the playhead shows it.
 */
export function Stage({ editor, doc, onPlayer }: { editor: ScreenEditor; doc: ScreenProject; onPlayer: (player: ScreenPlayer | null) => void }) {
  const box = React.useRef<HTMLDivElement>(null)
  const canvas = React.useRef<HTMLCanvasElement>(null)
  const [player, setPlayer] = React.useState<ScreenPlayer | null>(null)
  const [size, setSize] = React.useState({ width: 0, height: 0 })
  const playing = usePlaying(player)
  const playhead = usePlayhead(player)
  const ratio = ASPECT_RATIO(doc)

  React.useEffect(() => {
    const element = box.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  // One player for the editor's life; it follows the document.
  const first = React.useRef(doc)
  React.useEffect(() => {
    if (!canvas.current) return
    const made = new ScreenPlayer(canvas.current, first.current, editor.media)
    setPlayer(made)
    onPlayer(made)
    return () => { made.dispose(); onPlayer(null) }
  }, [editor.media, onPlayer])

  // While cropping, the preview shows the whole recording, flat, under the crop handles.
  const cropping = useCropping() && Boolean(doc.sources.screen)
  const shown = React.useMemo(() => (cropping ? uncropped(doc) : doc), [cropping, doc])
  React.useEffect(() => { player?.setDoc(shown) }, [player, shown, editor.mediaVersion])

  // The canvas fits the stage at the project's aspect ratio.
  const pad = size.width < 640 ? 12 : 28
  const roomW = Math.max(0, size.width - pad * 2)
  const roomH = Math.max(0, size.height - pad * 2)
  const cssW = Math.min(roomW, roomH * ratio)
  const cssH = cssW / ratio
  const left = (size.width - cssW) / 2
  const top = (size.height - cssH) / 2

  React.useEffect(() => {
    if (!player || !cssW) return
    const dpr = typeof window === "undefined" ? 1 : window.devicePixelRatio || 1
    player.setResolution(Math.max(360, Math.min(1080, Math.round((Math.min(cssW, cssH) * dpr) / 90) * 90)))
  }, [player, cssW, cssH])

  const selection = editor.selection
  const zoom = selection?.lane === "zoom" ? doc.zooms.find((item) => item.id === selection.id) ?? null : null
  const annotation = selection?.lane === "annotation" ? doc.annotations.find((item) => item.id === selection.id) ?? null : null
  const click = selection?.lane === "click" ? doc.clicks?.find((item) => item.id === selection.id) ?? null : null
  const picking = Boolean(zoom) && !playing && !cropping

  React.useEffect(() => { player?.setWide(picking || cropping) }, [player, picking, cropping])

  const frame = { left, top, width: cssW, height: cssH }
  const timing = React.useMemo(() => { const segs = segments(doc); return { segs, zooms: programZooms(doc, segs) } }, [doc])
  const zoomed = cssW > 0 && !picking ? noteTransform(doc, cameraAt(timing.zooms, sourceToProgram(timing.segs, playhead)), cssW, cssH) : NO_PIN
  const pin = annotation?.stick && !picking && cssW > 0 ? noteTransform(doc, cameraAt(timing.zooms, sourceToProgram(timing.segs, playhead)), cssW, cssH) : NO_PIN
  return (
    <div ref={box} className={cn(styles.stage, "relative h-full min-h-0 w-full overflow-hidden")} data-testid="stage">
      <canvas
        ref={canvas}
        className={cn(styles.canvas, "absolute rounded-[3px]")}
        style={{ left, top, width: cssW, height: cssH }}
        data-testid="preview-canvas"
        aria-label="Preview of the finished video"
        role="img"
        onClick={() => player?.toggle()}
      />
      {picking && zoom && cssW > 0 && <ZoomPicker editor={editor} doc={doc} zoom={zoom} frame={frame} />}
      {cropping && !playing && cssW > 0 && <CropOverlay editor={editor} doc={doc} frame={frame} />}
      {!playing && !picking && !cropping && cssW > 0 && <CaptionHandle editor={editor} doc={doc} frame={frame} />}
      {click && !playing && !cropping && cssW > 0 && <ClickPicker editor={editor} doc={doc} click={click} frame={frame} pin={zoomed} />}
      {annotation && !playing && !cropping && cssW > 0 && <AnnotationHandles editor={editor} doc={doc} annotation={annotation} frame={frame} pin={pin} />}
    </div>
  )
}

type Frame = { left: number; top: number; width: number; height: number }
const NO_PIN: NoteTransform = { scale: 1, tx: 0, ty: 0 }

/** Pointer drag that reports positions as fractions of the frame. */
function useFrameDrag(frame: Frame, onMove: (x: number, y: number, first: boolean) => void, onEnd: () => void) {
  const active = React.useRef<number | null>(null)
  const container = React.useRef<HTMLElement | null>(null)
  const at = (event: React.PointerEvent) => {
    const rect = container.current!.getBoundingClientRect()
    return [(event.clientX - rect.left - frame.left) / frame.width, (event.clientY - rect.top - frame.top) / frame.height] as const
  }
  return {
    onPointerDown: (event: React.PointerEvent<HTMLElement>) => {
      if (event.button !== 0) return
      event.stopPropagation()
      event.preventDefault()
      container.current = event.currentTarget.closest("[data-testid=stage]")
      active.current = event.pointerId
      event.currentTarget.setPointerCapture?.(event.pointerId)
      onMove(...at(event), true)
    },
    onPointerMove: (event: React.PointerEvent<HTMLElement>) => {
      if (active.current !== event.pointerId) return
      onMove(...at(event), false)
    },
    onPointerUp: (event: React.PointerEvent<HTMLElement>) => {
      if (active.current !== event.pointerId) return
      active.current = null
      onEnd()
    },
  }
}

function ZoomPicker({ editor, doc, zoom, frame }: { editor: ScreenEditor; doc: ScreenProject; zoom: ZoomRegion; frame: Frame }) {
  const last = React.useRef<ScreenProject | null>(null)
  // Work in the frame's own pixels (any size will do; fractions come out the same).
  const W = 1000
  const H = W / (frame.width / frame.height)
  const rect = screenRect(doc, W, H)
  const view = viewRect(zoom, rect, W, H)
  const update = (x: number, y: number) => {
    const base = editor.present ?? doc
    const fx = Math.min(1, Math.max(0, (x * W - rect.x) / rect.width))
    const fy = Math.min(1, Math.max(0, (y * H - rect.y) / rect.height))
    const next = { ...base, zooms: base.zooms.map((item) => (item.id === zoom.id ? { ...item, x: round(fx), y: round(fy) } : item)) }
    last.current = next
    editor.preview(next)
  }
  const handlers = useFrameDrag(frame, (x, y) => update(x, y), () => { if (last.current) editor.commit(last.current); last.current = null })
  const toCss = (value: Rect) => ({ left: frame.left + (value.x / W) * frame.width, top: frame.top + (value.y / H) * frame.height, width: (value.width / W) * frame.width, height: (value.height / H) * frame.height })
  return (
    <div className="absolute inset-0 cursor-crosshair touch-none" {...handlers} data-testid="zoom-picker" aria-label="Pick what the zoom shows: drag the box" role="application">
      <div className="pointer-events-none absolute rounded-[3px] bg-black/35" style={{ left: frame.left, top: frame.top, width: frame.width, height: frame.height, clipPath: holePath(toCss(view), frame) }} />
      <div className="pointer-events-none absolute rounded-md border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.35),0_8px_24px_rgba(0,0,0,0.35)]" style={toCss(view)} data-testid="zoom-view">
        <span className="absolute -top-6 left-0 rounded bg-black/70 px-1.5 py-0.5 text-[11px] font-semibold text-white tabular-nums">{zoom.scale}×</span>
        <span className="absolute top-1/2 left-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-[#3b82f6]" />
      </div>
    </div>
  )
}

/**
 * Placing the selected click: press (or drag) on the preview where the click happened. The preview shows the zoom at
 * the playhead, so the point is taken back through it (`pin`) to the recording.
 */
function ClickPicker({ editor, doc, click, frame, pin }: { editor: ScreenEditor; doc: ScreenProject; click: ClickMark; frame: Frame; pin: NoteTransform }) {
  const last = React.useRef<ScreenProject | null>(null)
  const W = 1000
  const H = W / (frame.width / frame.height)
  const rect = screenRect(doc, W, H)
  const update = (sx: number, sy: number) => {
    const [x, y] = unpinPoint(pin, sx, sy)
    const base = editor.present ?? doc
    const fx = Math.min(1, Math.max(0, (x * W - rect.x) / rect.width))
    const fy = Math.min(1, Math.max(0, (y * H - rect.y) / rect.height))
    const next = { ...base, clicks: (base.clicks ?? []).map((item) => (item.id === click.id ? { ...item, x: round(fx), y: round(fy) } : item)) }
    last.current = next
    editor.preview(next)
  }
  const handlers = useFrameDrag(frame, (x, y) => update(x, y), () => { if (last.current) editor.commit(last.current); last.current = null })
  const [px, py] = pinPoint(pin, (rect.x + click.x * rect.width) / W, (rect.y + click.y * rect.height) / H)
  return (
    <div className="absolute inset-0 cursor-crosshair touch-none" {...handlers} data-testid="click-picker" aria-label="Place the click: press where you clicked in the recording" role="application">
      <span className="pointer-events-none absolute top-2 left-1/2 -translate-x-1/2 rounded-full bg-black/70 px-2.5 py-1 text-[11px] font-medium whitespace-nowrap text-white">Press where you clicked</span>
      <span className="pointer-events-none absolute size-7 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.4),0_2px_8px_rgba(0,0,0,0.35)]"
        style={{ left: frame.left + px * frame.width, top: frame.top + py * frame.height }} data-testid="click-marker" data-x={click.x} data-y={click.y}>
        <span className="absolute top-1/2 left-1/2 size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white" />
      </span>
    </div>
  )
}

/** What a zoom shows, in frame pixels: the canvas seen through the zoom's transform. */
function viewRect(zoom: ZoomRegion, rect: Rect, width: number, height: number): Rect {
  const { scale, tx, ty } = cameraTransform({ scale: zoom.scale, x: zoom.x, y: zoom.y }, rect, width, height)
  return { x: -tx / scale, y: -ty / scale, width: width / scale, height: height / scale }
}

/** A clip-path for the frame with a hole where the view is (an even-odd polygon). */
function holePath(view: { left: number; top: number; width: number; height: number }, frame: Frame) {
  const l = view.left - frame.left
  const t = view.top - frame.top
  const r = l + view.width
  const b = t + view.height
  return `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${l}px ${t}px, ${l}px ${b}px, ${r}px ${b}px, ${r}px ${t}px, ${l}px ${t}px)`
}

const round = (value: number) => Math.round(value * 1000) / 1000

let measurer: CanvasRenderingContext2D | null | undefined
/** The widest line of `lines` in `font`, in px (0 where there's no canvas). */
function measureLines(font: string, lines: string[]) {
  if (measurer === undefined) measurer = document.createElement("canvas").getContext("2d")
  if (!measurer) return 0
  measurer.font = font
  return Math.max(...lines.map((line) => measurer!.measureText(line).width))
}

function AnnotationHandles({ editor, doc, annotation, frame, pin }: { editor: ScreenEditor; doc: ScreenProject; annotation: Annotation; frame: Frame; pin: NoteTransform }) {
  const last = React.useRef<ScreenProject | null>(null)
  const grab = React.useRef<{ dx: number; dy: number } | null>(null)
  const change = (patch: Partial<Annotation>) => {
    const base = editor.present ?? doc
    const next = { ...base, annotations: base.annotations.map((item) => (item.id === annotation.id ? ({ ...item, ...patch } as Annotation) : item)) }
    last.current = next
    editor.preview(next)
  }
  const finish = () => { if (last.current) editor.commit(last.current); last.current = null; grab.current = null }
  // The pointer is where the note shows; the note is stored where it sits on the unzoomed frame.
  const body = useFrameDrag(frame, (sx, sy, first) => {
    const [x, y] = unpinPoint(pin, sx, sy)
    if (first) { grab.current = { dx: x - annotation.x, dy: y - annotation.y }; return }
    const offset = grab.current ?? { dx: 0, dy: 0 }
    const nx = round(x - offset.dx)
    const ny = round(y - offset.dy)
    if (annotation.kind === "arrow") change({ x: nx, y: ny, x2: round(annotation.x2 + nx - annotation.x), y2: round(annotation.y2 + ny - annotation.y) })
    else change({ x: nx, y: ny })
  }, finish)
  const tip = useFrameDrag(frame, (sx, sy) => { const [x, y] = unpinPoint(pin, sx, sy); change({ x2: round(x), y2: round(y) } as Partial<Annotation>) }, finish)
  const tail = useFrameDrag(frame, (sx, sy) => { const [x, y] = unpinPoint(pin, sx, sy); change({ x: round(x), y: round(y) }) }, finish)

  const px = (fx: number, fy: number) => { const [x, y] = pinPoint(pin, fx, fy); return { left: frame.left + x * frame.width, top: frame.top + y * frame.height } }
  const dot = "absolute size-4 -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none rounded-full border-2 border-white bg-[#eab308] shadow-[0_1px_4px_rgba(0,0,0,0.4)] active:cursor-grabbing"

  if (annotation.kind === "arrow") {
    return (
      <>
        <span className={dot} style={px(annotation.x, annotation.y)} {...tail} data-testid="arrow-tail" aria-label="Arrow start" role="button" />
        <span className={dot} style={px(annotation.x2, annotation.y2)} {...tip} data-testid="arrow-tip" aria-label="Arrow end" role="button" />
      </>
    )
  }
  let width = 0.1
  let height = 0.06
  if (annotation.kind === "text") {
    const heightPx = 1000
    const widthPx = heightPx * (frame.width / frame.height)
    const lines = annotation.text.split("\n")
    width = (measureLines(annotationFont(annotation, heightPx), lines) + annotation.size * heightPx * 1.2) / widthPx
    height = annotation.size * 1.25 * lines.length + annotation.size * 0.7
  } else {
    const image = doc.images[annotation.assetId]
    width = annotation.width
    height = image ? (annotation.width * frame.width * (image.height / image.width)) / frame.height : 0.1
  }
  const center = px(annotation.x, annotation.y)
  return (
    <div
      className="absolute -translate-x-1/2 -translate-y-1/2 cursor-move touch-none rounded-md border border-dashed border-white/90 shadow-[0_0_0_1px_rgba(0,0,0,0.3)]"
      style={{ ...center, width: width * frame.width, height: height * frame.height }}
      {...body}
      data-testid="annotation-box"
      aria-label="Drag to move"
      role="button"
    />
  )
}
