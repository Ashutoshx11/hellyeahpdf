/**
 * The Screenshot Editor's document: plain, serialisable data and the pure operations on it. Nothing here touches the
 * DOM or a canvas, so it runs in Node tests and survives IndexedDB and project files as it is.
 *
 * A design is a canvas (its export size at 1×, in pixels, which are also the document's units), a background, an
 * optional hero (one to three screenshots, or a code card) placed by padding, frame, shadow and 3D tilt, and layers
 * on top: text, images, shapes, arrows, highlights and blur or pixelate regions. Layers are stored bottom to top.
 */

import type { Tilt } from "../../../lib/graphics/perspective.ts"
import type { FrameId } from "../../../lib/graphics/device-frames.ts"
import { DEFAULT_WALLPAPER } from "../../../lib/graphics/wallpapers.ts"

export const DESIGN_VERSION = 1

export type Point = { x: number; y: number }
export type Rect = Point & { width: number; height: number }

/* ------------------------------------------------------------ background */

export type Background =
  | { kind: "wallpaper"; id: string }
  | { kind: "gradient"; id: string }
  | { kind: "solid"; color: string }
  | { kind: "image"; assetId: string; blur: number }
  | { kind: "transparent" }

export type Pattern = "none" | "dots" | "grid" | "lines"
/** Grain and a faint pattern over the background (0–100 each). */
export type Effects = { grain: number; pattern: Pattern; patternOpacity: number }

/* ------------------------------------------------------------------ hero */

/** A screenshot in the hero. `crop`, when set, is the part shown, in the picture's own pixels. */
export type Shot = { id: string; assetId: string; address: string; crop: Rect | null }

export type Finish = "graphite" | "silver"
export type Arrangement = "row" | "fan" | "stack"
export type EdgeTone = "light" | "dark"

export type HeroLook = {
  frame: FrameId
  finish: Finish
  /** Space around the hero, % of the canvas's shorter side. */
  padding: number
  /** Corner radius of a plain card or browser window, % of its shorter side. */
  radius: number
  /** 0 none – 100 strong. */
  shadow: number
  tilt: Tilt
  arrangement: Arrangement
  /** Space between screenshots, % of the shorter side. */
  gap: number
  /** Size relative to "fits inside the padding", in %. */
  scale: number
  /** Nudge from the centre, % of the canvas width and height. */
  offsetX: number
  offsetY: number
  /**
   * How strong the border is (0 off – 100 solid). With no border width, an older design's thin light line around a
   * plain card.
   */
  edge: number
  /** The border's colour: light (white glass, a white mat) or dark. */
  edgeTone: EdgeTone
  /** The border's width around a plain card or browser window, % of its shorter side (0 none – 20). */
  border: number
}

export type CodeLanguage = "typescript" | "tsx" | "javascript" | "python" | "rust" | "go" | "bash" | "json" | "css" | "html" | "sql" | "java" | "swift" | "kotlin" | "ruby" | "php" | "yaml" | "markdown" | "c" | "cpp"

export type CodeCard = {
  code: string
  language: CodeLanguage
  /** A theme id from model/code.ts. */
  theme: string
  /** Shown in the title bar; empty shows none. */
  title: string
  fontSize: number
  lineNumbers: boolean
  /** The window's controls: three dots, or none. */
  chrome: "dots" | "none"
}

export type HeroKind = "shots" | "code" | "none"

/* ---------------------------------------------------------------- layers */

export type FontId = "inter" | "geist" | "serif" | "mono" | "hand" | "system"
export type TextAlign = "left" | "center" | "right"

type Box = { id: string; name: string; x: number; y: number; width: number; height: number; rotation: number; opacity: number; hidden: boolean; locked: boolean }

/** `height` follows the wrapped text; the editor measures it whenever the text or its box changes. */
export type TextLayer = Box & {
  type: "text"; text: string; font: FontId; size: number; weight: number; color: string; align: TextAlign; lineHeight: number
  /** Extra space between letters, in thousandths of the size (like CSS em/1000). */
  tracking: number
  /** A soft shadow under the letters. */
  shadow: boolean
  /** A rounded box behind the text, or none. */
  fill: string | null
}
export type ImageLayer = Box & { type: "image"; assetId: string; radius: number; shadow: number }
export type ShapeLayer = Box & { type: "shape"; shape: "rect" | "ellipse"; fill: string | null; stroke: string | null; strokeWidth: number; radius: number }
export type HighlightLayer = Box & { type: "highlight"; color: string }
export type RedactLayer = Box & { type: "redact"; mode: "blur" | "pixelate"; amount: number }
/** An arrow from `from` to `to`; `bend` curves it (−1 to 1). Its box is kept around the two ends. */
export type ArrowLayer = Box & { type: "arrow"; from: Point; to: Point; bend: number; color: string; strokeWidth: number; heads: "end" | "both" | "none" }

export type Layer = TextLayer | ImageLayer | ShapeLayer | HighlightLayer | RedactLayer | ArrowLayer
export type LayerType = Layer["type"]

export type AssetInfo = { name: string; type: string; width: number; height: number }

export type MotionSettings = { preset: string; duration: number }

export type DesignDocument = {
  version: typeof DESIGN_VERSION
  name: string
  width: number
  height: number
  /** The canvas preset this size came from, or "custom". */
  preset: string
  background: Background
  effects: Effects
  hero: HeroKind
  shots: Shot[]
  look: HeroLook
  code: CodeCard
  layers: Layer[]
  motion: MotionSettings
  assets: Record<string, AssetInfo>
}

export const MAX_SHOTS = 3
export const MIN_SIDE = 64
export const MAX_SIDE = 4096

export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
export const clampSide = (value: number) => clamp(Math.round(value), MIN_SIDE, MAX_SIDE)

export const DEFAULT_LOOK: HeroLook = {
  frame: "browser-light", finish: "graphite", padding: 10, radius: 1.6, shadow: 55, tilt: { x: 0, y: 0, z: 0 },
  arrangement: "row", gap: 4, scale: 100, offsetX: 0, offsetY: 0, edge: 0, edgeTone: "light", border: 0,
}

export const SAMPLE_CODE = `// Light work, done on your device
export async function beautify(shot: Blob) {
  const image = await createImageBitmap(shot)
  return frame(image, {
    background: "dusk",
    padding: 64,
    shadow: "soft",
  })
}`

export const DEFAULT_CODE: CodeCard = { code: SAMPLE_CODE, language: "typescript", theme: "midnight", title: "beautify.ts", fontSize: 26, lineNumbers: false, chrome: "dots" }

export const DEFAULT_EFFECTS: Effects = { grain: 0, pattern: "none", patternOpacity: 30 }

export function createDesign(options: { width?: number; height?: number; preset?: string; name?: string } = {}): DesignDocument {
  return {
    version: DESIGN_VERSION,
    name: options.name?.trim() || "Untitled design",
    width: clampSide(options.width ?? 1600),
    height: clampSide(options.height ?? 900),
    preset: options.preset ?? "x-post",
    background: { kind: "wallpaper", id: DEFAULT_WALLPAPER },
    effects: { ...DEFAULT_EFFECTS },
    hero: "shots",
    shots: [],
    look: { ...DEFAULT_LOOK, tilt: { ...DEFAULT_LOOK.tilt } },
    code: { ...DEFAULT_CODE },
    layers: [],
    motion: { preset: "none", duration: 3 },
    assets: {},
  }
}

let counter = 0
/** Ids only need to be unique inside one document; crypto is used when there is one. */
export function newId(prefix = "layer") {
  const random = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10)
  return `${prefix}-${random}${(counter++).toString(36)}`
}

const box = (name: string, x: number, y: number, width: number, height: number): Box => ({ id: newId(), name, x, y, width, height, rotation: 0, opacity: 1, hidden: false, locked: false })

/* ---------------------------------------------------------- layer makers */

/** A headline-sized text layer centred near the top, sized to the canvas. */
export function makeText(doc: Pick<DesignDocument, "width" | "height">, text = "Your headline", overrides: Partial<TextLayer> = {}): TextLayer {
  const short = Math.min(doc.width, doc.height)
  const size = Math.round(clamp(short * 0.075, 24, 160))
  const width = Math.round(doc.width * 0.8)
  return {
    ...box("Text", Math.round((doc.width - width) / 2), Math.round(doc.height * 0.08), width, Math.round(size * 1.2)),
    type: "text", text, font: "inter", size, weight: 700, color: "#ffffff", align: "center", lineHeight: 1.15, tracking: -20, shadow: false, fill: null,
    ...overrides,
  }
}

export function makeImage(doc: Pick<DesignDocument, "width" | "height">, assetId: string, natural: { width: number; height: number }, name = "Image"): ImageLayer {
  const fit = Math.min((doc.width * 0.4) / natural.width, (doc.height * 0.4) / natural.height, 1)
  const width = Math.max(8, Math.round(natural.width * fit))
  const height = Math.max(8, Math.round(natural.height * fit))
  return { ...box(name, Math.round((doc.width - width) / 2), Math.round((doc.height - height) / 2), width, height), type: "image", assetId, radius: 0, shadow: 0 }
}

function centred(doc: Pick<DesignDocument, "width" | "height">, fraction: number, aspect = 1.6) {
  const width = Math.round(doc.width * fraction)
  const height = Math.round(width / aspect)
  return { x: Math.round((doc.width - width) / 2), y: Math.round((doc.height - height) / 2), width, height }
}

export function makeShape(doc: Pick<DesignDocument, "width" | "height">, shape: "rect" | "ellipse"): ShapeLayer {
  const r = centred(doc, 0.22, shape === "ellipse" ? 1 : 1.6)
  const stroke = Math.max(2, Math.round(Math.min(doc.width, doc.height) * 0.005))
  return { ...box(shape === "rect" ? "Rectangle" : "Ellipse", r.x, r.y, r.width, r.height), type: "shape", shape, fill: null, stroke: "#ef4444", strokeWidth: stroke, radius: shape === "rect" ? stroke * 3 : 0 }
}

export function makeHighlight(doc: Pick<DesignDocument, "width" | "height">): HighlightLayer {
  const r = centred(doc, 0.24, 5)
  return { ...box("Highlight", r.x, r.y, r.width, r.height), type: "highlight", color: "#facc15" }
}

export function makeRedact(doc: Pick<DesignDocument, "width" | "height">, mode: "blur" | "pixelate"): RedactLayer {
  const r = centred(doc, 0.22, 3)
  return { ...box(mode === "blur" ? "Blur" : "Pixelate", r.x, r.y, r.width, r.height), type: "redact", mode, amount: 50 }
}

export function makeArrow(doc: Pick<DesignDocument, "width" | "height">): ArrowLayer {
  const from = { x: Math.round(doc.width * 0.36), y: Math.round(doc.height * 0.62) }
  const to = { x: Math.round(doc.width * 0.56), y: Math.round(doc.height * 0.42) }
  const strokeWidth = Math.max(3, Math.round(Math.min(doc.width, doc.height) * 0.008))
  return arrowBox({ ...box("Arrow", 0, 0, 1, 1), type: "arrow", from, to, bend: 0.25, color: "#ef4444", strokeWidth, heads: "end" })
}

/** Keeps an arrow's box around its two ends (with room for the curve and the head). */
export function arrowBox(layer: ArrowLayer): ArrowLayer {
  const pad = layer.strokeWidth * 3
  const control = arrowControl(layer)
  const xs = [layer.from.x, layer.to.x, (layer.from.x + 2 * control.x + layer.to.x) / 4]
  const ys = [layer.from.y, layer.to.y, (layer.from.y + 2 * control.y + layer.to.y) / 4]
  const x = Math.min(...xs) - pad
  const y = Math.min(...ys) - pad
  return { ...layer, x, y, width: Math.max(...xs) + pad - x, height: Math.max(...ys) + pad - y, rotation: 0 }
}

/** The quadratic curve's control point: off the middle of the line, sideways by `bend` × half its length. */
export function arrowControl(layer: Pick<ArrowLayer, "from" | "to" | "bend">): Point {
  const mx = (layer.from.x + layer.to.x) / 2
  const my = (layer.from.y + layer.to.y) / 2
  const dx = layer.to.x - layer.from.x
  const dy = layer.to.y - layer.from.y
  return { x: mx - dy * layer.bend * 0.5, y: my + dx * layer.bend * 0.5 }
}

/* ------------------------------------------------------- layer operations */

export const findLayer = (doc: DesignDocument, id: string | null) => (id ? doc.layers.find((layer) => layer.id === id) : undefined)

export function updateLayer(doc: DesignDocument, id: string, patch: Partial<Layer>): DesignDocument {
  return {
    ...doc,
    layers: doc.layers.map((layer) => {
      if (layer.id !== id) return layer
      const next = { ...layer, ...patch } as Layer
      return next.type === "arrow" ? arrowBox(next) : next
    }),
  }
}

export function addLayer(doc: DesignDocument, layer: Layer): DesignDocument {
  return { ...doc, layers: [...doc.layers, layer] }
}

export function removeLayer(doc: DesignDocument, id: string): DesignDocument {
  return dropUnusedAssets({ ...doc, layers: doc.layers.filter((layer) => layer.id !== id) })
}

/** Moves a layer by (dx, dy). Arrows move both ends. */
export function moveLayer(layer: Layer, dx: number, dy: number): Layer {
  if (layer.type === "arrow") return arrowBox({ ...layer, from: { x: layer.from.x + dx, y: layer.from.y + dy }, to: { x: layer.to.x + dx, y: layer.to.y + dy } })
  return { ...layer, x: layer.x + dx, y: layer.y + dy }
}

export function duplicateLayer(doc: DesignDocument, id: string): { doc: DesignDocument; id: string | null } {
  const index = doc.layers.findIndex((layer) => layer.id === id)
  if (index < 0) return { doc, id: null }
  const offset = Math.round(Math.min(doc.width, doc.height) * 0.02)
  const copy = { ...moveLayer(doc.layers[index], offset, offset), id: newId() } as Layer
  const layers = [...doc.layers]
  layers.splice(index + 1, 0, copy)
  return { doc: { ...doc, layers }, id: copy.id }
}

export type Reorder = "front" | "forward" | "backward" | "back"

/** Z-order: to the front, one step up, one step down, to the back. */
export function reorderLayer(doc: DesignDocument, id: string, to: Reorder): DesignDocument {
  const index = doc.layers.findIndex((layer) => layer.id === id)
  if (index < 0) return doc
  const layers = [...doc.layers]
  const [layer] = layers.splice(index, 1)
  const target = to === "front" ? layers.length : to === "back" ? 0 : to === "forward" ? Math.min(layers.length, index + 1) : Math.max(0, index - 1)
  layers.splice(target, 0, layer)
  return layers.every((item, at) => item === doc.layers[at]) ? doc : { ...doc, layers }
}

/** Centres a layer on the canvas, horizontally, vertically or both. */
export function centreLayer(doc: DesignDocument, id: string, axis: "x" | "y" | "both"): DesignDocument {
  const layer = findLayer(doc, id)
  if (!layer) return doc
  const dx = axis === "y" ? 0 : doc.width / 2 - (layer.x + layer.width / 2)
  const dy = axis === "x" ? 0 : doc.height / 2 - (layer.y + layer.height / 2)
  return { ...doc, layers: doc.layers.map((item) => (item.id === id ? moveLayer(item, Math.round(dx), Math.round(dy)) : item)) }
}

/* ------------------------------------------------------------ the canvas */

/**
 * Changes the canvas size. Layers keep their place relative to the canvas (scaled by the smaller change, centred
 * in the larger), so a design moved from a post to a story stays together.
 */
export function resizeCanvas(doc: DesignDocument, width: number, height: number, preset = "custom"): DesignDocument {
  const w = clampSide(width)
  const h = clampSide(height)
  if (w === doc.width && h === doc.height) return doc.preset === preset ? doc : { ...doc, preset }
  const scale = Math.min(w / doc.width, h / doc.height)
  const shiftX = (w - doc.width * scale) / 2
  const shiftY = (h - doc.height * scale) / 2
  const map = (point: Point) => ({ x: Math.round(point.x * scale + shiftX), y: Math.round(point.y * scale + shiftY) })
  const layers = doc.layers.map((layer): Layer => {
    if (layer.type === "arrow") return arrowBox({ ...layer, from: map(layer.from), to: map(layer.to), strokeWidth: Math.max(1, Math.round(layer.strokeWidth * scale)) })
    const at = map(layer)
    const scaled = { ...layer, x: at.x, y: at.y, width: Math.max(4, Math.round(layer.width * scale)), height: Math.max(4, Math.round(layer.height * scale)) }
    if (scaled.type === "text") return { ...scaled, size: Math.max(6, Math.round(scaled.size * scale)) }
    if (scaled.type === "shape") return { ...scaled, strokeWidth: Math.max(1, Math.round(scaled.strokeWidth * scale)), radius: Math.round(scaled.radius * scale) }
    if (scaled.type === "image") return { ...scaled, radius: Math.round(scaled.radius * scale) }
    return scaled
  })
  return { ...doc, width: w, height: h, preset, layers }
}

/* ---------------------------------------------------------------- shots */

export function addShot(doc: DesignDocument, assetId: string, info: AssetInfo): DesignDocument {
  const shot: Shot = { id: newId("shot"), assetId, address: "", crop: null }
  const shots = doc.shots.length >= MAX_SHOTS ? [...doc.shots.slice(0, MAX_SHOTS - 1), shot] : [...doc.shots, shot]
  return dropUnusedAssets({ ...doc, hero: "shots", shots, assets: { ...doc.assets, [assetId]: info } })
}

export function replaceShot(doc: DesignDocument, shotId: string, assetId: string, info: AssetInfo): DesignDocument {
  const shots = doc.shots.map((shot) => (shot.id === shotId ? { ...shot, assetId, crop: null } : shot))
  return dropUnusedAssets({ ...doc, shots, assets: { ...doc.assets, [assetId]: info } })
}

export function removeShot(doc: DesignDocument, shotId: string): DesignDocument {
  return dropUnusedAssets({ ...doc, shots: doc.shots.filter((shot) => shot.id !== shotId) })
}

export function updateShot(doc: DesignDocument, shotId: string, patch: Partial<Shot>): DesignDocument {
  return { ...doc, shots: doc.shots.map((shot) => (shot.id === shotId ? { ...shot, ...patch } : shot)) }
}

/** The picture size a shot shows: its crop, or the whole picture. */
export function shotSize(doc: DesignDocument, shot: Shot) {
  if (shot.crop) return { width: shot.crop.width, height: shot.crop.height }
  const info = doc.assets[shot.assetId]
  return { width: info?.width ?? 1600, height: info?.height ?? 1000 }
}

/** Insets in % (top, right, bottom, left) to a crop in the picture's pixels; null when nothing is cut. */
export function cropFromInsets(info: { width: number; height: number }, insets: { top: number; right: number; bottom: number; left: number }): Rect | null {
  const t = clamp(insets.top, 0, 45)
  const r = clamp(insets.right, 0, 45)
  const b = clamp(insets.bottom, 0, 45)
  const l = clamp(insets.left, 0, 45)
  if (t + r + b + l === 0) return null
  const x = Math.round((info.width * l) / 100)
  const y = Math.round((info.height * t) / 100)
  return { x, y, width: Math.max(1, Math.round(info.width * (1 - (l + r) / 100))), height: Math.max(1, Math.round(info.height * (1 - (t + b) / 100))) }
}

export function insetsFromCrop(info: { width: number; height: number }, crop: Rect | null) {
  if (!crop) return { top: 0, right: 0, bottom: 0, left: 0 }
  const pct = (value: number, of: number) => Math.round((value / of) * 1000) / 10
  return { top: pct(crop.y, info.height), left: pct(crop.x, info.width), right: pct(info.width - crop.x - crop.width, info.width), bottom: pct(info.height - crop.y - crop.height, info.height) }
}

/* ---------------------------------------------------------------- assets */

/** The asset ids a design uses: screenshots, image layers and an image background. */
export function usedAssets(doc: DesignDocument): string[] {
  const ids = new Set<string>()
  for (const shot of doc.shots) ids.add(shot.assetId)
  for (const layer of doc.layers) if (layer.type === "image") ids.add(layer.assetId)
  if (doc.background.kind === "image") ids.add(doc.background.assetId)
  return [...ids].filter((id) => doc.assets[id])
}

/** Forgets asset records nothing uses any more. */
export function dropUnusedAssets(doc: DesignDocument): DesignDocument {
  const used = new Set<string>()
  for (const shot of doc.shots) used.add(shot.assetId)
  for (const layer of doc.layers) if (layer.type === "image") used.add(layer.assetId)
  if (doc.background.kind === "image") used.add(doc.background.assetId)
  const keys = Object.keys(doc.assets)
  if (keys.every((key) => used.has(key))) return doc
  return { ...doc, assets: Object.fromEntries(keys.filter((key) => used.has(key)).map((key) => [key, doc.assets[key]])) }
}

/** Whether the design has anything on it beyond the background. */
export const isEmptyDesign = (doc: DesignDocument) => doc.layers.length === 0 && (doc.hero === "none" || (doc.hero === "shots" && doc.shots.length === 0))

export const LAYER_LABEL: Record<LayerType, string> = { text: "Text", image: "Image", shape: "Shape", highlight: "Highlight", redact: "Blur", arrow: "Arrow" }
