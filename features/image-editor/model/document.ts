/**
 * The Image Editor's document: plain, serialisable data and the pure operations on it. Nothing here touches
 * the DOM or a canvas, so it runs in Node tests and survives IndexedDB and project files as it is.
 *
 * Coordinates are document pixels. A layer is a box (x, y, width, height) rotated by `rotation` degrees about
 * its centre; `flipX`/`flipY` mirror its content inside the box. Layers are stored bottom to top.
 */

/** 2 added `crop` on image layers. Version 1 documents open unchanged (they have no crops). */
export const DOCUMENT_VERSION = 2

export type BlendMode = "normal" | "multiply" | "screen" | "overlay" | "darken" | "lighten"
export const BLEND_MODES: { value: BlendMode; label: string }[] = [
  { value: "normal", label: "Normal" },
  { value: "multiply", label: "Multiply" },
  { value: "screen", label: "Screen" },
  { value: "overlay", label: "Overlay" },
  { value: "darken", label: "Darken" },
  { value: "lighten", label: "Lighten" },
]

/** Brightness, contrast and saturation are percentages (100 = unchanged); hue in degrees; blur in layer pixels; grayscale 0–100. */
export type Adjustments = { brightness: number; contrast: number; saturation: number; hue: number; blur: number; grayscale: number }
export const NO_ADJUSTMENTS: Adjustments = { brightness: 100, contrast: 100, saturation: 100, hue: 0, blur: 0, grayscale: 0 }
export const ADJUSTMENT_LIMITS: Record<keyof Adjustments, { min: number; max: number }> = {
  brightness: { min: 0, max: 200 },
  contrast: { min: 0, max: 200 },
  saturation: { min: 0, max: 200 },
  hue: { min: -180, max: 180 },
  blur: { min: 0, max: 100 },
  grayscale: { min: 0, max: 100 },
}

export type FontId = "sans" | "serif" | "mono" | "dejavu" | "devanagari" | "caveat" | "dancing"
export type TextAlign = "left" | "center" | "right"
export type ShapeKind = "rect" | "ellipse" | "line"

type LayerBase = {
  id: string
  name: string
  visible: boolean
  locked: boolean
  /** 0–1. */
  opacity: number
  blend: BlendMode
  x: number
  y: number
  width: number
  height: number
  /** Degrees, clockwise, about the box centre. */
  rotation: number
  flipX: boolean
  flipY: boolean
}

/** A part of an image, in the image's own pixels: whole numbers, inside the image, at least 1 × 1 (model/crop.ts). */
export type Crop = { x: number; y: number; width: number; height: number }

/** `crop`, when set, is the part of the image shown, in the image's own pixels; the whole image is kept. */
export type ImageLayer = LayerBase & { type: "image"; assetId: string; adjustments: Adjustments; crop?: Crop }
/** `height` follows the wrapped text; the editor recomputes it whenever the text or its box changes. */
export type TextLayer = LayerBase & { type: "text"; text: string; font: FontId; fontSize: number; fontWeight: 400 | 700; color: string; align: TextAlign; lineHeight: number }
export type ShapeLayer = LayerBase & { type: "shape"; shape: ShapeKind; fill: string | null; stroke: string | null; strokeWidth: number; radius: number }
export type Layer = ImageLayer | TextLayer | ShapeLayer

/** What the document knows about an image file; the bytes live beside it (IndexedDB, the project file). */
export type AssetInfo = { name: string; type: string; width: number; height: number }

export type Background = { kind: "transparent" } | { kind: "color"; color: string }

export type EditorDocument = {
  version: typeof DOCUMENT_VERSION
  name: string
  width: number
  height: number
  background: Background
  /** Bottom to top. */
  layers: Layer[]
  assets: Record<string, AssetInfo>
}

export const MAX_SIDE = 16_384
export const MIN_SIDE = 1
/** Browsers refuse to draw bigger canvases (Chrome's limit is about 268 million pixels), so a design never grows past this. */
export const MAX_PIXELS = 120_000_000

export type Preset = { id: string; label: string; detail: string; width: number; height: number }
export const PRESETS: Preset[] = [
  { id: "square", label: "Square post", detail: "1080 × 1080", width: 1080, height: 1080 },
  { id: "portrait", label: "Portrait post", detail: "1080 × 1350", width: 1080, height: 1350 },
  { id: "landscape", label: "Full HD", detail: "1920 × 1080", width: 1920, height: 1080 },
  { id: "story", label: "Story", detail: "1080 × 1920", width: 1080, height: 1920 },
  { id: "a4", label: "A4 at 300 DPI", detail: "2480 × 3508", width: 2480, height: 3508 },
]

export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
export const clampSide = (value: number) => clamp(Math.round(value), MIN_SIDE, MAX_SIDE)

/** Whether a canvas this size can be drawn, and so exported, by a browser. */
export const fitsCanvas = (width: number, height: number) => width >= MIN_SIDE && height >= MIN_SIDE && width <= MAX_SIDE && height <= MAX_SIDE && width * height <= MAX_PIXELS

/** How much to shrink a picture of this size (1 when it fits) so it fits a canvas the browser can draw. */
export function fitScale(width: number, height: number) {
  return Math.min(1, MAX_SIDE / width, MAX_SIDE / height, Math.sqrt(MAX_PIXELS / (width * height)))
}

/** A canvas size within the limits, shrunk in proportion when it has too many pixels. */
export function fitCanvas(width: number, height: number) {
  let next = { width: clampSide(width), height: clampSide(height) }
  const scale = fitScale(next.width, next.height)
  if (scale < 1) next = { width: Math.max(MIN_SIDE, Math.floor(next.width * scale)), height: Math.max(MIN_SIDE, Math.floor(next.height * scale)) }
  return next
}

export function createDocument(width: number, height: number, options: { name?: string; background?: Background } = {}): EditorDocument {
  return {
    version: DOCUMENT_VERSION,
    name: options.name?.trim() || "Untitled design",
    ...fitCanvas(width, height),
    background: options.background ?? { kind: "color", color: "#ffffff" },
    layers: [],
    assets: {},
  }
}

let counter = 0
/** Ids only need to be unique inside one document; crypto is used when there is one. */
export function newId(prefix = "layer") {
  const random = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10)
  return `${prefix}-${random}${(counter++).toString(36)}`
}

function base(doc: EditorDocument, name: string, width: number, height: number): LayerBase {
  return {
    id: newId(),
    name,
    visible: true,
    locked: false,
    opacity: 1,
    blend: "normal",
    x: Math.round((doc.width - width) / 2),
    y: Math.round((doc.height - height) / 2),
    width,
    height,
    rotation: 0,
    flipX: false,
    flipY: false,
  }
}

/** A new layer's name: "Rectangle", then "Rectangle 2"… */
export function uniqueName(doc: EditorDocument, wanted: string) {
  const taken = new Set(doc.layers.map((layer) => layer.name))
  if (!taken.has(wanted)) return wanted
  for (let index = 2; ; index++) if (!taken.has(`${wanted} ${index}`)) return `${wanted} ${index}`
}

/** An image placed centred, shrunk to fit 80% of the document if it's bigger. */
export function createImageLayer(doc: EditorDocument, assetId: string, asset: AssetInfo, options: { fill?: boolean } = {}): ImageLayer {
  const fit = options.fill ? Math.min(doc.width / asset.width, doc.height / asset.height) : Math.min(1, (doc.width * 0.8) / asset.width, (doc.height * 0.8) / asset.height)
  const width = Math.max(1, Math.round(asset.width * fit))
  const height = Math.max(1, Math.round(asset.height * fit))
  const stem = asset.name.replace(/\.[a-z0-9]+$/i, "") || "Image"
  return { ...base(doc, uniqueName(doc, stem), width, height), type: "image", assetId, adjustments: { ...NO_ADJUSTMENTS } }
}

export function createTextLayer(doc: EditorDocument, text = "Your text"): TextLayer {
  const fontSize = Math.max(12, Math.round(Math.min(doc.width, doc.height) / 12))
  const width = Math.round(Math.min(doc.width * 0.8, fontSize * 10))
  const height = Math.round(fontSize * 1.2)
  return { ...base(doc, uniqueName(doc, "Text"), width, height), type: "text", text, font: "sans", fontSize, fontWeight: 700, color: "#111111", align: "center", lineHeight: 1.2 }
}

const SHAPE_NAMES: Record<ShapeKind, string> = { rect: "Rectangle", ellipse: "Ellipse", line: "Line" }

export function createShapeLayer(doc: EditorDocument, shape: ShapeKind): ShapeLayer {
  const side = Math.max(8, Math.round(Math.min(doc.width, doc.height) * 0.4))
  const strokeWidth = Math.max(2, Math.round(side / 40))
  if (shape === "line") {
    return { ...base(doc, uniqueName(doc, SHAPE_NAMES.line), side, strokeWidth), type: "shape", shape, fill: null, stroke: "#111111", strokeWidth, radius: 0 }
  }
  return { ...base(doc, uniqueName(doc, SHAPE_NAMES[shape]), side, side), type: "shape", shape, fill: "#3b82f6", stroke: null, strokeWidth, radius: 0 }
}

// ── Layer operations. Each returns a new document; the one passed in is never changed. ──

export function findLayer(doc: EditorDocument, id: string | null | undefined) {
  return id ? doc.layers.find((layer) => layer.id === id) : undefined
}

/** Adds on top of the stack, or just above `aboveId`. */
export function addLayer(doc: EditorDocument, layer: Layer, aboveId?: string): EditorDocument {
  const at = aboveId ? doc.layers.findIndex((item) => item.id === aboveId) : -1
  const layers = [...doc.layers]
  layers.splice(at === -1 ? layers.length : at + 1, 0, layer)
  return { ...doc, layers }
}

export function addAsset(doc: EditorDocument, id: string, info: AssetInfo): EditorDocument {
  return { ...doc, assets: { ...doc.assets, [id]: info } }
}

/** Removes the layer, and the image it used when no other layer uses it. */
export function removeLayer(doc: EditorDocument, id: string): EditorDocument {
  const layers = doc.layers.filter((layer) => layer.id !== id)
  if (layers.length === doc.layers.length) return doc
  return pruneAssets({ ...doc, layers })
}

export function pruneAssets(doc: EditorDocument): EditorDocument {
  const used = new Set(doc.layers.flatMap((layer) => (layer.type === "image" ? [layer.assetId] : [])))
  const kept = Object.entries(doc.assets).filter(([id]) => used.has(id))
  return kept.length === Object.keys(doc.assets).length ? doc : { ...doc, assets: Object.fromEntries(kept) }
}

type Patch<T> = T extends Layer ? Partial<Omit<T, "id" | "type">> : never
export type LayerPatch = Patch<ImageLayer> | Patch<TextLayer> | Patch<ShapeLayer>

export function updateLayer(doc: EditorDocument, id: string, patch: LayerPatch | ((layer: Layer) => LayerPatch)): EditorDocument {
  let changed = false
  const layers = doc.layers.map((layer) => {
    if (layer.id !== id) return layer
    const values = typeof patch === "function" ? patch(layer) : patch
    const next = { ...layer, ...values } as Layer
    changed = Object.keys(values).some((key) => (layer as Record<string, unknown>)[key] !== (next as Record<string, unknown>)[key])
    return changed ? next : layer
  })
  return changed ? { ...doc, layers } : doc
}

/** A copy just above the original, nudged so it's visible. */
export function duplicateLayer(doc: EditorDocument, id: string, offset = 20): { doc: EditorDocument; id: string | null } {
  const layer = findLayer(doc, id)
  if (!layer) return { doc, id: null }
  const copy = { ...layer, id: newId(), name: uniqueName(doc, `${layer.name} copy`), x: layer.x + offset, y: layer.y + offset, locked: false } as Layer
  if (copy.type === "image") copy.adjustments = { ...copy.adjustments }
  return { doc: addLayer(doc, copy, id), id: copy.id }
}

/** Moves a layer to `toIndex` in bottom-to-top order. */
export function moveLayer(doc: EditorDocument, id: string, toIndex: number): EditorDocument {
  const from = doc.layers.findIndex((layer) => layer.id === id)
  if (from === -1) return doc
  const to = clamp(Math.round(toIndex), 0, doc.layers.length - 1)
  if (to === from) return doc
  const layers = [...doc.layers]
  const [layer] = layers.splice(from, 1)
  layers.splice(to, 0, layer)
  return { ...doc, layers }
}

/** +1 brings a layer forward (up the list), −1 sends it backward. */
export function stepLayer(doc: EditorDocument, id: string, step: number): EditorDocument {
  const from = doc.layers.findIndex((layer) => layer.id === id)
  return from === -1 ? doc : moveLayer(doc, id, from + step)
}

export function setBackground(doc: EditorDocument, background: Background): EditorDocument {
  return { ...doc, background }
}

/**
 * Changes the canvas size; layers keep their place from the top-left corner. A size with too many pixels to draw
 * keeps the side that didn't change and shortens the other.
 */
export function resizeDocument(doc: EditorDocument, width: number, height: number): EditorDocument {
  const next = { width: clampSide(width), height: clampSide(height) }
  if (next.width * next.height > MAX_PIXELS) {
    if (next.width !== doc.width) next.width = Math.floor(MAX_PIXELS / next.height)
    else next.height = Math.floor(MAX_PIXELS / next.width)
  }
  return next.width === doc.width && next.height === doc.height ? doc : { ...doc, ...next }
}

/** The CSS colour format the colour inputs use: #rrggbb. */
export function isHexColor(value: unknown): value is string {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value)
}
