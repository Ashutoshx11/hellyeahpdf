"use client"

import * as React from "react"
import { ArrowDownToLine, ArrowUpToLine, ChevronDown, ChevronUp, Copy, Crop, Eraser, ExternalLink, ImagePlus, Pause, Play, RefreshCcw, RotateCcw, Trash2 } from "lucide-react"

import { WallpaperPicker } from "@/components/graphics/wallpaper-picker"
import { cn } from "@/lib/utils"

import { CODE_THEMES, LANGUAGES, codeTheme } from "../model/code"
import {
  centreLayer, clamp, cropFromInsets, duplicateLayer, insetsFromCrop, LAYER_LABEL, MAX_SHOTS, removeLayer, removeShot, reorderLayer, resizeCanvas, updateLayer, updateShot,
  type Background, type DesignDocument, type HeroKind, type HeroLook, type Layer, type Pattern, type Shot,
} from "../model/document"
import { FRAMES, TILTS } from "../model/frames"
import { MOTION_LIMITS, MOTION_PRESETS, clipLength } from "../model/motion"
import { GRADIENTS, INK, SOLIDS, gradientCss } from "../model/palette"
import { CANVAS_PRESETS, PRESET_GROUPS, presetById, sizeLabel } from "../model/presets"
import { FONTS, fontChoice } from "../model/text"
import type { DesignEditor } from "../hooks/use-design-editor"
import { Choice, Field, Hint, More, NumberInput, Range, Section, Select, SwitchRow, Swatches, Tabs, field, iconButton, labelText, softButton } from "./ui"

export type InspectorTab = "content" | "background" | "canvas" | "motion"
const TABS: { value: InspectorTab; label: string }[] = [{ value: "content", label: "Content" }, { value: "background", label: "Backdrop" }, { value: "canvas", label: "Canvas" }, { value: "motion", label: "Motion" }]

type Commit = DesignEditor["commit"]
const pct = (value: number) => `${Math.round(value)}%`

/**
 * The right-hand panel. With a layer selected it shows that layer's settings; otherwise the design's, in four tabs:
 * what the hero shows and how it's framed, the background, the canvas size, and motion.
 */
export function Inspector({ editor, doc, tab, onTab, playing, onPlay, onAddShot, onReplaceShot, onBackgroundImage, onCutout }: {
  editor: DesignEditor
  doc: DesignDocument
  tab: InspectorTab
  onTab: (tab: InspectorTab) => void
  playing: boolean
  onPlay: (play: boolean) => void
  onAddShot: () => void
  onReplaceShot: (shotId: string) => void
  onBackgroundImage: () => void
  /** Opens background removal for a screenshot, when this build offers it. */
  onCutout?: (shot: Shot) => void
}) {
  const layer = editor.selection && editor.selection !== "hero" ? doc.layers.find((item) => item.id === editor.selection) : undefined
  if (layer) return <LayerInspector key={layer.id} editor={editor} doc={doc} layer={layer} />
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Tabs label="Design settings" idBase="design-inspector" value={tab} tabs={TABS} onChange={onTab} />
      <div id="design-inspector-panel" role="tabpanel" aria-labelledby={`design-inspector-tab-${tab}`} className="min-h-0 flex-1 @4xl:overflow-y-auto">
        {tab === "content" && <ContentPanel editor={editor} doc={doc} onAddShot={onAddShot} onReplaceShot={onReplaceShot} onCutout={onCutout} />}
        {tab === "background" && <BackgroundPanel commit={editor.commit} doc={doc} onImage={onBackgroundImage} />}
        {tab === "canvas" && <CanvasPanel commit={editor.commit} doc={doc} />}
        {tab === "motion" && <MotionPanel commit={editor.commit} doc={doc} playing={playing} onPlay={onPlay} />}
      </div>
    </div>
  )
}

/* --------------------------------------------------------------- content */

const QUICK_EDITS = [
  { label: "Compress", href: "/tools/compress-image" }, { label: "Convert", href: "/tools/convert-image" }, { label: "Resize", href: "/tools/resize-image" },
  { label: "Upscale", href: "/tools/upscale-image" }, { label: "Remove objects", href: "/tools/remove-object" }, { label: "Strip metadata", href: "/tools/remove-image-metadata" },
]

const rowButton = "flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-foreground/[0.08] aria-pressed:text-foreground @4xl:size-7"
const shotSizeText = (doc: DesignDocument, shot: Shot) => { const info = doc.assets[shot.assetId]; return info ? `${info.width} × ${info.height}` : "" }

function ShotRow({ doc, shot, blob, index, onReplace, onRemove, onCrop, cropping, onCutout }: { doc: DesignDocument; shot: Shot; blob: Blob | undefined; index: number; onReplace: () => void; onRemove: () => void; onCrop: () => void; cropping: boolean; onCutout?: () => void }) {
  const url = React.useMemo(() => (blob ? URL.createObjectURL(blob) : null), [blob])
  React.useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])
  const info = doc.assets[shot.assetId]
  return (
    <li className="flex min-w-0 items-start gap-2.5" data-testid="shot-row">
      {/* eslint-disable-next-line @next/next/no-img-element -- a local object URL thumbnail */}
      {url ? <img src={url} alt="" className="h-12 w-[72px] shrink-0 self-start rounded-md border border-border object-cover object-top" /> : <span className="h-12 w-[72px] shrink-0 self-start rounded-md bg-foreground/[0.06]" />}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[12px]" title={info?.name}>{info?.name ?? `Screenshot ${index + 1}`}</span>
        <span className="block truncate text-[11px] whitespace-nowrap text-muted-foreground tabular-nums">{info ? `${shotSizeText(doc, shot)}` : ""}{shot.crop ? " · cropped" : ""}</span>
        <span className="mt-0.5 -ml-1.5 flex items-center">
          <button type="button" className={rowButton} aria-label={`Crop screenshot ${index + 1}`} aria-pressed={cropping} title="Crop" onClick={onCrop}><Crop className="size-3.5" aria-hidden="true" /></button>
          {onCutout && <button type="button" className={rowButton} aria-label={`Remove the background of screenshot ${index + 1}`} title="Remove background (on this device)" onClick={onCutout}><Eraser className="size-3.5" aria-hidden="true" /></button>}
          <button type="button" className={rowButton} aria-label={`Replace screenshot ${index + 1}`} title="Replace" onClick={onReplace}><RefreshCcw className="size-3.5" aria-hidden="true" /></button>
          <button type="button" className={rowButton} aria-label={`Remove screenshot ${index + 1}`} title="Remove" onClick={onRemove}><Trash2 className="size-3.5" aria-hidden="true" /></button>
        </span>
      </span>
    </li>
  )
}

function CropControls({ doc, shot, commit }: { doc: DesignDocument; shot: Shot; commit: Commit }) {
  const info = doc.assets[shot.assetId]
  if (!info) return null
  const insets = insetsFromCrop(info, shot.crop)
  const set = (side: keyof typeof insets, value: number) => commit((current) => updateShot(current, shot.id, { crop: cropFromInsets(info, { ...insets, [side]: value }) }), `crop-${side}`)
  return (
    <div className="space-y-3 rounded-lg bg-foreground/[0.03] p-3" data-testid="crop-controls">
      <div className="grid grid-cols-2 gap-x-3 gap-y-3">
        {(["top", "bottom", "left", "right"] as const).map((side) => (
          <Range key={side} name={`Crop ${side}`} value={insets[side]} min={0} max={45} step={0.5} format={pct} onChange={(value) => set(side, value)} />
        ))}
      </div>
      {shot.crop && <button type="button" className={softButton} onClick={() => commit((current) => updateShot(current, shot.id, { crop: null }))}><RotateCcw className="size-3.5" aria-hidden="true" /> Show all of it</button>}
    </div>
  )
}

function LookControls({ doc, commit, kind }: { doc: DesignDocument; commit: Commit; kind: "shots" | "code" }) {
  const look = doc.look
  const set = (patch: Partial<HeroLook>, key?: string) => commit((current) => ({ ...current, look: { ...current.look, ...patch } }), key)
  const tiltId = TILTS.find((item) => item.tilt.x === look.tilt.x && item.tilt.y === look.tilt.y && item.tilt.z === look.tilt.z)?.id ?? null
  const plain = kind === "code" || look.frame === "card"
  const rounded = plain || look.frame.startsWith("browser")
  return (
    <>
      <Range name="Padding" value={look.padding} min={0} max={40} step={0.5} format={pct} onChange={(padding) => set({ padding }, "padding")} />
      {rounded && <Range name="Corners" value={look.radius} min={0} max={12} step={0.1} format={(value) => value.toFixed(1)} onChange={(radius) => set({ radius }, "radius")} />}
      <Range name="Shadow" value={look.shadow} min={0} max={100} step={1} format={pct} onChange={(shadow) => set({ shadow }, "shadow")} />
      <Range name="Size" value={look.scale} min={20} max={200} step={1} format={pct} onChange={(scale) => set({ scale }, "scale")} />
      <Choice label="3D" value={tiltId} columns={3} options={TILTS.map((item) => ({ value: item.id, label: item.label }))} onChange={(id) => set({ tilt: { ...TILTS.find((item) => item.id === id)!.tilt } })} />
      <More id="design-look">
        <Range name="Tilt back" value={look.tilt.x} min={-60} max={60} step={1} format={(value) => `${value}°`} onChange={(x) => set({ tilt: { ...look.tilt, x } }, "tilt-x")} />
        <Range name="Turn" value={look.tilt.y} min={-60} max={60} step={1} format={(value) => `${value}°`} onChange={(y) => set({ tilt: { ...look.tilt, y } }, "tilt-y")} />
        <Range name="Rotate" value={look.tilt.z} min={-45} max={45} step={1} format={(value) => `${value}°`} onChange={(z) => set({ tilt: { ...look.tilt, z } }, "tilt-z")} />
        <Range name="Move across" value={look.offsetX} min={-60} max={60} step={0.5} format={pct} onChange={(offsetX) => set({ offsetX }, "offset-x")} />
        <Range name="Move down" value={look.offsetY} min={-60} max={60} step={0.5} format={pct} onChange={(offsetY) => set({ offsetY }, "offset-y")} />
        {plain && <Range name="Glass edge" value={look.edge} min={0} max={100} step={1} format={pct} onChange={(edge) => set({ edge }, "edge")} />}
        {(look.offsetX !== 0 || look.offsetY !== 0) && <button type="button" className={softButton} onClick={() => set({ offsetX: 0, offsetY: 0 })}>Centre it</button>}
      </More>
    </>
  )
}

function ContentPanel({ editor, doc, onAddShot, onReplaceShot, onCutout }: { editor: DesignEditor; doc: DesignDocument; onAddShot: () => void; onReplaceShot: (id: string) => void; onCutout?: (shot: Shot) => void }) {
  const { commit } = editor
  const [cropping, setCropping] = React.useState<string | null>(null)
  const look = doc.look
  const setLook = (patch: Partial<HeroLook>) => commit((current) => ({ ...current, look: { ...current.look, ...patch } }))
  const frameKind = look.frame === "card" ? "none" : look.frame.startsWith("browser") ? "browser" : "device"
  const croppingShot = doc.shots.find((shot) => shot.id === cropping)
  return (
    <>
      <Section title="Show">
        <Choice<HeroKind> label="What the design shows" value={doc.hero} options={[{ value: "shots", label: "Screenshot" }, { value: "code", label: "Code" }, { value: "none", label: "Text only" }]} onChange={(hero) => commit((current) => ({ ...current, hero }))} />
      </Section>

      {doc.hero === "shots" && (
        <>
          <Section title="Screenshots" action={<span className="text-[11px] text-muted-foreground tabular-nums">{doc.shots.length} of {MAX_SHOTS}</span>}>
            {doc.shots.length ? (
              <ul className="space-y-1.5">
                {doc.shots.map((shot, index) => (
                  <ShotRow key={shot.id} doc={doc} shot={shot} blob={editor.pictures.get(shot.assetId)} index={index} cropping={cropping === shot.id}
                    onCrop={() => setCropping((current) => (current === shot.id ? null : shot.id))} onReplace={() => onReplaceShot(shot.id)} onRemove={() => commit((current) => removeShot(current, shot.id))}
                    onCutout={onCutout && (() => onCutout(shot))} />
                ))}
              </ul>
            ) : <Hint>Drop, paste or choose a screenshot. Up to three make a layout.</Hint>}
            {croppingShot && <CropControls doc={doc} shot={croppingShot} commit={commit} />}
            {doc.shots.length > 0 && (
              <More id="design-quick-edits" label="Quick edits">
                <Hint>Crop each screenshot here. Size is the canvas; format and compression are in Export. For the rest, the Image Studio opens in a new tab and this design stays as it is.</Hint>
                <ul className="grid grid-cols-2 gap-1" data-testid="quick-edits">
                  {QUICK_EDITS.map((tool) => (
                    <li key={tool.href}><a href={tool.href} target="_blank" rel="noopener" className={cn(softButton, "w-full justify-start")}>{tool.label}<ExternalLink className="ml-auto size-3 opacity-60" aria-hidden="true" /></a></li>
                  ))}
                </ul>
              </More>
            )}
            {doc.shots.length < MAX_SHOTS && <button type="button" className={cn(softButton, "w-full")} onClick={onAddShot} data-testid="add-shot"><ImagePlus className="size-3.5" aria-hidden="true" /> {doc.shots.length ? "Add another" : "Choose screenshot"}</button>}
            {doc.shots.length > 1 && (
              <>
                <Choice label="Layout" value={look.arrangement} options={[{ value: "row", label: "Row" }, { value: "fan", label: "Fan" }, { value: "stack", label: "Stack" }]} onChange={(arrangement) => setLook({ arrangement })} />
                {look.arrangement !== "stack" && <Range name="Gap" value={look.gap} min={0} max={15} step={0.5} format={pct} onChange={(gap) => commit((current) => ({ ...current, look: { ...current.look, gap } }), "gap")} />}
              </>
            )}
          </Section>
          <Section title="Frame">
            <Choice label="Frame" value={frameKind} options={[{ value: "none", label: "None" }, { value: "browser", label: "Browser" }, { value: "device", label: "Device" }]}
              onChange={(kind) => setLook({ frame: kind === "none" ? "card" : kind === "browser" ? "browser-light" : "laptop" })} />
            {frameKind === "browser" && (
              <>
                <Choice label="Window" value={look.frame} options={[{ value: "browser-light", label: "Light" }, { value: "browser-dark", label: "Dark" }]} onChange={(frame) => setLook({ frame })} />
                {doc.shots[0] && (
                  <Field label="Address">
                    <input className={field} value={doc.shots[0].address} placeholder="yourproduct.com" maxLength={120}
                      onChange={(event) => commit((current) => updateShot(current, current.shots[0].id, { address: event.target.value.replace(/^[a-z][a-z0-9+.-]*:\/\//i, "") }), "address")} />
                  </Field>
                )}
              </>
            )}
            {frameKind === "device" && (
              <>
                <Choice label="Device" value={look.frame} columns={4} options={FRAMES.filter((frame) => !frame.id.startsWith("browser") && frame.id !== "card").map((frame) => ({ value: frame.id, label: frame.label }))} onChange={(frame) => setLook({ frame })} />
                <Choice label="Finish" value={look.finish} options={[{ value: "graphite", label: "Graphite" }, { value: "silver", label: "Silver" }]} onChange={(finish) => setLook({ finish })} />
              </>
            )}
          </Section>
          <Section title="Look"><LookControls doc={doc} commit={commit} kind="shots" /></Section>
        </>
      )}

      {doc.hero === "code" && (
        <>
          <Section title="Code">
            <Field label="Code">
              <textarea className={cn(field, "h-40 resize-y py-2 font-mono text-[11px] leading-4 @4xl:h-36")} value={doc.code.code} spellCheck={false} aria-label="Code"
                onChange={(event) => commit((current) => ({ ...current, code: { ...current.code, code: event.target.value } }), "code-text")} data-testid="code-input" />
            </Field>
            <div className="grid grid-cols-2 gap-2">
              <Select label="Language" value={doc.code.language} options={LANGUAGES.map((language) => ({ value: language.id, label: language.label }))} onChange={(language) => commit((current) => ({ ...current, code: { ...current.code, language } }))} />
              <Select label="Theme" value={doc.code.theme} options={CODE_THEMES.map((theme) => ({ value: theme.id, label: theme.label, group: theme.tone === "dark" ? "Dark" : "Light" }))} onChange={(theme) => commit((current) => ({ ...current, code: { ...current.code, theme } }))} />
            </div>
            <Field label="Title">
              <input className={field} value={doc.code.title} placeholder="No title" maxLength={120} onChange={(event) => commit((current) => ({ ...current, code: { ...current.code, title: event.target.value } }), "code-title")} />
            </Field>
            <Range name="Text size" value={doc.code.fontSize} min={12} max={48} step={1} format={(value) => `${value}px`} onChange={(fontSize) => commit((current) => ({ ...current, code: { ...current.code, fontSize } }), "code-size")} />
            <More id="design-code">
              <SwitchRow label="Line numbers" checked={doc.code.lineNumbers} onChange={(lineNumbers) => commit((current) => ({ ...current, code: { ...current.code, lineNumbers } }))} />
              <SwitchRow label="Window dots" checked={doc.code.chrome === "dots"} onChange={(on) => commit((current) => ({ ...current, code: { ...current.code, chrome: on ? "dots" : "none" } }))} />
            </More>
            <Hint>{codeTheme(doc.code.theme).label}, highlighted on this device with Shiki.</Hint>
          </Section>
          <Section title="Look"><LookControls doc={doc} commit={commit} kind="code" /></Section>
        </>
      )}

      {doc.hero === "none" && (
        <Section title="Text only">
          <Hint>Just the background and your layers. Add text, shapes and images from the toolbar, or start from a template.</Hint>
        </Section>
      )}
    </>
  )
}

/* ------------------------------------------------------------ background */

function BackgroundPanel({ doc, commit, onImage }: { doc: DesignDocument; commit: Commit; onImage: () => void }) {
  const bg = doc.background
  const set = (background: Background, key?: string) => commit((current) => ({ ...current, background }), key)
  const setEffects = (patch: Partial<DesignDocument["effects"]>, key?: string) => commit((current) => ({ ...current, effects: { ...current.effects, ...patch } }), key)
  const kind = bg.kind
  return (
    <>
      <Section title="Background">
        <Choice label="Kind" value={kind} columns={3} options={[{ value: "wallpaper", label: "Wallpaper" }, { value: "gradient", label: "Gradient" }, { value: "solid", label: "Colour" }, { value: "image", label: "Image" }, { value: "transparent", label: "None", title: "Transparent (PNG and WebP)" }]}
          onChange={(next) => {
            if (next === "image") { onImage(); return }
            if (next === "wallpaper") set({ kind: "wallpaper", id: "horizon" })
            else if (next === "gradient") set({ kind: "gradient", id: "dusk" })
            else if (next === "solid") set({ kind: "solid", color: "#f5f4f1" })
            else set({ kind: "transparent" })
          }} />
        {bg.kind === "wallpaper" && <WallpaperPicker value={bg.id} onChange={(id) => set({ kind: "wallpaper", id })} />}
        {bg.kind === "gradient" && (
          <div className="grid grid-cols-4 gap-1.5" role="radiogroup" aria-label="Gradient">
            {GRADIENTS.map((gradient) => (
              <button key={gradient.id} type="button" role="radio" aria-checked={bg.id === gradient.id} aria-label={gradient.label} title={gradient.label} data-gradient={gradient.id}
                onClick={() => set({ kind: "gradient", id: gradient.id })} style={{ background: gradientCss(gradient) }}
                className={cn("aspect-[16/10] rounded-md outline-none ring-offset-2 ring-offset-background transition-transform hover:scale-[1.04] focus-visible:ring-2 focus-visible:ring-ring", bg.id === gradient.id ? "ring-2 ring-foreground/80" : "shadow-[0_0_0_1px_rgb(0_0_0/0.1)] dark:shadow-[0_0_0_1px_rgb(255_255_255/0.1)]")} />
            ))}
          </div>
        )}
        {bg.kind === "solid" && <Swatches label="Colour" value={bg.color} colors={SOLIDS} onChange={(color) => color && set({ kind: "solid", color }, "solid")} />}
        {bg.kind === "image" && (
          <>
            <button type="button" className={cn(softButton, "w-full")} onClick={onImage}><ImagePlus className="size-3.5" aria-hidden="true" /> Choose another image</button>
            <Range name="Blur" value={bg.blur} min={0} max={20} step={0.5} format={(value) => value.toFixed(1)} onChange={(blur) => set({ ...bg, blur }, "bg-blur")} />
          </>
        )}
        {bg.kind === "transparent" && <Hint>Saved as transparent in PNG and WebP; JPEG and video get white.</Hint>}
      </Section>
      {bg.kind !== "transparent" && (
        <Section title="Texture">
          <Range name="Grain" value={doc.effects.grain} min={0} max={100} step={1} format={pct} onChange={(grain) => setEffects({ grain }, "grain")} />
          <Choice<Pattern> label="Pattern" value={doc.effects.pattern} columns={4} options={[{ value: "none", label: "None" }, { value: "dots", label: "Dots" }, { value: "grid", label: "Grid" }, { value: "lines", label: "Lines" }]} onChange={(pattern) => setEffects({ pattern })} />
          {doc.effects.pattern !== "none" && <Range name="Pattern strength" value={doc.effects.patternOpacity} min={0} max={100} step={1} format={pct} onChange={(patternOpacity) => setEffects({ patternOpacity }, "pattern-opacity")} />}
        </Section>
      )}
    </>
  )
}

/* ---------------------------------------------------------------- canvas */

function CanvasPanel({ doc, commit }: { doc: DesignDocument; commit: Commit }) {
  const preset = presetById(doc.preset)
  return (
    <>
      <Section title="Size">
        <Select label="Preset" value={preset ? preset.id : "custom"} options={[...CANVAS_PRESETS.map((item) => ({ value: item.id, label: `${item.label} · ${sizeLabel(item)}`, group: item.group })), { value: "custom", label: "Custom size", group: "Custom" }]}
          onChange={(id) => { const next = presetById(id); if (next) commit((current) => resizeCanvas(current, next.width, next.height, next.id)) }} />
        <div className="grid grid-cols-2 gap-2">
          <NumberInput name="Width" value={doc.width} min={64} max={4096} suffix="px" onChange={(width) => commit((current) => resizeCanvas(current, width, current.height), "canvas-width")} />
          <NumberInput name="Height" value={doc.height} min={64} max={4096} suffix="px" onChange={(height) => commit((current) => resizeCanvas(current, current.width, height), "canvas-height")} />
        </div>
        <button type="button" className={cn(softButton, "w-full")} onClick={() => commit((current) => resizeCanvas(current, current.height, current.width))} disabled={doc.width === doc.height}>Turn sideways</button>
        <Hint>Exports at exactly this size (or 2× and 3× it). Layers keep their place when the size changes.</Hint>
      </Section>
      <Section title="Quick sizes">
        {PRESET_GROUPS.map((group) => (
          <div key={group} className="space-y-1.5">
            <p className={labelText}>{group}</p>
            <div className="flex flex-wrap gap-1">
              {CANVAS_PRESETS.filter((item) => item.group === group).map((item) => (
                <button key={item.id} type="button" aria-pressed={doc.preset === item.id} title={`${item.label} · ${sizeLabel(item)}`}
                  onClick={() => commit((current) => resizeCanvas(current, item.width, item.height, item.id))}
                  className={cn("h-11 rounded-lg px-2 text-[11px] font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring @4xl:h-7",
                    doc.preset === item.id ? "bg-foreground/[0.1] text-foreground" : "bg-foreground/[0.04] text-muted-foreground hover:text-foreground")}>
                  {item.short ?? item.label}
                </button>
              ))}
            </div>
          </div>
        ))}
      </Section>
      <Section title="Name">
        <Field label="Design name">
          <input className={field} value={doc.name} maxLength={120} onChange={(event) => commit((current) => ({ ...current, name: event.target.value }), "name")} />
        </Field>
      </Section>
    </>
  )
}

/* ---------------------------------------------------------------- motion */

function MotionPanel({ doc, commit, playing, onPlay }: { doc: DesignDocument; commit: Commit; playing: boolean; onPlay: (play: boolean) => void }) {
  const setMotion = (patch: Partial<DesignDocument["motion"]>, key?: string) => commit((current) => ({ ...current, motion: { ...current.motion, ...patch } }), key)
  const none = doc.motion.preset === "none"
  return (
    <>
      <Section title="Motion" action={!none && (
        <button type="button" className={cn(softButton, "h-8 px-2.5")} onClick={() => onPlay(!playing)} aria-pressed={playing} data-testid="play-motion">
          {playing ? <Pause className="size-3.5" aria-hidden="true" /> : <Play className="size-3.5" aria-hidden="true" />}{playing ? "Stop" : "Play"}
        </button>
      )}>
        <Choice label="Animation" value={doc.motion.preset} columns={2} options={[{ value: "none", label: "None (still)" }, ...MOTION_PRESETS.map((preset) => ({ value: preset.id, label: preset.label }))]}
          onChange={(preset) => { setMotion({ preset }); onPlay(preset !== "none") }} />
        {!none && <Range name="Length" value={doc.motion.duration} min={MOTION_LIMITS.min} max={MOTION_LIMITS.max} step={0.5} format={(value) => `${value}s`} onChange={(duration) => setMotion({ duration }, "duration")} />}
        <Hint>{none ? "Animate the screenshot or code card, then export MP4, WebM or GIF." : `Exports ${clipLength(doc.motion.preset, doc.motion.duration).toFixed(1)} s as MP4, WebM or GIF. Text and layers stay still.`}</Hint>
      </Section>
    </>
  )
}

/* ---------------------------------------------------------------- layers */

function LayerInspector({ editor, doc, layer }: { editor: DesignEditor; doc: DesignDocument; layer: Layer }) {
  const { commit, select } = editor
  const set = (patch: Partial<Layer>, key?: string) => commit((current) => updateLayer(current, layer.id, patch), key ? `${layer.id}-${key}` : undefined)
  const index = doc.layers.findIndex((item) => item.id === layer.id)
  const short = Math.min(doc.width, doc.height)
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="layer-inspector">
      <div className="flex min-h-12 shrink-0 items-center gap-1 border-b border-border px-2 py-1.5">
        <button type="button" className={cn(softButton, "h-11 px-2.5 @4xl:h-8")} onClick={() => select(null)} title="Back to the design settings">Design</button>
        <span className="min-w-0 flex-1 truncate px-1 text-[13px] font-semibold" title={layer.name}>{LAYER_LABEL[layer.type]}</span>
        <button type="button" className={iconButton} aria-label="Bring forward" title="Bring forward (Ctrl ])" disabled={index === doc.layers.length - 1} onClick={() => commit((current) => reorderLayer(current, layer.id, "forward"))}><ChevronUp className="size-3.5" aria-hidden="true" /></button>
        <button type="button" className={iconButton} aria-label="Send backward" title="Send backward (Ctrl [)" disabled={index === 0} onClick={() => commit((current) => reorderLayer(current, layer.id, "backward"))}><ChevronDown className="size-3.5" aria-hidden="true" /></button>
        <button type="button" className={iconButton} aria-label="Duplicate" title="Duplicate (Ctrl D)" onClick={() => commit((current) => { const made = duplicateLayer(current, layer.id); if (made.id) select(made.id); return made.doc })}><Copy className="size-3.5" aria-hidden="true" /></button>
        <button type="button" className={iconButton} aria-label="Delete" title="Delete (Delete)" onClick={() => { commit((current) => removeLayer(current, layer.id)); select(null) }}><Trash2 className="size-3.5" aria-hidden="true" /></button>
      </div>
      <div className="min-h-0 flex-1 @4xl:overflow-y-auto">

      {layer.type === "text" && (
        <Section title="Text">
          <Field label="Text"><textarea className={cn(field, "h-20 resize-y py-2 leading-4")} value={layer.text} onChange={(event) => set({ text: event.target.value }, "text")} data-testid="text-input" /></Field>
          <div className="grid grid-cols-2 gap-2">
            <Select label="Font" value={layer.font} options={FONTS.map((font) => ({ value: font.id, label: font.label }))} onChange={(font) => set({ font })} />
            <NumberInput name="Size" value={layer.size} min={6} max={1000} suffix="px" onChange={(size) => set({ size }, "size")} />
          </div>
          {fontChoice(layer.font).weights.length > 1 && (
            <Choice label="Weight" value={fontChoice(layer.font).weights.includes(layer.weight) ? layer.weight : null} columns={fontChoice(layer.font).weights.length}
              options={fontChoice(layer.font).weights.map((weight) => ({ value: weight, label: { 400: "Regular", 500: "Medium", 600: "Semi", 700: "Bold", 800: "Heavy" }[weight] ?? String(weight) }))} onChange={(weight) => set({ weight })} />
          )}
          <Choice label="Align" value={layer.align} options={[{ value: "left", label: "Left" }, { value: "center", label: "Centre" }, { value: "right", label: "Right" }]} onChange={(align) => set({ align })} />
          <Swatches label="Colour" value={layer.color} colors={INK} onChange={(color) => color && set({ color }, "color")} />
          <More id="design-text">
            <Swatches label="Box behind" value={layer.fill} colors={INK} none="No box" onChange={(fill) => set({ fill })} />
            <SwitchRow label="Soft shadow" checked={layer.shadow} onChange={(shadow) => set({ shadow })} />
            <Range name="Line height" value={layer.lineHeight} min={0.8} max={2.4} step={0.05} format={(value) => value.toFixed(2)} onChange={(lineHeight) => set({ lineHeight }, "line-height")} />
            <Range name="Letter spacing" value={layer.tracking} min={-80} max={300} step={5} format={(value) => String(value)} onChange={(tracking) => set({ tracking }, "tracking")} />
          </More>
        </Section>
      )}

      {layer.type === "image" && (
        <Section title="Image">
          <Range name="Corners" value={layer.radius} min={0} max={Math.round(Math.min(layer.width, layer.height) / 2)} step={1} format={(value) => `${value}px`} onChange={(radius) => set({ radius }, "radius")} />
          <Range name="Shadow" value={layer.shadow} min={0} max={100} step={1} format={pct} onChange={(shadow) => set({ shadow }, "shadow")} />
        </Section>
      )}

      {layer.type === "shape" && (
        <Section title="Shape">
          <Choice label="Shape" value={layer.shape} options={[{ value: "rect", label: "Rectangle" }, { value: "ellipse", label: "Ellipse" }]} onChange={(shape) => set({ shape })} />
          <Swatches label="Outline" value={layer.stroke} colors={INK} none="No outline" onChange={(stroke) => set({ stroke }, "stroke")} />
          <Swatches label="Fill" value={layer.fill} colors={INK} none="No fill" onChange={(fill) => set({ fill }, "fill")} />
          {layer.stroke && <Range name="Outline width" value={layer.strokeWidth} min={1} max={Math.max(40, Math.round(short * 0.03))} step={1} format={(value) => `${value}px`} onChange={(strokeWidth) => set({ strokeWidth }, "stroke-width")} />}
          {layer.shape === "rect" && <Range name="Corners" value={layer.radius} min={0} max={Math.round(Math.min(layer.width, layer.height) / 2)} step={1} format={(value) => `${value}px`} onChange={(radius) => set({ radius }, "radius")} />}
        </Section>
      )}

      {layer.type === "highlight" && (
        <Section title="Highlight">
          <Swatches label="Colour" value={layer.color} colors={["#facc15", "#4ade80", "#38bdf8", "#f472b6", "#fb923c"]} onChange={(color) => color && set({ color }, "color")} />
        </Section>
      )}

      {layer.type === "redact" && (
        <Section title="Hide part of it">
          <Choice label="Effect" value={layer.mode} options={[{ value: "blur", label: "Blur" }, { value: "pixelate", label: "Pixelate" }]} onChange={(mode) => set({ mode, name: mode === "blur" ? "Blur" : "Pixelate" })} />
          <Range name="Strength" value={layer.amount} min={5} max={100} step={1} format={pct} onChange={(amount) => set({ amount }, "amount")} />
          <Hint>Hides what’s under it in the export too: names, emails, keys.</Hint>
        </Section>
      )}

      {layer.type === "arrow" && (
        <Section title="Arrow">
          <Swatches label="Colour" value={layer.color} colors={INK} onChange={(color) => color && set({ color }, "color")} />
          <Range name="Width" value={layer.strokeWidth} min={1} max={Math.max(30, Math.round(short * 0.025))} step={1} format={(value) => `${value}px`} onChange={(strokeWidth) => set({ strokeWidth }, "width")} />
          <Range name="Curve" value={layer.bend} min={-1} max={1} step={0.05} format={(value) => value.toFixed(2)} onChange={(bend) => set({ bend }, "bend")} />
          <Choice label="Heads" value={layer.heads} options={[{ value: "end", label: "One" }, { value: "both", label: "Both" }, { value: "none", label: "None" }]} onChange={(heads) => set({ heads })} />
        </Section>
      )}

      <Section title="Place">
        {layer.type !== "arrow" && (
          <div className="grid grid-cols-2 gap-2">
            <NumberInput name="X" value={Math.round(layer.x)} min={-4096} max={8192} onChange={(x) => set({ x }, "x")} />
            <NumberInput name="Y" value={Math.round(layer.y)} min={-4096} max={8192} onChange={(y) => set({ y }, "y")} />
            <NumberInput name="Width" value={Math.round(layer.width)} min={4} max={8192} onChange={(width) => set({ width }, "w")} />
            {layer.type !== "text" && <NumberInput name="Height" value={Math.round(layer.height)} min={4} max={8192} onChange={(height) => set({ height }, "h")} />}
          </div>
        )}
        <div className="grid grid-cols-2 gap-1.5">
          <button type="button" className={softButton} onClick={() => commit((current) => centreLayer(current, layer.id, "x"))}>Centre across</button>
          <button type="button" className={softButton} onClick={() => commit((current) => centreLayer(current, layer.id, "y"))}>Centre down</button>
        </div>
        <More id="design-layer-place">
          {(layer.type === "text" || layer.type === "image" || layer.type === "shape") && <Range name="Rotation" value={layer.rotation} min={-180} max={180} step={1} format={(value) => `${value}°`} onChange={(rotation) => set({ rotation }, "rotation")} />}
          <Range name="Opacity" value={Math.round(layer.opacity * 100)} min={5} max={100} step={1} format={pct} onChange={(value) => set({ opacity: clamp(value / 100, 0.05, 1) }, "opacity")} />
          <div className="grid grid-cols-2 gap-1.5">
            <button type="button" className={softButton} onClick={() => commit((current) => reorderLayer(current, layer.id, "front"))}><ArrowUpToLine className="size-3.5" aria-hidden="true" /> To front</button>
            <button type="button" className={softButton} onClick={() => commit((current) => reorderLayer(current, layer.id, "back"))}><ArrowDownToLine className="size-3.5" aria-hidden="true" /> To back</button>
          </div>
        </More>
      </Section>
      </div>
    </div>
  )
}
