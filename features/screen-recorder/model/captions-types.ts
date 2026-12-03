/**
 * The shapes of the Screen Recorder's caption look and caption translation (stored in the project; see
 * model/captions-style.ts for what they mean and how they're used). Types only, so model/project.ts can name them.
 */

import type { CaptionCue } from "../../../lib/media/model/captions.ts"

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
