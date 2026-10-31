// Turns word changes into marks on the revised PDF: one highlight per run of new words on a line, and a
// note where words were taken out.

import type { ChangeMark } from "../contracts.ts"
import type { Change } from "./diff.ts"
import type { PageWord, Rect } from "./words.ts"

const quote = (words: PageWord[], limit = 300) => {
  const text = words.map((word) => word.text).join(" ")
  return `“${text.length > limit ? `${text.slice(0, limit - 1)}…` : text}”`
}

/** What a change did, in a few words. */
export function describeChange(change: Change) {
  if (change.removed.length && change.added.length) return `Changed ${quote(change.removed)} to ${quote(change.added)}`
  if (change.added.length) return `Added ${quote(change.added)}`
  return `Removed ${quote(change.removed)}`
}

/** Joins the boxes of neighbouring words that sit on the same line, page by page. */
export function lineRects(words: PageWord[], box: (word: PageWord) => Rect = (word) => word.pdf) {
  const pages = new Map<number, Rect[]>()
  for (const word of words) {
    const rect = box(word)
    const rects = pages.get(word.page) ?? []
    const last = rects.at(-1)
    const height = rect[3] - rect[1]
    const sameLine = last && Math.abs((last[1] + last[3]) / 2 - (rect[1] + rect[3]) / 2) < height / 2 && rect[0] - last[2] < height * 1.5 && rect[0] >= last[0]
    if (last && sameLine) rects[rects.length - 1] = [last[0], Math.min(last[1], rect[1]), Math.max(last[2], rect[2]), Math.max(last[3], rect[3])]
    else rects.push(rect)
    pages.set(word.page, rects)
  }
  return pages
}

export function changeMarks(changes: Change[]): ChangeMark[] {
  return changes.flatMap((change): ChangeMark[] => {
    const note = describeChange(change)
    if (change.added.length) {
      return [...lineRects(change.added)].map(([page, rects]) => ({ pageIndex: page - 1, kind: "added", rects, note }))
    }
    const anchor = change.after ?? change.before
    return anchor ? [{ pageIndex: anchor.page - 1, kind: "removed", rects: [anchor.pdf], note }] : []
  })
}
