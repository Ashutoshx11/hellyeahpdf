/**
 * Fonts and text layout for text layers. Every font is bundled with the site (OFL), registered by the editor's chunk
 * and loaded before drawing, so the export uses the same letters as the screen. Measuring is passed in, so the same
 * wrapping runs on the canvas, for export and in Node tests.
 */

import type { FontId, TextLayer } from "./document.ts"

export type FontChoice = { id: FontId; label: string; family: string; stack: string; weights: number[] }

export const FONTS: FontChoice[] = [
  { id: "inter", label: "Inter", family: "Inter Variable", stack: "\"Inter Variable\", system-ui, sans-serif", weights: [400, 500, 600, 700, 800] },
  { id: "geist", label: "Geist", family: "Geist Variable", stack: "\"Geist Variable\", system-ui, sans-serif", weights: [400, 500, 600, 700, 800] },
  { id: "serif", label: "Instrument Serif", family: "Instrument Serif", stack: "\"Instrument Serif\", Georgia, serif", weights: [400] },
  { id: "mono", label: "JetBrains Mono", family: "JetBrains Mono Variable", stack: "\"JetBrains Mono Variable\", ui-monospace, monospace", weights: [400, 500, 700, 800] },
  { id: "hand", label: "Caveat", family: "Caveat", stack: "Caveat, cursive", weights: [400, 700] },
  { id: "system", label: "System", family: "", stack: "system-ui, -apple-system, \"Segoe UI\", Roboto, sans-serif", weights: [400, 500, 600, 700, 800] },
]

export const fontChoice = (id: FontId) => FONTS.find((font) => font.id === id) ?? FONTS[0]
export const isFontId = (id: unknown): id is FontId => FONTS.some((font) => font.id === id)

/** The nearest weight the font has. */
export function fontWeight(id: FontId, weight: number) {
  const { weights } = fontChoice(id)
  return weights.reduce((best, item) => (Math.abs(item - weight) < Math.abs(best - weight) ? item : best), weights[0])
}

/** The canvas `font` shorthand for a text layer. */
export function canvasFont(layer: Pick<TextLayer, "font" | "size" | "weight">) {
  return `${fontWeight(layer.font, layer.weight)} ${layer.size}px ${fontChoice(layer.font).stack}`
}

/**
 * Splits text into lines no wider than `maxWidth`: explicit line breaks first, then words. A word longer than the
 * line is broken by characters so nothing spills out of the box.
 */
export function wrapText(text: string, maxWidth: number, measure: (text: string) => number): string[] {
  const lines: string[] = []
  const split = (run: string) => {
    let piece = ""
    for (const char of Array.from(run)) {
      if (piece && measure(piece + char) > maxWidth) {
        lines.push(piece)
        piece = char
      } else piece += char
    }
    return piece
  }
  for (const paragraph of text.split(/\r?\n/)) {
    let line = ""
    for (const token of paragraph.split(/(\s+)/).filter(Boolean)) {
      const space = /^\s+$/.test(token)
      if (!line) {
        line = space ? "" : token
      } else if (space || measure(line + token) <= maxWidth) {
        line += token
        continue
      } else {
        lines.push(line.trimEnd())
        line = token
      }
      if (measure(line) > maxWidth) line = split(line)
    }
    lines.push(line.trimEnd())
  }
  return lines
}

export const lineAdvance = (layer: Pick<TextLayer, "size" | "lineHeight">) => layer.size * layer.lineHeight

/** Space a text layer's rounded fill adds around the letters. */
export const fillPadding = (layer: Pick<TextLayer, "size" | "fill">) => (layer.fill ? layer.size * 0.35 : 0)

/** The box height that fits the wrapped text (and its fill). */
export function textHeight(layer: Pick<TextLayer, "text" | "width" | "size" | "lineHeight" | "fill">, measure: (text: string) => number) {
  const pad = fillPadding(layer)
  return Math.max(1, wrapText(layer.text, Math.max(1, layer.width - pad * 2), measure).length * lineAdvance(layer) + pad * 2)
}
