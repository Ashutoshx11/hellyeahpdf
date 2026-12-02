/**
 * Makes sure a text layer's font is ready before the canvas draws with it (a canvas silently falls back to
 * another font otherwise, and the export would differ from the screen).
 */

import "@fontsource/caveat/latin-400.css"
import "@fontsource/caveat/latin-700.css"
import "@fontsource/dancing-script/latin-400.css"
import "@fontsource/dancing-script/latin-700.css"

import type { EditorDocument, TextLayer } from "../model/document.ts"
import { canvasFont, fontChoice, textHeight } from "../model/text.ts"

const registered = new Map<string, Promise<void>>()
/** Fonts whose files have been added to the page (FontFaceSet.check can't tell about fonts it hasn't seen). */
const added = new Set<string>()

/** Registers this site's copy of a font (DejaVu, Noto Devanagari) once. */
function register(layer: Pick<TextLayer, "font" | "fontWeight">) {
  const font = fontChoice(layer.font)
  if (!font.files || !font.family) return Promise.resolve()
  const key = `${font.family}:${layer.fontWeight}`
  let ready = registered.get(key)
  if (!ready) {
    const face = new FontFace(font.family, `url(${font.files[layer.fontWeight]})`, { weight: String(layer.fontWeight) })
    ready = face.load().then((loaded) => { document.fonts.add(loaded); added.add(key) }).catch(() => { registered.delete(key) })
    registered.set(key, ready)
  }
  return ready
}

/** Loads every font the document's text uses. Resolves even if one fails (the canvas then uses a fallback). */
export async function loadFonts(doc: EditorDocument) {
  const texts = doc.layers.filter((layer): layer is TextLayer => layer.type === "text")
  await Promise.all(texts.map(async (layer) => {
    await register(layer)
    await document.fonts.load(canvasFont(layer), layer.text || "A").catch(() => undefined)
  }))
}

/** Whether every font the document uses is already loaded, so nothing needs re-measuring. */
export function fontsReady(doc: EditorDocument) {
  return doc.layers.every((layer) => {
    if (layer.type !== "text") return true
    const font = fontChoice(layer.font)
    if (font.files && !added.has(`${font.family}:${layer.fontWeight}`)) return false
    return document.fonts.check(canvasFont(layer), layer.text || "A")
  })
}

let measurer: CanvasRenderingContext2D | null = null

/** The height a text layer needs for its wrapped text, measured with its font. */
export function measuredTextHeight(layer: TextLayer) {
  measurer ??= document.createElement("canvas").getContext("2d")
  if (!measurer) return layer.height
  measurer.font = canvasFont(layer)
  const context = measurer
  return textHeight(layer, (text) => context.measureText(text).width)
}

/** Fits every text layer's height to its text; returns the same document when nothing changed. */
export function fitTextHeights(doc: EditorDocument): EditorDocument {
  let changed = false
  const layers = doc.layers.map((layer) => {
    if (layer.type !== "text") return layer
    const height = Math.round(measuredTextHeight(layer) * 100) / 100
    if (Math.abs(height - layer.height) < 0.01) return layer
    changed = true
    // Grows and shrinks from its top edge (in its own rotated frame), so the first line stays where it is.
    const shift = (height - layer.height) / 2
    const angle = (layer.rotation * Math.PI) / 180
    const cx = layer.x + layer.width / 2 - shift * Math.sin(angle)
    const cy = layer.y + layer.height / 2 + shift * Math.cos(angle)
    return { ...layer, height, x: cx - layer.width / 2, y: cy - height / 2 }
  })
  return changed ? { ...doc, layers } : doc
}
