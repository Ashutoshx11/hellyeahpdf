"use client"

import * as React from "react"
import { ImagePlus, X } from "lucide-react"

import { EASING_OPTIONS, type EasingId } from "@/lib/motion/easing"
import { ASPECT_IDS, ASPECTS, FONT_IDS, FONTS, GRADIENT_IDS, GRADIENTS, type Aspect, type Background, type FontId, type MediaAsset, type Theme } from "@/lib/motion/project"
import { TEXT_PRESETS, type TextPreset } from "@/lib/motion/text-animations"
import { cn } from "@/lib/utils"

import { Choice, ColorRow, SelectField, SliderRow, SwitchRow, seconds } from "./ui"

/** A file slot: the file's name with a remove button, or a button that asks for one. */
export function MediaSlot({ label, asset, accept, onPick, onRemove, testId }: {
  label: string
  asset: MediaAsset | null
  accept: string
  onPick: (file: File) => void
  onRemove: () => void
  testId?: string
}) {
  const input = React.useRef<HTMLInputElement>(null)
  return (
    <div className="space-y-1.5">
      <span className="block text-[11px] text-muted-foreground">{label}</span>
      <input ref={input} type="file" accept={accept} className="sr-only" tabIndex={-1} aria-label={`Choose ${label.toLowerCase()}`} data-testid={testId}
        onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) onPick(file) }} />
      {asset ? (
        <div className="flex min-h-11 items-center gap-2 rounded-lg border border-border bg-background/40 pr-1 pl-2.5 @4xl:min-h-9">
          <span className="min-w-0 flex-1 truncate text-[12px]" title={asset.name}>{asset.name}</span>
          <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">{asset.kind === "image" ? `${asset.width}×${asset.height}` : seconds(asset.duration)}</span>
          <button type="button" className="flex size-11 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring @4xl:size-7" onClick={() => input.current?.click()} aria-label={`Replace ${label.toLowerCase()}`}><ImagePlus className="size-3.5" aria-hidden="true" /></button>
          <button type="button" className="flex size-11 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring @4xl:size-7" onClick={onRemove} aria-label={`Remove ${label.toLowerCase()}`}><X className="size-3.5" aria-hidden="true" /></button>
        </div>
      ) : (
        <button type="button" onClick={() => input.current?.click()}
          className="flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-foreground/25 px-3 text-[11px] font-medium text-muted-foreground outline-none transition-colors hover:border-foreground/40 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring @4xl:min-h-9">
          <ImagePlus className="size-3.5" aria-hidden="true" /> Add {label.toLowerCase()}
        </button>
      )}
    </div>
  )
}

export function AspectChoice({ value, onChange }: { value: Aspect; onChange: (value: Aspect) => void }) {
  return (
    <Choice<Aspect> label="Aspect ratio" value={value} onChange={onChange} columns={4}
      options={ASPECT_IDS.map((id) => ({ value: id, title: ASPECTS[id].label, label: (
        <span className="flex items-center gap-1.5">
          <span aria-hidden="true" className="inline-block rounded-[2px] border border-current opacity-70" style={{ width: ASPECTS[id].width > ASPECTS[id].height ? 12 : (12 * ASPECTS[id].width) / ASPECTS[id].height, height: ASPECTS[id].height > ASPECTS[id].width ? 12 : (12 * ASPECTS[id].height) / ASPECTS[id].width }} />
          {id}
        </span>
      ) }))} />
  )
}

export function ThemeChoice({ value, onChange }: { value: Theme; onChange: (value: Theme) => void }) {
  return <Choice<Theme> label="Theme" value={value} onChange={onChange} options={[{ value: "dark", label: "Dark" }, { value: "light", label: "Light" }]} />
}

export function FontSelect({ value, onChange }: { value: FontId; onChange: (value: FontId) => void }) {
  return <SelectField<FontId> label="Typeface (from your system)" value={value} onChange={onChange} options={FONT_IDS.map((id) => ({ value: id, label: FONTS[id].label }))} />
}

export function TextMotion({ preset, duration, easing, onPreset, onDuration, onEasing, presets = TEXT_PRESETS.map((item) => item.id) }: {
  preset: TextPreset
  duration: number
  easing: EasingId
  onPreset: (value: TextPreset) => void
  onDuration: (value: number) => void
  onEasing: (value: EasingId) => void
  presets?: TextPreset[]
}) {
  return (
    <>
      <SelectField<TextPreset> label="Text animation" value={preset} onChange={onPreset} options={TEXT_PRESETS.filter((item) => presets.includes(item.id)).map((item) => ({ value: item.id, label: `${item.label} · ${item.hint}` }))} />
      {preset !== "none" && (
        <>
          <SliderRow label="Animation length" value={duration} min={0.3} max={3} step={0.1} format={seconds} onChange={onDuration} />
          <Choice<EasingId> label="Easing" value={easing} onChange={onEasing} columns={5} options={EASING_OPTIONS.map((item) => ({ value: item.id, label: item.label }))} />
        </>
      )}
    </>
  )
}

/** Background: a gradient, a colour or a picture (and, for typography, nothing at all). */
export function BackgroundPanel({ value, onChange, image, onPickImage, allowTransparent }: {
  value: Background
  onChange: (value: Background, key?: string) => void
  image: MediaAsset | null
  onPickImage: (file: File) => void
  allowTransparent?: boolean
}) {
  const kinds: { value: Background["kind"]; label: string }[] = [{ value: "gradient", label: "Gradient" }, { value: "solid", label: "Colour" }, { value: "image", label: "Picture" }, ...(allowTransparent ? [{ value: "transparent" as const, label: "None" }] : [])]
  return (
    <>
      <Choice<Background["kind"]> label="Fill" value={value.kind} onChange={(kind) => onChange({ ...value, kind })} options={kinds} />
      {value.kind === "gradient" && (
        <fieldset>
          <legend className="mb-1.5 text-[11px] text-muted-foreground">Gradient</legend>
          <div className="grid grid-cols-4 gap-1.5">
            {GRADIENT_IDS.map((id) => (
              <button key={id} type="button" aria-pressed={value.gradient === id} title={GRADIENTS[id].label} aria-label={`${GRADIENTS[id].label} gradient`} onClick={() => onChange({ ...value, gradient: id })}
                className={cn("h-11 rounded-lg border border-foreground/10 outline-none focus-visible:ring-2 focus-visible:ring-ring @4xl:h-8", value.gradient === id && "ring-2 ring-foreground/60 ring-offset-2 ring-offset-card")}
                style={{ background: `linear-gradient(${GRADIENTS[id].angle}deg, ${GRADIENTS[id].stops.join(", ")})` }} />
            ))}
          </div>
        </fieldset>
      )}
      {value.kind === "solid" && <ColorRow label="Colour" value={value.color} onChange={(color) => onChange({ ...value, color }, "bg-color")} swatches={["#09090b", "#111827", "#1e1b4b", "#ffffff", "#f5f5f4", "#fef3c7", "#ecfdf5", "#eff6ff"]} />}
      {value.kind === "image" && (
        <>
          <MediaSlot label="Background picture" asset={image} accept="image/*" onPick={onPickImage} onRemove={() => onChange({ ...value, imageId: null, kind: "gradient" })} testId="background-input" />
          <SliderRow label="Shade" value={Math.round(value.shade * 100)} min={0} max={80} format={(v) => `${v}%`} onChange={(v) => onChange({ ...value, shade: v / 100 }, "bg-shade")} />
        </>
      )}
      {value.kind !== "transparent" && <SwitchRow label="Accent glow" checked={value.glow} onChange={(glow) => onChange({ ...value, glow })} />}
    </>
  )
}
