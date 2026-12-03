/**
 * Captions burned into a video: which cue shows at a time, and where each line and its box go in the frame.
 * Plain data and maths. Text is measured by a function passed in (the canvas's `measureText` in the worker, a fake
 * in tests), so the layout is the same wherever it runs. An edit job carries a `CaptionOverlay`; the WebCodecs
 * renderer draws it onto each frame with `paintCaption`.
 */

/** Seconds of the source video (before any range or speed change). */
export type CaptionCue = { start: number; end: number; text: string }

export type CaptionStyle = {
  /** Text height as a share of the frame's height: 0.02–0.15. */
  fontSize: number
  /** `#rrggbb`. */
  color: string
  /** A dark box behind the text; without it the text gets a dark outline. */
  background: boolean
  position: "bottom" | "top"
}

export type CaptionOverlay = { kind: "captions"; cues: CaptionCue[]; style: CaptionStyle }

export const CAPTION_FONT_SIZE = { min: 0.02, max: 0.15, default: 0.055 } as const
export const DEFAULT_CAPTION_STYLE: CaptionStyle = { fontSize: CAPTION_FONT_SIZE.default, color: "#ffffff", background: true, position: "bottom" }
/** The box behind the text: black at this opacity. */
export const CAPTION_BOX_ALPHA = 0.78
export const CAPTION_FONT_FAMILY = "Arial, Helvetica, \"DejaVu Sans\", \"Liberation Sans\", sans-serif"
export const CAPTION_FONT_WEIGHT = 600

/** Gaps, as shares of the font size or the frame. */
const LINE_HEIGHT = 1.25
const PAD_X = 0.45
const PAD_Y = 0.22
const EDGE = 0.06
const MAX_WIDTH = 0.9

export type Rect = { x: number; y: number; width: number; height: number }

export type CaptionLine = { text: string; x: number; baseline: number; width: number }

export type CaptionLayout = {
  font: string
  fontPx: number
  lines: CaptionLine[]
  /** The box behind every line, or null when the style has none. */
  box: Rect | null
  /** Outline width around the text when there's no box. */
  outline: number
}

/** Measures `text` drawn in `font` (a CSS font shorthand), in pixels. */
export type Measure = (text: string, font: string) => number

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

/** A style with every field checked: a size in range, a `#rrggbb` colour, a known position. */
export function cleanCaptionStyle(style: Partial<CaptionStyle> | undefined): CaptionStyle {
  const fontSize = Number.isFinite(style?.fontSize) ? clamp(style!.fontSize!, CAPTION_FONT_SIZE.min, CAPTION_FONT_SIZE.max) : CAPTION_FONT_SIZE.default
  const color = typeof style?.color === "string" && /^#[0-9a-f]{6}$/i.test(style.color) ? style.color.toLowerCase() : DEFAULT_CAPTION_STYLE.color
  return { fontSize, color, background: style?.background ?? DEFAULT_CAPTION_STYLE.background, position: style?.position === "top" ? "top" : "bottom" }
}

/**
 * The cue on screen at `time`: start inclusive, end exclusive, so back-to-back cues never overlap. If cues overlap
 * anyway, the one that started last wins.
 */
export function captionAt(cues: CaptionCue[], time: number): CaptionCue | null {
  let found: CaptionCue | null = null
  for (const cue of cues) if (time >= cue.start && time < cue.end && cue.text.trim() && (!found || cue.start >= found.start)) found = cue
  return found
}

/** Cues sorted, with empty or zero-length ones dropped: what an overlay should carry. */
export function captionCues(cues: CaptionCue[]): CaptionCue[] {
  return cues
    .filter((cue) => Number.isFinite(cue.start) && Number.isFinite(cue.end) && cue.end > cue.start && cue.text.trim())
    .map((cue) => ({ start: cue.start, end: cue.end, text: cue.text.trim() }))
    .sort((a, b) => a.start - b.start)
}

/**
 * Wraps text to `maxWidth` pixels. Line breaks in the text are kept; words go on the line while they fit; a word
 * wider than a line on its own is broken between characters.
 */
export function wrapCaption(text: string, maxWidth: number, font: string, measure: Measure): string[] {
  const lines: string[] = []
  for (const paragraph of text.split(/\r?\n/)) {
    const words = paragraph.split(/\s+/).filter(Boolean)
    let line = ""
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word
      if (measure(candidate, font) <= maxWidth) {
        line = candidate
        continue
      }
      if (line) lines.push(line)
      line = ""
      if (measure(word, font) <= maxWidth) {
        line = word
        continue
      }
      // One word wider than the frame: break it where it overflows.
      let piece = ""
      for (const char of word) {
        if (piece && measure(piece + char, font) > maxWidth) {
          lines.push(piece)
          piece = ""
        }
        piece += char
      }
      line = piece
    }
    if (line) lines.push(line)
  }
  return lines
}

export const captionFont = (px: number) => `${CAPTION_FONT_WEIGHT} ${px}px ${CAPTION_FONT_FAMILY}`

/**
 * Where a caption goes in a `frame` of this size: lines centred across, wrapped to 90% of the width, the block
 * 6% of the height from the bottom (or top) edge, inside a box padded around the widest line.
 */
export function layoutCaption(text: string, style: CaptionStyle, frame: { width: number; height: number }, measure: Measure): CaptionLayout | null {
  const fontPx = Math.max(6, Math.round(style.fontSize * frame.height))
  const font = captionFont(fontPx)
  const padX = Math.round(fontPx * PAD_X)
  const padY = Math.round(fontPx * PAD_Y)
  const maxWidth = Math.max(fontPx, frame.width * MAX_WIDTH - (style.background ? 2 * padX : 0))
  const wrapped = wrapCaption(text, maxWidth, font, measure)
  if (!wrapped.length) return null
  const lineHeight = Math.round(fontPx * LINE_HEIGHT)
  const blockHeight = wrapped.length * lineHeight
  const edge = Math.round(frame.height * EDGE)
  const boxHeight = blockHeight + 2 * padY
  const boxTop = style.position === "top" ? edge : frame.height - edge - boxHeight
  const widths = wrapped.map((line) => Math.min(maxWidth, measure(line, font)))
  const widest = Math.max(...widths)
  // The baseline sits a little under the middle of the line: about 0.35 em below it for Latin text.
  const lines = wrapped.map((line, index) => ({
    text: line,
    width: widths[index],
    x: frame.width / 2,
    baseline: Math.round(boxTop + padY + index * lineHeight + lineHeight / 2 + fontPx * 0.35),
  }))
  const boxWidth = Math.min(frame.width, widest + 2 * padX)
  const box = style.background ? { x: Math.round((frame.width - boxWidth) / 2), y: boxTop, width: Math.round(boxWidth), height: boxHeight } : null
  return { font, fontPx, lines, box, outline: style.background ? 0 : Math.max(1, Math.round(fontPx * 0.14)) }
}

/** The parts of a 2D canvas context a caption is drawn with (a page canvas or an OffscreenCanvas). */
export type CaptionContext = {
  font: string
  fillStyle: string | CanvasGradient | CanvasPattern
  strokeStyle: string | CanvasGradient | CanvasPattern
  lineWidth: number
  lineJoin: CanvasLineJoin
  textAlign: CanvasTextAlign
  textBaseline: CanvasTextBaseline
  measureText(text: string): { width: number }
  fillRect(x: number, y: number, width: number, height: number): void
  fillText(text: string, x: number, y: number, maxWidth?: number): void
  strokeText(text: string, x: number, y: number, maxWidth?: number): void
  save(): void
  restore(): void
}

/** A Measure that uses a canvas context. */
export const canvasMeasure = (context: CaptionContext): Measure => (text, font) => {
  context.font = font
  return context.measureText(text).width
}

/** Draws the caption on screen at `time` (source seconds) onto a frame of this size. Returns whether one was drawn. */
export function paintCaption(context: CaptionContext, overlay: CaptionOverlay, time: number, frame: { width: number; height: number }) {
  const cue = captionAt(overlay.cues, time)
  if (!cue) return false
  const style = cleanCaptionStyle(overlay.style)
  const layout = layoutCaption(cue.text, style, frame, canvasMeasure(context))
  if (!layout) return false
  context.save()
  if (layout.box) {
    context.fillStyle = `rgba(0, 0, 0, ${CAPTION_BOX_ALPHA})`
    context.fillRect(layout.box.x, layout.box.y, layout.box.width, layout.box.height)
  }
  context.font = layout.font
  context.textAlign = "center"
  context.textBaseline = "alphabetic"
  for (const line of layout.lines) {
    if (layout.outline) {
      context.strokeStyle = "rgba(0, 0, 0, 0.9)"
      context.lineWidth = layout.outline
      context.lineJoin = "round"
      context.strokeText(line.text, line.x, line.baseline)
    }
    context.fillStyle = style.color
    context.fillText(line.text, line.x, line.baseline)
  }
  context.restore()
  return true
}
