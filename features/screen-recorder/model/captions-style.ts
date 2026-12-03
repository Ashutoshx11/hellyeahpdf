/**
 * How burned-in captions look in the Screen Recorder, and which text they show: the transcript's words (timed by
 * Whisper's phrases, words estimated within them) or a translation of it. Plain data and maths: render/captions.ts
 * draws it, the same way in the preview and in the export worker.
 *
 * Stored as `style.captions.look` beside the older `style.captions.style` (size, colour, box, top or bottom), which
 * is kept in step so a project still reads sensibly where the look isn't known. Projects without a look get one
 * made from that older style.
 */

import { CAPTION_FONT_FAMILY, CAPTION_FONT_SIZE, type CaptionCue, type CaptionStyle } from "../../../lib/media/model/captions.ts"
import { clamp, isHexColor, type ScreenProject, type Word } from "./project.ts"
import { segments, sourceToProgram } from "./timeline.ts"
import { wordIsCut } from "./transcript.ts"

export type CaptionFont = "sans" | "serif" | "mono" | "heavy"
export type CaptionBackdrop = "box" | "outline" | "none"
export type CaptionPosition = "bottom" | "top" | "custom"

export type CaptionLook = {
  position: CaptionPosition
  /** With a custom position: the middle of the caption block, fractions of the frame. */
  x: number
  y: number
  font: CaptionFont
  bold: boolean
  /** Text height as a share of the frame's height. */
  fontSize: number
  color: string
  backdrop: CaptionBackdrop
  boxColor: string
  /** 0–1. */
  boxOpacity: number
  /** At most this many lines on screen; a longer phrase is shown a page at a time. */
  maxLines: number
  /** Word by word: the word being said is drawn in `highlightColor` (word times are estimates). */
  highlight: boolean
  highlightColor: string
}

/**
 * A translation of the transcript, shown instead of it when `show` is on. One cue per Whisper phrase (or as Whisper
 * timed its translation), in source seconds; the text is editable.
 */
export type CaptionTranslation = {
  /** Language code of the text, such as "de". */
  language: string
  /** What made it, for the panel: "Whisper Tiny" or "Opus-MT en→de". */
  model: string
  cues: CaptionCue[]
  show: boolean
}

export const CAPTION_FONTS: { id: CaptionFont; name: string; family: string; weight: [number, number] }[] = [
  { id: "sans", name: "Sans", family: CAPTION_FONT_FAMILY, weight: [500, 700] },
  { id: "serif", name: "Serif", family: "Georgia, \"Times New Roman\", \"DejaVu Serif\", \"Liberation Serif\", serif", weight: [500, 700] },
  { id: "mono", name: "Mono", family: "\"Courier New\", \"DejaVu Sans Mono\", \"Liberation Mono\", monospace", weight: [500, 700] },
  { id: "heavy", name: "Heavy", family: "Impact, \"Arial Black\", \"Anton\", \"DejaVu Sans\", sans-serif", weight: [800, 900] },
]
export const MAX_CAPTION_LINES = 3

export const DEFAULT_CAPTION_LOOK: CaptionLook = {
  position: "bottom", x: 0.5, y: 0.85, font: "sans", bold: true, fontSize: 0.05, color: "#ffffff",
  backdrop: "box", boxColor: "#000000", boxOpacity: 0.78, maxLines: 2, highlight: false, highlightColor: "#facc15",
}

const unit = (value: unknown, fallback: number) => (typeof value === "number" && Number.isFinite(value) ? clamp(value, 0, 1) : fallback)

/** A look with every field checked, filled in from the older caption style where it's missing. */
export function cleanCaptionLook(raw: Partial<CaptionLook> | undefined, legacy?: CaptionStyle): CaptionLook {
  const base: CaptionLook = legacy
    ? { ...DEFAULT_CAPTION_LOOK, position: legacy.position, fontSize: legacy.fontSize, color: legacy.color, backdrop: legacy.background ? "box" : "outline" }
    : DEFAULT_CAPTION_LOOK
  const value = raw ?? {}
  return {
    position: value.position === "top" || value.position === "custom" || value.position === "bottom" ? value.position : base.position,
    x: unit(value.x, base.x),
    y: unit(value.y, base.y),
    font: CAPTION_FONTS.some((font) => font.id === value.font) ? value.font! : base.font,
    bold: typeof value.bold === "boolean" ? value.bold : base.bold,
    fontSize: typeof value.fontSize === "number" && Number.isFinite(value.fontSize) ? clamp(value.fontSize, CAPTION_FONT_SIZE.min, CAPTION_FONT_SIZE.max) : base.fontSize,
    color: isHexColor(value.color) ? value.color.toLowerCase() : base.color,
    backdrop: value.backdrop === "box" || value.backdrop === "outline" || value.backdrop === "none" ? value.backdrop : base.backdrop,
    boxColor: isHexColor(value.boxColor) ? value.boxColor.toLowerCase() : base.boxColor,
    boxOpacity: unit(value.boxOpacity, base.boxOpacity),
    maxLines: typeof value.maxLines === "number" && Number.isFinite(value.maxLines) ? clamp(Math.round(value.maxLines), 1, MAX_CAPTION_LINES) : base.maxLines,
    highlight: typeof value.highlight === "boolean" ? value.highlight : base.highlight,
    highlightColor: isHexColor(value.highlightColor) ? value.highlightColor.toLowerCase() : base.highlightColor,
  }
}

/** The look a project's captions have. */
export const captionLook = (doc: Pick<ScreenProject, "style">) => cleanCaptionLook(doc.style.captions.look, doc.style.captions.style)

/** The older style kept in step with a look. */
export const legacyCaptionStyle = (look: CaptionLook): CaptionStyle => ({ fontSize: look.fontSize, color: look.color, background: look.backdrop === "box", position: look.position === "top" ? "top" : "bottom" })

export const captionFontOf = (look: Pick<CaptionLook, "font" | "bold">, px: number) => {
  const font = CAPTION_FONTS.find((item) => item.id === look.font) ?? CAPTION_FONTS[0]
  return `${font.weight[look.bold ? 1 : 0]} ${Math.max(6, Math.round(px))}px ${font.family}`
}

/** A timed word on screen. Times are source seconds. */
export type TimedWord = { text: string; start: number; end: number }
/** Words shown together: one phrase of the transcript (the kept words between cuts), or one translated cue. */
export type CaptionGroup = { start: number; end: number; words: TimedWord[] }

/** Shares a cue's time out between its words by length (letters plus one), as the transcript's words are. */
export function estimateWords(cue: CaptionCue): TimedWord[] {
  const parts = cue.text.split(/\s+/).filter(Boolean)
  const weights = parts.map((part) => part.length + 1)
  const total = weights.reduce((sum, weight) => sum + weight, 0)
  let at = cue.start
  return parts.map((text, index) => {
    const end = index === parts.length - 1 ? cue.end : at + ((cue.end - cue.start) * weights[index]) / total
    const word = { text, start: at, end }
    at = end
    return word
  })
}

/** Whether the translation is what the captions show. */
export const showsTranslation = (doc: Pick<ScreenProject, "transcript">) => Boolean(doc.transcript?.translation?.show && doc.transcript.translation.cues.length)

/** The groups of words the burned-in captions show, in order. */
export function captionGroups(doc: Pick<ScreenProject, "trim" | "cuts" | "transcript">): CaptionGroup[] {
  const transcript = doc.transcript
  if (!transcript) return []
  if (showsTranslation(doc)) {
    return transcript.translation!.cues
      .filter((cue) => cue.text.trim() && cue.end > cue.start && !fullyCut(doc, cue))
      .map((cue) => ({ start: cue.start, end: cue.end, words: estimateWords(cue) }))
  }
  const groups: CaptionGroup[] = []
  let group: Word[] = []
  const flush = () => {
    if (group.length) groups.push({ start: group[0].start, end: group[group.length - 1].end, words: group.map(({ text, start, end }) => ({ text, start, end })) })
    group = []
  }
  for (const word of transcript.words) {
    if (wordIsCut(doc, word)) { flush(); continue }
    if (group.length && group[0].phrase !== word.phrase) flush()
    group.push(word)
  }
  flush()
  return groups
}

/** A translated cue all of whose time is cut out of the video. */
function fullyCut(doc: Pick<ScreenProject, "trim" | "cuts">, cue: CaptionCue) {
  const steps = 8
  for (let index = 0; index <= steps; index++) if (!wordIsCut(doc, { start: cue.start + ((cue.end - cue.start) * index) / steps, end: cue.start + ((cue.end - cue.start) * index) / steps, text: "", phrase: 0 })) return false
  return true
}

/**
 * Subtitle cues for SRT or VTT, timed on the finished video (cuts and speed applied): the captions shown, at most
 * `maxWords` words a cue for the transcript, one cue per translated phrase.
 */
export function subtitleCues(doc: Pick<ScreenProject, "trim" | "cuts" | "speeds" | "transcript">, maxWords = 8): CaptionCue[] {
  const segs = segments(doc)
  const cues: CaptionCue[] = []
  for (const group of captionGroups(doc)) {
    const chunks = showsTranslation(doc) ? [group.words] : chunk(group.words, maxWords)
    for (const words of chunks) {
      const start = sourceToProgram(segs, words[0].start)
      const end = sourceToProgram(segs, words[words.length - 1].end)
      if (end - start > 0.01) cues.push({ start: round(start), end: round(end), text: words.map((word) => word.text).join(" ") })
    }
  }
  return cues
}

function chunk<T>(items: T[], size: number): T[][] {
  const result: T[][] = []
  for (let index = 0; index < items.length; index += size) result.push(items.slice(index, index + size))
  return result
}

const round = (value: number) => Math.round(value * 1000) / 1000
