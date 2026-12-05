"use client"

import * as React from "react"
import { Code2, Plus, Type } from "lucide-react"

import { cn } from "@/lib/utils"
import { useDevelopOnNew } from "@/components/ui/develop"
import { HalftoneField } from "@/components/ui/halftone"

import { arrowControl, isEmptyDesign, moveLayer, removeLayer, updateLayer, type ArrowLayer, type DesignDocument, type Layer, type Point, type Rect, type TextLayer } from "../model/document"
import { HANDLES, heroBounds, hitsLayer, resizeBox, snapToCanvas, type Handle } from "../model/layout"
import { canvasFont, fillPadding } from "../model/text"
import type { DesignEditor } from "../hooks/use-design-editor"
import { heroLayout, heroShots, renderDesign } from "../lib/render"
import styles from "./design-editor.module.css"

/** Space kept around the canvas inside the stage, in CSS pixels. */
const MARGIN = 24
const MAX_PREVIEW_SIDE = 4096

type Drag =
  | { kind: "move"; id: string; start: Point; doc: DesignDocument; moved: boolean }
  | { kind: "resize"; id: string; handle: Handle; start: Point; doc: DesignDocument }
  | { kind: "arrow-end"; id: string; end: "from" | "to" | "bend"; doc: DesignDocument }
  | { kind: "hero"; start: Point; doc: DesignDocument; moved: boolean }
  | { kind: "hero-scale"; start: Point; doc: DesignDocument; centre: Point }

export type StageHandle = { editText: (id: string) => void }

/**
 * The canvas preview and everything you do on it: click to select, drag to move (snapping to the centre and edges),
 * handles to resize, double-click text to type in place, drag the hero to place it and its corners to size it. Files
 * dropped here are added. Drawn by the export's own renderer, at the screen's pixel density.
 */
export const Stage = React.forwardRef<StageHandle, {
  editor: DesignEditor
  doc: DesignDocument
  /** Seconds into the motion while it plays, or null. */
  time: number | null
  onFiles: (files: File[]) => void
  onChoose: () => void
  onStartText: () => void
  onStartCode: () => void
}>(function Stage({ editor, doc, time, onFiles, onChoose, onStartText, onStartCode }, ref) {
  const box = React.useRef<HTMLDivElement>(null)
  const canvas = React.useRef<HTMLCanvasElement>(null)
  const [area, setArea] = React.useState({ width: 0, height: 0 })
  const [drag, setDrag] = React.useState<Drag | null>(null)
  const [guides, setGuides] = React.useState<{ x: number | null; y: number | null }>({ x: null, y: null })
  const [editing, setEditing] = React.useState<string | null>(null)
  const [dropping, setDropping] = React.useState(false)
  const { resources, selection, select, commit, preview, cancelPreview } = editor

  const artboard = React.useRef<HTMLDivElement>(null)
  // A screenshot that has just been added develops in.
  useDevelopOnNew(artboard, doc.shots.map((shot) => shot.id))
  React.useImperativeHandle(ref, () => ({ editText: (id) => { select(id); setEditing(id) } }), [select])

  React.useLayoutEffect(() => {
    const element = box.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => setArea({ width: entry.contentRect.width, height: entry.contentRect.height }))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const fit = Math.max(0.01, Math.min((area.width - MARGIN * 2) / doc.width, (area.height - MARGIN * 2) / doc.height))
  const cssWidth = Math.max(1, Math.round(doc.width * fit))
  const cssHeight = Math.max(1, Math.round(doc.height * fit))
  const dpr = typeof window === "undefined" ? 1 : Math.min(3, window.devicePixelRatio || 1)
  const pixelScale = Math.min(fit * dpr, MAX_PREVIEW_SIDE / Math.max(doc.width, doc.height))

  React.useEffect(() => {
    const element = canvas.current
    if (!element || area.width <= 0) return
    element.width = Math.max(1, Math.round(doc.width * pixelScale))
    element.height = Math.max(1, Math.round(doc.height * pixelScale))
    renderDesign(element, doc, resources, { scale: element.width / doc.width, time: time ?? undefined, skip: editing })
  }, [doc, resources, pixelScale, area.width, time, editing])

  const shots = React.useMemo(() => heroShots(doc, resources), [doc, resources])
  const hero = React.useMemo(() => heroBounds(heroLayout(doc, shots)), [doc, shots])

  const toDoc = (event: { clientX: number; clientY: number }): Point => {
    const rect = canvas.current!.getBoundingClientRect()
    return { x: (event.clientX - rect.left) / fit, y: (event.clientY - rect.top) / fit }
  }

  function hitTest(point: Point): string | "hero" | null {
    for (let index = doc.layers.length - 1; index >= 0; index--) {
      const layer = doc.layers[index]
      if (layer.locked) continue
      if (hitsLayer(layer, point, 4 / fit, layer.type === "arrow" ? arrowControl(layer) : undefined)) return layer.id
    }
    if (hero && point.x >= hero.x && point.y >= hero.y && point.x <= hero.x + hero.width && point.y <= hero.y + hero.height) return "hero"
    return null
  }

  function onPointerDown(event: React.PointerEvent) {
    if (event.button !== 0 || editing) return
    const point = toDoc(event)
    const target = hitTest(point)
    select(target)
    if (!target) return
    event.currentTarget.setPointerCapture(event.pointerId)
    if (target === "hero") setDrag({ kind: "hero", start: point, doc, moved: false })
    else setDrag({ kind: "move", id: target, start: point, doc, moved: false })
  }

  function startHandle(event: React.PointerEvent, next: Drag) {
    event.stopPropagation()
    if (event.button !== 0) return
    ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
    setDrag(next)
  }

  function onPointerMove(event: React.PointerEvent) {
    if (!drag) return
    const point = toDoc(event)
    if (drag.kind === "move") {
      const layer = drag.doc.layers.find((item) => item.id === drag.id)
      if (!layer) return
      let dx = point.x - drag.start.x
      let dy = point.y - drag.start.y
      if (!drag.moved && Math.hypot(dx, dy) * fit < 3) return
      const moved = moveLayer(layer, dx, dy)
      if (!event.altKey) {
        const snap = snapToCanvas(moved, doc, 6 / fit)
        dx += snap.dx
        dy += snap.dy
        setGuides(snap.guides)
      } else setGuides({ x: null, y: null })
      setDrag({ ...drag, moved: true })
      preview({ ...drag.doc, layers: drag.doc.layers.map((item) => (item.id === drag.id ? moveLayer(item, Math.round(dx), Math.round(dy)) : item)) })
    } else if (drag.kind === "resize") {
      const layer = drag.doc.layers.find((item) => item.id === drag.id)
      if (!layer) return
      const keep = event.shiftKey || layer.type === "image"
      const next = resizeBox(layer, drag.handle, point, keep && !(event.shiftKey && layer.type === "image"))
      const patch: Partial<Layer> = layer.type === "text"
        ? { x: Math.round(next.x), width: Math.round(next.width) }
        : { x: Math.round(next.x), y: Math.round(next.y), width: Math.round(next.width), height: Math.round(next.height) }
      // Text grows with its box when a corner is dragged.
      if (layer.type === "text" && drag.handle.length === 2) (patch as Partial<TextLayer>).size = Math.max(6, Math.round(layer.size * (next.width / layer.width)))
      preview(updateLayer(drag.doc, drag.id, patch))
    } else if (drag.kind === "arrow-end") {
      const layer = drag.doc.layers.find((item) => item.id === drag.id) as ArrowLayer | undefined
      if (!layer) return
      if (drag.end === "bend") {
        // The bend that puts the curve's middle under the pointer.
        const dx = layer.to.x - layer.from.x
        const dy = layer.to.y - layer.from.y
        const length = Math.hypot(dx, dy) || 1
        const mid = { x: (layer.from.x + layer.to.x) / 2, y: (layer.from.y + layer.to.y) / 2 }
        const side = ((point.x - mid.x) * -dy + (point.y - mid.y) * dx) / length
        preview(updateLayer(drag.doc, drag.id, { bend: Math.max(-1, Math.min(1, (side * 4) / length)) }))
      } else preview(updateLayer(drag.doc, drag.id, { [drag.end]: { x: Math.round(point.x), y: Math.round(point.y) } }))
    } else if (drag.kind === "hero") {
      const dx = point.x - drag.start.x
      const dy = point.y - drag.start.y
      if (!drag.moved && Math.hypot(dx, dy) * fit < 3) return
      setDrag({ ...drag, moved: true })
      const look = drag.doc.look
      let offsetX = look.offsetX + (dx / doc.width) * 100
      let offsetY = look.offsetY + (dy / doc.height) * 100
      // Back to the centre when close to it.
      if (!event.altKey && Math.abs(offsetX) * doc.width / 100 < 6 / fit) offsetX = 0
      if (!event.altKey && Math.abs(offsetY) * doc.height / 100 < 6 / fit) offsetY = 0
      setGuides({ x: offsetX === 0 ? doc.width / 2 : null, y: offsetY === 0 ? doc.height / 2 : null })
      preview({ ...drag.doc, look: { ...look, offsetX: Math.round(offsetX * 10) / 10, offsetY: Math.round(offsetY * 10) / 10 } })
    } else if (drag.kind === "hero-scale") {
      const from = Math.hypot(drag.start.x - drag.centre.x, drag.start.y - drag.centre.y) || 1
      const to = Math.hypot(point.x - drag.centre.x, point.y - drag.centre.y)
      const scale = Math.max(20, Math.min(300, Math.round(drag.doc.look.scale * (to / from))))
      preview({ ...drag.doc, look: { ...drag.doc.look, scale } })
    }
  }

  function onPointerUp() {
    if (!drag) return
    setDrag(null)
    setGuides({ x: null, y: null })
    if ((drag.kind === "move" || drag.kind === "hero") && !drag.moved) { cancelPreview(); return }
    if (editor.doc && editor.doc !== drag.doc) commit(editor.doc)
    else cancelPreview()
  }

  function onDoubleClick(event: React.MouseEvent) {
    const target = hitTest(toDoc(event))
    const layer = target && target !== "hero" ? doc.layers.find((item) => item.id === target) : null
    if (layer?.type === "text") { select(layer.id); setEditing(layer.id) }
  }

  const selected = selection && selection !== "hero" ? doc.layers.find((layer) => layer.id === selection) : undefined
  const editingLayer = editing ? doc.layers.find((layer): layer is TextLayer => layer.id === editing && layer.type === "text") : undefined
  const empty = isEmptyDesign(doc) && doc.hero === "shots"
  const at = (value: number) => value * fit
  const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)

  return (
    <div
      ref={box}
      className={cn(styles.stage, "relative flex min-h-0 min-w-0 flex-1 items-center justify-center overflow-hidden")}
      data-testid="design-stage"
      onDragOver={(event) => { if (event.dataTransfer.types.includes("Files")) { event.preventDefault(); setDropping(true) } }}
      onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setDropping(false) }}
      onDrop={(event) => {
        setDropping(false)
        const files = [...event.dataTransfer.files]
        if (!files.length) return
        event.preventDefault()
        event.stopPropagation()
        onFiles(files)
      }}
    >
      <div ref={artboard} className={cn("relative shrink-0 shadow-[0_1px_2px_rgb(0_0_0/0.06),0_8px_32px_-8px_rgb(0_0_0/0.25)]", doc.background.kind === "transparent" && styles.checker)} style={{ width: cssWidth, height: cssHeight }}>
        <canvas ref={canvas} className="absolute inset-0 size-full" style={{ width: cssWidth, height: cssHeight }} data-testid="design-canvas" aria-label={`Preview of ${doc.name}, ${doc.width} × ${doc.height}`} role="img" />
        <div
          className="absolute inset-0 touch-none select-none"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onDoubleClick={onDoubleClick}
          data-testid="design-overlay"
          style={{ cursor: drag?.kind === "move" || drag?.kind === "hero" ? "grabbing" : "default" }}
        >
          {selection === "hero" && hero && !drag && (
            <HeroBox rect={hero} fit={fit} onScale={(event, corner) => startHandle(event, { kind: "hero-scale", start: corner, doc, centre: { x: hero.x + hero.width / 2, y: hero.y + hero.height / 2 } })} />
          )}
          {selection === "hero" && hero && drag && <div className={cn(styles.selection, "pointer-events-none absolute rounded-sm")} style={{ left: at(hero.x), top: at(hero.y), width: at(hero.width), height: at(hero.height) }} />}
          {selected && !editingLayer && selected.type !== "arrow" && (
            <div className={cn(styles.selection, "pointer-events-none absolute")} data-testid="selection-box"
              style={{ left: at(selected.x), top: at(selected.y), width: at(selected.width), height: at(selected.height), transform: selected.rotation ? `rotate(${selected.rotation}deg)` : undefined }}>
              {!selected.locked && (selected.type === "text" ? (["w", "e", "nw", "se"] as Handle[]) : HANDLES).map((handle) => (
                <span key={handle} className={cn(styles.handle, "pointer-events-auto")} data-handle={handle} aria-hidden="true"
                  style={{ left: `${handle.includes("w") ? 0 : handle.includes("e") ? 100 : 50}%`, top: `${handle.includes("n") ? 0 : handle.includes("s") ? 100 : 50}%`, cursor: `${handle}-resize` }}
                  onPointerDown={(event) => startHandle(event, { kind: "resize", id: selected.id, handle, start: toDoc(event), doc })} />
              ))}
            </div>
          )}
          {selected?.type === "arrow" && !selected.locked && (
            <>
              {(["from", "to", "bend"] as const).map((end) => {
                const c = arrowControl(selected)
                const point = end === "bend" ? { x: (selected.from.x + 2 * c.x + selected.to.x) / 4, y: (selected.from.y + 2 * c.y + selected.to.y) / 4 } : selected[end]
                return <span key={end} className={cn(styles.handle, end === "bend" && "rounded-full")} data-handle={`arrow-${end}`} aria-hidden="true" style={{ left: at(point.x), top: at(point.y), cursor: "move" }}
                  onPointerDown={(event) => startHandle(event, { kind: "arrow-end", id: selected.id, end, doc })} />
              })}
            </>
          )}
          {guides.x !== null && <span className={styles.guide} style={{ left: at(guides.x) - 0.5, top: 0, bottom: 0, width: 1 }} />}
          {guides.y !== null && <span className={styles.guide} style={{ top: at(guides.y) - 0.5, left: 0, right: 0, height: 1 }} />}
        </div>
        {editingLayer && <TextEditor key={editingLayer.id} layer={editingLayer} fit={fit} editor={editor} onDone={() => setEditing(null)} />}
      </div>
      {empty && !dropping && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-3" data-testid="empty-state">
          <div className="pointer-events-auto flex w-full max-w-[min(380px,100%)] flex-col items-center gap-2 rounded-2xl border border-border bg-popover/85 p-3 text-center text-popover-foreground shadow-2xl backdrop-blur-md @4xl:gap-3 @4xl:p-5">
            <button type="button" onClick={onChoose} className="group flex w-full flex-col items-center gap-1.5 rounded-xl px-3 py-2 outline-none transition-colors hover:bg-foreground/[0.05] focus-visible:ring-2 focus-visible:ring-ring @4xl:gap-2.5 @4xl:py-3" data-testid="browse">
              <Plus className="size-7 text-foreground/80 transition-transform group-hover:scale-110 @4xl:size-10" strokeWidth={1.25} aria-hidden="true" />
              <span className="text-[13px] font-medium">Drag & drop, click to browse, or paste</span>
            </button>
            <p className="hidden items-center gap-1.5 text-[11px] text-muted-foreground @lg:flex">
              <kbd className="rounded-md border border-border bg-foreground/[0.05] px-1.5 py-0.5 font-sans text-[11px] text-foreground">{mac ? "⌘ V" : "Ctrl V"}</kbd> to paste · it stays on this device
            </p>
            <div className="hidden w-full items-center gap-3 px-6 text-[11px] text-muted-foreground @lg:flex" aria-hidden="true"><span className="h-px flex-1 bg-border" />or<span className="h-px flex-1 bg-border" /></div>
            <button type="button" onClick={onStartText} className="flex h-11 items-center gap-1.5 rounded-lg bg-foreground px-4 text-[12px] font-semibold text-background outline-none hover:bg-foreground/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-popover @4xl:h-9"><Type className="size-3.5" aria-hidden="true" /> Start with text</button>
            <p className="text-[11px] text-muted-foreground">
              No image needed. Or make a{" "}
              <button type="button" onClick={onStartCode} className="-my-3 inline-flex h-11 items-center gap-1 rounded px-0.5 font-medium text-foreground underline decoration-foreground/30 underline-offset-2 outline-none hover:decoration-foreground focus-visible:ring-2 focus-visible:ring-ring @4xl:h-auto"><Code2 className="size-3" aria-hidden="true" />Code image</button>
            </p>
          </div>
        </div>
      )}
      {dropping && (
        <div className="pointer-events-none absolute inset-3 isolate flex items-center justify-center overflow-hidden rounded-2xl border border-dashed border-foreground/50 bg-background/55 text-[13px] font-medium text-foreground backdrop-blur-[2px]">
          <HalftoneField dragging />
          <span className="relative rounded-full bg-foreground px-3 py-1.5 text-[12px] font-medium text-background shadow-sm">Drop to add</span>
        </div>
      )}
      <span className="sr-only" aria-live="polite">{selected ? `${selected.name} selected` : selection === "hero" ? `${doc.hero === "code" ? "Code card" : "Screenshot"} selected` : ""}</span>
      <span className="hidden" data-testid="stage-fit" data-fit={fit} />
    </div>
  )
})

/** The hero's outline and its four corner handles, which size it. */
function HeroBox({ rect, fit, onScale }: { rect: Rect; fit: number; onScale: (event: React.PointerEvent, corner: Point) => void }) {
  const corners: [Handle, Point][] = [["nw", { x: rect.x, y: rect.y }], ["ne", { x: rect.x + rect.width, y: rect.y }], ["se", { x: rect.x + rect.width, y: rect.y + rect.height }], ["sw", { x: rect.x, y: rect.y + rect.height }]]
  return (
    <div className={cn(styles.selection, "pointer-events-none absolute rounded-sm")} data-testid="hero-box" style={{ left: rect.x * fit, top: rect.y * fit, width: rect.width * fit, height: rect.height * fit }}>
      {corners.map(([handle, point]) => (
        <span key={handle} className={cn(styles.handle, "pointer-events-auto")} data-handle={`hero-${handle}`} aria-hidden="true" style={{ left: `${handle.includes("w") ? 0 : 100}%`, top: `${handle.includes("n") ? 0 : 100}%`, cursor: `${handle}-resize` }}
          onPointerDown={(event) => onScale(event, point)} />
      ))}
    </div>
  )
}

/** Types into a text layer in place: a textarea over it in the same font, size, colour and alignment. */
function TextEditor({ layer, fit, editor, onDone }: { layer: TextLayer; fit: number; editor: DesignEditor; onDone: () => void }) {
  const area = React.useRef<HTMLTextAreaElement>(null)
  const original = React.useRef(editor.doc!)
  React.useEffect(() => {
    const element = area.current
    if (!element) return
    element.focus()
    element.select()
  }, [])
  const pad = fillPadding(layer) * fit
  const done = React.useRef(false)
  /** Keeps what was typed (Escape too, like clicking away); a text layer left empty is removed. */
  const finish = () => {
    if (done.current) return
    done.current = true
    const text = area.current?.value ?? layer.text
    if (!text.trim()) { editor.commit(removeLayer(original.current, layer.id)); editor.select(null) }
    else if (editor.doc && editor.doc !== original.current) editor.commit(editor.doc)
    else editor.cancelPreview()
    onDone()
  }
  return (
    <textarea
      ref={area}
      aria-label="Text"
      data-testid="text-editor"
      defaultValue={layer.text}
      spellCheck={false}
      onChange={(event) => editor.preview(updateLayer(original.current, layer.id, { text: event.target.value }))}
      onBlur={finish}
      onKeyDown={(event) => {
        event.stopPropagation()
        if (event.key === "Escape" || (event.key === "Enter" && (event.metaKey || event.ctrlKey))) { event.preventDefault(); finish() }
      }}
      className="absolute resize-none overflow-hidden border-0 bg-transparent outline-[1.5px] outline-dashed outline-[var(--de-accent)]"
      style={{
        left: layer.x * fit, top: layer.y * fit, width: layer.width * fit, height: Math.max(layer.height, layer.size * layer.lineHeight) * fit,
        padding: pad, font: canvasFont({ ...layer, size: layer.size * fit }), lineHeight: `${layer.size * layer.lineHeight * fit}px`,
        letterSpacing: `${(layer.tracking / 1000) * layer.size * fit}px`, color: layer.color, textAlign: layer.align, background: layer.fill ?? "transparent",
        borderRadius: layer.fill ? layer.size * 0.3 * fit : 0, transform: layer.rotation ? `rotate(${layer.rotation}deg)` : undefined, caretColor: layer.color,
      }}
    />
  )
}
