"use client"

import * as React from "react"
import { Crop as CropIcon, RotateCcw } from "lucide-react"

import { cn } from "@/lib/utils"

import { outputSize } from "../model/layout"
import { cropFromPixels, cropToPixels, DEFAULT_LOOK, FULL_CROP, isFullCrop, LOOK_FRAMES, lookOf, type Camera3DPreset, type Camera3DScope, type FrameFinish, type Look, type LookFrame } from "../model/look"
import { LOOK_PRESETS, matchesPreset, withLook, withLookPreset, type LookPreset } from "../model/look-presets"
import type { ScreenProject } from "../model/project"
import type { ScreenEditor } from "../hooks/use-screen-editor"
import { setCropping, useCropping } from "./look-store"
import { PlayerContext } from "./player-context"
import { Choice, ColorRow, Section, SliderRow, softButton, SwitchRow } from "./ui"

/** Look changes: shown while dragging, one undo step when they land. */
function useLook(editor: ScreenEditor, doc: ScreenProject) {
  const live = (patch: Partial<Look>) => { const base = editor.present ?? doc; editor.preview({ ...base, style: withLook(base.style, patch) }) }
  const set = (patch: Partial<Look>, key?: string) => editor.commit((value) => ({ ...value, style: withLook(value.style, patch) }), key)
  return { live, set }
}

/** The Style tab's frame, 3D camera and crop sections (the Looks gallery sits at the top of the tab). */
export function LookSections({ editor, doc }: { editor: ScreenEditor; doc: ScreenProject }) {
  return (
    <>
      <FrameSection editor={editor} doc={doc} />
      <Camera3DSection editor={editor} doc={doc} />
      <CropSection editor={editor} doc={doc} />
    </>
  )
}

/* -------------------------------------------------------------------- Looks */

export function LooksGallery({ editor, doc }: { editor: ScreenEditor; doc: ScreenProject }) {
  return (
    <Section title="Looks" action={<span className="text-[10px] text-muted-foreground">One click restyles everything</span>}>
      {/* A strip that scrolls sideways when the screen is short (the inspector has little height), a grid when it's tall. */}
      <div className="-mx-4 flex snap-x snap-mandatory gap-2 overflow-x-auto px-4 pb-1.5 [scrollbar-width:thin] [@media(min-height:880px)]:mx-0 [@media(min-height:880px)]:grid [@media(min-height:880px)]:grid-cols-2 [@media(min-height:880px)]:overflow-visible [@media(min-height:880px)]:px-0 [@media(min-height:880px)]:pb-0" role="radiogroup" aria-label="Looks" data-testid="looks">
        {LOOK_PRESETS.map((preset) => (
          <LookCard key={preset.id} preset={preset} doc={doc} chosen={matchesPreset(doc.style, preset)} onPick={() => editor.commit((value) => withLookPreset(value, preset))} />
        ))}
      </div>
    </Section>
  )
}

function LookCard({ preset, doc, chosen, onPick }: { preset: LookPreset; doc: ScreenProject; chosen: boolean; onPick: () => void }) {
  return (
    <button type="button" role="radio" aria-checked={chosen} onClick={onPick} data-testid={`look-${preset.id}`}
      className={cn("group w-[116px] min-w-0 shrink-0 snap-start rounded-xl p-1 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [@media(min-height:880px)]:w-auto",
        chosen ? "bg-foreground/[0.07] ring-1 ring-inset ring-foreground/40" : "hover:bg-foreground/[0.04]")}>
      <LookThumbnail preset={preset} doc={doc} />
      <span className="mt-1 flex items-center justify-between gap-1 px-1 pb-0.5">
        <span className="truncate text-[11px] font-medium">{preset.name}</span>
        {chosen && <span className="size-1.5 shrink-0 rounded-full bg-emerald-500" aria-hidden="true" />}
      </span>
    </button>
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
  const size = outputSize(doc.style, 216)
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
  return <canvas ref={canvas} className="block w-full rounded-lg bg-foreground/[0.06] shadow-[inset_0_0_0_1px_rgb(0_0_0/0.06)]" style={{ aspectRatio: `${size.width} / ${size.height}` }} aria-hidden="true" />
}

/* -------------------------------------------------------------------- frame */

function FrameSection({ editor, doc }: { editor: ScreenEditor; doc: ScreenProject }) {
  const look = lookOf(doc.style)
  const { set } = useLook(editor, doc)
  const browser = look.frame === "browser-light" || look.frame === "browser-dark"
  return (
    <Section title="Window or device">
      <Choice<LookFrame> label="Window or device around the recording" hideLabel value={look.frame} columns={3} onChange={(frame) => set({ frame })}
        options={LOOK_FRAMES.map((item) => ({ value: item.id, label: <><FrameGlyph frame={item.id} /><span className="truncate">{item.label}{item.id === "browser-dark" && <span className="sr-only"> browser</span>}</span></> }))} />
      {browser && (
        <label className="block">
          <span className="mb-1.5 block text-[11px] text-muted-foreground">Address bar</span>
          <input type="text" value={look.address} maxLength={200} spellCheck={false} onChange={(event) => set({ address: event.target.value }, "look-address")}
            className="h-11 w-full rounded-lg border border-border bg-background px-2.5 text-[12px] outline-none focus-visible:ring-2 focus-visible:ring-ring @4xl:h-8" data-testid="frame-address" />
        </label>
      )}
      {(look.frame === "laptop" || look.frame === "monitor") && (
        <Choice<FrameFinish> label="Finish" value={look.finish} onChange={(finish) => set({ finish })} options={[{ value: "graphite", label: "Graphite" }, { value: "silver", label: "Silver" }]} />
      )}
      {look.frame !== "none" && <p className="text-[11px] leading-4 text-muted-foreground">Padding, shadow and roundness above still apply; the laptop and monitor keep their own corners.</p>}
    </Section>
  )
}

/** Small line drawings of each frame for the buttons. */
function FrameGlyph({ frame }: { frame: LookFrame }) {
  const common = { width: 18, height: 14, viewBox: "0 0 18 14", fill: "none", stroke: "currentColor", strokeWidth: 1.3, "aria-hidden": true } as const
  if (frame === "none") return <svg {...common}><rect x="2" y="2.5" width="14" height="9" rx="2" /></svg>
  if (frame === "laptop") return <svg {...common}><rect x="3" y="1.5" width="12" height="8.5" rx="1" /><path d="M1 12.5h16" strokeLinecap="round" /></svg>
  if (frame === "monitor") return <svg {...common}><rect x="1.5" y="1" width="15" height="9" rx="1" /><path d="M9 10v2.5M6 12.8h6" strokeLinecap="round" /></svg>
  return <svg {...common}><rect x="1.5" y="1.5" width="15" height="11" rx="1.5" fill={frame === "browser-dark" ? "currentColor" : "none"} fillOpacity={0.25} /><path d="M1.5 4.5h15" /></svg>
}

/* ---------------------------------------------------------------- 3D camera */

function Camera3DSection({ editor, doc }: { editor: ScreenEditor; doc: ScreenProject }) {
  const look = lookOf(doc.style)
  const { live, set } = useLook(editor, doc)
  const camera = look.camera3d
  const hint = camera.preset === "orbit"
    ? camera.scope === "video" ? "The eye circles the screen slowly for the whole video." : "During each zoom, the eye swings toward what the zoom looks at."
    : camera.preset === "off" ? "The screen faces you." : camera.scope === "video" ? "The screen stays turned for the whole video." : "The screen turns while zoomed in and straightens between zooms."
  return (
    <Section title="3D camera">
      <Choice<Camera3DPreset> label="3D camera" hideLabel value={camera.preset} onChange={(preset) => set({ camera3d: { ...camera, preset } })}
        options={[{ value: "off", label: "Off" }, { value: "left", label: "Left", title: "Screen turned left" }, { value: "right", label: "Right", title: "Screen turned right" }, { value: "orbit", label: "Orbit" }]} />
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
      <span className="mb-1 block text-[10px] text-muted-foreground">{label}</span>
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
    <Section title="Crop" action={<span className="text-[10px] text-muted-foreground tabular-nums">{source.width} × {source.height}</span>}>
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
      <p className="text-[11px] leading-4 text-muted-foreground">Pixels of the recording. Cut off the browser’s tabs or the taskbar; zooms and the inset work inside the crop.</p>
    </Section>
  )
}

/* ------------------------------------------------------------ green screen */

export function ChromaSection({ editor, doc }: { editor: ScreenEditor; doc: ScreenProject }) {
  const look = lookOf(doc.style)
  const { live, set } = useLook(editor, doc)
  const chroma = look.chroma
  return (
    <Section title="Green screen">
      <SwitchRow label="Remove the camera’s background colour" checked={chroma.enabled} onChange={(enabled) => set({ chroma: { ...chroma, enabled } })} />
      {chroma.enabled && (
        <>
          <ColorRow label="Key colour" value={chroma.color} onChange={(color) => set({ chroma: { ...chroma, color } })} swatches={[DEFAULT_LOOK.chroma.color, "#00ff00", "#0047bb", "#0000ff"]} />
          <SliderRow label="Tolerance" value={chroma.tolerance} min={0} max={100} format={(value) => `${value}%`} onChange={(tolerance) => live({ chroma: { ...chroma, tolerance } })} onCommit={(tolerance) => set({ chroma: { ...chroma, tolerance } })} />
          <SliderRow label="Softness" value={chroma.softness} min={0} max={100} format={(value) => `${value}%`} onChange={(softness) => live({ chroma: { ...chroma, softness } })} onCommit={(softness) => set({ chroma: { ...chroma, softness } })} />
          <p className="text-[11px] leading-4 text-muted-foreground">The person is cut out and floats over the video, with a soft shadow; the bubble’s border is left off. Light the screen evenly for clean edges.</p>
        </>
      )}
    </Section>
  )
}
