"use client"

import * as React from "react"
import { AlignCenter, AlignLeft, AlignRight, Crop as CropIcon, FlipHorizontal2, FlipVertical2, RotateCcw } from "lucide-react"

import {
  ADJUSTMENT_LIMITS,
  BLEND_MODES,
  NO_ADJUSTMENTS,
  resizeDocument,
  setBackground,
  updateLayer,
  type Adjustments,
  type BlendMode,
  type EditorDocument,
  type ImageLayer,
  type LayerPatch,
  type ShapeLayer,
  type TextLayer,
} from "../model/document"
import { cropLayer, cropOf, type Crop } from "../model/crop"
import { isNeutral } from "../model/filters"
import { FONTS } from "../model/text"
import type { Editor } from "../hooks/use-editor"
import { Check, ColorInput, IconButton, NumberInput, Section, Segmented, Select, Slider } from "./controls"

const ADJUSTMENT_FIELDS: { key: keyof Adjustments; label: string; suffix: string }[] = [
  { key: "brightness", label: "Brightness", suffix: "%" },
  { key: "contrast", label: "Contrast", suffix: "%" },
  { key: "saturation", label: "Saturation", suffix: "%" },
  { key: "hue", label: "Hue", suffix: "°" },
  { key: "blur", label: "Blur", suffix: " px" },
  { key: "grayscale", label: "Grayscale", suffix: "%" },
]

/** Settings for the selected layer, or for the document when nothing is selected. */
export function PropertiesPanel({ editor, textRef }: { editor: Editor; textRef: React.RefObject<HTMLTextAreaElement | null> }) {
  const doc = editor.doc!
  const layer = editor.selected
  if (!layer) return <DocumentProperties doc={doc} editor={editor} />

  const set = (patch: LayerPatch, key?: string) => editor.commit((current) => updateLayer(current, layer.id, patch), key ? `${layer.id}:${key}` : undefined)

  return (
    <div data-testid="layer-properties">
      <Section title={layer.name}>
        <Slider label="Opacity" value={Math.round(layer.opacity * 100)} min={0} max={100} suffix="%" onChange={(value) => set({ opacity: value / 100 }, "opacity")} />
        <Select<BlendMode> label="Blend mode" value={layer.blend} options={BLEND_MODES} onChange={(blend) => set({ blend })} />
      </Section>
      <Section title="Position and size">
        <fieldset disabled={layer.locked} className="space-y-3 disabled:opacity-50">
          <div className="grid grid-cols-2 gap-2">
            <NumberInput label="X" value={layer.x} onChange={(x) => set({ x }, "x")} suffix="px" />
            <NumberInput label="Y" value={layer.y} onChange={(y) => set({ y }, "y")} suffix="px" />
            <NumberInput label="Width" value={layer.width} min={1} onChange={(width) => set({ width }, "width")} suffix="px" />
            {layer.type === "text" || (layer.type === "shape" && layer.shape === "line")
              ? <NumberInput label="Rotation" value={layer.rotation} min={-180} max={180} onChange={(rotation) => set({ rotation }, "rotation")} suffix="°" />
              : <NumberInput label="Height" value={layer.height} min={1} onChange={(height) => set({ height }, "height")} suffix="px" />}
          </div>
          <div className="flex items-end gap-2">
            {!(layer.type === "text" || (layer.type === "shape" && layer.shape === "line")) && (
              <NumberInput className="flex-1" label="Rotation" value={layer.rotation} min={-180} max={180} onChange={(rotation) => set({ rotation }, "rotation")} suffix="°" />
            )}
            <div className="ml-auto flex gap-1">
              <IconButton label="Flip horizontally" pressed={layer.flipX} className="border border-border aria-pressed:bg-primary/10 aria-pressed:text-foreground" onClick={() => set({ flipX: !layer.flipX })}><FlipHorizontal2 className="size-3.5" aria-hidden="true" /></IconButton>
              <IconButton label="Flip vertically" pressed={layer.flipY} className="border border-border aria-pressed:bg-primary/10 aria-pressed:text-foreground" onClick={() => set({ flipY: !layer.flipY })}><FlipVertical2 className="size-3.5" aria-hidden="true" /></IconButton>
            </div>
          </div>
        </fieldset>
        {layer.locked && <p className="text-[10px] leading-4 text-muted-foreground">Locked: unlock it in the layer list to move or resize it.</p>}
      </Section>
      {layer.type === "image" && doc.assets[layer.assetId] && <CropProperties layer={layer} editor={editor} set={set} />}
      {layer.type === "image" && <ImageProperties layer={layer} set={set} />}
      {layer.type === "text" && <TextProperties layer={layer} set={set} textRef={textRef} />}
      {layer.type === "shape" && <ShapeProperties layer={layer} set={set} />}
    </div>
  )
}

type Setter = (patch: LayerPatch, key?: string) => void

const CROP_FIELDS: { key: keyof Crop; label: string }[] = [
  { key: "x", label: "Crop left" },
  { key: "y", label: "Crop top" },
  { key: "width", label: "Crop width" },
  { key: "height", label: "Crop height" },
]

/** The crop in the image's own pixels, the button that crops on the canvas, and a reset. Nothing is cut away. */
function CropProperties({ layer, editor, set }: { layer: ImageLayer; editor: Editor; set: Setter }) {
  const asset = editor.doc!.assets[layer.assetId]
  const crop = cropOf(layer, asset)
  const active = editor.cropping?.id === layer.id
  return (
    <Section
      title="Crop"
      action={<IconButton label="Reset crop" disabled={!layer.crop || layer.locked} className="size-7" onClick={() => set(cropLayer(layer, asset, { x: 0, y: 0, width: asset.width, height: asset.height }))}><RotateCcw className="size-3.5" aria-hidden="true" /></IconButton>}
    >
      <fieldset disabled={layer.locked || !layer.visible} className="space-y-3 disabled:opacity-50">
        <button type="button" aria-pressed={active} onClick={() => (active ? editor.endCrop() : editor.startCrop(layer.id))}
          className="flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-border bg-background/40 text-[11px] font-medium outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring aria-pressed:border-primary/50 aria-pressed:bg-primary/10">
          <CropIcon className="size-3.5" aria-hidden="true" /> {active ? "Done cropping" : "Crop on canvas"}
        </button>
        <div className="grid grid-cols-2 gap-2">
          {CROP_FIELDS.map((field) => (
            <NumberInput key={field.key} label={field.label} value={crop[field.key]} min={field.key === "x" || field.key === "y" ? 0 : 1}
              max={field.key === "x" || field.key === "width" ? asset.width : asset.height} suffix="px"
              onChange={(value) => set(cropLayer(layer, asset, { [field.key]: value }), `crop-${field.key}`)} />
          ))}
        </div>
      </fieldset>
      <p className="text-[10px] leading-4 text-muted-foreground">In the image’s own pixels ({asset.width} × {asset.height}). The whole image is kept, so a crop can be widened again. Double-click an image to crop it.</p>
    </Section>
  )
}

function ImageProperties({ layer, set }: { layer: ImageLayer; set: Setter }) {
  const adjust = (key: keyof Adjustments, value: number) => set({ adjustments: { ...layer.adjustments, [key]: value } }, `adjust-${key}`)
  return (
    <Section
      title="Adjustments"
      action={<IconButton label="Reset adjustments" disabled={isNeutral(layer.adjustments)} className="size-7" onClick={() => set({ adjustments: { ...NO_ADJUSTMENTS } })}><RotateCcw className="size-3.5" aria-hidden="true" /></IconButton>}
    >
      {ADJUSTMENT_FIELDS.map((field) => (
        <Slider key={field.key} label={field.label} value={layer.adjustments[field.key]} min={ADJUSTMENT_LIMITS[field.key].min} max={ADJUSTMENT_LIMITS[field.key].max} step={field.key === "blur" ? 0.5 : 1} suffix={field.suffix} onChange={(value) => adjust(field.key, value)} />
      ))}
    </Section>
  )
}

function TextProperties({ layer, set, textRef }: { layer: TextLayer; set: Setter; textRef: React.RefObject<HTMLTextAreaElement | null> }) {
  const id = React.useId()
  return (
    <Section title="Text">
      <div>
        <label htmlFor={id} className="text-[10px] font-medium tracking-[0.08em] text-muted-foreground uppercase">Text</label>
        <textarea
          id={id}
          ref={textRef}
          value={layer.text}
          rows={3}
          onChange={(event) => set({ text: event.target.value }, "text")}
          className="mt-1 block w-full resize-y rounded-lg border border-border bg-background/40 px-2 py-1.5 text-xs outline-none focus:border-primary focus:ring-1 focus:ring-ring"
        />
      </div>
      <Select label="Font" value={layer.font} options={FONTS.map((font) => ({ value: font.id, label: font.label }))} onChange={(font) => set({ font })} />
      <div className="grid grid-cols-2 gap-2">
        <NumberInput label="Size" value={layer.fontSize} min={1} max={2000} onChange={(fontSize) => set({ fontSize }, "font-size")} suffix="px" />
        <ColorInput label="Colour" value={layer.color} onChange={(color) => set({ color }, "color")} />
      </div>
      <Segmented<400 | 700> label="Weight" value={layer.fontWeight} onChange={(fontWeight) => set({ fontWeight })} options={[{ value: 400, label: "Regular", title: "Regular weight" }, { value: 700, label: <b>Bold</b>, title: "Bold weight" }]} />
      <Segmented
        label="Alignment"
        value={layer.align}
        onChange={(align) => set({ align })}
        options={[
          { value: "left", label: <AlignLeft className="size-3.5" aria-hidden="true" />, title: "Align left" },
          { value: "center", label: <AlignCenter className="size-3.5" aria-hidden="true" />, title: "Align centre" },
          { value: "right", label: <AlignRight className="size-3.5" aria-hidden="true" />, title: "Align right" },
        ]}
      />
      <Slider label="Line height" value={layer.lineHeight} min={0.5} max={3} step={0.05} onChange={(lineHeight) => set({ lineHeight }, "line-height")} />
    </Section>
  )
}

function ShapeProperties({ layer, set }: { layer: ShapeLayer; set: Setter }) {
  const line = layer.shape === "line"
  return (
    <Section title={line ? "Line" : "Shape"}>
      {!line && (
        <div className="space-y-2">
          <Check label="Fill" checked={layer.fill !== null} onChange={(on) => set({ fill: on ? "#3b82f6" : null })} />
          {layer.fill !== null && <ColorInput label="Fill colour" value={layer.fill} onChange={(fill) => set({ fill }, "fill")} />}
        </div>
      )}
      <div className="space-y-2">
        {!line && <Check label="Stroke" checked={layer.stroke !== null} onChange={(on) => set({ stroke: on ? "#111111" : null })} />}
        {layer.stroke !== null && (
          <div className="grid grid-cols-2 gap-2">
            <ColorInput label={line ? "Colour" : "Stroke colour"} value={layer.stroke} onChange={(stroke) => set({ stroke }, "stroke")} />
            <NumberInput label="Width" value={layer.strokeWidth} min={0} max={1000} onChange={(strokeWidth) => set(line ? { strokeWidth, height: Math.max(1, strokeWidth) } : { strokeWidth }, "stroke-width")} suffix="px" />
          </div>
        )}
      </div>
      {layer.shape === "rect" && <Slider label="Corner radius" value={layer.radius} min={0} max={Math.round(Math.min(layer.width, layer.height) / 2)} onChange={(radius) => set({ radius }, "radius")} suffix=" px" />}
    </Section>
  )
}

function DocumentProperties({ doc, editor }: { doc: EditorDocument; editor: Editor }) {
  const transparent = doc.background.kind === "transparent"
  const color = doc.background.kind === "color" ? doc.background.color : "#ffffff"
  return (
    <div data-testid="document-properties">
      <Section title="Document">
        <label className="block">
          <span className="text-[10px] font-medium tracking-[0.08em] text-muted-foreground uppercase">Name</span>
          <input
            value={doc.name}
            maxLength={120}
            onChange={(event) => editor.commit((current) => ({ ...current, name: event.target.value }), "doc-name")}
            className="mt-1 block h-8 w-full rounded-lg border border-border bg-background/40 px-2 text-[11px] outline-none focus:border-primary focus:ring-1 focus:ring-ring"
          />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <NumberInput label="Width" value={doc.width} min={1} max={16_384} onChange={(width) => editor.commit((current) => resizeDocument(current, width, current.height), "doc-width")} suffix="px" />
          <NumberInput label="Height" value={doc.height} min={1} max={16_384} onChange={(height) => editor.commit((current) => resizeDocument(current, current.width, height), "doc-height")} suffix="px" />
        </div>
      </Section>
      <Section title="Background">
        <Segmented<"transparent" | "color">
          label="Fill"
          value={doc.background.kind}
          onChange={(kind) => editor.commit((current) => setBackground(current, kind === "color" ? { kind, color } : { kind }))}
          options={[{ value: "transparent", label: "Transparent", title: "Transparent background" }, { value: "color", label: "Colour", title: "Solid colour background" }]}
        />
        <ColorInput label="Background colour" value={color} disabled={transparent} onChange={(next) => editor.commit((current) => setBackground(current, { kind: "color", color: next }), "background")} />
      </Section>
      <p className="px-4 py-3 text-[10px] leading-4 text-muted-foreground">Select a layer on the canvas or in the list to edit it.</p>
    </div>
  )
}

