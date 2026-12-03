"use client"

import * as React from "react"
import { ArrowLeft, ArrowRight, Check, Clipboard, Download, Ellipsis, ImageIcon, LoaderCircle, LockKeyhole, Plus, Trash2, Upload, X } from "lucide-react"

import { MenuButton, MenuItem } from "@/components/media-tools/menu"
import { ActionButton, ActionLabel } from "@/components/ui/action-button"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { cn } from "@/lib/utils"
import { loadWallpaper, wallpaper } from "@/lib/graphics/wallpapers"
import { WallpaperPicker } from "@/components/graphics/wallpaper-picker"
import { useToolMemory } from "@/lib/workspace/tool-memory"

import { exportMockup, renderMockup, type ShotSource } from "../lib/render"
import { FRAMES, followsShot, isBrowser } from "../model/frames"
import { CANVAS_SHAPES, outputSize, type CanvasShape, type Size, type Tilt } from "../model/geometry"
import {
  cleanAddress, DEFAULT_ADDRESS, DEFAULTS, EXTENSION, GRADIENTS, sanitizeOptions, TILT_LIMITS, TILT_PRESETS,
  type BackgroundKind, type ExportFormat, type MockupOptions,
} from "../model/settings"
import { FrameIcon } from "./frame-icon"
import { Choice, choiceClass, More, Section, SliderRow, toolButton } from "./ui"
import styles from "./device-mockups.module.css"

type Shot = { id: string; file: File; address: string }
type Decoded = { image: ImageBitmap; size: Size }

const MAX_SHOTS = 3
const ACCEPT = "image/png,image/jpeg,image/webp,image/avif,image/gif,image/bmp"
const SWATCHES = ["#f4f1ec", "#ffffff", "#e8edf5", "#0d0f14", "#1e2a44", "#f9d9c4"]

/** Decodes files into bitmaps once, keyed by id, and closes them when they're no longer used. */
function useBitmaps(entries: { id: string; file: File }[]) {
  const [bitmaps, setBitmaps] = React.useState<Map<string, Decoded | "failed">>(new Map())
  const cache = React.useRef(new Map<string, { file: File; result: Promise<Decoded | "failed"> }>())
  React.useEffect(() => {
    let alive = true
    const ids = new Set(entries.map((entry) => entry.id))
    for (const [id, item] of cache.current) {
      if (!ids.has(id)) {
        void item.result.then((value) => { if (value !== "failed") value.image.close() })
        cache.current.delete(id)
      }
    }
    for (const entry of entries) {
      if (cache.current.get(entry.id)?.file === entry.file) continue
      const result = createImageBitmap(entry.file).then((image) => ({ image, size: { width: image.width, height: image.height } }), () => "failed" as const)
      cache.current.set(entry.id, { file: entry.file, result })
    }
    void Promise.all([...cache.current].map(async ([id, item]) => [id, await item.result] as const)).then((pairs) => {
      if (alive) setBitmaps(new Map(pairs))
    })
    return () => { alive = false }
  }, [entries])
  return bitmaps
}

/** The wallpaper's decoded picture once it has loaded (null before, or when no wallpaper is chosen). */
function useWallpaper(id: string | null) {
  const [loaded, setLoaded] = React.useState<{ id: string; bitmap: ImageBitmap } | null>(null)
  React.useEffect(() => {
    if (!id) return
    let live = true
    void loadWallpaper(wallpaper(id)).then((bitmap) => { if (live && bitmap) setLoaded({ id, bitmap }) }, () => undefined)
    return () => { live = false }
  }, [id])
  return loaded && loaded.id === id ? loaded.bitmap : null
}

const imageFiles = (list: FileList | File[] | null | undefined) => Array.from(list ?? []).filter((file) => file.size > 0 && (file.type.startsWith("image/") || /\.(png|jpe?g|webp|avif|gif|bmp)$/i.test(file.name)))

export function DeviceMockupsPage({ route }: { route: WorkspaceRoute }) {
  const [stored, setStored] = useToolMemory<MockupOptions>("device-mockups:options", DEFAULTS)
  const [shots, setShots] = useToolMemory<Shot[]>("device-mockups:shots", [])
  const [backgroundFile, setBackgroundFile] = useToolMemory<File | null>("device-mockups:background", null)
  const options = React.useMemo(() => sanitizeOptions(stored), [stored])
  const [message, setMessage] = React.useState<{ tone: "info" | "error"; text: string } | null>(null)
  const [busy, setBusy] = React.useState<"download" | "copy" | null>(null)
  const [copied, setCopied] = React.useState(false)
  const inputRef = React.useRef<HTMLInputElement>(null)
  const backgroundRef = React.useRef<HTMLInputElement>(null)

  const entries = React.useMemo(() => [...shots, ...(backgroundFile ? [{ id: "background", file: backgroundFile }] : [])], [shots, backgroundFile])
  const bitmaps = useBitmaps(entries)
  const set = (change: Partial<MockupOptions>) => { setStored((value) => ({ ...sanitizeOptions(value), ...change })); setCopied(false) }
  const setTilt = (change: Partial<Tilt>) => set({ tilt: { ...options.tilt, ...change } })

  const add = React.useCallback((list: FileList | File[] | null | undefined) => {
    const files = imageFiles(list)
    if (!files.length) { setMessage({ tone: "error", text: "Those aren’t images. Add PNG, JPG or WebP screenshots." }); return }
    const taken = files.slice(0, Math.max(0, MAX_SHOTS - shots.length))
    const left = files.length - taken.length
    setMessage(left ? { tone: "info", text: `A mockup shows up to ${MAX_SHOTS} screenshots side by side, so ${left} ${left === 1 ? "was" : "were"} left out.` } : null)
    if (taken.length) setShots([...shots, ...taken.map((file) => ({ id: crypto.randomUUID(), file, address: "" }))])
    setCopied(false)
  }, [shots, setShots])

  // Paste a screenshot straight from the clipboard, unless you're typing in a field.
  React.useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const target = event.target as HTMLElement | null
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return
      const files = Array.from(event.clipboardData?.files ?? [])
      if (!files.some((file) => file.type.startsWith("image/"))) return
      event.preventDefault()
      add(files)
    }
    window.addEventListener("paste", onPaste)
    return () => window.removeEventListener("paste", onPaste)
  }, [add])

  const ready: ShotSource[] = shots.flatMap((shot) => {
    const decoded = bitmaps.get(shot.id)
    return decoded && decoded !== "failed" ? [{ image: decoded.image, size: decoded.size, address: shot.address }] : []
  })
  const broken = shots.filter((shot) => bitmaps.get(shot.id) === "failed")
  const backgroundBitmap = bitmaps.get("background")
  const background = backgroundBitmap && backgroundBitmap !== "failed" ? backgroundBitmap : null
  const output = outputSize(options.shape, options.scale)
  const base = CANVAS_SHAPES[options.shape]
  const paper = useWallpaper(options.background === "wallpaper" ? options.wallpaper : null)
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `ready` is derived from shots and bitmaps
  const input = React.useMemo(() => ({ options, shots: ready, background, wallpaper: paper }), [options, shots, bitmaps, paper])

  const exportBlob = async (format: ExportFormat) => {
    // An export never settles for the wallpaper's placeholder colour: it waits for the picture.
    const picture = options.background === "wallpaper" ? await loadWallpaper(wallpaper(options.wallpaper)) : null
    return exportMockup({ ...input, wallpaper: picture, options: { ...options, format } }, output)
  }
  const download = async () => {
    if (!ready.length || busy) return
    setBusy("download"); setMessage(null)
    try {
      const blob = await exportBlob(options.format)
      downloadPdfArtifact(blob, `mockup-${output.width}x${output.height}.${EXTENSION[options.format]}`)
    } catch (failure) {
      setMessage({ tone: "error", text: failure instanceof Error ? failure.message : "The mockup couldn’t be saved." })
    } finally { setBusy(null) }
  }
  const copy = async () => {
    if (!ready.length || busy) return
    setBusy("copy"); setMessage(null)
    try {
      if (typeof ClipboardItem === "undefined" || !navigator.clipboard?.write) throw new Error("This browser can’t copy images. Download it instead.")
      // Clipboards take PNG everywhere; the blob is handed over as a promise so Safari keeps the click's permission.
      await navigator.clipboard.write([new ClipboardItem({ "image/png": exportBlob("png") })])
      setCopied(true)
    } catch (failure) {
      setMessage({ tone: "error", text: failure instanceof Error && failure.message.startsWith("This browser") ? failure.message : "Copying was blocked. Allow clipboard access, or download the image instead." })
    } finally { setBusy(null) }
  }

  const move = (index: number, by: number) => setShots((list) => {
    const next = list.slice()
    const [item] = next.splice(index, 1)
    next.splice(index + by, 0, item)
    return next
  })


  const frameLabel = FRAMES.find((frame) => frame.id === options.frame)!.label
  const full = shots.length >= MAX_SHOTS
  const chooseShots = () => inputRef.current?.click()
  const clear = () => { setShots([]); setMessage(null); setCopied(false) }
  const notice = broken.length
    ? { tone: "error" as const, text: `${broken.map((shot) => `“${shot.file.name}”`).join(", ")} couldn’t be opened. Remove ${broken.length === 1 ? "it" : "them"} or try another file.` }
    : message
  const copyLabel = copied ? "Copied as PNG" : "Copy to clipboard"
  const transparent = options.background === "transparent" || (options.background === "image" && !background)

  return (
    <div className={cn(styles.root, "@container flex h-full min-h-0 flex-col overflow-y-auto @4xl:overflow-hidden")} data-testid="device-mockups"
      onDragOver={(event) => { if (event.dataTransfer.types.includes("Files")) event.preventDefault() }}
      onDrop={(event) => { event.preventDefault(); if (!full) add(event.dataTransfer.files) }}>
      <input ref={inputRef} className="sr-only" type="file" accept={ACCEPT} multiple aria-label="Choose screenshots" tabIndex={-1} onChange={(event) => { add(event.target.files); event.target.value = "" }} />
      <input ref={backgroundRef} className="sr-only" type="file" accept={ACCEPT} aria-label="Choose a background image" tabIndex={-1} onChange={(event) => {
        const file = imageFiles(event.target.files)[0]
        if (file) { setBackgroundFile(file); set({ background: "image" }) }
        event.target.value = ""
      }} />

      {/* One row. The app's floating buttons sit over the top right corner, so the actions keep clear of them. */}
      <header className="flex min-h-12 shrink-0 items-center gap-3 border-b border-border px-4 py-1.5">
        <div className="flex min-w-0 flex-1 items-baseline gap-2">
          <h1 className="shrink-0 text-[13px] font-semibold tracking-tight">{route.title}</h1>
          <span className="hidden min-w-0 truncate text-[11px] text-muted-foreground @md:inline" data-testid="mockup-summary">
            {shots.length ? `${shots.length} of ${MAX_SHOTS} screenshots · ${base.label} · ${frameLabel}` : "Screenshots never leave this device"}
          </span>
        </div>
        <div className="-mr-2 flex shrink-0 items-center gap-0.5 md:mr-[180px]" role="toolbar" aria-label="Mockup">
          {/* Side by side: the actions as buttons. Stacked: in the More menu, to keep one row. */}
          <span className="hidden items-center gap-0.5 @4xl:flex">
            <button type="button" className={toolButton} onClick={chooseShots} disabled={full} title={full ? `Up to ${MAX_SHOTS} screenshots` : "Add screenshots"} aria-label="Add screenshots"><Upload className="size-3.5" aria-hidden="true" /><span aria-hidden="true">Add</span></button>
            <button type="button" className={toolButton} onClick={clear} disabled={!shots.length} title="Remove all screenshots" aria-label="Remove all screenshots"><Trash2 className="size-3.5" aria-hidden="true" /></button>
            <span className="mx-1 h-4 w-px shrink-0 bg-border" aria-hidden="true" />
            <button type="button" className={toolButton} onClick={() => void copy()} disabled={!ready.length || busy !== null} title={copyLabel} aria-label={copyLabel}>
              {busy === "copy" ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" /> : copied ? <Check className="size-3.5" aria-hidden="true" /> : <Clipboard className="size-3.5" aria-hidden="true" />}
              <span className="hidden @6xl:inline" aria-hidden="true">{copied ? "Copied" : "Copy"}</span>
            </button>
          </span>
          <MenuButton className="@4xl:hidden" buttonClassName={toolButton} label="More" menuLabel="Mockup" align="end" icon={<Ellipsis className="size-4" aria-hidden="true" />}>
            {(close) => (
              <>
                <MenuItem icon={<Upload />} label="Add screenshots" hint={`${shots.length} of ${MAX_SHOTS}`} disabled={full} onSelect={() => { close(); chooseShots() }} />
                <MenuItem icon={copied ? <Check /> : <Clipboard />} label={copyLabel} disabled={!ready.length || busy !== null} onSelect={() => { close(); void copy() }} />
                <MenuItem icon={<Trash2 />} label="Remove all screenshots" disabled={!shots.length} onSelect={() => { close(); clear() }} />
              </>
            )}
          </MenuButton>
          <ActionButton size="sm" className="ml-1.5" contentClassName="h-11 @4xl:h-8" onClick={() => void download()} disabled={!ready.length || busy !== null}>
            {busy === "download" ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" /> : <Download className="size-3.5" aria-hidden="true" />} Download {{ png: "PNG", jpeg: "JPG", webp: "WebP" }[options.format]}
          </ActionButton>
        </div>
      </header>

      {notice && (
        <div className={cn("flex shrink-0 items-start gap-2 border-b px-4 py-2 text-[11px]", notice.tone === "error" ? "border-destructive/20 bg-destructive/10 text-destructive" : "border-border bg-primary/[0.05] text-muted-foreground")} role={notice.tone === "error" ? "alert" : "status"}>
          <span className="min-w-0 flex-1">{notice.text}</span>
          {message && <button type="button" aria-label="Dismiss" className="-my-2 flex size-11 shrink-0 items-center justify-center rounded-lg outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring @4xl:my-0 @4xl:size-5" onClick={() => setMessage(null)}><X className="size-3" aria-hidden="true" /></button>}
        </div>
      )}

      <div className="grid shrink-0 grid-cols-1 @4xl:min-h-0 @4xl:flex-1 @4xl:grid-cols-[minmax(0,1fr)_300px] @6xl:grid-cols-[minmax(0,1fr)_320px]">
        {/* Stacked, the stage is as tall as the mockup needs at this width (up to 60% of the screen). */}
        <div style={{ "--dm-ratio": base.width / base.height } as React.CSSProperties}
          className={cn(styles.stage, "relative min-w-0 @4xl:h-auto @4xl:min-h-0", shots.length ? "h-[min(60svh,calc((100cqw_-_24px)/var(--dm-ratio)_+_24px))]" : "h-[min(60svh,400px)] min-h-[300px]")}>
          {!shots.length
            ? <EmptyDrop onChoose={chooseShots} />
            : <Preview input={input} transparent={transparent} ratio={base.width / base.height} waiting={ready.length < shots.length - broken.length} />}
        </div>

        <aside className="min-h-0 border-t border-border bg-card/40 @4xl:overflow-y-auto @4xl:border-t-0 @4xl:border-l" aria-label="Mockup settings">
          <Section title="Screenshots" action={<span className="text-[11px] text-muted-foreground tabular-nums">{shots.length} of {MAX_SHOTS}</span>}>
            <ShotList
              shots={shots}
              bitmaps={bitmaps}
              browser={isBrowser(options.frame)}
              onAddress={(id, address) => setShots((list) => list.map((shot) => (shot.id === id ? { ...shot, address } : shot)))}
              onMove={move}
              onRemove={(id) => setShots((list) => list.filter((shot) => shot.id !== id))}
              onAdd={chooseShots}
            />
          </Section>

          <Section title="Frame">
            <div className="grid grid-cols-2 gap-1 @xl:grid-cols-4 @4xl:grid-cols-2" role="group" aria-label="Frame">
              {FRAMES.map((frame) => (
                <button key={frame.id} type="button" aria-pressed={options.frame === frame.id} title={frame.hint} onClick={() => set({ frame: frame.id })} className={cn(choiceClass(options.frame === frame.id), "justify-start px-2")}>
                  <FrameIcon frame={frame.id} className="h-4 w-6 shrink-0" />
                  <span className="truncate">{frame.label}</span>
                </button>
              ))}
            </div>
            {!followsShot(options.frame) && (
              <Choice label="Finish" value={options.finish} options={[{ value: "graphite", label: "Graphite" }, { value: "silver", label: "Silver" }]} onChange={(finish) => set({ finish })} />
            )}
          </Section>

          <Section title="Background">
            <BackgroundControls options={options} set={set} hasImage={Boolean(background)} imageName={backgroundFile?.name}
              onChooseImage={() => backgroundRef.current?.click()} onClearImage={() => setBackgroundFile(null)} />
          </Section>

          <Section title="Layout">
            <Choice label="Canvas" value={options.shape} options={(Object.keys(CANVAS_SHAPES) as CanvasShape[]).map((value) => ({ value, label: CANVAS_SHAPES[value].label }))} onChange={(shape) => set({ shape })} />
            <SliderRow label="Padding" value={options.padding} min={0} max={30} step={0.5} suffix="%" onChange={(padding) => set({ padding })} />
            {shots.length > 1 && <SliderRow label="Spacing" value={options.gap} min={0} max={15} step={0.5} suffix="%" onChange={(gap) => set({ gap })} />}
            {shots.length > 1 && <Choice label="Arrange" value={options.arrangement} options={[{ value: "row", label: "Row" }, { value: "fan", label: "Fan inward" }]} onChange={(arrangement) => set({ arrangement })} />}
            <SliderRow label="Shadow" value={options.shadow} min={0} max={100} onChange={(shadow) => set({ shadow })} />
            {followsShot(options.frame) && (
              <More id="layout">
                <SliderRow label="Corner radius" value={options.radius} min={0} max={8} step={0.25} suffix="%" onChange={(radius) => set({ radius })} />
              </More>
            )}
          </Section>

          <Section title="Angle">
            <div className="grid grid-cols-5 gap-1" role="group" aria-label="Angle">
              {TILT_PRESETS.map((preset) => {
                const active = preset.tilt.x === options.tilt.x && preset.tilt.y === options.tilt.y && preset.tilt.z === options.tilt.z
                return (
                  <button key={preset.id} type="button" aria-pressed={active} title={preset.label} aria-label={preset.label} onClick={() => set({ tilt: preset.tilt })} className={choiceClass(active)}>
                    <TiltGlyph tilt={preset.tilt} />
                  </button>
                )
              })}
            </div>
            <More id="angle" label="Fine-tune">
              <SliderRow label="Tilt back" value={options.tilt.x} min={TILT_LIMITS.x[0]} max={TILT_LIMITS.x[1]} suffix="°" onChange={(x) => setTilt({ x })} />
              <SliderRow label="Turn" value={options.tilt.y} min={TILT_LIMITS.y[0]} max={TILT_LIMITS.y[1]} suffix="°" onChange={(y) => setTilt({ y })} />
              <SliderRow label="Rotate" value={options.tilt.z} min={TILT_LIMITS.z[0]} max={TILT_LIMITS.z[1]} suffix="°" onChange={(z) => setTilt({ z })} />
            </More>
          </Section>

          <Section title="Export">
            <Choice label="Format" value={options.format} options={[{ value: "png", label: "PNG" }, { value: "jpeg", label: "JPG" }, { value: "webp", label: "WebP" }]} onChange={(format) => set({ format })} />
            <Choice label="Scale" value={String(options.scale) as "1" | "2" | "3"} options={[{ value: "1", label: "1x" }, { value: "2", label: "2x" }, { value: "3", label: "3x" }]} onChange={(scale) => set({ scale: Number(scale) as 1 | 2 | 3 })} />
            {options.format !== "png" && <SliderRow label="Quality" value={options.quality} min={50} max={100} suffix="%" onChange={(quality) => set({ quality })} />}
            <p className="text-[11px] leading-4 text-muted-foreground">
              <span className="text-foreground tabular-nums" data-testid="mockup-size">{output.width} × {output.height} px</span>
              {options.format === "jpeg" && options.background === "transparent" ? " · JPG can’t be see-through, so the background is white." : options.format === "png" ? " · PNG keeps every pixel sharp." : ""}
            </p>
            <p className="flex items-start gap-1.5 text-[11px] leading-4 text-muted-foreground">
              <LockKeyhole className="mt-px size-3 shrink-0" aria-hidden="true" /> Everything happens in this tab. Nothing is uploaded.
            </p>
          </Section>
        </aside>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ parts */

function EmptyDrop({ onChoose }: { onChoose: () => void }) {
  return (
    <div className="absolute inset-3 flex items-center justify-center @4xl:inset-6">
      <button type="button" onClick={onChoose}
        className="group flex size-full max-h-[440px] max-w-[640px] flex-col items-center justify-center rounded-2xl border border-dashed border-foreground/15 bg-background/40 px-6 text-center outline-none transition-colors hover:border-foreground/30 focus-visible:ring-2 focus-visible:ring-ring">
        <span className="flex size-10 items-center justify-center rounded-xl bg-foreground/[0.05] text-muted-foreground group-hover:text-foreground"><ImageIcon className="size-5" aria-hidden="true" /></span>
        <span className="mt-4 text-[13px] font-semibold text-foreground">Drop screenshots here</span>
        <span className="mt-1 max-w-xs text-[12px] leading-5 text-muted-foreground">Paste one with Ctrl+V, or choose up to {MAX_SHOTS} from this device.</span>
        <ActionLabel className="mt-4">Choose screenshots</ActionLabel>
      </button>
    </div>
  )
}

function useElementSize<T extends HTMLElement>() {
  const ref = React.useRef<T>(null)
  const [size, setSize] = React.useState({ width: 0, height: 0 })
  React.useEffect(() => {
    const element = ref.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  return [ref, size] as const
}

/** The mockup drawn at the size it's shown (times the screen's pixel density), as large as the stage allows. */
function Preview({ input, transparent, ratio, waiting }: { input: Parameters<typeof renderMockup>[1]; transparent: boolean; ratio: number; waiting: boolean }) {
  const [boxRef, box] = useElementSize<HTMLDivElement>()
  const canvasRef = React.useRef<HTMLCanvasElement>(null)
  const width = Math.max(1, Math.floor(Math.min(box.width, box.height * ratio)))
  const height = Math.max(1, Math.floor(width / ratio))
  React.useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || width < 2) return
    const frame = requestAnimationFrame(() => {
      const density = Math.min(2, window.devicePixelRatio || 1)
      canvas.width = Math.round(width * density)
      canvas.height = Math.round(height * density)
      renderMockup(canvas, input)
    })
    return () => cancelAnimationFrame(frame)
  }, [input, width, height])
  return (
    <div ref={boxRef} className="absolute inset-3 flex items-center justify-center @4xl:inset-6">
      <div className={cn("relative overflow-hidden rounded-md", styles.canvas, transparent && styles.checker)} style={{ width, height }}>
        <canvas ref={canvasRef} data-testid="mockup-preview" role="img" aria-label="Mockup preview" style={{ width, height }} className="block" />
        {waiting && <span className="absolute inset-0 flex items-center justify-center bg-background/40 text-[12px] text-muted-foreground"><LoaderCircle className="mr-2 size-4 animate-spin" aria-hidden="true" /> Opening screenshots…</span>}
      </div>
    </div>
  )
}

function Thumb({ image }: { image?: ImageBitmap }) {
  const ref = React.useRef<HTMLCanvasElement>(null)
  React.useEffect(() => {
    const canvas = ref.current
    if (!canvas || !image) return
    const scale = Math.max(96 / image.width, 64 / image.height)
    canvas.width = 96
    canvas.height = 64
    const ctx = canvas.getContext("2d")!
    ctx.drawImage(image, (96 - image.width * scale) / 2, 0, image.width * scale, image.height * scale)
  }, [image])
  return <canvas ref={ref} aria-hidden="true" className="h-8 w-12 shrink-0 rounded-md bg-muted shadow-[0_0_0_1px_var(--border)]" />
}

function ShotList({ shots, bitmaps, browser, onAddress, onMove, onRemove, onAdd }: {
  shots: Shot[]
  bitmaps: Map<string, Decoded | "failed">
  browser: boolean
  onAddress: (id: string, address: string) => void
  onMove: (index: number, by: number) => void
  onRemove: (id: string) => void
  onAdd: () => void
}) {
  const icon = cn(toolButton, "px-0")
  return (
    <div className="space-y-1">
      {shots.length > 0 && (
        <ol className="space-y-1" aria-label="Screenshots, left to right">
          {shots.map((shot, index) => {
            const decoded = bitmaps.get(shot.id)
            return (
              <li key={shot.id} data-shot={shot.file.name} className="rounded-lg bg-foreground/[0.04] p-2">
                <div className="flex items-center gap-2">
                  <Thumb image={decoded && decoded !== "failed" ? decoded.image : undefined} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12px] font-medium" title={shot.file.name}>{shot.file.name}</span>
                    <span className="block truncate text-[11px] text-muted-foreground tabular-nums">{decoded && decoded !== "failed" ? `${decoded.size.width} × ${decoded.size.height} px` : decoded === "failed" ? "Couldn’t be opened" : "Opening…"}</span>
                  </span>
                  {shots.length > 1 && (
                    <>
                      <button type="button" className={icon} disabled={index === 0} onClick={() => onMove(index, -1)} aria-label={`Move ${shot.file.name} left`} title="Move left"><ArrowLeft className="size-3.5" aria-hidden="true" /></button>
                      <button type="button" className={icon} disabled={index === shots.length - 1} onClick={() => onMove(index, 1)} aria-label={`Move ${shot.file.name} right`} title="Move right"><ArrowRight className="size-3.5" aria-hidden="true" /></button>
                    </>
                  )}
                  <button type="button" className={cn(icon, "hover:bg-destructive/10 hover:text-destructive")} onClick={() => onRemove(shot.id)} aria-label={`Remove ${shot.file.name}`} title="Remove"><X className="size-3.5" aria-hidden="true" /></button>
                </div>
                {browser && (
                  <input
                    value={shot.address}
                    placeholder={DEFAULT_ADDRESS}
                    onChange={(event) => onAddress(shot.id, cleanAddress(event.target.value))}
                    aria-label={`Address bar text for ${shot.file.name}`}
                    title="Address bar text"
                    className="mt-2 h-11 w-full rounded-md border border-border bg-background/60 px-2 font-mono text-[11px] text-foreground outline-none placeholder:text-muted-foreground focus:border-foreground/40 @4xl:h-8"
                  />
                )}
              </li>
            )
          })}
        </ol>
      )}
      {shots.length < MAX_SHOTS && (
        <button type="button" onClick={onAdd} title={shots.length ? `Show ${shots.length + 1} side by side` : `Up to ${MAX_SHOTS}, shown side by side`}
          className="flex h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-foreground/15 text-[11px] font-medium whitespace-nowrap text-muted-foreground outline-none hover:border-foreground/30 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring @4xl:h-8">
          <Plus className="size-3.5" aria-hidden="true" /> {shots.length ? "Add a screenshot" : "Choose screenshots"}
        </button>
      )}
    </div>
  )
}

function BackgroundControls({ options, set, hasImage, imageName, onChooseImage, onClearImage }: {
  options: MockupOptions
  set: (change: Partial<MockupOptions>) => void
  hasImage: boolean
  imageName?: string
  onChooseImage: () => void
  onClearImage: () => void
}) {
  // "None" (see-through) is the first colour, so the four kinds fit one row without wrapping.
  const kinds: { value: BackgroundKind; label: string }[] = [{ value: "wallpaper", label: "Wallpaper" }, { value: "gradient", label: "Gradient" }, { value: "solid", label: "Colour" }, { value: "image", label: "Image" }]
  const kind = options.background === "transparent" ? "solid" : options.background
  const swatch = (active: boolean) => cn("size-8 shrink-0 rounded-full outline-none ring-offset-2 ring-offset-card focus-visible:ring-2 focus-visible:ring-ring @4xl:size-6", active ? "ring-2 ring-foreground/70" : "shadow-[0_0_0_1px_rgb(0_0_0/0.12)] dark:shadow-[0_0_0_1px_rgb(255_255_255/0.15)]")
  return (
    <>
      <Choice label="Background" hideLabel value={kind} options={kinds} onChange={(background) => { set({ background }); if (background === "image" && !hasImage) onChooseImage() }} />
      {options.background === "wallpaper" && <WallpaperPicker value={options.wallpaper} onChange={(id) => set({ wallpaper: id })} />}
      {options.background === "gradient" && (
        <div className="grid grid-cols-5 gap-1.5" role="group" aria-label="Gradients">
          {GRADIENTS.map((gradient) => (
            <button key={gradient.id} type="button" aria-pressed={options.gradient === gradient.id} aria-label={gradient.label} title={gradient.label} onClick={() => set({ gradient: gradient.id })}
              className={cn("aspect-[16/10] rounded-md outline-none ring-offset-2 ring-offset-card transition-transform hover:scale-[1.04] focus-visible:ring-2 focus-visible:ring-ring", options.gradient === gradient.id ? "ring-2 ring-foreground/80" : "shadow-[0_0_0_1px_rgb(0_0_0/0.1)] dark:shadow-[0_0_0_1px_rgb(255_255_255/0.1)]")}
              style={{ background: `linear-gradient(${gradient.angle}deg, ${gradient.stops.join(", ")})` }} />
          ))}
        </div>
      )}
      {(options.background === "solid" || options.background === "transparent") && (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" aria-pressed={options.background === "transparent"} aria-label="None" title="No background: see-through in PNG and WebP" onClick={() => set({ background: "transparent" })}
            className={cn(swatch(options.background === "transparent"), styles.checker, "bg-background")} />
          {SWATCHES.map((color) => (
            <button key={color} type="button" aria-pressed={options.background === "solid" && options.solid === color} aria-label={`Colour ${color}`} title={color} onClick={() => set({ background: "solid", solid: color })}
              className={swatch(options.background === "solid" && options.solid === color)} style={{ background: color }} />
          ))}
          <label className={cn(swatch(false), "relative flex cursor-pointer items-center justify-center overflow-hidden border border-dashed border-foreground/30 text-[11px] text-muted-foreground shadow-none dark:shadow-none")} title="Pick any colour">
            <span aria-hidden="true">+</span>
            <input type="color" value={options.solid} onChange={(event) => set({ background: "solid", solid: event.target.value })} aria-label="Background colour" className="absolute inset-0 cursor-pointer opacity-0" />
          </label>
        </div>
      )}
      {options.background === "transparent" && <p className="text-[11px] leading-4 text-muted-foreground">See-through in PNG and WebP; the shadow stays.</p>}
      {options.background === "image" && (
        <>
          <div className="flex items-center gap-1">
            <button type="button" onClick={onChooseImage} className={cn(choiceClass(false), "min-w-0 flex-1 justify-start px-2.5")}>
              <ImageIcon className="size-3.5 shrink-0" aria-hidden="true" /><span className="truncate">{imageName ?? "Choose an image"}</span>
            </button>
            {hasImage && <button type="button" onClick={onClearImage} aria-label="Remove background image" title="Remove background image" className={cn(toolButton, "px-0 hover:text-destructive")}><X className="size-3.5" aria-hidden="true" /></button>}
          </div>
          {hasImage && <SliderRow label="Blur" value={options.imageBlur} min={0} max={6} step={0.25} suffix="%" onChange={(imageBlur) => set({ imageBlur })} />}
        </>
      )}
    </>
  )
}

/** A tiny tilted rectangle for each angle preset, drawn with the same CSS transform idea. */
function TiltGlyph({ tilt }: { tilt: Tilt }) {
  return (
    <span className="block size-5 [perspective:60px]" aria-hidden="true">
      <span className="block size-full rounded-[3px] border-[1.5px] border-current bg-current/10" style={{ transform: `rotateX(${tilt.x}deg) rotateY(${tilt.y}deg) rotateZ(${tilt.z}deg) scale(0.8)` }} />
    </span>
  )
}
