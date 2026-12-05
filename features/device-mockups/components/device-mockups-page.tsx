"use client"

import * as React from "react"
import {
  AppWindow, ArrowLeft, ArrowRight, Check, ChevronDown, Clipboard, Download, FileArchive, ImageIcon, Laptop, LayoutTemplate, LoaderCircle,
  LockKeyhole, MonitorSmartphone, Palette, Plus, RectangleHorizontal, Smartphone, Trash2, Upload, X,
} from "lucide-react"

import { BarDivider, barButton, CanvasArea, EditorFrame, EditorTopBar, Panel, PanelSection, PanelTabs, PresetGrid, PresetTile, SliderField } from "@/components/studio-editor/kit"
import { downloadPdfArtifact } from "@/lib/document-runtime/exports/download"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { cn } from "@/lib/utils"
import { useDevelopOnNew } from "@/components/ui/develop"
import { HalftoneField } from "@/components/ui/halftone"
import { collectionLabel } from "@/components/graphics/wallpaper-picker"
import { loadWallpaper, OLDER_WALLPAPERS, wallpaper, WALLPAPER_COLLECTIONS } from "@/lib/graphics/wallpapers"
import { useToolMemory } from "@/lib/workspace/tool-memory"

import { exportMockup, renderMockup, type RenderInput, type ShotSource } from "../lib/render"
import { FRAMES, followsShot, isBrowser, type FrameId } from "../model/frames"
import { CANVAS_SHAPES, FLAT, outputSize, type CanvasShape, type Size, type Tilt } from "../model/geometry"
import {
  cleanAddress, DEFAULT_ADDRESS, DEFAULTS, EXTENSION, GRADIENTS, sanitizeOptions, TILT_LIMITS, TILT_PRESETS,
  type BackgroundKind, type ExportFormat, type MockupOptions,
} from "../model/settings"
import { ArrangeGlyph, MiniMockup, ShadowGlyph, ShapeGlyph, TiltPad, WallpaperThumb } from "./previews"
import { Choice, Popover, toolButton, useElementSize } from "./ui"
import styles from "./device-mockups.module.css"

type Shot = { id: string; file: File; address: string }
type Decoded = { image: ImageBitmap; size: Size }

const MAX_SHOTS = 3
const ACCEPT = "image/png,image/jpeg,image/webp,image/avif,image/gif,image/bmp"
const SWATCHES = [
  { color: "#f4f1ec", name: "Linen" }, { color: "#ffffff", name: "White" }, { color: "#e8edf5", name: "Cloud" },
  { color: "#0d0f14", name: "Ink" }, { color: "#1e2a44", name: "Navy" }, { color: "#f9d9c4", name: "Peach" },
]
const SHADOWS = [{ value: 0, label: "No shadow" }, { value: 30, label: "Soft" }, { value: 55, label: "Medium" }, { value: 85, label: "Deep" }]
/** Stacked, the panels are full width, so tile grids get more columns to keep tiles a sensible size. */
const WIDE3 = "@xl:grid-cols-6 @4xl:grid-cols-3"
const WIDE4 = "@xl:grid-cols-6 @4xl:grid-cols-4"
const WIDE2 = "@xl:grid-cols-4 @4xl:grid-cols-2"
const FORMAT_LABEL: Record<ExportFormat, string> = { png: "PNG", jpeg: "JPG", webp: "WebP" }

/** The device families, as the left panel's mode switch, and the frames under each. */
const FAMILIES = [
  { value: "browser", label: "Browser", icon: AppWindow, frames: ["browser-light", "browser-dark", "card"] },
  { value: "mobile", label: "Mobile", icon: Smartphone, frames: ["phone", "tablet"] },
  { value: "desktop", label: "Desktop", icon: Laptop, frames: ["laptop", "monitor"] },
] as const satisfies readonly { value: string; label: string; icon: unknown; frames: readonly FrameId[] }[]
type Family = (typeof FAMILIES)[number]["value"]
const familyOf = (frame: FrameId): Family => FAMILIES.find((family) => (family.frames as readonly FrameId[]).includes(frame))!.value
const TILE_LABEL: Record<FrameId, string> = { "browser-light": "Light", "browser-dark": "Dark", card: "Plain", phone: "Phone", tablet: "Tablet", laptop: "Laptop", monitor: "Monitor" }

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

/** Whether the browser can decode a file as a picture. */
const opens = (file: File) => createImageBitmap(file).then((bitmap) => { bitmap.close(); return true }, () => false)

const imageFiles = (list: FileList | File[] | null | undefined) => Array.from(list ?? []).filter((file) => file.size > 0 && (file.type.startsWith("image/") || /\.(png|jpe?g|webp|avif|gif|bmp)$/i.test(file.name)))

/** "dashboard.png" → "dashboard", made safe and unique inside a ZIP. */
function zipNames(names: string[], suffix: string) {
  const seen = new Map<string, number>()
  return names.map((name) => {
    const stem = (name.replace(/\.[^.]+$/, "").replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "") || "screenshot").slice(0, 60)
    const count = (seen.get(stem) ?? 0) + 1
    seen.set(stem, count)
    return `${stem}${count > 1 ? `-${count}` : ""}-${suffix}`
  })
}

export function DeviceMockupsPage({ route }: { route: WorkspaceRoute }) {
  const [stored, setStored] = useToolMemory<MockupOptions>("device-mockups:options", DEFAULTS)
  const [shots, setShots] = useToolMemory<Shot[]>("device-mockups:shots", [])
  const [backgroundFile, setBackgroundFile] = useToolMemory<File | null>("device-mockups:background", null)
  const options = React.useMemo(() => sanitizeOptions(stored), [stored])
  const [message, setMessage] = React.useState<{ tone: "info" | "error"; text: string } | null>(null)
  const [busy, setBusy] = React.useState<"download" | "copy" | "batch" | null>(null)
  const [copied, setCopied] = React.useState(false)
  const [dragging, setDragging] = React.useState(false)
  const [rightTab, setRightTab] = React.useState<"background" | "layout">("background")
  const inputRef = React.useRef<HTMLInputElement>(null)
  const backgroundRef = React.useRef<HTMLInputElement>(null)
  // The last frame used in each family, so switching families and back keeps your pick.
  const lastFrame = React.useRef<Partial<Record<Family, FrameId>>>({})

  const entries = React.useMemo(() => [...shots, ...(backgroundFile ? [{ id: "background", file: backgroundFile }] : [])], [shots, backgroundFile])
  const bitmaps = useBitmaps(entries)
  const set = (change: Partial<MockupOptions>) => { setStored((value) => ({ ...sanitizeOptions(value), ...change })); setCopied(false) }
  const setTilt = (change: Partial<Tilt>) => set({ tilt: { ...options.tilt, ...change } })

  const add = React.useCallback(async (list: FileList | File[] | null | undefined) => {
    const files = imageFiles(list)
    if (!files.length) { setMessage({ tone: "error", text: "Those aren’t images. Add PNG, JPG or WebP screenshots." }); return }
    // A file that only looks like an image (a renamed text file) is turned away before it takes a slot.
    const opened = await Promise.all(files.map(opens))
    const unreadable = files.filter((_, index) => !opened[index])
    const good = files.filter((_, index) => opened[index])
    const taken = good.slice(0, Math.max(0, MAX_SHOTS - shots.length))
    const left = good.length - taken.length
    if (unreadable.length) setMessage({ tone: "error", text: `This browser can’t open ${unreadable.map((file) => `“${file.name}”`).join(", ")}, so ${unreadable.length === 1 ? "it wasn’t" : "they weren’t"} added. Try a PNG, JPG or WebP.` })
    else setMessage(left ? { tone: "info", text: `A mockup shows up to ${MAX_SHOTS} screenshots side by side, so ${left} ${left === 1 ? "was" : "were"} left out.` } : null)
    if (taken.length) setShots((list) => [...list, ...taken.map((file) => ({ id: crypto.randomUUID(), file, address: "" }))].slice(0, MAX_SHOTS))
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
      void add(files)
    }
    window.addEventListener("paste", onPaste)
    return () => window.removeEventListener("paste", onPaste)
  }, [add])

  const readyIds = React.useMemo(() => shots.filter((shot) => { const decoded = bitmaps.get(shot.id); return decoded && decoded !== "failed" }).map((shot) => shot.id), [shots, bitmaps])
  const ready: ShotSource[] = React.useMemo(() => shots.flatMap((shot) => {
    const decoded = bitmaps.get(shot.id)
    return decoded && decoded !== "failed" ? [{ image: decoded.image, size: decoded.size, address: shot.address }] : []
  }), [shots, bitmaps])
  const broken = shots.filter((shot) => bitmaps.get(shot.id) === "failed")
  const backgroundBitmap = bitmaps.get("background")
  const background = backgroundBitmap && backgroundBitmap !== "failed" ? backgroundBitmap : null
  const output = outputSize(options.shape, options.scale)
  const base = CANVAS_SHAPES[options.shape]
  const paper = useWallpaper(options.background === "wallpaper" ? options.wallpaper : null)
  const input = React.useMemo(() => ({ options, shots: ready, background, wallpaper: paper }), [options, ready, background, paper])

  const exportBlob = async (format: ExportFormat, only?: ShotSource) => {
    // An export never settles for the wallpaper's placeholder colour: it waits for the picture.
    const picture = options.background === "wallpaper" ? await loadWallpaper(wallpaper(options.wallpaper)) : null
    return exportMockup({ ...input, shots: only ? [only] : input.shots, wallpaper: picture, options: { ...options, format } }, output)
  }
  const fail = (failure: unknown, fallback: string) => setMessage({ tone: "error", text: failure instanceof Error ? failure.message : fallback })
  const download = async () => {
    if (!ready.length || busy) return
    setBusy("download"); setMessage(null)
    try {
      const blob = await exportBlob(options.format)
      downloadPdfArtifact(blob, `mockup-${output.width}x${output.height}.${EXTENSION[options.format]}`)
    } catch (failure) { fail(failure, "The mockup couldn’t be saved.") } finally { setBusy(null) }
  }
  /** Batch export: each screenshot as its own mockup with the same settings, together in one ZIP. */
  const downloadEach = async () => {
    if (ready.length < 2 || busy) return
    setBusy("batch"); setMessage(null)
    try {
      const { default: JSZip } = await import("jszip")
      const zip = new JSZip()
      const names = zipNames(shots.filter((shot) => bitmaps.get(shot.id) !== "failed").map((shot) => shot.file.name), `mockup.${EXTENSION[options.format]}`)
      for (const [index, shot] of ready.entries()) zip.file(names[index], await exportBlob(options.format, shot))
      downloadPdfArtifact(await zip.generateAsync({ type: "blob" }), `mockups-${output.width}x${output.height}.zip`)
    } catch (failure) { fail(failure, "The mockups couldn’t be saved.") } finally { setBusy(null) }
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

  const family = familyOf(options.frame)
  const chooseFrame = (frame: FrameId) => { lastFrame.current[familyOf(frame)] = frame; set({ frame }) }
  const frameLabel = FRAMES.find((frame) => frame.id === options.frame)!.label
  const full = shots.length >= MAX_SHOTS
  const chooseShots = () => inputRef.current?.click()
  const clear = () => { setShots([]); setMessage(null); setCopied(false) }
  const notice = broken.length
    ? { tone: "error" as const, text: `${broken.map((shot) => `“${shot.file.name}”`).join(", ")} couldn’t be opened. Remove ${broken.length === 1 ? "it" : "them"} or try another file.` }
    : message
  const copyLabel = copied ? "Copied as PNG" : "Copy to clipboard"
  const transparent = options.background === "transparent" || (options.background === "image" && !background)
  const ratio = base.width / base.height
  const formatLabel = FORMAT_LABEL[options.format]

  // Tiles draw with your first screenshot (or a sample screen) and only re-draw when what they show changes.
  const firstShot = ready[0] ?? null
  const tileBase = React.useMemo(() => ({ ...options, tilt: FLAT, background: "transparent" as const, padding: 9, shape: "1:1" as const, arrangement: "row" as const, shadow: Math.min(options.shadow, 45) }), [options])
  const sceneBase = React.useMemo(() => ({ background, wallpaper: paper }), [background, paper])

  const topBar = (
    <EditorTopBar icon={MonitorSmartphone} title={route.title}
      subtitle={<span data-testid="mockup-summary">{shots.length ? `${shots.length} of ${MAX_SHOTS} screenshots · ${frameLabel}` : "Screenshots never leave this device"}</span>}
      start={(
        <>
          <button type="button" className={cn(barButton("ghost"), "hidden @md:inline-flex")} onClick={chooseShots} disabled={full} title={full ? `Up to ${MAX_SHOTS} screenshots` : "Add screenshots"} aria-label="Add screenshots">
            <Upload className="size-3.5" aria-hidden="true" /><span className="hidden @xl:inline" aria-hidden="true">Add</span>
          </button>
          <button type="button" className={cn(barButton("ghost"), "hidden @md:inline-flex")} onClick={clear} disabled={!shots.length} title="Remove all screenshots" aria-label="Remove all screenshots">
            <Trash2 className="size-3.5" aria-hidden="true" />
          </button>
        </>
      )}
      center={(
        <>
          <Popover label={`Canvas size: ${base.label}`} menuLabel="Canvas size" align="center" buttonClassName={barButton("ghost")} testId="canvas-size"
            trigger={<><RectangleHorizontal className="size-3.5" aria-hidden="true" /><span className="tabular-nums">{base.label}</span></>}>
            {(close) => (
              <>
                <p className="text-[11px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">Canvas</p>
                <PresetGrid label="Canvas size" columns={3}>
                  {(Object.keys(CANVAS_SHAPES) as CanvasShape[]).map((shape) => (
                    <PresetTile key={shape} label={CANVAS_SHAPES[shape].label} selected={options.shape === shape} onSelect={() => { set({ shape }); close() }}
                      title={`${CANVAS_SHAPES[shape].width} × ${CANVAS_SHAPES[shape].height} at 1x`}>
                      <ShapeGlyph width={CANVAS_SHAPES[shape].width} height={CANVAS_SHAPES[shape].height} />
                    </PresetTile>
                  ))}
                </PresetGrid>
              </>
            )}
          </Popover>
          <BarDivider />
          <button type="button" className={barButton("ghost")} onClick={() => void copy()} disabled={!ready.length || busy !== null} title={copyLabel} aria-label={copyLabel}>
            {busy === "copy" ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" /> : copied ? <Check className="size-3.5" aria-hidden="true" /> : <Clipboard className="size-3.5" aria-hidden="true" />}
            <span className="hidden @xl:inline" aria-hidden="true">{copied ? "Copied" : "Copy"}</span>
          </button>
        </>
      )}
      end={(
        <div className="flex items-center rounded-lg shadow-sm">
          <button type="button" className={cn(barButton("primary"), "rounded-r-none shadow-none")} onClick={() => void download()} disabled={!ready.length || busy !== null}>
            {busy === "download" ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" /> : <Download className="size-3.5" aria-hidden="true" />} Export {formatLabel}
          </button>
          <Popover label="Export options" align="end" buttonClassName={cn(barButton("primary"), "min-w-0 rounded-l-none border-l border-background/20 px-2 shadow-none @4xl:min-w-0")}
            trigger={<ChevronDown className="size-3.5" aria-hidden="true" />}>
            {(close) => (
              <ExportOptions options={options} set={set} output={output} count={ready.length} busy={busy}
                onDownload={() => { close(); void download() }} onDownloadEach={() => { close(); void downloadEach() }} />
            )}
          </Popover>
        </div>
      )}
    />
  )

  const left = (
    <Panel label="Device" header={
      <PanelTabs label="Device type" idBase="dm-family" value={family} tabs={FAMILIES}
        onChange={(next) => chooseFrame(lastFrame.current[next] ?? FAMILIES.find((item) => item.value === next)!.frames[0])} />
    }>
      <PanelSection id="dm-frame" title={family === "browser" ? "Window" : "Model"}>
        <PresetGrid label="Frame" columns={3} className={WIDE3}>
          {FAMILIES.find((item) => item.value === family)!.frames.map((frame) => (
            <FrameTile key={frame} frame={frame} selected={options.frame === frame} onSelect={() => chooseFrame(frame)} base={tileBase} shot={firstShot} />
          ))}
        </PresetGrid>
        {followsShot(options.frame) && (
          <SliderField label="Corner radius" value={options.radius} min={0} max={8} step={0.25} format={(value) => `${value}%`} onChange={(radius) => set({ radius })} />
        )}
      </PanelSection>

      {!followsShot(options.frame) && (
        <PanelSection id="dm-finish" title="Finish">
          <PresetGrid label="Finish" columns={3} className={WIDE3}>
            {(["graphite", "silver"] as const).map((finish) => (
              <PresetTile key={finish} label={finish === "graphite" ? "Graphite" : "Silver"} selected={options.finish === finish} onSelect={() => set({ finish })}>
                <FinishPreview base={tileBase} finish={finish} shot={firstShot} />
              </PresetTile>
            ))}
          </PresetGrid>
        </PanelSection>
      )}

      <PanelSection id="dm-shadow" title="Shadow">
        <PresetGrid label="Shadow" columns={4} className={WIDE4}>
          {SHADOWS.map((shadow) => (
            <PresetTile key={shadow.value} label={shadow.label} selected={options.shadow === shadow.value} onSelect={() => set({ shadow: shadow.value })}>
              <ShadowGlyph strength={shadow.value} />
            </PresetTile>
          ))}
        </PresetGrid>
        <SliderField label="Shadow" value={options.shadow} min={0} max={100} onChange={(shadow) => set({ shadow })} />
      </PanelSection>

      <PanelSection id="dm-shots" title="Screenshots" action={<span className="text-[11px] text-muted-foreground tabular-nums">{shots.length} of {MAX_SHOTS}</span>}>
        <ShotList
          shots={shots}
          bitmaps={bitmaps}
          browser={isBrowser(options.frame)}
          onAddress={(id, address) => setShots((list) => list.map((shot) => (shot.id === id ? { ...shot, address } : shot)))}
          onMove={move}
          onRemove={(id) => setShots((list) => list.filter((shot) => shot.id !== id))}
          onAdd={chooseShots}
        />
      </PanelSection>
    </Panel>
  )

  const right = (
    <Panel label="Mockup settings" header={
      <PanelTabs label="Settings" idBase="dm-right" panelId="dm-right-panel" value={rightTab} onChange={setRightTab}
        tabs={[{ value: "background", label: "Background", icon: Palette }, { value: "layout", label: "Layout", icon: LayoutTemplate }]} />
    }>
      <div id="dm-right-panel" role="tabpanel" aria-labelledby={`dm-right-tab-${rightTab}`}>
        {rightTab === "background"
          ? <BackgroundControls options={options} set={set} hasImage={Boolean(background)} imageName={backgroundFile?.name}
              onChooseImage={() => backgroundRef.current?.click()} onClearImage={() => setBackgroundFile(null)} />
          : (
            <>
              <PanelSection id="dm-angle" title="Angle">
                <PresetGrid label="Angle" columns={2} className={WIDE2}>
                  {TILT_PRESETS.map((preset, index) => (
                    <div key={preset.id} className={cn("grid min-w-0", index === 0 && "col-span-2")}>
                      <PresetTile label={preset.label} aspect="wide" onSelect={() => set({ tilt: preset.tilt })}
                        selected={preset.tilt.x === options.tilt.x && preset.tilt.y === options.tilt.y && preset.tilt.z === options.tilt.z}>
                        <AnglePreview options={options} tilt={preset.tilt} scene={sceneBase} shot={firstShot} />
                      </PresetTile>
                    </div>
                  ))}
                </PresetGrid>
              </PanelSection>
              <PanelSection id="dm-tilt" title="Fine-tune">
                <TiltPad tilt={options.tilt} onChange={setTilt} />
                <SliderField label="Rotate" value={options.tilt.z} min={TILT_LIMITS.z[0]} max={TILT_LIMITS.z[1]} format={(value) => `${value}°`} onChange={(z) => setTilt({ z })} />
              </PanelSection>
              <PanelSection id="dm-spacing" title="Spacing">
                <SliderField label="Padding" value={options.padding} min={0} max={30} step={0.5} format={(value) => `${value}%`} onChange={(padding) => set({ padding })} />
                {shots.length > 1 && <SliderField label="Gap" value={options.gap} min={0} max={15} step={0.5} format={(value) => `${value}%`} onChange={(gap) => set({ gap })} />}
              </PanelSection>
              {shots.length > 1 && (
                <PanelSection id="dm-arrange" title="Arrange">
                  <PresetGrid label="Arrange" columns={2} className={WIDE2}>
                    <PresetTile label="Row" aspect="wide" selected={options.arrangement === "row"} onSelect={() => set({ arrangement: "row" })}><ArrangeGlyph fan={false} /></PresetTile>
                    <PresetTile label="Fan inward" aspect="wide" selected={options.arrangement === "fan"} onSelect={() => set({ arrangement: "fan" })}><ArrangeGlyph fan /></PresetTile>
                  </PresetGrid>
                </PanelSection>
              )}
            </>
          )}
      </div>
    </Panel>
  )

  // Stacked, the canvas is as tall as the mockup needs at this width (up to 62% of the screen).
  const stackedHeight = shots.length ? `min(62svh, calc((100cqw - 50px) / ${ratio} + 60px))` : "min(62svh, 460px)"
  return (
    // Stacked (below @4xl), the page scrolls as one column: the frame grows to its content instead of fitting the screen.
    <div className="@container/dm h-full min-h-0 overflow-y-auto" data-testid="device-mockups" style={{ "--dm-stacked-height": stackedHeight } as React.CSSProperties}
      onDragOver={(event) => { if (event.dataTransfer.types.includes("Files")) { event.preventDefault(); if (!full) setDragging(true) } }}
      onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false) }}
      onDrop={(event) => { event.preventDefault(); setDragging(false); if (!full) void add(event.dataTransfer.files) }}>
      <input ref={inputRef} className="sr-only" type="file" accept={ACCEPT} multiple aria-label="Choose screenshots" tabIndex={-1} onChange={(event) => { void add(event.target.files); event.target.value = "" }} />
      <input ref={backgroundRef} className="sr-only" type="file" accept={ACCEPT} aria-label="Choose a background image" tabIndex={-1} onChange={(event) => {
        const file = imageFiles(event.target.files)[0]
        event.target.value = ""
        if (!file) return
        void opens(file).then((ok) => {
          if (!ok) { setMessage({ tone: "error", text: `This browser can’t open “${file.name}”. Try a PNG, JPG or WebP.` }); return }
          setBackgroundFile(file)
          set({ background: "image" })
        })
      }} />
      <EditorFrame className="@max-4xl/dm:h-auto @max-4xl/dm:[&>div]:flex-none" topBar={topBar} left={left} right={right} layoutId="device-mockups" leftLabel="Device" rightLabel="Mockup settings">
        <CanvasArea label="Mockup canvas" className="h-[var(--dm-stacked-height)] shrink-0 basis-auto @4xl:h-auto @4xl:shrink @4xl:basis-0"
          pill={notice ? <Notice notice={notice} onDismiss={message ? () => setMessage(null) : undefined} /> : undefined}
          footer={(
            <p className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
              <span className="text-foreground/80 tabular-nums" data-testid="mockup-size">{output.width} × {output.height} px</span>
              <span aria-hidden="true">·</span><span>{formatLabel}{options.format === "jpeg" && options.background === "transparent" ? " on white" : ""}</span>
              <span aria-hidden="true">·</span><span className="inline-flex items-center gap-1"><LockKeyhole className="size-3" aria-hidden="true" />Nothing is uploaded</span>
            </p>
          )}>
          <div className="absolute inset-0">
            <Preview revealIds={readyIds} input={input} transparent={transparent} ratio={ratio} waiting={ready.length < shots.length - broken.length} dim={!shots.length} />
            {!shots.length && <EmptyDrop onChoose={chooseShots} />}
            {dragging && (
              <div className="pointer-events-none absolute inset-2 isolate flex items-center justify-center overflow-hidden rounded-xl border border-dashed border-foreground/50 bg-background/55 backdrop-blur-[2px]">
                <HalftoneField dragging />
                <span className="relative rounded-full bg-foreground px-3 py-1.5 text-[12px] font-medium text-background">Drop to add {shots.length ? "more " : ""}screenshots</span>
              </div>
            )}
          </div>
        </CanvasArea>
      </EditorFrame>
    </div>
  )
}

/* ------------------------------------------------------------------ parts */

function Notice({ notice, onDismiss }: { notice: { tone: "info" | "error"; text: string }; onDismiss?: () => void }) {
  return (
    <div role={notice.tone === "error" ? "alert" : "status"}
      className={cn("flex max-w-xl items-center gap-2 rounded-xl border py-1 pr-1 pl-3.5 text-[12px] shadow-sm", notice.tone === "error" ? "border-destructive/30 bg-destructive/10 text-destructive" : "border-border bg-card/80 text-foreground/85")}>
      <span className="min-w-0 flex-1 py-1">{notice.text}</span>
      {onDismiss && (
        <button type="button" aria-label="Dismiss" onClick={onDismiss}
          className="flex size-11 shrink-0 items-center justify-center rounded-lg outline-none hover:bg-foreground/[0.06] focus-visible:ring-2 focus-visible:ring-ring @4xl:size-7">
          <X className="size-3.5" aria-hidden="true" />
        </button>
      )}
    </div>
  )
}

function ExportOptions({ options, set, output, count, busy, onDownload, onDownloadEach }: {
  options: MockupOptions
  set: (change: Partial<MockupOptions>) => void
  output: Size
  count: number
  busy: string | null
  onDownload: () => void
  onDownloadEach: () => void
}) {
  return (
    <>
      <Choice label="Format" value={options.format} options={[{ value: "png", label: "PNG" }, { value: "jpeg", label: "JPG" }, { value: "webp", label: "WebP" }]} onChange={(format) => set({ format })} />
      <Choice label="Scale" value={String(options.scale) as "1" | "2" | "3"} options={[{ value: "1", label: "1x" }, { value: "2", label: "2x" }, { value: "3", label: "3x" }]} onChange={(scale) => set({ scale: Number(scale) as 1 | 2 | 3 })} />
      {options.format !== "png" && <SliderField label="Quality" value={options.quality} min={50} max={100} format={(value) => `${value}%`} onChange={(quality) => set({ quality })} />}
      <p className="text-[11px] leading-4 text-muted-foreground">
        <span className="text-foreground tabular-nums">{output.width} × {output.height} px</span>
        {options.format === "jpeg" && options.background === "transparent" ? " · JPG can’t be see-through, so the background is white." : options.format === "png" ? " · PNG keeps every pixel sharp." : ""}
      </p>
      <div className="space-y-1 border-t border-border pt-3">
        <button type="button" className={cn(barButton("primary"), "w-full")} onClick={onDownload} disabled={!count || busy !== null}>
          <Download className="size-3.5" aria-hidden="true" /> Export as one image
        </button>
        {count > 1 && (
          <button type="button" className={cn(barButton("outline"), "w-full")} onClick={onDownloadEach} disabled={busy !== null}
            title={`Each screenshot in its own mockup, ${count} ${FORMAT_LABEL[options.format]} files in a ZIP`}>
            {busy === "batch" ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" /> : <FileArchive className="size-3.5" aria-hidden="true" />} Export each separately (ZIP)
          </button>
        )}
      </div>
      <p className="flex items-start gap-1.5 text-[11px] leading-4 text-muted-foreground">
        <LockKeyhole className="mt-px size-3 shrink-0" aria-hidden="true" /> Everything happens in this tab. Nothing is uploaded.
      </p>
    </>
  )
}

function FrameTile({ frame, selected, onSelect, base, shot }: { frame: FrameId; selected: boolean; onSelect: () => void; base: MockupOptions; shot: ShotSource | null }) {
  const input = React.useMemo(() => ({ options: { ...base, frame } }), [base, frame])
  const hint = FRAMES.find((item) => item.id === frame)!.hint
  return (
    <PresetTile label={TILE_LABEL[frame]} title={hint} selected={selected} onSelect={onSelect} testId={`frame-${frame}`}>
      <MiniMockup input={input} shot={shot} prefer={frame === "phone" || frame === "tablet" ? "tall" : "wide"} />
    </PresetTile>
  )
}

function FinishPreview({ base, finish, shot }: { base: MockupOptions; finish: MockupOptions["finish"]; shot: ShotSource | null }) {
  const input = React.useMemo(() => ({ options: { ...base, finish } }), [base, finish])
  return <MiniMockup input={input} shot={shot} prefer={base.frame === "phone" || base.frame === "tablet" ? "tall" : "wide"} />
}

function AnglePreview({ options, tilt, scene, shot }: { options: MockupOptions; tilt: Tilt; scene: Omit<RenderInput, "options" | "shots">; shot: ShotSource | null }) {
  const input = React.useMemo(() => ({ ...scene, options: { ...options, tilt, arrangement: "row" as const } }), [scene, options, tilt])
  return <MiniMockup input={input} shot={shot} prefer={options.frame === "phone" || options.frame === "tablet" ? "tall" : "wide"} />
}

const noSubscribe = () => () => {}

function EmptyDrop({ onChoose }: { onChoose: () => void }) {
  const mac = React.useSyncExternalStore(noSubscribe, () => /Mac|iPhone|iPad/.test(navigator.platform), () => false)
  return (
    <div className="absolute inset-0 flex cursor-pointer items-center justify-center p-4" onClick={(event) => { if (event.target === event.currentTarget) onChoose() }}>
      <div className="flex w-full max-w-[380px] flex-col items-center rounded-2xl border border-white/15 bg-background/75 px-6 py-7 text-center shadow-2xl shadow-black/25 backdrop-blur-xl dark:bg-background/65">
        <button type="button" onClick={onChoose} aria-label="Choose screenshots to frame"
          className="flex size-14 items-center justify-center rounded-2xl text-foreground/80 outline-none transition-[background-color,transform] hover:bg-foreground/[0.06] focus-visible:ring-2 focus-visible:ring-ring active:scale-95">
          <Plus className="size-10" strokeWidth={1.25} aria-hidden="true" />
        </button>
        <p className="mt-2 text-[13px] font-semibold text-foreground">Drag & drop, click to browse, or paste</p>
        <p className="mt-2 flex items-center gap-1.5 text-[12px] text-muted-foreground">
          <kbd className="rounded-md border border-border bg-foreground/[0.05] px-1.5 py-0.5 font-sans text-[11px] text-foreground/80">{mac ? "⌘" : "Ctrl"} V</kbd> to paste
        </p>
        <div className="my-4 flex w-full items-center gap-3 text-[11px] text-muted-foreground" aria-hidden="true">
          <span className="h-px flex-1 bg-border" />or<span className="h-px flex-1 bg-border" />
        </div>
        <button type="button" onClick={onChoose} className={cn(barButton("primary"), "px-4")}>
          <Upload className="size-3.5" aria-hidden="true" /> Choose screenshots
        </button>
        <p className="mt-3 text-[11px] leading-4 text-muted-foreground">Up to {MAX_SHOTS}, shown side by side. They never leave this device.</p>
      </div>
    </div>
  )
}

/** The mockup drawn at the size it's shown (times the screen's pixel density), as large as the stage allows. */
function Preview({ revealIds, input, transparent, ratio, waiting, dim }: { revealIds: readonly string[]; input: RenderInput; transparent: boolean; ratio: number; waiting: boolean; dim: boolean }) {
  const [boxRef, box] = useElementSize<HTMLDivElement>()
  const canvasRef = React.useRef<HTMLCanvasElement>(null)
  const frameRef = React.useRef<HTMLDivElement>(null)
  // A screenshot that has just been added develops in.
  useDevelopOnNew(frameRef, revealIds)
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
      <div ref={frameRef} className={cn("relative overflow-hidden rounded-lg", styles.canvas, transparent && styles.checker, dim && "opacity-90")} style={{ width, height }}>
        <canvas ref={canvasRef} data-testid={dim ? undefined : "mockup-preview"} role="img" aria-label={dim ? "Background preview" : "Mockup preview"} style={{ width, height }} className="block" />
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
    <div className="space-y-1.5">
      {shots.length > 0 && (
        <ol className="space-y-1.5" aria-label="Screenshots, left to right">
          {shots.map((shot, index) => {
            const decoded = bitmaps.get(shot.id)
            return (
              <li key={shot.id} data-shot={shot.file.name} className="rounded-xl border border-border/70 bg-foreground/[0.03] p-2">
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
                    className="mt-2 h-11 w-full rounded-lg border border-border bg-background/60 px-2.5 font-mono text-[11px] text-foreground outline-none placeholder:text-muted-foreground focus:border-foreground/40 @4xl:h-8"
                  />
                )}
              </li>
            )
          })}
        </ol>
      )}
      {shots.length < MAX_SHOTS && (
        <button type="button" onClick={onAdd} title={shots.length ? `Show ${shots.length + 1} side by side` : `Up to ${MAX_SHOTS}, shown side by side`}
          className="flex h-11 w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-foreground/15 text-[12px] font-medium whitespace-nowrap text-muted-foreground outline-none hover:border-foreground/30 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring @4xl:h-9">
          <Plus className="size-3.5" aria-hidden="true" /> {shots.length ? "Add a screenshot" : "Choose screenshots"}
        </button>
      )}
    </div>
  )
}

const BACKGROUND_KINDS: { value: Exclude<BackgroundKind, "transparent">; label: string }[] = [
  { value: "wallpaper", label: "Wallpaper" }, { value: "gradient", label: "Gradient" }, { value: "solid", label: "Colour" }, { value: "image", label: "Image" },
]

function BackgroundControls({ options, set, hasImage, imageName, onChooseImage, onClearImage }: {
  options: MockupOptions
  set: (change: Partial<MockupOptions>) => void
  hasImage: boolean
  imageName?: string
  onChooseImage: () => void
  onClearImage: () => void
}) {
  // "None" (see-through) is the first colour, so it lives under Colour.
  const kind = options.background === "transparent" ? "solid" : options.background
  const olderChosen = OLDER_WALLPAPERS.some((paper) => paper.id === options.wallpaper)
  return (
    <>
      <div className="border-b border-border/60 px-4 py-3">
        <PanelTabs label="Background" idBase="dm-bg" size="sm" value={kind} tabs={BACKGROUND_KINDS}
          onChange={(background) => { set({ background }); if (background === "image" && !hasImage) onChooseImage() }} />
      </div>
      {kind === "wallpaper" && (
        <>
          {WALLPAPER_COLLECTIONS.map((group) => (
            <PanelSection key={group.id} id={group.id === "layers" ? "dm-wallpapers" : `dm-wallpapers-${group.id}`} title={group.name}>
              <PresetGrid label={collectionLabel(group.id, group.name)} columns={3} className={WIDE3}>
                {group.papers.map((paper) => (
                  <PresetTile key={paper.id} label={paper.name} aspect="wide" selected={options.wallpaper === paper.id} onSelect={() => set({ wallpaper: paper.id })}>
                    <WallpaperThumb paper={paper} />
                  </PresetTile>
                ))}
              </PresetGrid>
            </PanelSection>
          ))}
          <PanelSection id="dm-older" title="Older" defaultOpen={olderChosen}>
            <PresetGrid label="Older wallpapers" columns={3} className={WIDE3}>
              {OLDER_WALLPAPERS.map((paper) => (
                <PresetTile key={paper.id} label={paper.name} aspect="wide" selected={options.wallpaper === paper.id} onSelect={() => set({ wallpaper: paper.id })}>
                  <WallpaperThumb paper={paper} />
                </PresetTile>
              ))}
            </PresetGrid>
          </PanelSection>
        </>
      )}
      {kind === "gradient" && (
        <PanelSection id="dm-gradients" title="Gradients">
          <PresetGrid label="Gradients" columns={3} className={WIDE3}>
            {GRADIENTS.map((gradient) => (
              <PresetTile key={gradient.id} label={gradient.label} aspect="wide" selected={options.gradient === gradient.id} onSelect={() => set({ gradient: gradient.id })}>
                <span className="absolute inset-0" style={{ background: `linear-gradient(${gradient.angle}deg, ${gradient.stops.join(", ")})` }} />
              </PresetTile>
            ))}
          </PresetGrid>
        </PanelSection>
      )}
      {kind === "solid" && (
        <PanelSection id="dm-colours" title="Colours">
          <PresetGrid label="Colours" columns={4} className={WIDE4}>
            <PresetTile label="None" title="No background: see-through in PNG and WebP" selected={options.background === "transparent"} onSelect={() => set({ background: "transparent" })}>
              <span className={cn("absolute inset-0 bg-background", styles.checker)} />
            </PresetTile>
            {SWATCHES.map((swatch) => (
              <PresetTile key={swatch.color} label={swatch.name} title={`${swatch.name} ${swatch.color}`} selected={options.background === "solid" && options.solid === swatch.color} onSelect={() => set({ background: "solid", solid: swatch.color })}>
                <span className="absolute inset-0" style={{ background: swatch.color }} />
              </PresetTile>
            ))}
          </PresetGrid>
          <label className="flex h-11 items-center gap-2.5 rounded-xl border border-border bg-foreground/[0.03] px-2.5 text-[12px] text-foreground/85 @4xl:h-9">
            <span className="relative size-6 shrink-0 overflow-hidden rounded-md shadow-[0_0_0_1px_var(--border)]" style={{ background: options.solid }}>
              <input type="color" value={options.solid} onChange={(event) => set({ background: "solid", solid: event.target.value })} aria-label="Background colour" className="absolute inset-0 size-full cursor-pointer opacity-0" />
            </span>
            <span className="flex-1">Custom colour</span>
            <span className="font-mono text-[11px] text-muted-foreground uppercase">{options.solid}</span>
          </label>
          {options.background === "transparent" && <p className="text-[11px] leading-4 text-muted-foreground">See-through in PNG and WebP; the shadow stays.</p>}
        </PanelSection>
      )}
      {kind === "image" && (
        <PanelSection id="dm-image" title="Image">
          <div className="flex items-center gap-1">
            <button type="button" onClick={onChooseImage} className={cn(barButton("outline"), "min-w-0 flex-1 justify-start")}>
              <ImageIcon className="size-3.5 shrink-0" aria-hidden="true" /><span className="truncate">{imageName ?? "Choose an image"}</span>
            </button>
            {hasImage && <button type="button" onClick={onClearImage} aria-label="Remove background image" title="Remove background image" className={cn(toolButton, "px-0 hover:text-destructive")}><X className="size-3.5" aria-hidden="true" /></button>}
          </div>
          {hasImage && <SliderField label="Blur" value={options.imageBlur} min={0} max={6} step={0.25} format={(value) => `${value}%`} onChange={(imageBlur) => set({ imageBlur })} />}
          <p className="text-[11px] leading-4 text-muted-foreground">Your picture stays on this device.</p>
        </PanelSection>
      )}
    </>
  )
}
