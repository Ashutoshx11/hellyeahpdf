/**
 * How a board looks: the colours for each theme and the board as an SVG document (for export). The screen draws the
 * same shapes with the same helpers, so an export looks like what's on screen.
 */

import { arrowPath, noteLayout, penPath, textLines, unionBounds, wrapNote, type Color, type Element, type Fill, type Rect } from "./board.ts"

export type Theme = "light" | "dark"

/** Ink and pen colours per theme: dark ink on a light board, light ink on a dark one. */
export const PALETTE: Record<Theme, Record<Color, string>> = {
  light: { ink: "#1e1e1e", gray: "#868e96", red: "#e03131", orange: "#e8590c", yellow: "#f08c00", green: "#2f9e44", blue: "#1971c2", violet: "#7048e8" },
  dark: { ink: "#ececec", gray: "#a1a1aa", red: "#ff6b6b", orange: "#ff922b", yellow: "#fcc419", green: "#69db7c", blue: "#74c0fc", violet: "#b197fc" },
}

/** Sticky notes are paper: the same pastel and dark text in both themes. */
export const NOTE_PAPER: Record<Color, string> = {
  ink: "#e9ecef", gray: "#dee2e6", red: "#ffc9c9", orange: "#ffd8a8", yellow: "#ffec99", green: "#b2f2bb", blue: "#a5d8ff", violet: "#d0bfff",
}
export const NOTE_TEXT = "#1e1e1e"

export const BOARD_BACKGROUND: Record<Theme, string> = { light: "#ffffff", dark: "#121212" }
export const FONT_FAMILY = "Inter, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif"

export function fillFor(fill: Fill, color: string) {
  return fill === "solid" ? color : fill === "tint" ? `${color}2e` : "none"
}

/** Where line `index` of a text block sits (its baseline), from the block's top. */
export function baseline(size: number, index: number) {
  return size * 0.93 + index * size * noteLayout.lineHeight
}

const escape = (text: string) => text.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!)
const n = (value: number) => Math.round(value * 100) / 100

function textSvg(lines: string[], x: number, y: number, size: number, fill: string) {
  const spans = lines.map((line, index) => `<tspan x="${n(x)}" y="${n(y + baseline(size, index))}">${escape(line) || " "}</tspan>`).join("")
  return `<text font-family="${escape(FONT_FAMILY)}" font-size="${size}" fill="${fill}" xml:space="preserve">${spans}</text>`
}

/** Draws a pen stroke as a filled ink outline; without one, strokes are drawn along their points. */
export type InkOutline = (points: readonly number[], width: number) => string

export function elementSvg(element: Element, theme: Theme, ink?: InkOutline) {
  const color = PALETTE[theme][element.color]
  const stroke = (width: number) => `stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"`
  switch (element.type) {
    case "pen":
      return ink
        ? `<path d="${ink(element.points, element.width)}" fill="${color}"/>`
        : `<path d="${penPath(element.points)}" fill="none" ${stroke(element.width)}/>`
    case "line":
      return `<path d="M${n(element.x1)} ${n(element.y1)}L${n(element.x2)} ${n(element.y2)}" fill="none" ${stroke(element.width)}/>`
    case "arrow":
      return `<path d="${arrowPath(element)}" fill="none" ${stroke(element.width)}/>`
    case "rect":
      return `<rect x="${n(element.x)}" y="${n(element.y)}" width="${n(element.w)}" height="${n(element.h)}" rx="3" fill="${fillFor(element.fill, color)}" ${stroke(element.width)}/>`
    case "ellipse":
      return `<ellipse cx="${n(element.x + element.w / 2)}" cy="${n(element.y + element.h / 2)}" rx="${n(element.w / 2)}" ry="${n(element.h / 2)}" fill="${fillFor(element.fill, color)}" ${stroke(element.width)}/>`
    case "text":
      return textSvg(textLines(element.text), element.x, element.y, element.size, color)
    case "note": {
      const pad = noteLayout.padding
      return `<g><rect x="${n(element.x)}" y="${n(element.y)}" width="${n(element.w)}" height="${n(element.h)}" rx="6" fill="${NOTE_PAPER[element.color]}"/>`
        + `${textSvg(wrapNote(element), element.x + pad, element.y + pad, element.size, NOTE_TEXT)}</g>`
    }
  }
}

/** The elements as a standalone SVG, cropped to what's drawn plus `padding`. Null when there's nothing to export. */
export function boardSvg(elements: readonly Element[], theme: Theme, { padding = 32, background = true, ink }: { padding?: number; background?: boolean; ink?: InkOutline } = {}): { svg: string; box: Rect } | null {
  const area = unionBounds(elements)
  if (!area) return null
  const box = { x: area.x - padding, y: area.y - padding, w: Math.max(1, area.w + padding * 2), h: Math.max(1, area.h + padding * 2) }
  const body = elements.map((element) => elementSvg(element, theme, ink)).join("")
  const fill = background ? `<rect x="${n(box.x)}" y="${n(box.y)}" width="${n(box.w)}" height="${n(box.h)}" fill="${BOARD_BACKGROUND[theme]}"/>` : ""
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.ceil(box.w)}" height="${Math.ceil(box.h)}" viewBox="${n(box.x)} ${n(box.y)} ${n(box.w)} ${n(box.h)}">${fill}${body}</svg>`
  return { svg, box }
}
