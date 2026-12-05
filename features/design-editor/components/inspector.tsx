"use client"

import * as React from "react"
import { ArrowDownToLine, ArrowUpToLine, ChevronDown, ChevronUp, Copy, Crop, Eraser, ExternalLink, ImagePlus, Pause, Play, RefreshCcw, RotateCcw, Trash2 } from "lucide-react"

import { WallpaperPicker } from "@/components/graphics/wallpaper-picker"
import { PanelSection, PresetGrid, PresetTile, SliderField } from "@/components/studio-editor/kit"
import { cn } from "@/lib/utils"

import { CODE_THEMES, LANGUAGES, codeTheme } from "../model/code"
import {
  centreLayer, clamp, cropFromInsets, duplicateLayer, insetsFromCrop, LAYER_LABEL, MAX_SHOTS, removeLayer, removeShot, reorderLayer, resizeCanvas, updateLayer, updateShot,
  type Background, type DesignDocument, type HeroKind, type HeroLook, type Layer, type Pattern, type Shot,
} from "../model/document"
import { FRAMES } from "../model/frames"
import { MOTION_LIMITS, MOTION_PRESETS, clipLength } from "../model/motion"
import { GRADIENTS, INK, SOLIDS, gradientCss } from "../model/palette"
import { CANVAS_PRESETS, PRESET_GROUPS, presetById, sizeLabel } from "../model/presets"
import { FONTS, fontChoice } from "../model/text"
import type { DesignEditor } from "../hooks/use-design-editor"
import styles from "./design-editor.module.css"
import { Choice, Field, Hint, More, NumberInput, Select, SwitchRow, Swatches, field, iconButton, labelText, softButton } from "./ui"

type Commit = DesignEditor["commit"]
const pct = (value: number) => `${Math.round(value)}%`
const setLookOf = (commit: Commit) => (patch: Partial<HeroLook>, key?: string) => commit((current) => ({ ...current, look: { ...current.look, ...patch } }), key)

/** What frames the screenshot: none (a plain card), a browser window or a device. */
export type FrameKind = "none" | "browser" | "device"
export const frameKindOf = (look: HeroLook): FrameKind => (look.frame === "card" ? "none" : look.frame.startsWith("browser") ? "browser" : "device")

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
      {url ? <img src={url} alt="" className="develop-in h-12 w-[72px] shrink-0 self-start rounded-md border border-border object-cover object-top" /> : <span className="h-12 w-[72px] shrink-0 self-start rounded-md bg-foreground/[0.06]" />}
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
          <SliderField key={side} label={`Crop ${side}`} value={insets[side]} min={0} max={45} step={0.5} format={pct} onChange={(value) => set(side, value)} />
        ))}
      </div>
      {shot.crop && <button type="button" className={softButton} onClick={() => commit((current) => updateShot(current, shot.id, { crop: null }))}><RotateCcw className="size-3.5" aria-hidden="true" /> Show all of it</button>}
    </div>
  )
}

/* ----------------------------------------------------------- style tiles */

/**
 * Six looks, after Screenshot Studio's: none, a frosted glass border (light or dark), a thin outline, or a solid
 * mat (white or dark). Each sets the border's width, strength and colour; the sliders under the tiles fine-tune them.
 */
const STYLES = [
  { id: "default", label: "Default", patch: { border: 0, edge: 0, edgeTone: "light", shadow: 55 } },
  { id: "glass-light", label: "Glass light", patch: { border: 3, edge: 35, edgeTone: "light", shadow: 45 } },
  { id: "glass-dark", label: "Glass dark", patch: { border: 3, edge: 40, edgeTone: "dark", shadow: 45 } },
  { id: "outline", label: "Outline", patch: { border: 1, edge: 55, edgeTone: "light", shadow: 20 } },
  { id: "border", label: "Border", patch: { border: 4, edge: 100, edgeTone: "light", shadow: 55 } },
  { id: "border-dark", label: "Border dark", patch: { border: 4, edge: 100, edgeTone: "dark", shadow: 55 } },
] as const satisfies readonly { id: string; label: string; patch: Partial<HeroLook> }[]
type StyleId = (typeof STYLES)[number]["id"]

/** The tile that best describes a look, so a tile stays selected while its width or strength is fine-tuned. */
export function styleOf(look: HeroLook): StyleId {
  if (look.border === 0 || look.edge === 0) return "default"
  if (look.edgeTone === "dark") return look.edge >= 90 ? "border-dark" : "glass-dark"
  if (look.edge >= 90) return "border"
  return look.border <= 1.5 ? "outline" : "glass-light"
}

const PREVIEW: Record<StyleId, { padding: number; background: string } | null> = {
  "default": null,
  "glass-light": { padding: 4, background: "rgb(255 255 255 / 0.4)" },
  "glass-dark": { padding: 4, background: "rgb(0 0 0 / 0.4)" },
  "outline": { padding: 2, background: "rgb(255 255 255 / 0.6)" },
  "border": { padding: 5, background: "#ffffff" },
  "border-dark": { padding: 5, background: "#18181b" },
}

/** A white card on a grey backdrop, in the border the style draws. */
function StylePreview({ id }: { id: StyleId }) {
  const dark = id === "glass-dark" || id === "border-dark"
  const wrap = PREVIEW[id]
  const card = (
    <span className="relative block size-full rounded-[6px] bg-white">
      <span className="absolute top-[10%] left-[10%] h-[6%] w-[35%] rounded-full bg-zinc-300" />
      <span className="absolute top-[24%] left-[10%] h-[30%] w-[50%] rounded-[3px] bg-zinc-200" />
    </span>
  )
  return (
    <span className="absolute inset-0" style={{ background: dark ? "linear-gradient(135deg,#a1a1aa,#6b6b74)" : "linear-gradient(135deg,#e4e4e7,#bdbdc6)" }}>
      <span className="absolute top-[22%] left-[22%] h-full w-full shadow-[0_6px_14px_-4px_rgb(0_0_0/0.35)]"
        style={{ borderRadius: 6 + (wrap?.padding ?? 0), padding: wrap?.padding ?? 0, background: wrap?.background }}>
        {card}
      </span>
    </span>
  )
}

const CORNERS = [
  { id: "sharp", label: "Sharp", radius: 0, css: 0 },
  { id: "curved", label: "Curved", radius: 1.6, css: 6 },
  { id: "round", label: "Round", radius: 4, css: 14 },
] as const

/** A small browser window, light or dark, for the window tiles. */
function WindowPreview({ dark }: { dark: boolean }) {
  return (
    <span className="absolute inset-0 flex items-center justify-center bg-[linear-gradient(135deg,#dbe4f0,#b9c6d8)] p-[14%]">
      <span className={cn("flex size-full flex-col overflow-hidden rounded-[5px] shadow-[0_6px_12px_-4px_rgb(0_0_0/0.35)]", dark ? "bg-zinc-800" : "bg-white")}>
        <span className={cn("flex h-[18%] shrink-0 items-center gap-[3px] px-[6%]", dark ? "bg-zinc-900" : "bg-zinc-100")}>
          {["#ff5f57", "#febc2e", "#28c840"].map((color) => <span key={color} className="size-[4px] rounded-full" style={{ background: color }} />)}
        </span>
        <span className={cn("m-[8%] flex-1 rounded-[2px]", dark ? "bg-zinc-700" : "bg-zinc-200")} />
      </span>
    </span>
  )
}

/** A rough outline of each device, for the device tiles. */
function DevicePreview({ id }: { id: string }) {
  const body = "bg-zinc-800 shadow-[0_6px_12px_-4px_rgb(0_0_0/0.4)]"
  const screen = "bg-[linear-gradient(160deg,#c7d2fe,#93c5fd)]"
  return (
    <span className="absolute inset-0 flex items-center justify-center bg-[linear-gradient(135deg,#e4e4e7,#c4c4cc)]">
      {id === "phone" && <span className={cn("flex h-[70%] w-[36%] rounded-[7px] p-[3px]", body)}><span className={cn("flex-1 rounded-[5px]", screen)} /></span>}
      {id === "tablet" && <span className={cn("flex h-[62%] w-[50%] rounded-[6px] p-[3px]", body)}><span className={cn("flex-1 rounded-[3px]", screen)} /></span>}
      {id === "laptop" && (
        <span className="flex w-[74%] flex-col items-center">
          <span className={cn("flex aspect-[16/10] w-[86%] rounded-t-[4px] p-[3px]", body)}><span className={cn("flex-1 rounded-[1px]", screen)} /></span>
          <span className="h-[4px] w-full rounded-b-[3px] bg-zinc-500" />
        </span>
      )}
      {id === "monitor" && (
        <span className="flex w-[70%] flex-col items-center">
          <span className={cn("flex aspect-[16/10] w-full rounded-[3px] p-[3px]", body)}><span className={cn("flex-1 rounded-[1px]", screen)} /></span>
          <span className="h-[6px] w-[14%] bg-zinc-500" />
          <span className="h-[3px] w-[40%] rounded-full bg-zinc-500" />
        </span>
      )}
    </span>
  )
}

/* -------------------------------------------------------------- design tab */

/**
 * The Design tab: what the design shows (and the screenshots or code), the frame's style, its corners, shadow and
 * spacing. Rarely changed settings fold under More.
 */
export function DesignTab({ editor, doc, onAddShot, onReplaceShot, onCutout }: { editor: DesignEditor; doc: DesignDocument; onAddShot: () => void; onReplaceShot: (id: string) => void; onCutout?: (shot: Shot) => void }) {
  const { commit } = editor
  const [cropping, setCropping] = React.useState<string | null>(null)
  const look = doc.look
  const setLook = setLookOf(commit)
  const kind = frameKindOf(look)
  const croppingShot = doc.shots.find((shot) => shot.id === cropping)
  // Cards, code cards and browser windows can take a border; devices have their own body.
  const bordered = doc.hero === "code" || (doc.hero === "shots" && kind !== "device")
  const rounded = doc.hero === "code" || (doc.hero === "shots" && kind !== "device")
  const radiusId = CORNERS.find((corner) => corner.radius === look.radius)?.id ?? null
  return (
    <>
      <PanelSection id="design-content" title="Content">
        <Choice<HeroKind> label="What the design shows" value={doc.hero} options={[{ value: "shots", label: "Screenshot" }, { value: "code", label: "Code" }, { value: "none", label: "Text only" }]} onChange={(hero) => commit((current) => ({ ...current, hero }))} />
        {doc.hero === "shots" && (
          <>
            <div className="flex items-center justify-between">
              <span className={labelText}>Screenshots</span>
              <span className="text-[11px] text-muted-foreground tabular-nums">{doc.shots.length} of {MAX_SHOTS}</span>
            </div>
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
            {doc.shots.length < MAX_SHOTS && <button type="button" className={cn(softButton, "w-full")} onClick={onAddShot} data-testid="add-shot"><ImagePlus className="size-3.5" aria-hidden="true" /> {doc.shots.length ? "Add another" : "Choose screenshot"}</button>}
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
          </>
        )}
        {doc.hero === "none" && <Hint>Just the background and your layers. Add text, shapes and images from the toolbar under the canvas, or start from a template.</Hint>}
      </PanelSection>

      {doc.hero === "code" && (
        <PanelSection id="design-code" title="Code">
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
          <SliderField label="Text size" value={doc.code.fontSize} min={12} max={48} step={1} format={(value) => `${value}px`} onChange={(fontSize) => commit((current) => ({ ...current, code: { ...current.code, fontSize } }), "code-size")} />
          <More id="design-code">
            <SwitchRow label="Line numbers" checked={doc.code.lineNumbers} onChange={(lineNumbers) => commit((current) => ({ ...current, code: { ...current.code, lineNumbers } }))} />
            <SwitchRow label="Window dots" checked={doc.code.chrome === "dots"} onChange={(on) => commit((current) => ({ ...current, code: { ...current.code, chrome: on ? "dots" : "none" } }))} />
          </More>
          <Hint>{codeTheme(doc.code.theme).label}, highlighted on this device with Shiki.</Hint>
        </PanelSection>
      )}

      {doc.hero === "shots" && kind === "browser" && (
        <PanelSection id="design-window" title="Window">
          <PresetGrid label="Window" columns={2}>
            {([["browser-light", "Light"], ["browser-dark", "Dark"]] as const).map(([frame, label]) => (
              <PresetTile key={frame} label={label} aspect="wide" selected={look.frame === frame} onSelect={() => setLook({ frame })}><WindowPreview dark={frame === "browser-dark"} /></PresetTile>
            ))}
          </PresetGrid>
          {doc.shots[0] && (
            <Field label="Address">
              <input className={field} value={doc.shots[0].address} placeholder="yourproduct.com" maxLength={120}
                onChange={(event) => commit((current) => updateShot(current, current.shots[0].id, { address: event.target.value.replace(/^[a-z][a-z0-9+.-]*:\/\//i, "") }), "address")} />
            </Field>
          )}
        </PanelSection>
      )}

      {doc.hero === "shots" && kind === "device" && (
        <PanelSection id="design-device" title="Device">
          <PresetGrid label="Device" columns={2}>
            {FRAMES.filter((frame) => !frame.id.startsWith("browser") && frame.id !== "card").map((frame) => (
              <PresetTile key={frame.id} label={frame.label} aspect="wide" selected={look.frame === frame.id} onSelect={() => setLook({ frame: frame.id })}><DevicePreview id={frame.id} /></PresetTile>
            ))}
          </PresetGrid>
          <Choice label="Finish" value={look.finish} options={[{ value: "graphite", label: "Graphite" }, { value: "silver", label: "Silver" }]} onChange={(finish) => setLook({ finish })} />
        </PanelSection>
      )}

      {bordered && (
        <PanelSection id="design-style" title="Style">
          <PresetGrid label="Style">
            {STYLES.map((style) => (
              <PresetTile key={style.id} label={style.label} selected={styleOf(look) === style.id} testId={`style-${style.id}`} onSelect={() => setLook(style.patch)}>
                <StylePreview id={style.id} />
              </PresetTile>
            ))}
          </PresetGrid>
          {styleOf(look) !== "default" && (
            <>
              <SliderField label="Border width" value={look.border} min={0.5} max={12} step={0.5} format={(value) => value.toFixed(1)} onChange={(border) => setLook({ border }, "border")} />
              <SliderField label="Border opacity" value={look.edge} min={5} max={100} step={1} format={pct} onChange={(edge) => setLook({ edge }, "edge")} />
              <Choice label="Border colour" value={look.edgeTone} options={[{ value: "light", label: "Light" }, { value: "dark", label: "Dark" }]} onChange={(edgeTone) => setLook({ edgeTone })} />
            </>
          )}
        </PanelSection>
      )}

      {rounded && (
        <PanelSection id="design-corners" title="Corners">
          <PresetGrid label="Corners">
            {CORNERS.map((corner) => (
              <PresetTile key={corner.id} label={corner.label} selected={radiusId === corner.id} onSelect={() => setLook({ radius: corner.radius })}>
                <span className="absolute inset-0 bg-[linear-gradient(135deg,#e4e4e7,#c4c4cc)]">
                  <span className="absolute top-[26%] left-[26%] h-full w-full bg-white shadow-[0_6px_12px_-4px_rgb(0_0_0/0.3)]" style={{ borderTopLeftRadius: corner.css }} />
                </span>
              </PresetTile>
            ))}
          </PresetGrid>
          <SliderField label="Radius" value={look.radius} min={0} max={12} step={0.1} format={(value) => value.toFixed(1)} onChange={(radius) => setLook({ radius }, "radius")} />
        </PanelSection>
      )}

      {doc.hero !== "none" && (
        <PanelSection id="design-shadow" title="Shadow">
          <SliderField label="Shadow" value={look.shadow} min={0} max={100} step={1} format={pct} onChange={(shadow) => setLook({ shadow }, "shadow")} />
        </PanelSection>
      )}

      {doc.hero !== "none" && (
        <PanelSection id="design-spacing" title="Spacing">
          <SliderField label="Padding" value={look.padding} min={0} max={40} step={0.5} format={pct} onChange={(padding) => setLook({ padding }, "padding")} />
          {doc.hero === "shots" && doc.shots.length > 1 && look.arrangement !== "stack" && (
            <SliderField label="Gap" value={look.gap} min={0} max={15} step={0.5} format={pct} onChange={(gap) => setLook({ gap }, "gap")} />
          )}
        </PanelSection>
      )}
    </>
  )
}

/* ------------------------------------------------------------ background */

const tileRing = (selected: boolean) => cn("relative aspect-[16/10] overflow-hidden rounded-md outline-none ring-offset-2 ring-offset-card transition-transform hover:scale-[1.04] focus-visible:ring-2 focus-visible:ring-ring",
  selected ? "ring-2 ring-foreground/80" : "shadow-[0_0_0_1px_rgb(0_0_0/0.1)] dark:shadow-[0_0_0_1px_rgb(255_255_255/0.1)]")

/** The BG tab: wallpapers, gradients, colours, your own image or none, then grain and a pattern. */
export function BackgroundTab({ doc, commit, onImage }: { doc: DesignDocument; commit: Commit; onImage: () => void }) {
  const bg = doc.background
  const set = (background: Background, key?: string) => commit((current) => ({ ...current, background }), key)
  const setEffects = (patch: Partial<DesignDocument["effects"]>, key?: string) => commit((current) => ({ ...current, effects: { ...current.effects, ...patch } }), key)
  return (
    <>
      <PanelSection id="bg-wallpaper" title="Wallpaper">
        <WallpaperPicker value={bg.kind === "wallpaper" ? bg.id : null} onChange={(id) => set({ kind: "wallpaper", id })} />
      </PanelSection>
      <PanelSection id="bg-gradient" title="Gradient">
        <div className="grid grid-cols-4 gap-1.5" role="radiogroup" aria-label="Gradient">
          {GRADIENTS.map((gradient) => {
            const selected = bg.kind === "gradient" && bg.id === gradient.id
            return <button key={gradient.id} type="button" role="radio" aria-checked={selected} aria-label={gradient.label} title={gradient.label} data-gradient={gradient.id}
              onClick={() => set({ kind: "gradient", id: gradient.id })} style={{ background: gradientCss(gradient) }} className={tileRing(selected)} />
          })}
        </div>
      </PanelSection>
      <PanelSection id="bg-solid" title="Colour">
        <Swatches label="Colour" value={bg.kind === "solid" ? bg.color : null} colors={SOLIDS} onChange={(color) => color && set({ kind: "solid", color }, "solid")} />
      </PanelSection>
      <PanelSection id="bg-other" title="Image or none">
        <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="Image or none">
          <button type="button" role="radio" aria-checked={bg.kind === "image"} onClick={onImage} className={cn(tileRing(bg.kind === "image"), "flex flex-col items-center justify-center gap-1 bg-foreground/[0.04] text-[11px] text-muted-foreground hover:text-foreground")} data-testid="background-image">
            <ImagePlus className="size-4" aria-hidden="true" /> {bg.kind === "image" ? "Another image" : "Your image"}
          </button>
          <button type="button" role="radio" aria-checked={bg.kind === "transparent"} title="Transparent (PNG and WebP)" onClick={() => set({ kind: "transparent" })} className={cn(tileRing(bg.kind === "transparent"), styles.checker, "flex items-end justify-center pb-1 text-[11px] text-zinc-600")}>
            <span className="rounded bg-white/85 px-1">Transparent</span>
          </button>
        </div>
        {bg.kind === "image" && <SliderField label="Blur" value={bg.blur} min={0} max={20} step={0.5} format={(value) => value.toFixed(1)} onChange={(blur) => set({ ...bg, blur }, "bg-blur")} />}
        {bg.kind === "transparent" && <Hint>Saved as transparent in PNG and WebP; JPEG and video get white.</Hint>}
      </PanelSection>
      {bg.kind !== "transparent" && (
        <PanelSection id="bg-texture" title="Texture" defaultOpen={false}>
          <SliderField label="Grain" value={doc.effects.grain} min={0} max={100} step={1} format={pct} onChange={(grain) => setEffects({ grain }, "grain")} />
          <Choice<Pattern> label="Pattern" value={doc.effects.pattern} columns={4} options={[{ value: "none", label: "None" }, { value: "dots", label: "Dots" }, { value: "grid", label: "Grid" }, { value: "lines", label: "Lines" }]} onChange={(pattern) => setEffects({ pattern })} />
          {doc.effects.pattern !== "none" && <SliderField label="Pattern strength" value={doc.effects.patternOpacity} min={0} max={100} step={1} format={pct} onChange={(patternOpacity) => setEffects({ patternOpacity }, "pattern-opacity")} />}
        </PanelSection>
      )}
    </>
  )
}

/* ---------------------------------------------------------------- canvas */

/** The canvas-size picker's body: a preset, an exact size, the quick sizes by group, and the design's name. */
export function CanvasSizeForm({ doc, commit, onPicked }: { doc: DesignDocument; commit: Commit; onPicked?: () => void }) {
  const preset = presetById(doc.preset)
  return (
    <div className="space-y-4 p-4" data-testid="canvas-size">
      <Select label="Size" value={preset ? preset.id : "custom"} options={[...CANVAS_PRESETS.map((item) => ({ value: item.id, label: `${item.label} · ${sizeLabel(item)}`, group: item.group })), { value: "custom", label: "Custom size", group: "Custom" }]}
        onChange={(id) => { const next = presetById(id); if (next) commit((current) => resizeCanvas(current, next.width, next.height, next.id)) }} />
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-2">
        <NumberInput name="Width" value={doc.width} min={64} max={4096} suffix="px" onChange={(width) => commit((current) => resizeCanvas(current, width, current.height), "canvas-width")} />
        <NumberInput name="Height" value={doc.height} min={64} max={4096} suffix="px" onChange={(height) => commit((current) => resizeCanvas(current, current.width, height), "canvas-height")} />
        <button type="button" className={cn(softButton, "px-2.5")} onClick={() => commit((current) => resizeCanvas(current, current.height, current.width))} disabled={doc.width === doc.height} title="Turn sideways" aria-label="Turn sideways">Turn</button>
      </div>
      {PRESET_GROUPS.map((group) => (
        <div key={group} className="space-y-1.5">
          <p className={labelText}>{group}</p>
          <div className="flex flex-wrap gap-1">
            {CANVAS_PRESETS.filter((item) => item.group === group).map((item) => (
              <button key={item.id} type="button" aria-pressed={doc.preset === item.id} title={`${item.label} · ${sizeLabel(item)}`}
                onClick={() => { commit((current) => resizeCanvas(current, item.width, item.height, item.id)); onPicked?.() }}
                className={cn("h-11 rounded-lg px-2 text-[11px] font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring lg:h-7",
                  doc.preset === item.id ? "bg-foreground/[0.1] text-foreground" : "bg-foreground/[0.04] text-muted-foreground hover:text-foreground")}>
                {item.short ?? item.label}
              </button>
            ))}
          </div>
        </div>
      ))}
      <Field label="Design name">
        <input className={field} value={doc.name} maxLength={120} onChange={(event) => commit((current) => ({ ...current, name: event.target.value }), "name")} />
      </Field>
      <Hint>Exports at exactly this size (or 2× and 3× it). Layers keep their place when the size changes.</Hint>
    </div>
  )
}

/* ---------------------------------------------------------------- motion */

export function MotionPanel({ doc, commit, playing, onPlay }: { doc: DesignDocument; commit: Commit; playing: boolean; onPlay: (play: boolean) => void }) {
  const setMotion = (patch: Partial<DesignDocument["motion"]>, key?: string) => commit((current) => ({ ...current, motion: { ...current.motion, ...patch } }), key)
  const none = doc.motion.preset === "none"
  return (
    <PanelSection id="motion" title="Animation" action={!none && (
      <button type="button" className={cn(softButton, "h-8 px-2.5")} onClick={() => onPlay(!playing)} aria-pressed={playing} data-testid="play-motion">
        {playing ? <Pause className="size-3.5" aria-hidden="true" /> : <Play className="size-3.5" aria-hidden="true" />}{playing ? "Stop" : "Play"}
      </button>
    )}>
      <Choice label="Animation" value={doc.motion.preset} columns={2} options={[{ value: "none", label: "None (still)" }, ...MOTION_PRESETS.map((preset) => ({ value: preset.id, label: preset.label }))]}
        onChange={(preset) => { setMotion({ preset }); onPlay(preset !== "none") }} />
      {!none && <SliderField label="Length" value={doc.motion.duration} min={MOTION_LIMITS.min} max={MOTION_LIMITS.max} step={0.5} format={(value) => `${value}s`} onChange={(duration) => setMotion({ duration }, "duration")} />}
      <Hint>{none ? "Animate the screenshot or code card, then export MP4, WebM or GIF." : `Exports ${clipLength(doc.motion.preset, doc.motion.duration).toFixed(1)} s as MP4, WebM or GIF. Text and layers stay still.`}</Hint>
    </PanelSection>
  )
}

/* ---------------------------------------------------------------- layers */

/** The selected layer's settings, under the layer list. */
export function LayerInspector({ editor, doc, layer }: { editor: DesignEditor; doc: DesignDocument; layer: Layer }) {
  const { commit, select } = editor
  const set = (patch: Partial<Layer>, key?: string) => commit((current) => updateLayer(current, layer.id, patch), key ? `${layer.id}-${key}` : undefined)
  const index = doc.layers.findIndex((item) => item.id === layer.id)
  const short = Math.min(doc.width, doc.height)
  const shown = layer.type === "text" ? layer.text.split("\n")[0] || "Text" : layer.name
  return (
    <div className="border-t border-border" data-testid="layer-inspector">
      <div className="flex min-h-12 items-center gap-1 px-3 py-1.5">
        <span className="flex min-w-0 flex-1 flex-col px-1">
          <span className="text-[11px] leading-4 text-muted-foreground">{LAYER_LABEL[layer.type]}</span>
          <span className="truncate text-[12px] leading-4 font-medium" title={shown}>{shown}</span>
        </span>
        <button type="button" className={iconButton} aria-label="Bring forward" title="Bring forward (Ctrl ])" disabled={index === doc.layers.length - 1} onClick={() => commit((current) => reorderLayer(current, layer.id, "forward"))}><ChevronUp className="size-3.5" aria-hidden="true" /></button>
        <button type="button" className={iconButton} aria-label="Send backward" title="Send backward (Ctrl [)" disabled={index === 0} onClick={() => commit((current) => reorderLayer(current, layer.id, "backward"))}><ChevronDown className="size-3.5" aria-hidden="true" /></button>
        <button type="button" className={iconButton} aria-label="Duplicate" title="Duplicate (Ctrl D)" onClick={() => commit((current) => { const made = duplicateLayer(current, layer.id); if (made.id) select(made.id); return made.doc })}><Copy className="size-3.5" aria-hidden="true" /></button>
        <button type="button" className={iconButton} aria-label="Delete" title="Delete (Delete)" onClick={() => { commit((current) => removeLayer(current, layer.id)); select(null) }}><Trash2 className="size-3.5" aria-hidden="true" /></button>
      </div>

      {layer.type === "text" && (
        <PanelSection id="layer-text" title="Text">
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
            <SliderField label="Line height" value={layer.lineHeight} min={0.8} max={2.4} step={0.05} format={(value) => value.toFixed(2)} onChange={(lineHeight) => set({ lineHeight }, "line-height")} />
            <SliderField label="Letter spacing" value={layer.tracking} min={-80} max={300} step={5} format={(value) => String(value)} onChange={(tracking) => set({ tracking }, "tracking")} />
          </More>
        </PanelSection>
      )}

      {layer.type === "image" && (
        <PanelSection id="layer-image" title="Image">
          <SliderField label="Corners" value={layer.radius} min={0} max={Math.round(Math.min(layer.width, layer.height) / 2)} step={1} format={(value) => `${value}px`} onChange={(radius) => set({ radius }, "radius")} />
          <SliderField label="Shadow" value={layer.shadow} min={0} max={100} step={1} format={pct} onChange={(shadow) => set({ shadow }, "shadow")} />
        </PanelSection>
      )}

      {layer.type === "shape" && (
        <PanelSection id="layer-shape" title="Shape">
          <Choice label="Shape" value={layer.shape} options={[{ value: "rect", label: "Rectangle" }, { value: "ellipse", label: "Ellipse" }]} onChange={(shape) => set({ shape })} />
          <Swatches label="Outline" value={layer.stroke} colors={INK} none="No outline" onChange={(stroke) => set({ stroke }, "stroke")} />
          <Swatches label="Fill" value={layer.fill} colors={INK} none="No fill" onChange={(fill) => set({ fill }, "fill")} />
          {layer.stroke && <SliderField label="Outline width" value={layer.strokeWidth} min={1} max={Math.max(40, Math.round(short * 0.03))} step={1} format={(value) => `${value}px`} onChange={(strokeWidth) => set({ strokeWidth }, "stroke-width")} />}
          {layer.shape === "rect" && <SliderField label="Corners" value={layer.radius} min={0} max={Math.round(Math.min(layer.width, layer.height) / 2)} step={1} format={(value) => `${value}px`} onChange={(radius) => set({ radius }, "radius")} />}
        </PanelSection>
      )}

      {layer.type === "highlight" && (
        <PanelSection id="layer-highlight" title="Highlight">
          <Swatches label="Colour" value={layer.color} colors={["#facc15", "#4ade80", "#38bdf8", "#f472b6", "#fb923c"]} onChange={(color) => color && set({ color }, "color")} />
        </PanelSection>
      )}

      {layer.type === "redact" && (
        <PanelSection id="layer-redact" title="Hide part of it">
          <Choice label="Effect" value={layer.mode} options={[{ value: "blur", label: "Blur" }, { value: "pixelate", label: "Pixelate" }]} onChange={(mode) => set({ mode, name: mode === "blur" ? "Blur" : "Pixelate" })} />
          <SliderField label="Strength" value={layer.amount} min={5} max={100} step={1} format={pct} onChange={(amount) => set({ amount }, "amount")} />
          <Hint>Hides what’s under it in the export too: names, emails, keys.</Hint>
        </PanelSection>
      )}

      {layer.type === "arrow" && (
        <PanelSection id="layer-arrow" title="Arrow">
          <Swatches label="Colour" value={layer.color} colors={INK} onChange={(color) => color && set({ color }, "color")} />
          <SliderField label="Width" value={layer.strokeWidth} min={1} max={Math.max(30, Math.round(short * 0.025))} step={1} format={(value) => `${value}px`} onChange={(strokeWidth) => set({ strokeWidth }, "width")} />
          <SliderField label="Curve" value={layer.bend} min={-1} max={1} step={0.05} format={(value) => value.toFixed(2)} onChange={(bend) => set({ bend }, "bend")} />
          <Choice label="Heads" value={layer.heads} options={[{ value: "end", label: "One" }, { value: "both", label: "Both" }, { value: "none", label: "None" }]} onChange={(heads) => set({ heads })} />
        </PanelSection>
      )}

      <PanelSection id="layer-place" title="Place">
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
          {(layer.type === "text" || layer.type === "image" || layer.type === "shape") && <SliderField label="Rotation" value={layer.rotation} min={-180} max={180} step={1} format={(value) => `${value}°`} onChange={(rotation) => set({ rotation }, "rotation")} />}
          <SliderField label="Opacity" value={Math.round(layer.opacity * 100)} min={5} max={100} step={1} format={pct} onChange={(value) => set({ opacity: clamp(value / 100, 0.05, 1) }, "opacity")} />
          <div className="grid grid-cols-2 gap-1.5">
            <button type="button" className={softButton} onClick={() => commit((current) => reorderLayer(current, layer.id, "front"))}><ArrowUpToLine className="size-3.5" aria-hidden="true" /> To front</button>
            <button type="button" className={softButton} onClick={() => commit((current) => reorderLayer(current, layer.id, "back"))}><ArrowDownToLine className="size-3.5" aria-hidden="true" /> To back</button>
          </div>
        </More>
      </PanelSection>
    </div>
  )
}
