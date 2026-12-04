"use client"

import * as React from "react"
import { ArrowLeft, ArrowRight, Download, GripVertical, LayoutGrid, Plus, ShieldCheck, Square, Upload, X } from "lucide-react"

import { ActionButton } from "@/components/ui/action-button"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { cn } from "@/lib/utils"
import { useToolMemory } from "@/lib/workspace/tool-memory"

import type { CollageCell, CollageRequest, CollageResult } from "../lib/compose"
import { CancelledError, Composer, messageFor } from "../lib/composer"
import {
  ASPECTS, canvasSize, cellRadius, cellRects, COLLAGE_LAYOUTS, fillCells, getLayout, LONG_SIDES, styleInPixels, swapCells,
  type AspectId, type CollageLayout,
} from "../model/collage"
import { formatBytes, IMAGE_ACCEPT } from "../model/formats"
import type { Size } from "../model/geometry"
import { CENTERED, COVER_LIMITS, type Placement } from "../model/placement"
import { ColorField, MoreSettings, Note, Segmented, Slider } from "./controls"
import { DropZone, ImageToolLayout, ProgressBar, SettingsPanel, useBlobImage } from "./image-tool-ui"
import { PlacedPhoto, ZoomControls } from "./placed-photo"

type Photo = { id: string; file: File }

type Options = {
  layout: string
  aspect: AspectId
  spacing: number
  radius: number
  background: string
  longSide: number
  format: "jpeg" | "png"
  quality: number
}

const DEFAULTS: Options = { layout: "2x2", aspect: "1:1", spacing: 2, radius: 1, background: "#ffffff", longSide: 2048, format: "jpeg", quality: 92 }

const MAX_PHOTOS = 9

const PHOTO_TYPE = "application/x-hellyeah-collage-photo"
const CELL_TYPE = "application/x-hellyeah-collage-cell"

type Saved = CollageResult & { format: Options["format"] }

const make = (photo: string): CollageCell => ({ photo, placement: CENTERED })

/** The element's size in CSS pixels, kept up to date. */
function useElementSize<T extends HTMLElement>() {
  const ref = React.useRef<T>(null)
  const [size, setSize] = React.useState<Size | null>(null)
  React.useEffect(() => {
    const element = ref.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  return [ref, size] as const
}

/** Whether this browser can decode the file as an image. */
async function canOpen(file: File) {
  try {
    ;(await createImageBitmap(file)).close()
    return true
  } catch {
    return false
  }
}

const listNames = (files: File[]) => {
  const names = files.map((file) => `“${file.name}”`)
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0]
}

export function CollagePage({ route }: { route: WorkspaceRoute }) {
  const [options, setOptionsState] = useToolMemory<Options>("collage:options", DEFAULTS)
  const [photos, setPhotos] = useToolMemory<Photo[]>("collage:photos", [])
  const [cells, setCellsState] = useToolMemory<CollageCell[]>("collage:cells", [])
  const [result, setResult] = useToolMemory<Saved | null>("collage:result", null)
  const [selected, setSelected] = React.useState<number | null>(null)
  const [naturals, setNaturals] = React.useState<Record<string, Size>>({})
  const [run, setRun] = React.useState<{ progress: number; label: string } | null>(null)
  const [message, setMessage] = React.useState<{ tone: "info" | "error"; text: string } | null>(null)
  const composer = React.useRef<Composer | null>(null)
  const inputRef = React.useRef<HTMLInputElement>(null)
  React.useEffect(() => () => composer.current?.cancel(), [])

  const layout = getLayout(options.layout)
  const ratio = ASPECTS[options.aspect].ratio
  const output = canvasSize(ratio, options.longSide)
  const running = run !== null
  const byId = new Map(photos.map((photo) => [photo.id, photo]))
  const empty = cells.filter((cell) => !cell).length
  const current = selected !== null && selected < layout.cells.length ? selected : null

  const stale = () => {
    setResult(null)
    setMessage(null)
  }
  const setCells = (next: CollageCell[]) => {
    setCellsState(next)
    stale()
  }
  const setOptions = (change: Partial<Options>) => {
    if (running) return
    setOptionsState((value) => ({ ...value, ...change }))
    stale()
  }
  const chooseLayout = (next: CollageLayout) => {
    if (running) return
    setOptions({ layout: next.id })
    setCellsState(fillCells(cells, next.cells.length, photos.map((photo) => photo.id), make))
    setSelected(null)
  }

  const add = async (list: FileList | null) => {
    if (running || !list) return
    const chosen = Array.from(list).filter((file) => file.size > 0)
    // A file the browser can't open would be an empty grey cell, so it is left out and named.
    const readable = await Promise.all(chosen.map(canOpen))
    const unreadable = chosen.filter((_, index) => !readable[index])
    const files = chosen.filter((_, index) => readable[index])
    const room = MAX_PHOTOS - photos.length
    const incoming = files.slice(0, Math.max(0, room)).map((file) => ({ id: crypto.randomUUID(), file }))
    const skipped = files.length - incoming.length
    const unreadableText = unreadable.length ? `${listNames(unreadable)} couldn’t be opened as ${unreadable.length === 1 ? "an image" : "images"}, so ${unreadable.length === 1 ? "it wasn’t" : "they weren’t"} added. ${unreadable.length === 1 ? "It" : "They"} may be damaged or in a format this browser can’t read.` : ""
    if (!incoming.length) {
      setMessage({ tone: "error", text: unreadableText || (skipped ? `A collage holds up to ${MAX_PHOTOS} photos. Remove one to add another.` : "Those files are empty.") })
      return
    }
    const all = [...photos, ...incoming]
    // The first photos added pick a layout that fits them, unless one with room was already chosen.
    let nextLayout = layout
    if (!photos.length && layout.cells.length !== Math.max(2, all.length)) {
      nextLayout = COLLAGE_LAYOUTS.find((item) => item.cells.length === Math.max(2, all.length)) ?? layout
      setOptionsState((value) => ({ ...value, layout: nextLayout.id }))
    }
    setPhotos(all)
    setCells(fillCells(cells, nextLayout.cells.length, all.map((photo) => photo.id), make))
    const skippedText = skipped ? `A collage holds up to ${MAX_PHOTOS} photos, so ${skipped} ${skipped === 1 ? "was" : "were"} left out.` : ""
    if (unreadableText) setMessage({ tone: "error", text: [unreadableText, skippedText].filter(Boolean).join(" ") })
    else if (skippedText) setMessage({ tone: "info", text: skippedText })
  }

  const removePhoto = (id: string) => {
    if (running) return
    const rest = photos.filter((photo) => photo.id !== id)
    setPhotos(rest)
    setCells(cells.map((cell) => (cell?.photo === id ? null : cell)))
  }
  const clear = () => {
    if (running) return
    setPhotos([])
    setCells([])
    setSelected(null)
  }

  /** Puts a photo in a cell; if it was already in another cell, the two swap. */
  const place = (photo: string, index: number) => {
    const from = cells.findIndex((cell) => cell?.photo === photo)
    if (from === index) return
    if (from >= 0) return setCells(swapCells(cells, from, index))
    const next = cells.slice()
    next[index] = make(photo)
    setCells(next)
  }
  /**
   * A photo picked in the tray goes into the selected cell. With no cell selected, a placed photo selects its
   * cell and an unplaced one goes into the first empty cell.
   */
  const pick = (id: string) => {
    if (running) return
    if (current !== null) return place(id, current)
    const at = cells.findIndex((cell) => cell?.photo === id)
    if (at >= 0) return setSelected(at)
    const free = cells.findIndex((cell) => !cell)
    if (free >= 0) {
      place(id, free)
      setSelected(free)
    } else setSelected(0)
  }
  const swap = (a: number, b: number) => {
    if (running) return
    setCells(swapCells(cells, a, b))
    setSelected(b)
  }
  const setPlacement = (index: number, placement: Placement) => {
    const cell = cells[index]
    if (!cell || running) return
    const next = cells.slice()
    next[index] = { ...cell, placement }
    setCells(next)
  }
  const emptyCell = (index: number) => {
    if (running) return
    const next = cells.slice()
    next[index] = null
    setCells(next)
  }

  const drop = (event: React.DragEvent, index: number) => {
    if (running) return
    const photo = event.dataTransfer.getData(PHOTO_TYPE)
    const cell = event.dataTransfer.getData(CELL_TYPE)
    if (photo) { event.preventDefault(); place(photo, index) } else if (cell !== "") { event.preventDefault(); swap(Number(cell), index) } else if (event.dataTransfer.files.length) {
      event.preventDefault()
      add(event.dataTransfer.files)
    }
  }

  async function makeCollage() {
    if (running || empty || !photos.length) return
    setMessage(null)
    setRun({ progress: 0.02, label: "Starting" })
    const worker = (composer.current ??= new Composer())
    const used = new Set(cells.map((cell) => cell?.photo))
    const request: CollageRequest = {
      kind: "collage",
      photos: photos.filter((photo) => used.has(photo.id)).map(({ id, file }) => ({ id, file })),
      layout: layout.id,
      cells,
      size: output,
      style: { spacing: options.spacing, radius: options.radius },
      background: options.background,
      format: options.format,
      quality: options.quality / 100,
    }
    try {
      const made = await worker.run<CollageResult>(request, (progress, label) => setRun({ progress, label: label ?? "Working" }))
      setResult({ ...made, format: options.format })
    } catch (failure) {
      if (!(failure instanceof CancelledError)) setMessage({ tone: "error", text: messageFor(failure, "The collage couldn’t be made. Try fewer or smaller photos.") })
    } finally {
      setRun(null)
    }
  }

  const selectedCell = current !== null ? cells[current] : null
  const selectedPhoto = selectedCell ? byId.get(selectedCell.photo) : undefined

  return (
    <ImageToolLayout
      route={route}
      aside={
        <SettingsPanel icon={<LayoutGrid className="size-5" aria-hidden="true" />} title="Collage">
          <LayoutPicker value={layout.id} count={photos.length} onChange={chooseLayout} disabled={running} />
          <Segmented label="Shape" value={options.aspect} columns={5} options={(Object.keys(ASPECTS) as AspectId[]).map((value) => ({ value, label: ASPECTS[value].label }))} onChange={(aspect) => setOptions({ aspect })} />
          <Slider label="Spacing" value={options.spacing} min={0} max={8} step={0.5} suffix="%" onChange={(spacing) => setOptions({ spacing })} />
          <Segmented label="Save as" value={options.format} options={[{ value: "jpeg", label: "JPG" }, { value: "png", label: "PNG" }]} onChange={(format) => setOptions({ format })} />
          <MoreSettings changed={options.radius !== DEFAULTS.radius || options.background !== DEFAULTS.background || options.longSide !== DEFAULTS.longSide || options.quality !== DEFAULTS.quality}>
            <Slider label="Corner radius" value={options.radius} min={0} max={10} step={0.5} suffix="%" onChange={(radius) => setOptions({ radius })} />
            <ColorField label="Background" value={options.background} onChange={(background) => setOptions({ background })} />
            <Segmented label="Size (longest side)" value={String(options.longSide)} columns={4} options={LONG_SIDES.map((side) => ({ value: String(side), label: `${side}` }))} onChange={(side) => setOptions({ longSide: Number(side) })} />
            {options.format === "jpeg" && <Slider label="Quality" value={options.quality} min={50} max={100} suffix="%" onChange={(quality) => setOptions({ quality })} />}
          </MoreSettings>
          <Note>
            <span className="text-foreground" data-testid="collage-size">{output.width} × {output.height} px</span> {options.format === "png" ? "PNG (lossless, larger)" : "JPG"}. {options.longSide === 3508 ? "That’s A4 at 300 dpi." : ""}
          </Note>

          <div className="mt-6 space-y-3 border-t border-border pt-5">
            {running ? (
              <>
                <div className="space-y-2" aria-live="polite">
                  <p className="flex items-center justify-between text-[11px] text-muted-foreground"><span>{run.label}</span><span className="tabular-nums">{Math.round(run.progress * 100)}%</span></p>
                  <ProgressBar value={run.progress} label="Making the collage" />
                </div>
                <ActionButton tone="secondary" onClick={() => composer.current?.cancel()} className="w-full"><Square className="size-3.5" aria-hidden="true" /> Cancel</ActionButton>
              </>
            ) : result ? (
              <ActionButton onClick={() => downloadPdfArtifact(result.blob, `collage-${result.width}x${result.height}.${result.format === "png" ? "png" : "jpg"}`)} className="w-full">
                <Download className="size-4" aria-hidden="true" /> Download collage ({result.format === "png" ? "PNG" : "JPG"})
              </ActionButton>
            ) : (
              <ActionButton onClick={() => void makeCollage()} disabled={!photos.length || empty > 0} className="w-full">Make collage</ActionButton>
            )}
            {result && !running && <p className="text-[11px] leading-5 text-muted-foreground" data-testid="collage-result">{result.width} × {result.height} px · {formatBytes(result.blob.size)}</p>}
            {!photos.length && <p className="text-[11px] leading-5 text-muted-foreground">Add photos to start.</p>}
            {photos.length > 0 && empty > 0 && !running && <p className="text-[11px] leading-5 text-muted-foreground">{empty} cell{empty === 1 ? " is" : "s are"} empty. Add a photo to {empty === 1 ? "it" : "each"}, or pick a layout with fewer cells.</p>}
            {message && <p className={cn("rounded-xl border px-3 py-2.5 text-[11px] leading-4", message.tone === "error" ? "border-destructive/20 bg-destructive/10 text-destructive" : "border-border bg-background/30 text-muted-foreground")} role={message.tone === "error" ? "alert" : "status"}>{message.text}</p>}
            <div className="flex items-start gap-2 pt-1 text-[11px] leading-4 text-muted-foreground">
              <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
              Everything happens in this browser tab. Nothing is uploaded.
            </div>
          </div>
        </SettingsPanel>
      }
    >
      <section className="placeholder-panel min-w-0 overflow-hidden rounded-3xl" aria-labelledby="collage-heading">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
          <div className="min-w-0">
            <h2 id="collage-heading" className="text-[13px]/[18px] font-medium">Your collage</h2>
            <p className="mt-1 text-[12px]/[16px] text-muted-foreground">{photos.length ? `${photos.length} of up to ${MAX_PHOTOS} photos · ${layout.label}` : `2 to ${MAX_PHOTOS} photos. JPG, PNG, WebP, AVIF, GIF or BMP.`}</p>
          </div>
          {photos.length > 0 && (
            <div className="flex gap-2">
              <ActionButton tone="secondary" size="md" onClick={clear} disabled={running} aria-label="Remove all photos"><X className="size-4" aria-hidden="true" /> Clear</ActionButton>
              <ActionButton tone="secondary" size="md" onClick={() => inputRef.current?.click()} disabled={running || photos.length >= MAX_PHOTOS}><Upload className="size-4" aria-hidden="true" /> Add photos</ActionButton>
            </div>
          )}
        </div>
        <input ref={inputRef} className="sr-only" type="file" accept={IMAGE_ACCEPT} multiple aria-label="Choose photos" tabIndex={-1} onChange={(event) => { add(event.target.files); event.target.value = "" }} />
        <div className="p-3 sm:p-5">
          {!photos.length ? (
            <DropZone title="Drop photos here" hint={`or choose 2 to ${MAX_PHOTOS} from this device. Then pick a layout and arrange them.`} action="Choose photos" onChoose={() => inputRef.current?.click()} onFiles={add} />
          ) : (
            <div className="space-y-4">
              <CollageCanvas
                layout={layout}
                ratio={ratio}
                options={options}
                cells={cells}
                photos={byId}
                selected={current}
                disabled={running}
                onSelect={setSelected}
                onPlacement={setPlacement}
                onNatural={(id, size) => setNaturals((value) => (value[id] ? value : { ...value, [id]: size }))}
                onDrop={drop}
              />
              <CellToolbar
                index={current}
                count={layout.cells.length}
                photo={selectedPhoto}
                cell={selectedCell}
                natural={selectedCell ? naturals[selectedCell.photo] ?? null : null}
                frame={current !== null ? cellRects(layout, { width: ratio, height: 1 }, styleInPixels({ width: ratio, height: 1 }, options).spacing)[current] : null}
                disabled={running}
                onPlacement={(placement) => current !== null && setPlacement(current, placement)}
                onSwap={(offset) => current !== null && swap(current, current + offset)}
                onEmpty={() => current !== null && emptyCell(current)}
              />
              <PhotoTray photos={photos} cells={cells} selected={current} disabled={running} onPick={pick} onRemove={removePhoto} onAdd={() => inputRef.current?.click()} />
            </div>
          )}
        </div>
      </section>
    </ImageToolLayout>
  )
}

/* ------------------------------------------------------------------ parts */

function LayoutIcon({ layout }: { layout: CollageLayout }) {
  const rects = cellRects(layout, { width: 30, height: 30 }, 2)
  return (
    <svg viewBox="0 0 30 30" className="size-7" aria-hidden="true">
      {rects.map((rect, index) => <rect key={index} x={rect.x} y={rect.y} width={rect.width} height={rect.height} rx={1.2} className="fill-current" />)}
    </svg>
  )
}

function LayoutPicker({ value, count, onChange, disabled }: { value: string; count: number; onChange: (layout: CollageLayout) => void; disabled?: boolean }) {
  return (
    <fieldset>
      <legend className="text-[11px] font-medium tracking-[0.08em] text-muted-foreground uppercase">Layout</legend>
      <div className="mt-2 grid grid-cols-[repeat(auto-fill,minmax(44px,1fr))] gap-1.5">
        {COLLAGE_LAYOUTS.map((layout) => {
          const active = layout.id === value
          const fits = layout.cells.length === count
          return (
            <button
              key={layout.id}
              type="button"
              aria-pressed={active}
              aria-label={`${layout.label}, ${layout.cells.length} photos`}
              title={`${layout.label} (${layout.cells.length} photos)`}
              disabled={disabled}
              onClick={() => onChange(layout)}
              className={cn(
                "relative flex flex-col items-center gap-0.5 rounded-xl border px-1 pt-1.5 pb-1 outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40",
                active ? "border-foreground/30 bg-foreground/[0.08] text-foreground" : "border-border bg-background/30 text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground",
              )}
            >
              <LayoutIcon layout={layout} />
              <span className={cn("font-mono text-[11px] tabular-nums", fits ? "font-semibold text-foreground" : "")}>{layout.cells.length}</span>
            </button>
          )
        })}
      </div>
      <p className="mt-1.5 text-[11px] leading-4 text-muted-foreground">The number is how many photos each layout holds{count ? `; bold ones fit your ${count}` : ""}.</p>
    </fieldset>
  )
}

type CanvasProps = {
  layout: CollageLayout
  ratio: number
  options: Options
  cells: CollageCell[]
  photos: Map<string, Photo>
  selected: number | null
  disabled: boolean
  onSelect: (index: number) => void
  onPlacement: (index: number, placement: Placement) => void
  onNatural: (id: string, size: Size) => void
  onDrop: (event: React.DragEvent, index: number) => void
}

/** The collage as it will be saved, scaled to the page, with each photo movable inside its cell. */
function CollageCanvas({ layout, ratio, options, cells, photos, selected, disabled, onSelect, onPlacement, onNatural, onDrop }: CanvasProps) {
  const [ref, size] = useElementSize<HTMLDivElement>()
  const [over, setOver] = React.useState<number | null>(null)
  const box = size ?? { width: ratio * 100, height: 100 }
  const { spacing, radius } = styleInPixels(box, options)
  const rects = cellRects(layout, box, spacing)
  const accepts = (event: React.DragEvent) => event.dataTransfer.types.includes(PHOTO_TYPE) || event.dataTransfer.types.includes(CELL_TYPE) || event.dataTransfer.types.includes("Files")

  return (
    <div className="flex justify-center rounded-2xl border border-border bg-[conic-gradient(var(--muted)_25%,transparent_0_50%,var(--muted)_0_75%,transparent_0)] bg-[length:16px_16px] p-3 sm:p-5">
      <div
        ref={ref}
        className="relative shadow-sm ring-1 ring-black/10"
        style={{ aspectRatio: ratio, width: `min(100%, calc(min(62vh, 560px) * ${ratio}))`, background: options.background }}
        data-testid="collage-canvas"
        role="group"
        aria-label={`Collage preview, ${layout.label}`}
      >
        {rects.map((rect, index) => {
          const cell = cells[index] ?? null
          const photo = cell ? photos.get(cell.photo) : undefined
          const style: React.CSSProperties = { left: rect.x, top: rect.y, width: rect.width, height: rect.height, borderRadius: cellRadius(rect, radius) }
          const ring = cn(selected === index && "ring-2 ring-primary ring-offset-1 ring-offset-transparent", over === index && "outline-2 outline-offset-2 outline-primary outline-dashed")
          const dropProps = {
            onDragOver: (event: React.DragEvent) => { if (!disabled && accepts(event)) { event.preventDefault(); setOver(index) } },
            onDragLeave: () => setOver((value) => (value === index ? null : value)),
            onDrop: (event: React.DragEvent) => { setOver(null); onDrop(event, index) },
          }
          if (!cell || !photo) {
            return (
              <button
                key={index}
                type="button"
                onClick={() => onSelect(index)}
                onFocus={() => onSelect(index)}
                {...dropProps}
                data-cell={index}
                aria-label={`Cell ${index + 1}, empty. Select it, then pick a photo below.`}
                className={cn("absolute flex flex-col items-center justify-center gap-1 border border-dashed border-foreground/25 bg-background/60 text-[11px] text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring", ring)}
                style={style}
              >
                <Plus className="size-4" aria-hidden="true" />
                <span className="hidden @md:inline">Drop a photo</span>
              </button>
            )
          }
          return (
            <PlacedPhoto
              key={`${index}-${photo.id}`}
              file={photo.file}
              aspect={rect.width / rect.height}
              placement={cell.placement}
              limits={COVER_LIMITS}
              onChange={(placement) => onPlacement(index, placement)}
              onNatural={(natural) => onNatural(photo.id, natural)}
              label={`Cell ${index + 1} of ${rects.length}, ${photo.file.name}`}
              disabled={disabled}
              onFocus={() => onSelect(index)}
              onPointerDown={() => onSelect(index)}
              {...dropProps}
              data-cell={index}
              data-photo={photo.file.name}
              className={cn("absolute bg-muted", ring)}
              style={style}
            >
              <span
                draggable={!disabled}
                onDragStart={(event) => { event.dataTransfer.setData(CELL_TYPE, String(index)); event.dataTransfer.effectAllowed = "move" }}
                onPointerDown={(event) => event.stopPropagation()}
                title="Drag onto another cell to swap"
                aria-hidden="true"
                className="absolute top-1 left-1 flex size-6 cursor-move items-center justify-center rounded-md bg-black/45 text-white opacity-80 hover:opacity-100"
              >
                <GripVertical className="size-3.5" />
              </span>
            </PlacedPhoto>
          )
        })}
      </div>
    </div>
  )
}

function CellToolbar({ index, count, photo, cell, natural, frame, disabled, onPlacement, onSwap, onEmpty }: {
  index: number | null
  count: number
  photo?: Photo
  cell: CollageCell
  natural: Size | null
  frame: Size | null
  disabled: boolean
  onPlacement: (placement: Placement) => void
  onSwap: (offset: number) => void
  onEmpty: () => void
}) {
  if (index === null) {
    return <p className="text-[11px] leading-5 text-muted-foreground">Select a cell to zoom, move or swap its photo. Drag a photo to move it inside its cell; drag the handle onto another cell to swap them. Drag a photo from below onto a cell to place it.</p>
  }
  const small = "flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background/30 px-2.5 text-[11px] font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40"
  return (
    <div className="space-y-3 rounded-2xl border border-border bg-card p-3 shadow-sm" role="group" aria-label={`Cell ${index + 1} controls`} data-testid="cell-toolbar">
      <p className="truncate text-[12px]/[16px]"><span className="font-medium">Cell {index + 1} of {count}</span> <span className="text-muted-foreground">· {photo ? photo.file.name : "empty: pick a photo below"}</span></p>
      <div className="flex flex-wrap items-center gap-2">
        {cell && frame && <div className="w-full max-w-60 min-w-0"><ZoomControls placement={cell.placement} limits={COVER_LIMITS} natural={natural} frame={frame} onChange={onPlacement} disabled={disabled} label={`Zoom cell ${index + 1}`} /></div>}
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className={small} disabled={disabled || index === 0} onClick={() => onSwap(-1)}><ArrowLeft className="size-3.5" aria-hidden="true" /> Swap with previous</button>
          <button type="button" className={small} disabled={disabled || index >= count - 1} onClick={() => onSwap(1)}>Swap with next <ArrowRight className="size-3.5" aria-hidden="true" /></button>
          {cell && <button type="button" className={small} disabled={disabled} onClick={onEmpty}><X className="size-3.5" aria-hidden="true" /> Empty cell</button>}
        </div>
      </div>
    </div>
  )
}

function TrayThumb({ photo, cellNumber, selectable, disabled, onPick, onRemove }: { photo: Photo; cellNumber: number | null; selectable: boolean; disabled: boolean; onPick: () => void; onRemove: () => void }) {
  const ref = useBlobImage(photo.file)
  return (
    <li className="relative">
      {/* A div, not a <button>: browsers won't start a drag from a button. It acts as one for keys and readers. */}
      <div
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-disabled={disabled || undefined}
        draggable={!disabled}
        onDragStart={(event) => { event.dataTransfer.setData(PHOTO_TYPE, photo.id); event.dataTransfer.effectAllowed = "move" }}
        onClick={() => { if (!disabled) onPick() }}
        onKeyDown={(event) => {
          if (disabled || (event.key !== "Enter" && event.key !== " ")) return
          event.preventDefault()
          onPick()
        }}
        aria-label={`${photo.file.name}${cellNumber ? `, in cell ${cellNumber}` : ", not placed"}. ${selectable ? "Put it in the selected cell" : cellNumber ? "Select its cell" : "Put it in the first empty cell"}`}
        className={cn("block size-16 overflow-hidden rounded-xl border border-border bg-muted outline-none focus-visible:ring-2 focus-visible:ring-ring", disabled ? "opacity-40" : "cursor-pointer")}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- a local blob thumbnail */}
        <img ref={ref} alt="" draggable={false} className="size-full object-cover" />
      </div>
      {cellNumber && <span className="pointer-events-none absolute bottom-1 left-1 rounded bg-black/60 px-1 font-mono text-[11px] text-white tabular-nums" aria-hidden="true">{cellNumber}</span>}
      <button type="button" onClick={onRemove} disabled={disabled} aria-label={`Remove ${photo.file.name}`} title="Remove" className="absolute -top-1.5 -right-1.5 flex size-5 items-center justify-center rounded-full border border-border bg-card text-muted-foreground shadow-sm outline-none hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40">
        <X className="size-3" aria-hidden="true" />
      </button>
    </li>
  )
}

function PhotoTray({ photos, cells, selected, disabled, onPick, onRemove, onAdd }: { photos: Photo[]; cells: CollageCell[]; selected: number | null; disabled: boolean; onPick: (id: string) => void; onRemove: (id: string) => void; onAdd: () => void }) {
  return (
    <div>
      <h3 className="text-[11px] font-medium tracking-[0.08em] text-muted-foreground uppercase">Photos</h3>
      <ul className="mt-2 flex flex-wrap gap-2.5" aria-label="Photos">
        {photos.map((photo) => {
          const at = cells.findIndex((cell) => cell?.photo === photo.id)
          return <TrayThumb key={photo.id} photo={photo} cellNumber={at >= 0 ? at + 1 : null} selectable={selected !== null} disabled={disabled} onPick={() => onPick(photo.id)} onRemove={() => onRemove(photo.id)} />
        })}
        {photos.length < MAX_PHOTOS && (
          <li>
            <button type="button" onClick={onAdd} disabled={disabled} aria-label="Add photos" className="flex size-16 items-center justify-center rounded-xl border border-dashed border-border text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40"><Plus className="size-4" aria-hidden="true" /></button>
          </li>
        )}
      </ul>
      <p className="mt-2 text-[11px] leading-4 text-muted-foreground">{selected !== null ? `Pick a photo to put it in cell ${selected + 1}; one already in another cell swaps places.` : "Select a cell, then pick a photo for it, or drag a photo onto a cell."}</p>
    </div>
  )
}
