/**
 * Text layout for text layers: the font list and word wrapping. Measuring is passed in, so the same code
 * lays out text for the canvas, for export, and in Node tests with a fake measure.
 */

import type { FontId, TextLayer } from "./document.ts"

/**
 * Versions of the font files the build copies into public/fonts (scripts/sync-font-assets.mjs). A unit test
 * checks them against the installed packages.
 */
export const DEJAVU_VERSION = "2.37.3"
export const NOTO_DEVANAGARI_VERSION = "0.4.2"

export type FontChoice = {
  id: FontId
  label: string
  /** The CSS font-family list the canvas draws with. */
  stack: string
  /** Files this site serves for the font, loaded with FontFace before drawing. System fonts have none. */
  files?: { 400: string; 700: string }
  /** The family name the files are registered under. */
  family?: string
}

export const FONTS: FontChoice[] = [
  { id: "sans", label: "Sans (system)", stack: "Arial, Helvetica, sans-serif" },
  { id: "serif", label: "Serif (system)", stack: "Georgia, \"Times New Roman\", serif" },
  { id: "mono", label: "Monospace (system)", stack: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" },
  { id: "dejavu", label: "DejaVu Sans", family: "HY DejaVu Sans", stack: "\"HY DejaVu Sans\", sans-serif", files: { 400: `/fonts/dejavu/${DEJAVU_VERSION}/DejaVuSans.ttf`, 700: `/fonts/dejavu/${DEJAVU_VERSION}/DejaVuSans-Bold.ttf` } },
  { id: "devanagari", label: "Noto Sans Devanagari (Hindi)", family: "HY Noto Sans Devanagari", stack: "\"HY Noto Sans Devanagari\", sans-serif", files: { 400: `/fonts/noto-devanagari/${NOTO_DEVANAGARI_VERSION}/NotoSansDevanagari-Regular.ttf`, 700: `/fonts/noto-devanagari/${NOTO_DEVANAGARI_VERSION}/NotoSansDevanagari-Bold.ttf` } },
  // Bundled through @fontsource CSS in the editor's chunk.
  { id: "caveat", label: "Caveat (handwritten)", family: "Caveat", stack: "Caveat, cursive" },
  { id: "dancing", label: "Dancing Script", family: "Dancing Script", stack: "\"Dancing Script\", cursive" },
]

export function fontChoice(id: FontId): FontChoice {
  return FONTS.find((font) => font.id === id) ?? FONTS[0]
}

/** The canvas `font` shorthand for a text layer. */
export function canvasFont(layer: Pick<TextLayer, "font" | "fontSize" | "fontWeight">) {
  return `${layer.fontWeight} ${layer.fontSize}px ${fontChoice(layer.font).stack}`
}

/**
 * Splits text into lines no wider than `maxWidth`: explicit line breaks first, then words. A word longer
 * than the line is broken by characters so nothing spills out of the box.
 */
export function wrapText(text: string, maxWidth: number, measure: (text: string) => number): string[] {
  const lines: string[] = []
  // Breaks a run wider than the box by characters, keeping the last piece open for more words.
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

export function lineAdvance(layer: Pick<TextLayer, "fontSize" | "lineHeight">) {
  return layer.fontSize * layer.lineHeight
}

/** The box height that fits the wrapped text. */
export function textHeight(layer: Pick<TextLayer, "text" | "width" | "fontSize" | "lineHeight">, measure: (text: string) => number) {
  return Math.max(1, wrapText(layer.text, layer.width, measure).length * lineAdvance(layer))
}
