// Word-by-word differences between two documents, with Myers' algorithm ("An O(ND) Difference
// Algorithm and Its Variations", 1986) on the words that remain after the shared start and end.

import type { PageWord } from "./words.ts"

/** Typographic variants that look the same on paper compare as equal. */
export function compareKey(word: string) {
  return word.normalize("NFKC").replace(/[‘’‚‛]/g, "'").replace(/[“”„‟]/g, "\"").replace(/[‐‑‒–—―−]/g, "-")
}

export type Edit = { kind: "equal" | "removed" | "added"; from: number; to: number }

/**
 * The edit script turning `a` into `b`, as runs over `a` (equal, removed) or `b` (added). Returns null
 * when the documents differ in more than `limit` words, where a word-level comparison stops helping.
 */
export function diffSequences(a: string[], b: string[], limit = 3_000): Edit[] | null {
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1
  let endA = a.length
  let endB = b.length
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA -= 1; endB -= 1 }

  const n = endA - start
  const m = endB - start
  const max = n + m
  const offset = max + 1
  // v[k] is the furthest x reached on diagonal k. It is updated in place: at each depth only diagonals of
  // one parity are written, and they read only the other parity. The trace keeps just the diagonals each
  // depth could reach (−depth−1 … depth+1), so its memory grows with the differences, not the documents.
  const v = new Int32Array(2 * max + 3)
  const trace: Array<{ low: number; values: Int32Array }> = []
  let found = n === 0 && m === 0
  for (let depth = 0; depth <= Math.min(max, limit) && !found; depth += 1) {
    trace.push({ low: -depth - 1, values: v.slice(offset - depth - 1, offset + depth + 2) })
    for (let k = -depth; k <= depth; k += 2) {
      let x = k === -depth || (k !== depth && v[offset + k - 1] < v[offset + k + 1]) ? v[offset + k + 1] : v[offset + k - 1] + 1
      let y = x - k
      while (x < n && y < m && a[start + x] === b[start + y]) { x += 1; y += 1 }
      v[offset + k] = x
      if (x >= n && y >= m) { found = true; break }
    }
  }
  if (!found) return null

  // Walk the trace back from the end, collecting single steps, then join them into runs.
  const steps: Array<[Edit["kind"], number]> = []
  let x = n
  let y = m
  for (let depth = trace.length - 1; depth >= 0 && (x > 0 || y > 0); depth -= 1) {
    const { low, values } = trace[depth]
    const at = (diagonal: number) => values[diagonal - low]
    const k = x - y
    const down = k === -depth || (k !== depth && at(k - 1) < at(k + 1))
    const previousK = down ? k + 1 : k - 1
    const previousX = depth === 0 ? 0 : at(previousK)
    const previousY = depth === 0 ? 0 : previousX - previousK
    while (x > previousX && y > previousY) { x -= 1; y -= 1; steps.push(["equal", start + x]) }
    if (depth > 0) {
      if (down) { y -= 1; steps.push(["added", start + y]) } else { x -= 1; steps.push(["removed", start + x]) }
    }
  }
  steps.reverse()

  const edits: Edit[] = []
  const push = (kind: Edit["kind"], index: number) => {
    const last = edits.at(-1)
    if (last && last.kind === kind && last.to === index) last.to = index + 1
    else edits.push({ kind, from: index, to: index + 1 })
  }
  for (let index = 0; index < start; index += 1) push("equal", index)
  steps.forEach(([kind, index]) => push(kind, index))
  for (let index = endA; index < a.length; index += 1) push("equal", index)
  return edits
}

/** One change: words taken out of the original and words put into the revision at the same place. */
export type Change = {
  removed: PageWord[]
  added: PageWord[]
  /** The words in the revision either side of the change, to show where a removal was. */
  after: PageWord | null
  before: PageWord | null
}

/** Groups the edits into changes; a removal followed by an addition is one change (a replacement). */
export function changesBetween(original: PageWord[], revised: PageWord[], limit?: number): Change[] | null {
  const edits = diffSequences(original.map((word) => compareKey(word.text)), revised.map((word) => compareKey(word.text)), limit)
  if (!edits) return null
  const changes: Change[] = []
  let revisedIndex = 0
  let open: Change | null = null
  for (const edit of edits) {
    if (edit.kind === "equal") {
      open = null
      revisedIndex += edit.to - edit.from
      continue
    }
    if (!open) changes.push(open = { removed: [], added: [], after: revised[revisedIndex - 1] ?? null, before: null })
    if (edit.kind === "removed") open.removed.push(...original.slice(edit.from, edit.to))
    else { open.added.push(...revised.slice(edit.from, edit.to)); revisedIndex = edit.to }
    open.before = revised[revisedIndex] ?? null
  }
  return changes
}

/** The share of pixels that differ noticeably between two renderings of the same size (RGBA). */
export function pixelDifference(a: Uint8ClampedArray, b: Uint8ClampedArray, tolerance = 48) {
  if (a.length !== b.length) return 1
  let different = 0
  for (let index = 0; index < a.length; index += 4) {
    if (Math.abs(a[index] - b[index]) + Math.abs(a[index + 1] - b[index + 1]) + Math.abs(a[index + 2] - b[index + 2]) > tolerance) different += 1
  }
  return a.length ? different / (a.length / 4) : 0
}

/** A page drawn to pixels (RGBA), as compareDocuments renders it. */
export type Rendering = { pixels: Uint8ClampedArray; width: number; height: number }

/**
 * Paints white over every word on both renderings, so a page whose words changed can still be checked for
 * changed pictures and drawings without the text itself (or text that moved) counting. Boxes are in points
 * on the page as shown and are padded, since word edges are estimated.
 */
export function maskWords(renderings: Rendering[], words: PageWord[], pageWidth: number) {
  for (const { pixels, width, height } of renderings) {
    const scale = width / pageWidth
    for (const { box: [x0, y0, x1, y1] } of words) {
      const pad = (y1 - y0) * 0.3
      const [left, top] = [Math.max(0, Math.floor((x0 - pad) * scale)), Math.max(0, Math.floor((y0 - pad) * scale))]
      const [right, bottom] = [Math.min(width, Math.ceil((x1 + pad) * scale)), Math.min(height, Math.ceil((y1 + pad) * scale))]
      for (let y = top; y < bottom; y += 1) pixels.fill(255, (y * width + left) * 4, (y * width + right) * 4)
    }
  }
}
