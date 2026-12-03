/**
 * Draws a title card (model/titles.ts) filling the frame: the project's background or a solid colour, the title and
 * subtitle animated in, and everything fading out at the end. Used by the preview and the export alike.
 */

import { CAPTION_FONT_FAMILY } from "../../../lib/media/model/captions.ts"
import type { ScreenProject } from "../model/project.ts"
import { titleState, type LineState, type TitleCard } from "../model/titles.ts"
import { drawBackground, type Context2D, type Pictures } from "./draw.ts"

/** Splits text into lines no wider than `max` (and at the user's own line breaks). */
function wrap(context: Context2D, text: string, max: number) {
  const lines: string[] = []
  for (const paragraph of text.split("\n")) {
    let line = ""
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word
      if (line && context.measureText(next).width > max) { lines.push(line); line = word } else line = next
    }
    lines.push(line)
  }
  return lines
}

export function drawTitleCard(context: Context2D, doc: ScreenProject, pictures: Pictures, card: TitleCard, local: number, duration: number, width: number, height: number) {
  context.setTransform(1, 0, 0, 1, 0, 0)
  context.globalAlpha = 1
  if (card.background.kind === "solid") {
    context.fillStyle = card.background.color
    context.fillRect(0, 0, width, height)
  } else drawBackground(context, doc, pictures, width, height)

  const state = titleState(card.animation, local, duration)
  const unit = Math.min(width / 16, height / 9)
  const left = card.align === "left"
  const margin = width * 0.09
  const maxWidth = width - margin * 2
  const titleSize = Math.max(8, Math.round(unit * (card.role === "section" ? 0.72 : 0.82)))
  const subtitleSize = Math.max(6, Math.round(titleSize * 0.42))
  context.font = `700 ${titleSize}px ${CAPTION_FONT_FAMILY}`
  const titleLines = card.title.trim() ? wrap(context, card.title.trim(), maxWidth) : []
  context.font = `500 ${subtitleSize}px ${CAPTION_FONT_FAMILY}`
  const subtitleLines = card.subtitle.trim() ? wrap(context, card.subtitle.trim(), maxWidth) : []
  const titleLine = titleSize * 1.12
  const subtitleLine = subtitleSize * 1.35
  const gap = subtitleLines.length ? titleSize * 0.5 : 0
  const blockHeight = titleLines.length * titleLine + gap + subtitleLines.length * subtitleLine
  let y = (height - blockHeight) / 2
  const x = left ? margin : width / 2

  const draw = (lines: string[], size: number, weight: number, lineHeight: number, line: LineState, alpha: number) => {
    if (!lines.length || line.opacity <= 0) { y += lines.length * lineHeight; return }
    context.save()
    context.globalAlpha = Math.max(0, Math.min(1, line.opacity)) * alpha
    context.font = `${weight} ${size}px ${CAPTION_FONT_FAMILY}`
    context.textAlign = left ? "left" : "center"
    context.textBaseline = "middle"
    context.fillStyle = card.color
    context.shadowColor = "rgba(0, 0, 0, 0.28)"
    context.shadowBlur = size * 0.35
    context.shadowOffsetY = size * 0.06
    const top = y + line.offset * height
    const centreY = top + (lines.length * lineHeight) / 2
    context.translate(x, centreY)
    context.scale(line.scale, line.scale)
    context.translate(-x, -centreY)
    const widest = Math.max(...lines.map((text) => context.measureText(text).width))
    if (line.reveal < 1 && card.animation === "wipe") {
      const from = left ? x : x - widest / 2
      context.beginPath()
      context.rect(from - size, top - size, (widest + size * 2) * line.reveal, lines.length * lineHeight + size * 2)
      context.clip()
    }
    const total = lines.reduce((sum, text) => sum + text.length, 0)
    let shown = card.animation === "type" ? Math.ceil(total * line.reveal) : total
    lines.forEach((text, index) => {
      const visible = text.slice(0, Math.max(0, shown))
      shown -= text.length
      if (!visible) return
      // Typing fills each line from the left of where the finished line sits.
      const lineX = card.animation === "type" && !left ? x - context.measureText(text).width / 2 : x
      context.textAlign = card.animation === "type" ? "left" : left ? "left" : "center"
      context.fillText(visible, lineX, top + lineHeight * (index + 0.5))
    })
    context.restore()
    y += lines.length * lineHeight
  }

  draw(titleLines, titleSize, 700, titleLine, state.title, 1)
  if (subtitleLines.length) {
    // A short accent line between the title and the subtitle.
    const line = state.subtitle
    if (line.opacity > 0) {
      context.save()
      context.globalAlpha = Math.min(1, line.opacity) * 0.55
      context.fillStyle = card.color
      const accent = titleSize * 1.1 * Math.min(1, line.reveal)
      context.fillRect(left ? x : x - accent / 2, y + gap * 0.42, accent, Math.max(1, titleSize * 0.045))
      context.restore()
    }
    y += gap
    draw(subtitleLines, subtitleSize, 500, subtitleLine, state.subtitle, 0.86)
  }
  context.setTransform(1, 0, 0, 1, 0, 0)
  context.globalAlpha = 1
}
