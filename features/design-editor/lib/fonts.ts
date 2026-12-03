/**
 * The editor's fonts, all bundled with the site through Fontsource (OFL; never fetched from Google at runtime). A canvas
 * silently falls back to another font when one isn't loaded yet, so the editor waits for every font a design uses
 * before measuring and exporting, and redraws once they arrive.
 */

import "@fontsource-variable/inter/wght.css"
import "@fontsource-variable/geist/wght.css"
import "@fontsource-variable/jetbrains-mono/wght.css"
import "@fontsource/instrument-serif/latin-400.css"
import "@fontsource/caveat/latin-400.css"
import "@fontsource/caveat/latin-700.css"

import type { DesignDocument, TextLayer } from "../model/document.ts"
import { canvasFont } from "../model/text.ts"

export const CODE_FAMILY = "\"JetBrains Mono Variable\", ui-monospace, monospace"

const sample = (layer: TextLayer) => layer.text.slice(0, 200) || "A"

/** Every font the design uses (text layers, and the code card's monospace). Resolves even if one fails. */
export async function loadFonts(doc: DesignDocument) {
  const loads = doc.layers.filter((layer): layer is TextLayer => layer.type === "text").map((layer) => document.fonts.load(canvasFont(layer), sample(layer)).catch(() => []))
  if (doc.hero === "code") {
    loads.push(document.fonts.load(`400 ${doc.code.fontSize}px ${CODE_FAMILY}`).catch(() => []))
    loads.push(document.fonts.load(`700 ${doc.code.fontSize}px ${CODE_FAMILY}`).catch(() => []))
  }
  await Promise.all(loads)
}

/** Whether every font the design uses is ready, so nothing needs measuring again. */
export function fontsReady(doc: DesignDocument) {
  const texts = doc.layers.filter((layer): layer is TextLayer => layer.type === "text")
  if (!texts.every((layer) => document.fonts.check(canvasFont(layer), sample(layer)))) return false
  return doc.hero !== "code" || document.fonts.check(`400 ${doc.code.fontSize}px ${CODE_FAMILY}`)
}
