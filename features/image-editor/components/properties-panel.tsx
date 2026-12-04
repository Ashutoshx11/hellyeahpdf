"use client"

import * as React from "react"
import {
  AlignCenter, AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignHorizontalSpaceAround, AlignLeft, AlignRight, AlignStartHorizontal,
  AlignStartVertical, AlignVerticalSpaceAround, Copy, Crop as CropIcon, FlipHorizontal2, FlipVertical2, RotateCcw, Trash2,
} from "lucide-react"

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
import { alignLayers, distributeLayers, duplicateLayers, groupBox, removeLayers, type Alignment } from "../model/selection"
import { isNeutral } from "../model/filters"
import { FONTS } from "../model/text"
import type { Editor } from "../hooks/use-editor"
import { Check, ColorInput, IconButton, labelClass, NumberInput, Section, Segmented, Select, Slider } from "./controls"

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
  if (editor.selection.length > 1) return <SelectionProperties editor={editor} />
  if (!layer) return <DocumentProperties doc={doc} editor={editor} />

  const set = (patch: LayerPatch, key?: string) => editor.commit((current) => updateLayer(current, layer.id, patch), key ? `${layer.id}:${key}` : undefined)

  return (
    <div data-testid="layer-properties">
      <Section id="layer" title="Layer" action={<span className="max-w-36 truncate text-[11px] text-muted-foreground" title={layer.name}>{layer.name}</span>}>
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
              <IconButton label="Flip horizontally" pressed={layer.flipX} className="border border-border aria-pressed:bg-foreground/[0.08] aria-pressed:text-foreground" onClick={() => set({ flipX: !layer.flipX })}><FlipHorizontal2 className="size-3.5" aria-hidden="true" /></IconButton>
              <IconButton label="Flip vertically" pressed={layer.flipY} className="border border-border aria-pressed:bg-foreground/[0.08] aria-pressed:text-foreground" onClick={() => set({ flipY: !layer.flipY })}><FlipVertical2 className="size-3.5" aria-hidden="true" /></IconButton>
            </div>
          </div>
        </fieldset>
        {layer.locked && <p className="text-[11px] leading-4 text-muted-foreground">Locked: unlock it in the layer list to move or resize it.</p>}
      </Section>
      <AlignSection editor={editor} />
      {layer.type === "image" && doc.assets[layer.assetId] && <CropProperties layer={layer} editor={editor} set={set} />}
      {layer.type === "image" && <ImageProperties layer={layer} set={set} />}
      {layer.type === "text" && <TextProperties layer={layer} set={set} textRef={textRef} />}
      {layer.type === "shape" && <ShapeProperties layer={layer} set={set} />}
    </div>
  )
}

type Setter = (patch: LayerPatch, key?: string) => void

const ALIGNMENTS: { value: Alignment; group: string; canvas: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { value: "left", group: "Align left edges", canvas: "Align to the canvas’s left edge", icon: AlignStartVertical },
  { value: "center", group: "Align centres across", canvas: "Centre across the canvas", icon: AlignCenterVertical },
  { value: "right", group: "Align right edges", canvas: "Align to the canvas’s right edge", icon: AlignEndVertical },
  { value: "top", group: "Align top edges", canvas: "Align to the canvas’s top edge", icon: AlignStartHorizontal },
  { value: "middle", group: "Align middles", canvas: "Centre down the canvas", icon: AlignCenterHorizontal },
  { value: "bottom", group: "Align bottom edges", canvas: "Align to the canvas’s bottom edge", icon: AlignEndHorizontal },
]

/** Align (to the selection's box, or to the canvas for one layer) and, for three or more, distribute. */
function AlignSection({ editor }: { editor: Editor }) {
  const ids = editor.selectedIds
  const single = ids.length === 1
  const movable = editor.selection.some((layer) => !layer.locked)
  return (
    <Section id="align" title={single ? "Align to canvas" : "Align"}>
      <div className="flex flex-wrap gap-1" role="group" aria-label={single ? "Align to canvas" : "Align layers"}>
        {ALIGNMENTS.map(({ value, group, canvas, icon: Icon }) => (
          <IconButton key={value} label={single ? canvas : group}
            disabled={!movable} className="border border-border" onClick={() => editor.commit((current) => alignLayers(current, ids, value))}>
            <Icon className="size-3.5" aria-hidden="true" />
          </IconButton>
        ))}
      </div>
      {!single && (
        <div className="flex gap-1" role="group" aria-label="Distribute layers">
          <IconButton label="Distribute across" disabled={ids.length < 3 || !movable} className="border border-border" onClick={() => editor.commit((current) => distributeLayers(current, ids, "x"))}><AlignHorizontalSpaceAround className="size-3.5" aria-hidden="true" /></IconButton>
          <IconButton label="Distribute down" disabled={ids.length < 3 || !movable} className="border border-border" onClick={() => editor.commit((current) => distributeLayers(current, ids, "y"))}><AlignVerticalSpaceAround className="size-3.5" aria-hidden="true" /></IconButton>
          {ids.length < 3 && <span className="self-center text-[11px] text-muted-foreground">Distribute needs three or more layers.</span>}
        </div>
      )}
    </Section>
  )
}

/** Several layers selected: what they are, align and distribute, duplicate and delete them together. */
function SelectionProperties({ editor }: { editor: Editor }) {
  const layers = editor.selection
  const ids = editor.selectedIds
  const box = groupBox(layers)
  const locked = layers.filter((layer) => layer.locked).length
  return (
    <div data-testid="selection-properties">
      <Section id="selection" title="Selection" action={<span className="text-[11px] text-muted-foreground tabular-nums">{layers.length} layers</span>}>
        <p className="text-[11px] leading-5 text-muted-foreground" data-testid="selection-box">
          {Math.round(box.width)} × {Math.round(box.height)} px at {Math.round(box.x)}, {Math.round(box.y)}{locked ? ` · ${locked} locked (they stay put)` : ""}
        </p>
        <div className="flex gap-2">
          <button type="button" onClick={() => { const result = duplicateLayers(editor.doc!, ids); editor.commit(result.doc); editor.select(result.ids) }}
            className="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-lg @4xl:h-8 border border-border bg-background/40 text-[11px] font-medium outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">
            <Copy className="size-3.5" aria-hidden="true" /> Duplicate
          </button>
          <button type="button" disabled={locked === layers.length} onClick={() => { editor.commit((current) => removeLayers(current, ids)); editor.select(layers.filter((layer) => layer.locked).map((layer) => layer.id)) }}
            className="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-lg @4xl:h-8 border border-border bg-background/40 text-[11px] font-medium text-destructive outline-none hover:bg-destructive/10 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40">
            <Trash2 className="size-3.5" aria-hidden="true" /> Delete
          </button>
        </div>
        <p className="text-[11px] leading-4 text-muted-foreground">Drag any of them to move them together, or a corner of the box to scale them together. Shift-click adds or removes a layer.</p>
      </Section>
      <AlignSection editor={editor} />
    </div>
  )
}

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
      action={<IconButton label="Reset crop" disabled={!layer.crop || layer.locked} className="@4xl:size-7" onClick={() => set(cropLayer(layer, asset, { x: 0, y: 0, width: asset.width, height: asset.height }))}><RotateCcw className="size-3.5" aria-hidden="true" /></IconButton>}
    >
      <fieldset disabled={layer.locked || !layer.visible} className="space-y-3 disabled:opacity-50">
        <button type="button" aria-pressed={active} onClick={() => (active ? editor.endCrop() : editor.startCrop(layer.id))}
          className="flex h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-border bg-background/40 text-[11px] font-medium outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring aria-pressed:border-foreground/30 aria-pressed:bg-foreground/[0.08] @4xl:h-8">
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
      <p className="text-[11px] leading-4 text-muted-foreground">In the image’s own pixels ({asset.width} × {asset.height}). The whole image is kept, so a crop can be widened again. Double-click an image to crop it.</p>
    </Section>
  )
}

function ImageProperties({ layer, set }: { layer: ImageLayer; set: Setter }) {
  const adjust = (key: keyof Adjustments, value: number) => set({ adjustments: { ...layer.adjustments, [key]: value } }, `adjust-${key}`)
  return (
    <Section
      title="Adjustments"
      action={<IconButton label="Reset adjustments" disabled={isNeutral(layer.adjustments)} className="@4xl:size-7" onClick={() => set({ adjustments: { ...NO_ADJUSTMENTS } })}><RotateCcw className="size-3.5" aria-hidden="true" /></IconButton>}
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
        <label htmlFor={id} className={labelClass}>Text</label>
        <textarea
          id={id}
          ref={textRef}
          value={layer.text}
          rows={3}
          onChange={(event) => set({ text: event.target.value }, "text")}
          className="mt-1.5 block w-full resize-y rounded-lg border border-transparent bg-foreground/[0.05] px-2.5 py-1.5 text-[12px] outline-none hover:bg-foreground/[0.07] focus:border-ring focus:ring-1 focus:ring-ring"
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
    <Section id="shape" title={line ? "Line" : "Shape"}>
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
          <span className={labelClass}>Name</span>
          <input
            value={doc.name}
            maxLength={120}
            onChange={(event) => editor.commit((current) => ({ ...current, name: event.target.value }), "doc-name")}
            className="mt-1.5 block h-11 w-full rounded-lg border border-transparent bg-foreground/[0.05] px-2.5 text-[12px] outline-none hover:bg-foreground/[0.07] focus:border-ring focus:ring-1 focus:ring-ring @4xl:h-8"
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
      <p className="px-4 py-3 text-[11px] leading-4 text-muted-foreground">Select a layer on the canvas or in the list to edit it.</p>
    </div>
  )
}

