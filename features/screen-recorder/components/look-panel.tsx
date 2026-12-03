"use client"

import * as React from "react"
import { Crop as CropIcon, Frame, ImagePlus, Palette, RotateCcw, Video } from "lucide-react"

import { PanelTabs, PresetGrid, PresetTile } from "@/components/studio-editor/kit"
import { cn } from "@/lib/utils"

import { outputSize } from "../model/layout"
import { cropFromPixels, cropToPixels, DEFAULT_LOOK, FULL_CROP, isFullCrop, LOOK_FRAMES, lookOf, type Camera3DPreset, type Camera3DScope, type FrameFinish, type Look, type LookFrame } from "../model/look"
import { LOOK_PRESETS, matchesPreset, withLook, withLookPreset, type LookPreset } from "../model/look-presets"
import type { CameraPosition, CameraStyle, ScreenProject, Shadow, Style } from "../model/project"
import type { ScreenEditor } from "../hooks/use-screen-editor"
import { BackgroundPanel } from "./background-panel"
import { setCropping, useCropping } from "./look-store"
import { PlayerContext } from "./player-context"
import { Camera3DTile, CameraShapeTile, FrameTile, ShadowTile } from "./tiles"
import { Choice, ColorRow, More, Section, SliderRow, softButton, SwitchRow } from "./ui"

/** Look changes: shown while dragging, one undo step when they land. */
function useLook(editor: ScreenEditor, doc: ScreenProject) {
  const live = (patch: Partial<Look>) => { const base = editor.present ?? doc; editor.preview({ ...base, style: withLook(base.style, patch) }) }
  const set = (patch: Partial<Look>, key?: string) => editor.commit((value) => ({ ...value, style: withLook(value.style, patch) }), key)
  return { live, set }
}

/** Style changes: a drag shows as it goes and lands as one undo step. */
function useStyle(editor: ScreenEditor, doc: ScreenProject) {
  const live = (patch: Partial<Style>) => editor.preview({ ...(editor.present ?? doc), style: { ...(editor.present ?? doc).style, ...patch } })
  const set = (patch: Partial<Style>, key?: string) => editor.commit((value) => ({ ...value, style: { ...value.style, ...patch } }), key)
  return { live, set }
}

type LookTab = "background" | "frame" | "webcam"
const LOOK_TABS = [
  { value: "background", label: "Fill", icon: Palette },
  { value: "frame", label: "Frame", icon: Frame },
  { value: "webcam", label: "Webcam", icon: Video },
] as const

/** The left panel: how the video looks, in three tabs (Background · Frame · Webcam). */
export function LookPanel({ editor, doc, onNotice }: { editor: ScreenEditor; doc: ScreenProject; onNotice: (text: string, error?: boolean) => void }) {
  const [tab, setTab] = React.useState<LookTab>("background")
  const { live, set } = useStyle(editor, doc)
  const panelId = "sr-look-panel"
  return (
    <aside aria-label="Look" className="flex h-full min-h-0 flex-col bg-card/30">
      <div className="shrink-0 border-b border-border p-3">
        <PanelTabs label="Look" idBase="sr-look" panelId={panelId} value={tab} tabs={LOOK_TABS} onChange={setTab} />
      </div>
      <div id={panelId} role="tabpanel" aria-labelledby={`sr-look-tab-${tab}`} className="min-h-0 flex-1 @4xl:overflow-y-auto @4xl:overscroll-contain @4xl:[scrollbar-gutter:stable]">
        {tab === "background" && <BackgroundPanel editor={editor} doc={doc} onNotice={onNotice} live={live} set={set} />}
        {tab === "frame" && (
          <>
            <LooksGallery editor={editor} doc={doc} />
            <FrameSection editor={editor} doc={doc} />
            <StyleSection doc={doc} live={live} set={set} />
            <Camera3DSection editor={editor} doc={doc} />
            <CropSection editor={editor} doc={doc} />
          </>
        )}
        {tab === "webcam" && <WebcamPanel editor={editor} doc={doc} onNotice={onNotice} />}
      </div>
    </aside>
  )
}

/* -------------------------------------------------------------------- Looks */

function LooksGallery({ editor, doc }: { editor: ScreenEditor; doc: ScreenProject }) {
  return (
    <Section id="looks" title="Looks">
      <PresetGrid label="Looks">
        {LOOK_PRESETS.map((preset) => (
          <PresetTile key={preset.id} label={preset.name} aspect="wide" testId={`look-${preset.id}`} selected={matchesPreset(doc.style, preset)} onSelect={() => editor.commit((value) => withLookPreset(value, preset))}>
            <LookThumbnail preset={preset} doc={doc} />
          </PresetTile>
        ))}
      </PresetGrid>
    </Section>
  )
}

/**
 * The project as it would look with this Look, drawn by the real renderer from the frame the preview shows now.
 * Redrawn when the project changes and when the paused preview lands on a new frame.
 */
function LookThumbnail({ preset, doc }: { preset: LookPreset; doc: ScreenProject }) {
  const canvas = React.useRef<HTMLCanvasElement>(null)
  const player = React.useContext(PlayerContext)
  const version = React.useMemo(() => withLookPreset(doc, preset), [doc, preset])
  const size = outputSize(doc.style, 144)
  React.useEffect(() => {
    const element = canvas.current
    if (!element || !player) return
    let timer: number | null = null
    let last = 0
    const paint = () => {
      timer = null
      last = performance.now()
      element.width = size.width
      element.height = size.height
      player.paintVersion(version, element)
    }
    // While playing, at most every 1.5 s; when paused, soon after each frame lands.
    const schedule = () => {
      if (timer !== null) return
      const wait = player.playing ? Math.max(0, 1500 - (performance.now() - last)) : 120
      timer = window.setTimeout(paint, wait)
    }
    paint()
    const off = player.onDraw(schedule)
    return () => { off(); if (timer !== null) window.clearTimeout(timer) }
  }, [player, version, size.width, size.height])
  return <canvas ref={canvas} width={size.width} height={size.height} className="block max-h-full max-w-full" style={{ aspectRatio: `${size.width} / ${size.height}` }} aria-hidden="true" />
}

/* -------------------------------------------------------------------- frame */

const FRAME_NAMES: Record<LookFrame, string> = { "none": "None", "browser-light": "Browser", "browser-dark": "Dark browser", "laptop": "Laptop", "monitor": "Monitor" }

function FrameSection({ editor, doc }: { editor: ScreenEditor; doc: ScreenProject }) {
  const look = lookOf(doc.style)
  const { set } = useLook(editor, doc)
  const browser = look.frame === "browser-light" || look.frame === "browser-dark"
  return (
    <Section id="window" title="Window or device">
      <PresetGrid label="Window or device around the recording">
        {LOOK_FRAMES.map((item) => (
          <PresetTile key={item.id} label={FRAME_NAMES[item.id]} selected={look.frame === item.id} onSelect={() => set({ frame: item.id })}>
            <FrameTile frame={item.id} />
          </PresetTile>
        ))}
      </PresetGrid>
      {browser && (
        <label className="block">
          <span className="mb-1.5 block text-[12px] text-foreground/85">Address bar</span>
          <input type="text" value={look.address} maxLength={200} spellCheck={false} onChange={(event) => set({ address: event.target.value }, "look-address")}
            className="h-11 w-full rounded-lg border border-border bg-background px-2.5 text-[12px] outline-none focus-visible:ring-2 focus-visible:ring-ring @4xl:h-8" data-testid="frame-address" />
        </label>
      )}
      {(look.frame === "laptop" || look.frame === "monitor") && (
        <Choice<FrameFinish> label="Finish" value={look.finish} onChange={(finish) => set({ finish })} options={[{ value: "graphite", label: "Graphite" }, { value: "silver", label: "Silver" }]} />
      )}
    </Section>
  )
}

const SHADOW_NAMES: Record<Shadow, string> = { none: "None", light: "Light", medium: "Medium", strong: "Strong" }

/** Padding, radius and shadow around the recording. */
function StyleSection({ doc, live, set }: { doc: ScreenProject; live: (patch: Partial<Style>) => void; set: (patch: Partial<Style>) => void }) {
  const style = doc.style
  return (
    <Section id="style" title="Style">
      <SliderRow label="Padding" value={style.padding} min={0} max={25} step={0.5} format={(value) => `${value}%`} onChange={(padding) => live({ padding })} onCommit={(padding) => set({ padding })} />
      <SliderRow label="Radius" value={style.radius} min={0} max={60} format={(value) => `${value}px`} onChange={(radius) => live({ radius })} onCommit={(radius) => set({ radius })} />
      <div>
        <p className="mb-1.5 text-[12px] text-foreground/85" aria-hidden="true">Shadow</p>
        <PresetGrid label="Shadow" columns={4}>
          {(["none", "light", "medium", "strong"] as Shadow[]).map((shadow) => (
            <PresetTile key={shadow} label={SHADOW_NAMES[shadow]} selected={style.shadow === shadow} onSelect={() => set({ shadow })}>
              <ShadowTile shadow={shadow} />
            </PresetTile>
          ))}
        </PresetGrid>
      </div>
      <More id="frame" label="Inset">
        <SliderRow label="Inset" value={style.inset} min={0} max={15} step={0.5} format={(value) => `${value}%`} onChange={(inset) => live({ inset })} onCommit={(inset) => set({ inset })} />
      </More>
    </Section>
  )
}

/* ---------------------------------------------------------------- 3D camera */

const CAMERA_3D: [Camera3DPreset, string, string][] = [
  ["off", "Off", "The screen faces you"],
  ["left", "Left", "Screen turned left"],
  ["right", "Right", "Screen turned right"],
  ["orbit", "Orbit", "The eye circles the screen"],
]

function Camera3DSection({ editor, doc }: { editor: ScreenEditor; doc: ScreenProject }) {
  const look = lookOf(doc.style)
  const { live, set } = useLook(editor, doc)
  const camera = look.camera3d
  const hint = camera.preset === "orbit"
    ? camera.scope === "video" ? "The eye circles the screen slowly for the whole video." : "During each zoom, the eye swings toward what the zoom looks at."
    : camera.preset === "off" ? "The screen faces you." : camera.scope === "video" ? "The screen stays turned for the whole video." : "The screen turns while zoomed in and straightens between zooms."
  return (
    <Section id="camera3d" title="3D camera">
      <PresetGrid label="3D camera" columns={4}>
        {CAMERA_3D.map(([preset, label, title]) => (
          <PresetTile key={preset} label={label} title={title} selected={camera.preset === preset} onSelect={() => set({ camera3d: { ...camera, preset } })}>
            <Camera3DTile preset={preset} />
          </PresetTile>
        ))}
      </PresetGrid>
      {camera.preset !== "off" && (
        <>
          <Choice<Camera3DScope> label="When" value={camera.scope} onChange={(scope) => set({ camera3d: { ...camera, scope } })} options={[{ value: "video", label: "Whole video" }, { value: "zooms", label: "During zooms" }]} />
          <SliderRow label="Strength" value={camera.strength} min={10} max={100} step={5} format={(value) => `${value}%`}
            onChange={(strength) => live({ camera3d: { ...camera, strength } })} onCommit={(strength) => set({ camera3d: { ...camera, strength } })} />
        </>
      )}
      <p className="text-[11px] leading-4 text-muted-foreground">{hint}</p>
    </Section>
  )
}

/* --------------------------------------------------------------------- crop */

function CropSection({ editor, doc }: { editor: ScreenEditor; doc: ScreenProject }) {
  const look = lookOf(doc.style)
  const { set } = useLook(editor, doc)
  const cropping = useCropping()
  const source = doc.sources.screen
  React.useEffect(() => () => setCropping(false), [])
  if (!source) return null
  const pixels = cropToPixels(look.crop, source.width, source.height)
  const field = (key: "x" | "y" | "width" | "height", label: string) => (
    <label className="min-w-0">
      <span className="mb-1 block text-[11px] text-muted-foreground">{label}</span>
      <input type="number" inputMode="numeric" value={pixels[key]} min={0} max={key === "x" || key === "width" ? source.width : source.height} step={1} data-testid={`crop-field-${key}`}
        onChange={(event) => {
          const value = Number(event.target.value)
          if (!Number.isFinite(value) || event.target.value === "") return
          set({ crop: cropFromPixels({ ...pixels, [key]: Math.round(value) }, source.width, source.height) }, `crop-${key}`)
        }}
        className="h-11 w-full min-w-0 rounded-lg border border-border bg-background px-2 text-[12px] tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring @4xl:h-8" />
    </label>
  )
  return (
    <Section id="crop" title="Crop" action={<span className="text-[11px] text-muted-foreground tabular-nums">{source.width} × {source.height}</span>}>
      <div className="flex gap-1.5">
        <button type="button" aria-pressed={cropping} onClick={() => setCropping(!cropping)} data-testid="crop-toggle"
          className={cn(softButton, "flex-1", cropping && "bg-foreground text-background hover:bg-foreground/90")}>
          <CropIcon className="size-3.5" aria-hidden="true" /> {cropping ? "Done" : "Crop on preview"}
        </button>
        <button type="button" className={softButton} disabled={isFullCrop(look.crop)} onClick={() => set({ crop: FULL_CROP })} aria-label="Reset the crop" title="Reset the crop">
          <RotateCcw className="size-3.5" aria-hidden="true" />
        </button>
      </div>
      <div className="grid grid-cols-4 gap-1.5">
        {field("x", "Left")}
        {field("y", "Top")}
        {field("width", "Width")}
        {field("height", "Height")}
      </div>
      <p className="text-[11px] leading-4 text-muted-foreground">In the recording’s pixels. Cut off a browser’s tabs or the taskbar.</p>
    </Section>
  )
}

/* ------------------------------------------------------------------- webcam */

const POSITION_GRID: (CameraPosition | null)[] = ["top-left", "top", "top-right", "left", null, "right", "bottom-left", "bottom", "bottom-right"]

function WebcamPanel({ editor, doc, onNotice }: { editor: ScreenEditor; doc: ScreenProject; onNotice: (text: string, error?: boolean) => void }) {
  const input = React.useRef<HTMLInputElement>(null)
  const [busy, setBusy] = React.useState(false)
  const camera = doc.style.camera
  const liveCam = (patch: Partial<CameraStyle>) => editor.preview({ ...(editor.present ?? doc), style: { ...(editor.present ?? doc).style, camera: { ...(editor.present ?? doc).style.camera, ...patch } } })
  const setCam = (patch: Partial<CameraStyle>) => editor.commit((value) => ({ ...value, style: { ...value.style, camera: { ...value.style.camera, ...patch } } }))
  const picker = <input ref={input} type="file" accept="video/*" className="sr-only" tabIndex={-1} aria-label="Choose a camera video" onChange={(event) => {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (!file) return
    setBusy(true)
    editor.importCamera(file).catch((error: unknown) => onNotice(error instanceof Error ? error.message : "That video couldn’t be used.", true)).finally(() => setBusy(false))
  }} />
  if (!doc.sources.camera) {
    return (
      <Section id="camera" title="Camera">
        {picker}
        <p className="text-[11px] leading-4 text-muted-foreground">This take has no camera. Turn the camera on before recording, or add a webcam video that starts with the recording.</p>
        <button type="button" className={softButton} disabled={busy} onClick={() => input.current?.click()}><ImagePlus className="size-3.5" aria-hidden="true" /> {busy ? "Adding…" : "Add camera video"}</button>
      </Section>
    )
  }
  return (
    <>
      <Section id="camera" title="Camera" action={<span className="max-w-32 truncate text-[11px] text-muted-foreground">{doc.sources.camera.name}</span>}>
        {picker}
        <SwitchRow label="Show camera" checked={camera.visible} onChange={(visible) => setCam({ visible })} />
        <div>
          <p className="mb-1.5 text-[12px] text-foreground/85" aria-hidden="true">Shape</p>
          <PresetGrid label="Shape" columns={2}>
            {(["circle", "rounded"] as const).map((shape) => (
              <PresetTile key={shape} label={shape === "circle" ? "Circle" : "Rounded"} aspect="wide" selected={camera.shape === shape} onSelect={() => setCam({ shape })}>
                <CameraShapeTile shape={shape} />
              </PresetTile>
            ))}
          </PresetGrid>
        </div>
        <fieldset>
          <legend className="mb-1.5 text-[12px] text-foreground/85">Position</legend>
          <div className="grid aspect-[16/9] w-full grid-cols-3 grid-rows-3 gap-1 rounded-xl border border-border bg-foreground/[0.03] p-1" role="radiogroup" aria-label="Camera position">
            {POSITION_GRID.map((position, index) => position ? (
              <button key={position} type="button" role="radio" aria-checked={camera.position === position} aria-label={position.replace("-", " ")} title={position.replace("-", " ")} onClick={() => setCam({ position })}
                className="flex items-center justify-center rounded-lg outline-none hover:bg-foreground/[0.06] focus-visible:ring-2 focus-visible:ring-ring">
                <span className={cn("rounded-full transition-all", camera.position === position ? "size-4 bg-foreground shadow-[0_0_0_4px_color-mix(in_oklab,var(--foreground)_15%,transparent)]" : "size-2 bg-foreground/25")} />
              </button>
            ) : <span key={index} className="m-auto block h-px w-1/2 bg-border" aria-hidden="true" />)}
          </div>
        </fieldset>
        <SliderRow label="Size" value={camera.size} min={10} max={45} format={(value) => `${value}%`} onChange={(size) => liveCam({ size })} onCommit={(size) => setCam({ size })} />
        {camera.shape === "rounded" && <SliderRow label="Roundness" value={camera.roundness} min={0} max={50} format={(value) => `${value}%`} onChange={(roundness) => liveCam({ roundness })} onCommit={(roundness) => setCam({ roundness })} />}
        <More id="camera" label="Mirror and border">
          <SwitchRow label="Mirror" checked={camera.mirror} onChange={(mirror) => setCam({ mirror })} />
          <SliderRow label="Border" value={camera.border} min={0} max={16} format={(value) => `${value}px`} onChange={(border) => liveCam({ border })} onCommit={(border) => setCam({ border })} />
          {camera.border > 0 && <ColorRow label="Border colour" value={camera.borderColor} onChange={(borderColor) => setCam({ borderColor })} swatches={["#ffffff", "#0b0d12", "#10b981", "#3b82f6", "#f43f5e", "#f59e0b"]} />}
        </More>
      </Section>
      <ChromaSection editor={editor} doc={doc} />
    </>
  )
}

/* ------------------------------------------------------------ green screen */

function ChromaSection({ editor, doc }: { editor: ScreenEditor; doc: ScreenProject }) {
  const look = lookOf(doc.style)
  const { live, set } = useLook(editor, doc)
  const chroma = look.chroma
  return (
    <Section id="chroma" title="Green screen">
      <SwitchRow label="Remove the camera’s background colour" checked={chroma.enabled} onChange={(enabled) => set({ chroma: { ...chroma, enabled } })} />
      {chroma.enabled && (
        <>
          <ColorRow label="Key colour" value={chroma.color} onChange={(color) => set({ chroma: { ...chroma, color } })} swatches={[DEFAULT_LOOK.chroma.color, "#00ff00", "#0047bb", "#0000ff"]} />
          <More id="chroma" label="Fine-tune the key">
            <SliderRow label="Tolerance" value={chroma.tolerance} min={0} max={100} format={(value) => `${value}%`} onChange={(tolerance) => live({ chroma: { ...chroma, tolerance } })} onCommit={(tolerance) => set({ chroma: { ...chroma, tolerance } })} />
            <SliderRow label="Softness" value={chroma.softness} min={0} max={100} format={(value) => `${value}%`} onChange={(softness) => live({ chroma: { ...chroma, softness } })} onCommit={(softness) => set({ chroma: { ...chroma, softness } })} />
          </More>
          <p className="text-[11px] leading-4 text-muted-foreground">Light the green screen evenly for clean edges.</p>
        </>
      )}
    </Section>
  )
}
