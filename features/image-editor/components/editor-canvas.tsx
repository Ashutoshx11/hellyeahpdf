"use client"

import * as React from "react"
import { Maximize, Minus, Plus } from "lucide-react"

import { cn } from "@/lib/utils"

import { boxForCrop, cropLayer, cropOf, dragCropHandle, fullFrame, imageHandle, imagePoint, moveCrop, type Frame } from "../model/crop"
import { findLayer, updateLayer, type EditorDocument, type ImageLayer, type Layer } from "../model/document"
import { GROUP_HANDLES, duplicateLayers, groupBox, groupScale, marqueeHits, moveLayers, rectFrom, removeLayers, scaleLayers } from "../model/selection"
import {
  MAX_ZOOM,
  MIN_ZOOM,
  corners,
  documentToScreen,
  fitView,
  handlePoint,
  handlesFor,
  hitTest,
  hitsLayer,
  resizeLayer,
  rotateLayer,
  screenToDocument,
  snapMove,
  toDocument,
  zoomAt,
  type Guides,
  type Handle,
  type Point,
  type Rect,
  type View,
} from "../model/transform"
import type { AssetStore } from "../lib/assets"
import { renderDocument, makeCanvas, type Context2D } from "../lib/render"
import type { Editor } from "../hooks/use-editor"

type Drag =
  | { kind: "move"; base: EditorDocument; ids: string[]; box: Rect; origin: Point; moved: boolean }
  | { kind: "group-scale"; base: EditorDocument; ids: string[]; box: Rect; handle: Handle }
  | { kind: "marquee"; origin: Point; keep: string[] }
  | { kind: "resize"; base: EditorDocument; layer: Layer; handle: Handle }
  | { kind: "rotate"; base: EditorDocument; layer: Layer; origin: Point }
  | { kind: "pan"; view: View; origin: Point }
  | { kind: "pinch"; view: View; distance: number; middle: Point }
  | { kind: "crop"; base: EditorDocument; layer: ImageLayer; frame: Frame; handle: Handle }
  | { kind: "crop-move"; base: EditorDocument; layer: ImageLayer; frame: Frame; origin: Point }

const SNAP_PX = 6
/** Room kept for the zoom controls when fitting. */
const ZOOM_BAR = 44
const ROTATE_OFFSET = 28
const HANDLE_ANGLE: Record<Handle, number> = { e: 0, se: 45, s: 90, sw: 135, w: 180, nw: -135, n: -90, ne: -45 }
const CURSORS = ["ew-resize", "nwse-resize", "ns-resize", "nesw-resize"]

function cursorFor(handle: Handle, rotation: number) {
  const step = Math.round((HANDLE_ANGLE[handle] + rotation) / 45)
  return CURSORS[((step % 4) + 4) % 4]
}

function subscribeToTheme(callback: () => void) {
  const observer = new MutationObserver(callback)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] })
  return () => observer.disconnect()
}
const isDark = () => document.documentElement.classList.contains("dark")

function isTyping(target: EventTarget | null) {
  return target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
}

/**
 * The canvas area: draws the design, and handles selecting, moving, scaling and rotating layers, zoom and
 * pan (wheel, pinch, drag on empty space or Space+drag), and keyboard nudging. It sizes itself to its box.
 */
export function EditorCanvas({ editor, doc, assets, onEditText }: { editor: Editor; doc: EditorDocument; assets: AssetStore; onEditText: () => void }) {
  const boxRef = React.useRef<HTMLDivElement>(null)
  const canvasRef = React.useRef<HTMLCanvasElement>(null)
  const compositeRef = React.useRef<OffscreenCanvas | HTMLCanvasElement | null>(null)
  const [size, setSize] = React.useState({ width: 0, height: 0 })
  const [manualView, setManualView] = React.useState<View>({ zoom: 1, panX: 0, panY: 0 })
  const [fitted, setFitted] = React.useState(true)
  const [guides, setGuides] = React.useState<Guides>({ x: null, y: null })
  const [marquee, setMarquee] = React.useState<Rect | null>(null)
  const [spaceDown, setSpaceDown] = React.useState(false)
  const [panning, setPanning] = React.useState(false)
  const dark = React.useSyncExternalStore(subscribeToTheme, isDark, () => false)
  const dragRef = React.useRef<Drag | null>(null)
  const pointers = React.useRef(new Map<number, Point>())
  const { selected, selection, assetsVersion, cropping } = editor
  const cropAsset = cropping ? doc.assets[cropping.assetId] : undefined
  // While cropping, the whole image is drawn (the part cut away is dimmed by the overlay).
  const cropFrame = cropping && cropAsset ? fullFrame(cropping, cropAsset) : null
  const drawn = React.useMemo(
    () => (cropping && cropFrame ? updateLayer(doc, cropping.id, { x: cropFrame.x, y: cropFrame.y, width: cropFrame.width, height: cropFrame.height, crop: undefined }) : doc),
    // The frame follows from the layer, which is part of the document.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doc, cropping?.id],
  )
  const dpr = typeof window === "undefined" ? 1 : Math.min(2, window.devicePixelRatio || 1)

  // Follow the box's size (the sidebar can be resized, hidden or the window changed).
  React.useLayoutEffect(() => {
    const box = boxRef.current
    if (!box) return
    const measure = () => setSize({ width: box.clientWidth, height: box.clientHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(box)
    return () => observer.disconnect()
  }, [])

  // While "fit" is on, the design stays fitted as the box or the document size changes. Any zoom or pan
  // switches to a view of its own, starting from what's shown.
  const view = React.useMemo(
    // The fitted design stays clear of the zoom bar along the bottom.
    () => (fitted && size.width > 0 && size.height > 0 ? fitView({ width: size.width, height: Math.max(1, size.height - ZOOM_BAR) }, doc, size.width < 500 ? 16 : 32) : manualView),
    [fitted, size, doc, manualView],
  )
  const viewRef = React.useRef(view)
  React.useEffect(() => { viewRef.current = view })
  const setView = React.useCallback((next: View | ((current: View) => View)) => {
    const value = typeof next === "function" ? next(viewRef.current) : next
    viewRef.current = value
    setFitted(false)
    setManualView(value)
  }, [])

  // Draw. The design goes onto a transparent sheet first, so blend modes mix with layers below and never
  // with the checkerboard, exactly like the export.
  React.useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !size.width || !size.height) return
    const frame = requestAnimationFrame(() => {
      const width = Math.round(size.width * dpr)
      const height = Math.round(size.height * dpr)
      if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height })
      const context = canvas.getContext("2d")
      if (!context) return
      const composite = (compositeRef.current ??= makeCanvas(width, height))
      if (composite.width !== width || composite.height !== height) Object.assign(composite, { width, height })
      const sheet = composite.getContext("2d") as Context2D

      context.setTransform(1, 0, 0, 1, 0, 0)
      context.clearRect(0, 0, width, height)
      const x = view.panX * dpr
      const y = view.panY * dpr
      const w = doc.width * view.zoom * dpr
      const h = doc.height * view.zoom * dpr
      if (doc.background.kind === "transparent") {
        context.fillStyle = checkerboard(context, dark, dpr)
        context.fillRect(x, y, w, h)
      }

      sheet.setTransform(1, 0, 0, 1, 0, 0)
      sheet.clearRect(0, 0, width, height)
      sheet.save()
      sheet.setTransform(view.zoom * dpr, 0, 0, view.zoom * dpr, x, y)
      sheet.beginPath()
      sheet.rect(0, 0, doc.width, doc.height)
      sheet.clip()
      renderDocument(sheet, drawn, (layer) => assets.preview(layer.assetId))
      sheet.restore()
      context.drawImage(composite, 0, 0)
    })
    return () => cancelAnimationFrame(frame)
  }, [doc, drawn, view, size, dpr, dark, assets, assetsVersion])

  // Redraw when a web font finishes loading.
  const [, setFontTick] = React.useState(0)
  React.useEffect(() => {
    const onLoad = () => setFontTick((tick) => tick + 1)
    document.fonts?.addEventListener?.("loadingdone", onLoad)
    return () => document.fonts?.removeEventListener?.("loadingdone", onLoad)
  }, [])

  const local = (event: { clientX: number; clientY: number }): Point => {
    const rect = boxRef.current!.getBoundingClientRect()
    return { x: event.clientX - rect.left, y: event.clientY - rect.top }
  }

  const setZoom = React.useCallback((zoom: number, at?: Point) => {
    setView((current) => zoomAt(current, zoom, at ?? { x: size.width / 2, y: size.height / 2 }))
  }, [size, setView])

  // Wheel: Ctrl/⌘ (and trackpad pinch, which arrives as Ctrl+wheel) zooms at the pointer; otherwise it pans.
  React.useEffect(() => {
    const box = boxRef.current
    if (!box) return
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      const rect = box.getBoundingClientRect()
      const at = { x: event.clientX - rect.left, y: event.clientY - rect.top }
      if (event.ctrlKey || event.metaKey) {
        setView((current) => zoomAt(current, current.zoom * Math.exp(-event.deltaY * 0.01), at))
      } else {
        const lines = event.deltaMode === 1 ? 16 : 1
        setView((current) => ({ ...current, panX: current.panX - (event.shiftKey ? event.deltaY : event.deltaX) * lines, panY: current.panY - (event.shiftKey ? 0 : event.deltaY) * lines }))
      }
    }
    box.addEventListener("wheel", onWheel, { passive: false })
    return () => box.removeEventListener("wheel", onWheel)
  }, [setView])

  function startPinch() {
    const [a, b] = [...pointers.current.values()]
    if (dragRef.current && dragRef.current.kind !== "pan") editor.cancelPreview()
    dragRef.current = { kind: "pinch", view, distance: Math.hypot(a.x - b.x, a.y - b.y) || 1, middle: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } }
    setGuides({ x: null, y: null })
  }

  function onPointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if (event.button === 2) return
    boxRef.current?.focus({ preventScroll: true })
    const point = local(event)
    pointers.current.set(event.pointerId, point)
    event.currentTarget.setPointerCapture(event.pointerId)
    if (pointers.current.size === 2) return startPinch()
    if (pointers.current.size > 2) return

    const handle = (event.target as Element).closest?.("[data-handle]")?.getAttribute("data-handle")
    const at = screenToDocument(view, point)
    if (cropping && cropFrame && cropAsset && event.button === 0 && !spaceDown) {
      const cropHandle = (event.target as Element).closest?.("[data-crop-handle]")?.getAttribute("data-crop-handle")
      if (cropHandle) {
        dragRef.current = { kind: "crop", base: doc, layer: cropping, frame: cropFrame, handle: cropHandle as Handle }
        return
      }
      if (hitsLayer({ ...cropping, ...cropFrame } as Layer, at)) {
        dragRef.current = { kind: "crop-move", base: doc, layer: cropping, frame: cropFrame, origin: imagePoint(cropFrame, cropAsset, cropping, at) }
        return
      }
      // A press outside the image finishes cropping, then acts as usual.
      editor.endCrop()
    }
    const groupHandle = (event.target as Element).closest?.("[data-group-handle]")?.getAttribute("data-group-handle")
    if (groupHandle && selection.length > 1) {
      dragRef.current = { kind: "group-scale", base: doc, ids: selection.map((layer) => layer.id), box: groupBox(selection), handle: groupHandle as Handle }
      return
    }
    if (handle && selected && !selected.locked) {
      dragRef.current = handle === "rotate"
        ? { kind: "rotate", base: doc, layer: selected, origin: at }
        : { kind: "resize", base: doc, layer: selected, handle: handle as Handle }
      return
    }
    if (event.button === 1 || spaceDown) {
      dragRef.current = { kind: "pan", view, origin: point }
      setPanning(true)
      return
    }
    const hit = hitTest(doc, at, 4 / view.zoom)
    if (hit && event.shiftKey) {
      // Shift-click adds the layer to the selection, or takes it out.
      editor.toggleSelected(hit.id)
      return
    }
    if (hit) {
      // Pressing a layer that's part of a selection moves the whole selection.
      const group = selection.some((layer) => layer.id === hit.id) ? selection : [hit]
      if (group.length === 1) editor.select(hit.id)
      dragRef.current = { kind: "move", base: doc, ids: group.map((layer) => layer.id), box: groupBox(group), origin: at, moved: false }
      return
    }
    if (event.pointerType === "touch") {
      // On a touch screen, dragging empty space pans.
      editor.select(null)
      dragRef.current = { kind: "pan", view, origin: point }
      setPanning(true)
      return
    }
    // With a mouse or pen, dragging empty space draws a marquee (Shift adds to what's selected).
    const keep = event.shiftKey ? selection.map((layer) => layer.id) : []
    if (!event.shiftKey) editor.select(null)
    dragRef.current = { kind: "marquee", origin: at, keep }
  }

  function onPointerMove(event: React.PointerEvent<HTMLDivElement>) {
    if (!pointers.current.has(event.pointerId)) return
    const point = local(event)
    pointers.current.set(event.pointerId, point)
    const drag = dragRef.current
    if (!drag) return
    if (drag.kind === "pinch") {
      const [a, b] = [...pointers.current.values()]
      if (!a || !b) return
      const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
      const zoomed = zoomAt(drag.view, drag.view.zoom * (Math.hypot(a.x - b.x, a.y - b.y) / drag.distance), drag.middle)
      setView({ ...zoomed, panX: zoomed.panX + middle.x - drag.middle.x, panY: zoomed.panY + middle.y - drag.middle.y })
      return
    }
    if (drag.kind === "pan") {
      setView({ ...drag.view, panX: drag.view.panX + point.x - drag.origin.x, panY: drag.view.panY + point.y - drag.origin.y })
      return
    }
    const at = screenToDocument(view, point)
    if (drag.kind === "marquee") {
      const rect = rectFrom(drag.origin, at)
      if (!marquee && Math.hypot(rect.width * view.zoom, rect.height * view.zoom) < 3) return
      setMarquee(rect)
      editor.select([...new Set([...drag.keep, ...marqueeHits(doc, rect)])])
    } else if (drag.kind === "move") {
      if (drag.base.layers.every((layer) => !drag.ids.includes(layer.id) || layer.locked)) return
      let dx = at.x - drag.origin.x
      let dy = at.y - drag.origin.y
      if (!drag.moved && Math.hypot(dx * view.zoom, dy * view.zoom) < 2) return
      drag.moved = true
      if (!event.altKey) {
        // The selection's box snaps as one (a single layer's box is its own, as turned).
        const snapped = snapMove({ ...drag.box, x: drag.box.x + dx, y: drag.box.y + dy, rotation: 0 }, drag.base, SNAP_PX / view.zoom)
        dx += snapped.dx
        dy += snapped.dy
        setGuides(snapped.guides)
      } else setGuides({ x: null, y: null })
      editor.preview(moveLayers(drag.base, drag.ids, dx, dy))
    } else if (drag.kind === "group-scale") {
      editor.preview(scaleLayers(drag.base, drag.ids, drag.box, drag.handle, groupScale(drag.box, drag.handle, at)))
    } else if (drag.kind === "resize") {
      editor.preview(updateLayer(drag.base, drag.layer.id, resizeLayer(drag.layer, drag.handle, at, event.shiftKey)))
    } else if (drag.kind === "rotate") {
      editor.preview(updateLayer(drag.base, drag.layer.id, { rotation: rotateLayer(drag.layer, drag.origin, at, event.shiftKey) }))
    } else if (drag.kind === "crop" || drag.kind === "crop-move") {
      const asset = drag.base.assets[drag.layer.assetId]
      if (!asset) return
      const start = cropOf(drag.layer, asset)
      const pointer = imagePoint(drag.frame, asset, drag.layer, at)
      const crop = drag.kind === "crop"
        ? dragCropHandle(start, imageHandle(drag.handle, drag.layer), pointer, asset, event.shiftKey)
        : moveCrop(start, pointer.x - drag.origin.x, pointer.y - drag.origin.y, asset)
      editor.preview(updateLayer(drag.base, drag.layer.id, { ...boxForCrop(drag.frame, asset, crop, drag.layer), crop: cropLayer(drag.layer, asset, crop).crop }))
    }
  }

  function onPointerUp(event: React.PointerEvent<HTMLDivElement>) {
    pointers.current.delete(event.pointerId)
    const drag = dragRef.current
    if (drag?.kind === "pinch") {
      // Lifting one finger ends the pinch; the other doesn't start a new gesture.
      if (pointers.current.size === 0) dragRef.current = null
      return
    }
    dragRef.current = null
    setPanning(false)
    setGuides({ x: null, y: null })
    setMarquee(null)
    if (!drag || drag.kind === "pan" || drag.kind === "marquee") return
    if (event.type === "pointercancel") return editor.cancelPreview()
    if (editor.dragging) editor.commit((current) => (current === drag.base ? docRef.current : current))
  }

  // The latest draft, for committing at the end of a drag.
  const docRef = React.useRef(doc)
  React.useEffect(() => { docRef.current = doc })

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (isTyping(event.target) || event.target !== event.currentTarget) return
    if (event.key === " ") {
      event.preventDefault()
      setSpaceDown(true)
      return
    }
    const layer = selected
    const ids = selection.map((item) => item.id)
    const unlocked = selection.filter((item) => !item.locked)
    const steps: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
    if (event.key in steps && unlocked.length && !cropping) {
      event.preventDefault()
      const [dx, dy] = steps[event.key]
      const by = event.shiftKey ? 10 : 1
      editor.commit((current) => moveLayers(current, ids, dx * by, dy * by), `nudge:${ids.join(",")}`)
    } else if ((event.key === "Delete" || event.key === "Backspace") && unlocked.length && !cropping) {
      event.preventDefault()
      editor.commit((current) => removeLayers(current, ids))
      // Locked layers stay, and stay selected.
      editor.select(selection.filter((item) => item.locked).map((item) => item.id))
    } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "a") {
      event.preventDefault()
      editor.select(doc.layers.filter((item) => item.visible && !item.locked).map((item) => item.id))
    } else if ((event.key === "Escape" || event.key === "Enter") && cropping) {
      event.preventDefault()
      editor.endCrop()
    } else if (event.key === "Escape") {
      editor.select(null)
    } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "d" && ids.length) {
      event.preventDefault()
      const result = duplicateLayers(doc, ids)
      editor.commit(result.doc)
      editor.select(result.ids)
    } else if (event.key === "Enter" && layer?.type === "text") {
      event.preventDefault()
      onEditText()
    }
  }

  const docRect = { tl: documentToScreen(view, { x: 0, y: 0 }), br: documentToScreen(view, { x: doc.width, y: doc.height }) }
  const shown = selected ? findLayer(doc, selected.id) : undefined
  const outline = shown ? corners(shown).map((point) => documentToScreen(view, point)) : null
  const percent = Math.round(view.zoom * 100)
  const group = selection.length > 1 ? groupBox(selection) : null
  const label = `Design canvas, ${doc.width} by ${doc.height} pixels. ${group ? `${selection.length} layers selected. Arrow keys move them, Delete removes them, Shift-click adds or removes one.` : cropping ? `Cropping ${cropping.name}: drag the handles, or drag inside to move the crop. Enter or Escape finishes.` : shown ? shown.locked ? `${shown.name} selected (locked).` : `${shown.name} selected. Arrow keys move it (Shift for 10 px), Delete removes it.` : "Click a layer to select it."}`

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
      <div
        ref={boxRef}
        tabIndex={0}
        role="application"
        aria-label={label}
        aria-roledescription="canvas"
        data-testid="editor-canvas"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onKeyDown={onKeyDown}
        onKeyUp={(event) => { if (event.key === " ") setSpaceDown(false) }}
        onBlur={() => setSpaceDown(false)}
        onDoubleClick={(event) => {
          const hit = hitTest(doc, screenToDocument(view, local(event)), 4 / view.zoom)
          if (hit?.type === "text") { editor.select(hit.id); onEditText() }
          else if (cropping) editor.endCrop()
          else if (hit?.type === "image") editor.startCrop(hit.id)
        }}
        onContextMenu={(event) => event.preventDefault()}
        className={cn(
          "relative min-h-0 flex-1 touch-none overflow-hidden bg-muted/40 outline-none select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset dark:bg-black/20",
          panning ? "cursor-grabbing" : spaceDown ? "cursor-grab" : "cursor-default",
        )}
      >
        <canvas
          ref={canvasRef}
          className="pointer-events-none absolute inset-0 size-full"
          data-zoom={view.zoom}
          data-pan-x={view.panX}
          data-pan-y={view.panY}
          data-dpr={dpr}
          aria-hidden="true"
        />
        <svg className="pointer-events-none absolute inset-0 size-full overflow-visible" aria-hidden="true">
          <rect x={docRect.tl.x - 0.5} y={docRect.tl.y - 0.5} width={docRect.br.x - docRect.tl.x + 1} height={docRect.br.y - docRect.tl.y + 1} fill="none" className="stroke-border" strokeWidth={1} />
          {guides.x !== null && <line x1={documentToScreen(view, { x: guides.x, y: 0 }).x} x2={documentToScreen(view, { x: guides.x, y: 0 }).x} y1={docRect.tl.y} y2={docRect.br.y} stroke="#ec4899" strokeWidth={1} data-guide="x" />}
          {guides.y !== null && <line y1={documentToScreen(view, { x: 0, y: guides.y }).y} y2={documentToScreen(view, { x: 0, y: guides.y }).y} x1={docRect.tl.x} x2={docRect.br.x} stroke="#ec4899" strokeWidth={1} data-guide="y" />}
          {cropping && cropFrame && <CropOverlay layer={cropping} frame={cropFrame} view={view} />}
          {group && <GroupSelection layers={selection} box={group} view={view} />}
          {marquee && (() => {
            const a = documentToScreen(view, { x: marquee.x, y: marquee.y })
            const b = documentToScreen(view, { x: marquee.x + marquee.width, y: marquee.y + marquee.height })
            return <rect x={a.x} y={a.y} width={b.x - a.x} height={b.y - a.y} fill="rgba(14, 165, 233, 0.08)" stroke="#0ea5e9" strokeWidth={1} strokeDasharray="4 3" data-marquee="" />
          })()}
          {shown && outline && !cropping && (
            <g data-selection={shown.id}>
              <polygon points={outline.map((point) => `${point.x},${point.y}`).join(" ")} fill="none" stroke="#0ea5e9" strokeWidth={1.5} strokeDasharray={shown.locked ? "4 3" : undefined} />
              {!shown.locked && <SelectionHandles layer={shown} view={view} />}
            </g>
          )}
        </svg>
        {doc.layers.length === 0 && (
          <p className="pointer-events-none absolute inset-x-0 bottom-14 text-center text-[11px] text-muted-foreground">Add an image, text or a shape from the toolbar.</p>
        )}
      </div>

      <div className="pointer-events-none absolute right-3 bottom-3 left-3 flex items-end justify-between gap-2">
        <p className="pointer-events-auto hidden rounded-lg border border-border bg-card/85 px-2 py-1 text-[11px] text-muted-foreground backdrop-blur @5xl:block">
          Drag empty space to select · Shift-click adds · hold Space to pan · Ctrl + wheel to zoom · Alt turns off snapping
        </p>
        <div className="pointer-events-auto ml-auto flex items-center gap-0.5 rounded-xl border border-border bg-card/90 p-0.5 shadow-sm backdrop-blur" role="group" aria-label="Zoom">
          <ZoomButton label="Zoom out" onClick={() => setZoom(view.zoom / 1.25)} disabled={view.zoom <= MIN_ZOOM}><Minus className="size-3.5" aria-hidden="true" /></ZoomButton>
          <span className="min-w-12 text-center font-mono text-[11px] tabular-nums" aria-live="polite" data-testid="zoom-level">{percent}%</span>
          <ZoomButton label="Zoom in" onClick={() => setZoom(view.zoom * 1.25)} disabled={view.zoom >= MAX_ZOOM}><Plus className="size-3.5" aria-hidden="true" /></ZoomButton>
          <span className="mx-0.5 h-4 w-px bg-border" aria-hidden="true" />
          <button type="button" onClick={() => setZoom(1)} aria-pressed={!fitted && percent === 100} className="h-7 rounded-lg px-2 text-[11px] font-medium text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">100%</button>
          <button type="button" onClick={() => setFitted(true)} aria-pressed={fitted} className="flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] font-medium text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-pressed:text-foreground">
            <Maximize className="size-3" aria-hidden="true" /> Fit
          </button>
        </div>
      </div>
    </div>
  )
}

function ZoomButton({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} disabled={disabled} className="flex size-7 items-center justify-center rounded-lg text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-30">
      {children}
    </button>
  )
}

function SelectionHandles({ layer, view }: { layer: Layer; view: View }) {
  const top = toDocument(layer, { x: 0, y: -layer.height / 2 })
  const knob = toDocument(layer, { x: 0, y: -layer.height / 2 - ROTATE_OFFSET / view.zoom })
  const topScreen = documentToScreen(view, top)
  const knobScreen = documentToScreen(view, knob)
  return (
    <>
      <line x1={topScreen.x} y1={topScreen.y} x2={knobScreen.x} y2={knobScreen.y} stroke="#0ea5e9" strokeWidth={1.5} />
      <g data-handle="rotate" className="pointer-events-auto" style={{ cursor: "grab" }}>
        <circle cx={knobScreen.x} cy={knobScreen.y} r={14} fill="transparent" />
        <circle cx={knobScreen.x} cy={knobScreen.y} r={5.5} fill="white" stroke="#0ea5e9" strokeWidth={1.5} />
      </g>
      {handlesFor(layer).map((handle) => {
        const point = documentToScreen(view, toDocument(layer, handlePoint(layer, handle)))
        return (
          <g key={handle} data-handle={handle} className="pointer-events-auto" style={{ cursor: cursorFor(handle, layer.rotation) }}>
            <rect x={point.x - 12} y={point.y - 12} width={24} height={24} fill="transparent" />
            <rect x={point.x - 5} y={point.y - 5} width={10} height={10} rx={2} fill="white" stroke="#0ea5e9" strokeWidth={1.5} transform={`rotate(${layer.rotation} ${point.x} ${point.y})`} />
          </g>
        )
      })}
    </>
  )
}

/** Several layers selected: each outlined, a box around them all, and corner handles that scale them together. */
function GroupSelection({ layers, box, view }: { layers: Layer[]; box: Rect; view: View }) {
  const a = documentToScreen(view, { x: box.x, y: box.y })
  const b = documentToScreen(view, { x: box.x + box.width, y: box.y + box.height })
  const scalable = layers.some((layer) => !layer.locked)
  return (
    <g data-group-selection={layers.map((layer) => layer.id).join(" ")}>
      {layers.map((layer) => (
        <polygon key={layer.id} data-selected-layer={layer.id} points={corners(layer).map((point) => documentToScreen(view, point)).map((point) => `${point.x},${point.y}`).join(" ")}
          fill="none" stroke="#0ea5e9" strokeWidth={1} strokeDasharray={layer.locked ? "4 3" : undefined} />
      ))}
      <rect x={a.x} y={a.y} width={b.x - a.x} height={b.y - a.y} fill="none" stroke="#0ea5e9" strokeWidth={1.5} />
      {scalable && GROUP_HANDLES.map((handle) => {
        const x = handle.includes("w") ? a.x : b.x
        const y = handle.startsWith("n") ? a.y : b.y
        return (
          <g key={handle} data-group-handle={handle} className="pointer-events-auto" style={{ cursor: cursorFor(handle, 0) }}>
            <rect x={x - 12} y={y - 12} width={24} height={24} fill="transparent" />
            <rect x={x - 5} y={y - 5} width={10} height={10} rx={2} fill="white" stroke="#0ea5e9" strokeWidth={1.5} />
          </g>
        )
      })}
    </g>
  )
}

/** The crop on the canvas: the cut-away part of the image dimmed, the kept part outlined, with eight handles. */
function CropOverlay({ layer, frame, view }: { layer: ImageLayer; frame: Frame; view: View }) {
  const path = (points: Point[]) => `M${points.map((point) => { const screen = documentToScreen(view, point); return `${screen.x},${screen.y}` }).join("L")}Z`
  const whole = path(corners({ ...frame }))
  const kept = corners(layer)
  const thirds = [1 / 3, 2 / 3].flatMap((share) => [
    [toDocument(layer, { x: layer.width * (share - 0.5), y: -layer.height / 2 }), toDocument(layer, { x: layer.width * (share - 0.5), y: layer.height / 2 })],
    [toDocument(layer, { x: -layer.width / 2, y: layer.height * (share - 0.5) }), toDocument(layer, { x: layer.width / 2, y: layer.height * (share - 0.5) })],
  ].map(([a, b]) => [documentToScreen(view, a), documentToScreen(view, b)]))
  return (
    <g data-crop={layer.id}>
      <path d={`${whole} ${path(kept)}`} fillRule="evenodd" fill="rgba(0, 0, 0, 0.55)" />
      {thirds.map(([a, b], index) => <line key={index} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="rgba(255, 255, 255, 0.45)" strokeWidth={1} />)}
      <path d={path(kept)} fill="none" stroke="white" strokeWidth={1.5} />
      <path d={whole} fill="none" stroke="#0ea5e9" strokeWidth={1} strokeDasharray="4 3" />
      {(["nw", "n", "ne", "e", "se", "s", "sw", "w"] as Handle[]).map((handle) => {
        const point = documentToScreen(view, toDocument(layer, handlePoint(layer, handle)))
        const corner = handle.length === 2
        return (
          <g key={handle} data-crop-handle={handle} className="pointer-events-auto" style={{ cursor: cursorFor(handle, layer.rotation) }}>
            <rect x={point.x - 12} y={point.y - 12} width={24} height={24} fill="transparent" />
            <rect x={point.x - (corner ? 6 : 5)} y={point.y - (corner ? 6 : 3)} width={corner ? 12 : 10} height={corner ? 12 : 6} rx={1.5} fill="white" stroke="#0f172a" strokeWidth={1.5}
              transform={`rotate(${layer.rotation + (handle === "e" || handle === "w" ? 90 : 0)} ${point.x} ${point.y})`} />
          </g>
        )
      })}
    </g>
  )
}

const patterns = new WeakMap<object, { key: string; pattern: CanvasPattern }>()

/** An 8 px (on screen) checkerboard for transparent areas. */
function checkerboard(context: CanvasRenderingContext2D, dark: boolean, dpr: number): CanvasPattern | string {
  const key = `${dark}:${dpr}`
  const cached = patterns.get(context)
  if (cached?.key === key) return cached.pattern
  const cell = Math.round(8 * dpr)
  const tile = makeCanvas(cell * 2, cell * 2)
  const tileContext = tile.getContext("2d") as Context2D
  tileContext.fillStyle = dark ? "#2b2b2f" : "#ffffff"
  tileContext.fillRect(0, 0, cell * 2, cell * 2)
  tileContext.fillStyle = dark ? "#1f1f23" : "#e6e6e9"
  tileContext.fillRect(0, 0, cell, cell)
  tileContext.fillRect(cell, cell, cell, cell)
  const pattern = context.createPattern(tile as CanvasImageSource, "repeat")
  if (!pattern) return dark ? "#2b2b2f" : "#ffffff"
  patterns.set(context, { key, pattern })
  return pattern
}
