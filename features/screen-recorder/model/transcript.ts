/**
 * The editable transcript. Whisper (lib/speech, as in the speech tools and the Podcast Editor) gives phrases with
 * a start and end; each phrase's time is shared out between its words by length, so word times are estimates
 * within a phrase. Deleting words adds a cut over them; deleting cut words again puts them back. Burned-in captions
 * are the words that are kept, a phrase at a time.
 */

import type { CaptionCue } from "../../../lib/media/model/captions.ts"
import { addCut, isCut, removeFromRanges } from "./timeline.ts"
import type { Range, ScreenProject, Word } from "./project.ts"

export type Phrase = { start: number; end: number; text: string }

/** Words from phrases timed in the audio's own seconds; `offset` moves them onto the recording's clock. */
export function wordsFromPhrases(phrases: Phrase[], offset = 0): Word[] {
  const words: Word[] = []
  phrases.forEach((phrase, index) => {
    const parts = phrase.text.split(/\s+/).filter(Boolean)
    if (!parts.length) return
    // Weight by letters plus one, so short words still get a moment.
    const weights = parts.map((part) => part.length + 1)
    const total = weights.reduce((sum, weight) => sum + weight, 0)
    const length = Math.max(0, phrase.end - phrase.start)
    let at = phrase.start
    parts.forEach((text, part) => {
      const end = part === parts.length - 1 ? phrase.end : at + (length * weights[part]) / total
      words.push({ start: round(at + offset), end: round(end + offset), text, phrase: index })
      at = end
    })
  })
  return words
}

const round = (value: number) => Math.round(value * 1000) / 1000

/** A word counts as cut when its middle is left out of the video. */
export const wordIsCut = (doc: Pick<ScreenProject, "trim" | "cuts" | "clips">, word: Word) => isCut(doc, (word.start + word.end) / 2)

/**
 * Deletes the words from `first` to `last` (indexes): a cut over them. When every one of them is already cut, they
 * come back instead.
 */
export function toggleWords(doc: Pick<ScreenProject, "trim" | "cuts">, words: Word[], first: number, last: number): Range[] {
  const from = Math.max(0, Math.min(first, last))
  const to = Math.min(words.length - 1, Math.max(first, last))
  if (from > to) return doc.cuts
  const chosen = words.slice(from, to + 1)
  const start = chosen[0].start
  const end = chosen[chosen.length - 1].end
  if (chosen.every((word) => wordIsCut(doc, word))) return removeFromRanges(doc.cuts, start, end)
  return addCut(doc.cuts, start, end)
}

/** Caption cues (source seconds) from the words still in the video, a phrase at a time and at most `maxWords` per cue. */
export function captionCues(doc: Pick<ScreenProject, "trim" | "cuts" | "clips" | "transcript">, maxWords = 8): CaptionCue[] {
  const words = doc.transcript?.words ?? []
  const cues: CaptionCue[] = []
  let group: Word[] = []
  const flush = () => {
    if (group.length) cues.push({ start: group[0].start, end: group[group.length - 1].end, text: group.map((word) => word.text).join(" ") })
    group = []
  }
  for (const word of words) {
    if (wordIsCut(doc, word)) { flush(); continue }
    if (group.length && (group[0].phrase !== word.phrase || group.length >= maxWords)) flush()
    group.push(word)
  }
  flush()
  return cues
}
