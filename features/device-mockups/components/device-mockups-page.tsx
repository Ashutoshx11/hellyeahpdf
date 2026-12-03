"use client"

import * as React from "react"
import { ArrowLeft, ArrowRight, Check, Clipboard, Download, ImageIcon, LoaderCircle, LockKeyhole, MonitorSmartphone, Plus, ShieldCheck, Trash2, Upload, X } from "lucide-react"

import { labelClass, Note, Segmented, Slider } from "@/components/media-tools/controls"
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

function useElementWidth<T extends HTMLElement>() {
  const ref = React.useRef<T>(null)
  const [width, setWidth] = React.useState(0)
  React.useEffect(() => {
    const element = ref.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  return [ref, width] as const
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

  return (
    <div className="@container mx-auto min-h-full w-full max-w-[1180px] px-4 py-8 sm:px-7 md:py-16">
      <header className="flex flex-col gap-5 border-b border-border pb-8 @2xl:flex-row @2xl:items-end @2xl:justify-between">
        <div>
          <p className="text-[11px] font-medium tracking-[0.1em] text-primary uppercase">{route.section}</p>
          <h1 className="mt-3 text-[clamp(32px,3.6vw,48px)] leading-[1.05] font-semibold tracking-[-0.055em] text-pretty text-foreground">{route.title}</h1>
          <p className="mt-3 max-w-xl text-sm leading-6 text-muted-foreground">{route.description}</p>
        </div>
        <span className="flex w-fit shrink-0 items-center gap-2 rounded-full border border-border bg-card/60 px-3 py-1.5 text-[11px] text-muted-foreground">
          <LockKeyhole className="size-3.5 text-primary" aria-hidden="true" /> Screenshots never leave this device
        </span>
      </header>

      <div className="mt-8 grid gap-5 @4xl:grid-cols-[minmax(0,1fr)_320px]">
        <section className="placeholder-panel h-fit min-w-0 overflow-hidden rounded-3xl @4xl:sticky @4xl:top-6" aria-labelledby="mockup-heading" onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); if (shots.length < MAX_SHOTS) add(event.dataTransfer.files) }}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
            <div className="min-w-0">
              <h2 id="mockup-heading" className="text-sm font-medium">Your mockup</h2>
              <p className="mt-1 text-xs text-muted-foreground">{shots.length ? `${shots.length} of ${MAX_SHOTS} screenshots · ${base.label} · ${FRAMES.find((frame) => frame.id === options.frame)!.label}` : "Drop, paste or choose 1 to 3 screenshots."}</p>
            </div>
            {shots.length > 0 && (
              <div className="flex gap-2">
                <ActionButton tone="secondary" size="md" onClick={() => { setShots([]); setMessage(null) }} aria-label="Remove all screenshots"><X className="size-4" aria-hidden="true" /> Clear</ActionButton>
                <ActionButton tone="secondary" size="md" onClick={() => inputRef.current?.click()} disabled={shots.length >= MAX_SHOTS}><Upload className="size-4" aria-hidden="true" /> Add</ActionButton>
              </div>
            )}
          </div>
          <input ref={inputRef} className="sr-only" type="file" accept={ACCEPT} multiple aria-label="Choose screenshots" tabIndex={-1} onChange={(event) => { add(event.target.files); event.target.value = "" }} />

          <div className="p-3 sm:p-5">
            {!shots.length ? (
              <EmptyDrop onChoose={() => inputRef.current?.click()} onFiles={add} />
            ) : (
              <div className="space-y-4">
                <Preview input={input} transparent={options.background === "transparent" || (options.background === "image" && !background)} ratio={base.width / base.height} waiting={ready.length < shots.length - broken.length} />
                <ShotTray
                  shots={shots}
                  bitmaps={bitmaps}
                  browser={isBrowser(options.frame)}
                  onAddress={(id, address) => setShots((list) => list.map((shot) => (shot.id === id ? { ...shot, address } : shot)))}
                  onMove={move}
                  onRemove={(id) => setShots((list) => list.filter((shot) => shot.id !== id))}
                  onAdd={() => inputRef.current?.click()}
                />
              </div>
            )}
          </div>
        </section>

        <aside className="h-fit min-w-0 rounded-3xl border border-border bg-card/70 p-5 shadow-sm" aria-label="Mockup settings">
          <div className="flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-2xl bg-primary/10 text-primary"><MonitorSmartphone className="size-5" aria-hidden="true" /></span>
            <h2 className="text-base font-semibold">Mockup</h2>
          </div>
          <div className="mt-5 space-y-5">
            <fieldset>
              <legend className={labelClass}>Frame</legend>
              <div className="mt-2 grid grid-cols-4 gap-1.5">
                {FRAMES.map((frame) => (
                  <button key={frame.id} type="button" aria-pressed={options.frame === frame.id} title={frame.hint} onClick={() => set({ frame: frame.id })}
                    className={cn("flex min-h-16 flex-col items-center justify-center gap-1 rounded-xl border px-1 py-1.5 text-[10px] leading-3 font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      options.frame === frame.id ? "border-primary/40 bg-primary/10 text-foreground" : "border-border bg-background/30 text-muted-foreground hover:text-foreground")}>
                    <FrameIcon frame={frame.id} />
                    <span className="text-center">{frame.label}</span>
                  </button>
                ))}
              </div>
            </fieldset>
            {!followsShot(options.frame) && (
              <Segmented label="Finish" value={options.finish} options={[{ value: "graphite", label: "Graphite" }, { value: "silver", label: "Silver" }]} onChange={(finish) => set({ finish })} />
            )}

            <BackgroundControls
              options={options}
              set={set}
              hasImage={Boolean(background)}
              imageName={backgroundFile?.name}
              onChooseImage={() => backgroundRef.current?.click()}
              onClearImage={() => setBackgroundFile(null)}
            />
            <input ref={backgroundRef} className="sr-only" type="file" accept={ACCEPT} aria-label="Choose a background image" tabIndex={-1} onChange={(event) => {
              const file = imageFiles(event.target.files)[0]
              if (file) { setBackgroundFile(file); set({ background: "image" }) }
              event.target.value = ""
            }} />

            <div className="space-y-4 border-t border-border pt-5">
              <Segmented label="Canvas" value={options.shape} options={(Object.keys(CANVAS_SHAPES) as CanvasShape[]).map((value) => ({ value, label: CANVAS_SHAPES[value].label }))} onChange={(shape) => set({ shape })} />
              <Slider label="Padding" value={options.padding} min={0} max={30} step={0.5} suffix="%" onChange={(padding) => set({ padding })} />
              {shots.length > 1 && <Slider label="Spacing" value={options.gap} min={0} max={15} step={0.5} suffix="%" onChange={(gap) => set({ gap })} />}
              {followsShot(options.frame) && <Slider label="Corner radius" value={options.radius} min={0} max={8} step={0.25} suffix="%" onChange={(radius) => set({ radius })} />}
              <Slider label="Shadow" value={options.shadow} min={0} max={100} onChange={(shadow) => set({ shadow })} />
            </div>

            <div className="space-y-4 border-t border-border pt-5">
              <fieldset>
                <legend className={labelClass}>Angle</legend>
                <div className="mt-2 grid grid-cols-5 gap-1.5">
                  {TILT_PRESETS.map((preset) => {
                    const active = preset.tilt.x === options.tilt.x && preset.tilt.y === options.tilt.y && preset.tilt.z === options.tilt.z
                    return (
                      <button key={preset.id} type="button" aria-pressed={active} title={preset.label} aria-label={preset.label} onClick={() => set({ tilt: preset.tilt })}
                        className={cn("flex h-11 items-center justify-center rounded-xl border outline-none focus-visible:ring-2 focus-visible:ring-ring", active ? "border-primary/40 bg-primary/10 text-foreground" : "border-border bg-background/30 text-muted-foreground hover:text-foreground")}>
                        <TiltGlyph tilt={preset.tilt} />
                      </button>
                    )
                  })}
                </div>
              </fieldset>
              <Slider label="Tilt back" value={options.tilt.x} min={TILT_LIMITS.x[0]} max={TILT_LIMITS.x[1]} suffix="°" onChange={(x) => setTilt({ x })} />
              <Slider label="Turn" value={options.tilt.y} min={TILT_LIMITS.y[0]} max={TILT_LIMITS.y[1]} suffix="°" onChange={(y) => setTilt({ y })} />
              <Slider label="Rotate" value={options.tilt.z} min={TILT_LIMITS.z[0]} max={TILT_LIMITS.z[1]} suffix="°" onChange={(z) => setTilt({ z })} />
              {shots.length > 1 && <Segmented label="Arrange" value={options.arrangement} options={[{ value: "row", label: "Row" }, { value: "fan", label: "Fan inward" }]} onChange={(arrangement) => set({ arrangement })} />}
            </div>

            <div className="space-y-4 border-t border-border pt-5">
              <Segmented label="Save as" value={options.format} options={[{ value: "png", label: "PNG" }, { value: "jpeg", label: "JPG" }, { value: "webp", label: "WebP" }]} onChange={(format) => set({ format })} />
              {options.format !== "png" && <Slider label="Quality" value={options.quality} min={50} max={100} suffix="%" onChange={(quality) => set({ quality })} />}
              <Segmented label="Scale" value={String(options.scale) as "1" | "2" | "3"} options={[{ value: "1", label: "1x" }, { value: "2", label: "2x" }, { value: "3", label: "3x" }]} onChange={(scale) => set({ scale: Number(scale) as 1 | 2 | 3 })} />
              <Note>
                <span className="text-foreground" data-testid="mockup-size">{output.width} × {output.height} px</span>{" "}
                {options.format === "jpeg" && options.background === "transparent" ? "JPG can’t be see-through, so the background is white." : options.format === "png" ? "PNG keeps every pixel sharp." : ""}
              </Note>
              <div className="space-y-2">
                <ActionButton onClick={() => void download()} disabled={!ready.length || busy !== null} className="w-full">
                  {busy === "download" ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : <Download className="size-4" aria-hidden="true" />} Download {{ png: "PNG", jpeg: "JPG", webp: "WebP" }[options.format]}
                </ActionButton>
                <ActionButton tone="secondary" onClick={() => void copy()} disabled={!ready.length || busy !== null} className="w-full">
                  {busy === "copy" ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : copied ? <Check className="size-4" aria-hidden="true" /> : <Clipboard className="size-4" aria-hidden="true" />} {copied ? "Copied as PNG" : "Copy to clipboard"}
                </ActionButton>
              </div>
              {!shots.length && <p className="text-[11px] leading-5 text-muted-foreground">Add a screenshot to start. You can also paste one with Ctrl+V.</p>}
              {broken.length > 0 && <p className="rounded-xl border border-destructive/20 bg-destructive/10 px-3 py-2.5 text-[11px] leading-4 text-destructive" role="alert">{broken.map((shot) => `“${shot.file.name}”`).join(", ")} couldn’t be opened. Remove {broken.length === 1 ? "it" : "them"} or try another file.</p>}
              {message && <p className={cn("rounded-xl border px-3 py-2.5 text-[11px] leading-4", message.tone === "error" ? "border-destructive/20 bg-destructive/10 text-destructive" : "border-border bg-background/30 text-muted-foreground")} role={message.tone === "error" ? "alert" : "status"}>{message.text}</p>}
              <div className="flex items-start gap-2 pt-1 text-[10px] leading-4 text-muted-foreground">
                <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
                Everything happens in this browser tab. Nothing is uploaded.
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ parts */

function EmptyDrop({ onChoose, onFiles }: { onChoose: () => void; onFiles: (files: FileList) => void }) {
  const [dragging, setDragging] = React.useState(false)
  return (
    <button
      type="button"
      onClick={onChoose}
      onDragEnter={(event) => { event.preventDefault(); setDragging(true) }}
      onDragOver={(event) => event.preventDefault()}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => { event.preventDefault(); event.stopPropagation(); setDragging(false); onFiles(event.dataTransfer.files) }}
      className={cn("group flex min-h-[320px] w-full flex-col items-center justify-center rounded-2xl border border-dashed px-6 text-center transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-[400px]", dragging ? "border-primary bg-primary/[0.07]" : "border-border bg-background/20 hover:border-primary/50 hover:bg-primary/[0.025]")}
    >
      <span className="flex size-16 items-center justify-center rounded-2xl border border-border bg-card text-muted-foreground shadow-sm group-hover:text-primary"><ImageIcon className="size-6" aria-hidden="true" /></span>
      <span className="mt-5 text-base font-medium text-foreground">Drop screenshots here</span>
      <span className="mt-2 max-w-sm text-sm leading-6 text-muted-foreground">or paste one with Ctrl+V, or choose up to {MAX_SHOTS} from this device. Then pick a frame and a background.</span>
      <ActionLabel className="mt-5">Choose screenshots</ActionLabel>
    </button>
  )
}

/** The mockup drawn at the size it's shown (times the screen's pixel density), redrawn when anything changes. */
function Preview({ input, transparent, ratio, waiting }: { input: Parameters<typeof renderMockup>[1]; transparent: boolean; ratio: number; waiting: boolean }) {
  const [boxRef, boxWidth] = useElementWidth<HTMLDivElement>()
  const canvasRef = React.useRef<HTMLCanvasElement>(null)
  const width = Math.max(1, Math.min(boxWidth, 620 * ratio))
  const height = width / ratio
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
    <div ref={boxRef} className={cn("relative flex justify-center overflow-hidden rounded-2xl border border-border", transparent ? "bg-[conic-gradient(var(--muted)_25%,transparent_0_50%,var(--muted)_0_75%,transparent_0)] bg-[length:16px_16px]" : "bg-background/30")}>
      <canvas ref={canvasRef} data-testid="mockup-preview" role="img" aria-label="Mockup preview" style={{ width, height }} className="block max-w-full" />
      {waiting && <span className="absolute inset-0 flex items-center justify-center text-xs text-muted-foreground"><LoaderCircle className="mr-2 size-4 animate-spin" aria-hidden="true" /> Opening screenshots…</span>}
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
  return <canvas ref={ref} aria-hidden="true" className="h-11 w-16 shrink-0 rounded-lg border border-border bg-muted object-cover" />
}

function ShotTray({ shots, bitmaps, browser, onAddress, onMove, onRemove, onAdd }: {
  shots: Shot[]
  bitmaps: Map<string, Decoded | "failed">
  browser: boolean
  onAddress: (id: string, address: string) => void
  onMove: (index: number, by: number) => void
  onRemove: (id: string) => void
  onAdd: () => void
}) {
  const small = "flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-25"
  return (
    <div>
      <h3 className={labelClass}>Screenshots, left to right</h3>
      <ol className="mt-2 space-y-2" aria-label="Screenshots">
        {shots.map((shot, index) => {
          const decoded = bitmaps.get(shot.id)
          return (
            <li key={shot.id} data-shot={shot.file.name} className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-card p-2.5 shadow-sm sm:flex-nowrap sm:gap-3">
              <Thumb image={decoded && decoded !== "failed" ? decoded.image : undefined} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{shot.file.name}</span>
                {browser ? (
                  <input
                    value={shot.address}
                    placeholder={DEFAULT_ADDRESS}
                    onChange={(event) => onAddress(shot.id, cleanAddress(event.target.value))}
                    aria-label={`Address bar text for ${shot.file.name}`}
                    className="mt-1 h-7 w-full rounded-lg border border-border bg-background/40 px-2 font-mono text-[11px] text-foreground outline-none placeholder:text-muted-foreground/60 focus:border-primary"
                  />
                ) : (
                  <span className="mt-0.5 block text-[11px] text-muted-foreground">{decoded && decoded !== "failed" ? `${decoded.size.width} × ${decoded.size.height} px` : decoded === "failed" ? "Couldn’t be opened" : "Opening…"}</span>
                )}
              </span>
              <span className="flex">
                <button type="button" className={small} disabled={index === 0} onClick={() => onMove(index, -1)} aria-label={`Move ${shot.file.name} left`} title="Move left"><ArrowLeft className="size-3.5" aria-hidden="true" /></button>
                <button type="button" className={small} disabled={index === shots.length - 1} onClick={() => onMove(index, 1)} aria-label={`Move ${shot.file.name} right`} title="Move right"><ArrowRight className="size-3.5" aria-hidden="true" /></button>
                <button type="button" className={cn(small, "hover:bg-destructive/10 hover:text-destructive")} onClick={() => onRemove(shot.id)} aria-label={`Remove ${shot.file.name}`} title="Remove"><Trash2 className="size-3.5" aria-hidden="true" /></button>
              </span>
            </li>
          )
        })}
      </ol>
      {shots.length < MAX_SHOTS && (
        <button type="button" onClick={onAdd} className="mt-2 flex h-10 w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-border text-[11px] font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
          <Plus className="size-3.5" aria-hidden="true" /> Add a screenshot to show {shots.length + 1} side by side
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
  const kinds: { value: BackgroundKind; label: string }[] = [{ value: "wallpaper", label: "Wallpaper" }, { value: "gradient", label: "Gradient" }, { value: "solid", label: "Solid" }, { value: "image", label: "Image" }, { value: "transparent", label: "None" }]
  return (
    <div className="space-y-3 border-t border-border pt-5">
      <Segmented label="Background" value={options.background} options={kinds} columns={3} onChange={(background) => { set({ background }); if (background === "image" && !hasImage) onChooseImage() }} />
      {options.background === "wallpaper" && <WallpaperPicker value={options.wallpaper} onChange={(id) => set({ wallpaper: id })} />}
      {options.background === "gradient" && (
        <div className="grid grid-cols-5 gap-1.5" role="group" aria-label="Gradients">
          {GRADIENTS.map((gradient) => (
            <button key={gradient.id} type="button" aria-pressed={options.gradient === gradient.id} aria-label={gradient.label} title={gradient.label} onClick={() => set({ gradient: gradient.id })}
              className={cn("aspect-square rounded-xl outline-none ring-offset-2 ring-offset-card focus-visible:ring-2 focus-visible:ring-ring", options.gradient === gradient.id ? "ring-2 ring-primary" : "ring-1 ring-black/10 dark:ring-white/10")}
              style={{ background: `linear-gradient(${gradient.angle}deg, ${gradient.stops.join(", ")})` }} />
          ))}
        </div>
      )}
      {options.background === "solid" && (
        <div className="flex items-center gap-1.5">
          {SWATCHES.map((color) => (
            <button key={color} type="button" aria-pressed={options.solid === color} aria-label={`Colour ${color}`} onClick={() => set({ solid: color })}
              className={cn("size-8 rounded-lg outline-none ring-offset-2 ring-offset-card focus-visible:ring-2 focus-visible:ring-ring", options.solid === color ? "ring-2 ring-primary" : "ring-1 ring-black/10 dark:ring-white/15")} style={{ background: color }} />
          ))}
          <label className="relative ml-auto flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background/30 px-2" title="Pick any colour">
            <input type="color" value={options.solid} onChange={(event) => set({ solid: event.target.value })} aria-label="Background colour" className="size-5 cursor-pointer rounded border-0 bg-transparent p-0" />
            <span className="font-mono text-[10px] text-muted-foreground uppercase">{options.solid}</span>
          </label>
        </div>
      )}
      {options.background === "image" && (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <ActionButton tone="secondary" size="md" onClick={onChooseImage} className="min-w-0 flex-1"><ImageIcon className="size-4 shrink-0" aria-hidden="true" /> <span className="truncate">{imageName ?? "Choose an image"}</span></ActionButton>
            {hasImage && <button type="button" onClick={onClearImage} aria-label="Remove background image" className="flex size-9 items-center justify-center rounded-xl border border-border text-muted-foreground hover:text-destructive"><X className="size-4" aria-hidden="true" /></button>}
          </div>
          {hasImage && <Slider label="Blur" value={options.imageBlur} min={0} max={6} step={0.25} suffix="%" onChange={(imageBlur) => set({ imageBlur })} />}
        </div>
      )}
      {options.background === "transparent" && <p className="text-[10px] leading-4 text-muted-foreground">See-through in PNG and WebP; the shadow stays.</p>}
    </div>
  )
}

/** A tiny tilted rectangle for each angle preset, drawn with the same CSS transform idea. */
function TiltGlyph({ tilt }: { tilt: Tilt }) {
  return (
    <span className="block size-6 [perspective:60px]" aria-hidden="true">
      <span className="block size-full rounded-[4px] border-[1.5px] border-current bg-current/10" style={{ transform: `rotateX(${tilt.x}deg) rotateY(${tilt.y}deg) rotateZ(${tilt.z}deg) scale(0.8)` }} />
    </span>
  )
}
