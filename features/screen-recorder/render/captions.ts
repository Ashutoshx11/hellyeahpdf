/**
 * Burned-in captions for the Screen Recorder, drawn by render/draw.ts in the preview and in the export worker alike:
 * the look from model/captions-style.ts (font, size, colour, a box or an outline, top, bottom or anywhere, at most so
 * many lines), and optionally the word being said highlighted. Layout is plain maths over a `measure` function, so
 * it is unit tested without a canvas.
 */

import type { ScreenProject } from "../model/project.ts"
import { captionFontOf, captionGroups, captionLook, type CaptionGroup, type CaptionLook, type TimedWord } from "../model/captions-style.ts"

type Canvas2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
export type Measure = (text: string, font: string) => number

const LINE_HEIGHT = 1.25
const PAD_X = 0.45
const PAD_Y = 0.22
const EDGE = 0.06
const MAX_WIDTH = 0.9

export type PlacedWord = TimedWord & { x: number; width: number }
export type CaptionBlock = {
  font: string
  fontPx: number
  lines: { words: PlacedWord[]; baseline: number; width: number }[]
  /** The box behind the lines (drawn only with the "box" backdrop). */
  box: { x: number; y: number; width: number; height: number }
  outline: number
}

/** Wraps words into lines no wider than `maxWidth`. A word wider than a line goes on a line of its own. */
export function wrapWords(words: TimedWord[], maxWidth: number, font: string, measure: Measure): TimedWord[][] {
  const lines: TimedWord[][] = []
  let line: TimedWord[] = []
  for (const word of words) {
    const candidate = [...line, word].map((item) => item.text).join(" ")
    if (line.length && measure(candidate, font) > maxWidth) {
      lines.push(line)
      line = []
    }
    line.push(word)
  }
  if (line.length) lines.push(line)
  return lines
}

/** The lines on screen at `time`: a long group is shown `maxLines` lines at a time, each page while its words are said. */
export function pageAt(lines: TimedWord[][], maxLines: number, time: number): TimedWord[][] {
  const pages: TimedWord[][][] = []
  for (let index = 0; index < lines.length; index += maxLines) pages.push(lines.slice(index, index + maxLines))
  return pages.find((page) => time < page[page.length - 1].at(-1)!.end) ?? pages[pages.length - 1] ?? []
}

/** Where every word of the group's current page goes in a `width`×`height` frame. */
export function layoutCaptionBlock(group: CaptionGroup, look: CaptionLook, time: number, width: number, height: number, measure: Measure): CaptionBlock | null {
  const fontPx = Math.max(6, Math.round(look.fontSize * height))
  const font = captionFontOf(look, fontPx)
  const padX = Math.round(fontPx * PAD_X)
  const padY = Math.round(fontPx * PAD_Y)
  const maxWidth = Math.max(fontPx, width * MAX_WIDTH - 2 * padX)
  const page = pageAt(wrapWords(group.words, maxWidth, font, measure), look.maxLines, time)
  if (!page.length) return null
  const space = measure(" ", font)
  const lineHeight = Math.round(fontPx * LINE_HEIGHT)
  const widths = page.map((line) => measure(line.map((word) => word.text).join(" "), font))
  const boxWidth = Math.min(width, Math.max(...widths) + 2 * padX)
  const boxHeight = page.length * lineHeight + 2 * padY
  const edge = Math.round(height * EDGE)
  let top: number
  let centre = width / 2
  if (look.position === "top") top = edge
  else if (look.position === "bottom") top = height - edge - boxHeight
  else {
    top = Math.round(Math.min(Math.max(0, look.y * height - boxHeight / 2), Math.max(0, height - boxHeight)))
    centre = Math.min(Math.max(boxWidth / 2, look.x * width), width - boxWidth / 2)
  }
  const lines = page.map((line, index) => {
    let x = centre - widths[index] / 2
    const words = line.map((word) => {
      const wordWidth = measure(word.text, font)
      const placed = { ...word, x, width: wordWidth }
      x += wordWidth + space
      return placed
    })
    // The baseline sits about 0.35 em under the middle of its line for Latin text.
    return { words, width: widths[index], baseline: Math.round(top + padY + index * lineHeight + lineHeight / 2 + fontPx * 0.35) }
  })
  return {
    font, fontPx, lines,
    box: { x: Math.round(centre - boxWidth / 2), y: top, width: Math.round(boxWidth), height: boxHeight },
    outline: look.backdrop === "outline" ? Math.max(1, Math.round(fontPx * 0.14)) : 0,
  }
}

const groupsOf = new WeakMap<object, CaptionGroup[]>()

/** The group on screen at source time `time`, if any. */
export function groupAt(doc: Pick<ScreenProject, "trim" | "cuts" | "clips" | "transcript">, time: number): CaptionGroup | null {
  let groups = groupsOf.get(doc)
  if (!groups) groupsOf.set(doc, (groups = captionGroups(doc)))
  let found: CaptionGroup | null = null
  for (const group of groups) if (time >= group.start && time < group.end && (!found || group.start >= found.start)) found = group
  return found
}

function hexToRgba(hex: string, alpha: number) {
  const value = parseInt(hex.slice(1), 16)
  return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${alpha})`
}

/** Draws the captions on screen at source time `time` onto a `width`×`height` frame. Returns whether any were drawn. */
export function drawCaptions(context: Canvas2D, doc: ScreenProject, time: number, width: number, height: number) {
  const group = groupAt(doc, time)
  if (!group) return false
  const look = captionLook(doc)
  const measure: Measure = (text, font) => { context.font = font; return context.measureText(text).width }
  const block = layoutCaptionBlock(group, look, time, width, height, measure)
  if (!block) return false
  context.save()
  context.setTransform(1, 0, 0, 1, 0, 0)
  context.globalAlpha = 1
  if (look.backdrop === "box" && look.boxOpacity > 0) {
    context.fillStyle = hexToRgba(look.boxColor, look.boxOpacity)
    context.beginPath()
    context.roundRect(block.box.x, block.box.y, block.box.width, block.box.height, Math.round(block.fontPx * 0.22))
    context.fill()
  }
  context.font = block.font
  context.textAlign = "left"
  context.textBaseline = "alphabetic"
  if (look.backdrop === "none") {
    context.shadowColor = "rgba(0, 0, 0, 0.6)"
    context.shadowBlur = block.fontPx * 0.2
    context.shadowOffsetY = block.fontPx * 0.04
  }
  for (const line of block.lines) {
    for (const word of line.words) {
      if (block.outline) {
        context.strokeStyle = "rgba(0, 0, 0, 0.9)"
        context.lineWidth = block.outline
        context.lineJoin = "round"
        context.strokeText(word.text, word.x, line.baseline)
      }
      const said = look.highlight && time >= word.start && time < word.end
      context.fillStyle = said ? look.highlightColor : look.color
      context.fillText(word.text, word.x, line.baseline)
    }
  }
  context.restore()
  return true
}
