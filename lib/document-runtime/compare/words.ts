// Words with their boxes, from pdf.js text runs. A run gives where it starts, its direction and its
// width; where each word starts and ends within it is estimated by measuring the text in a similar font
// (or, without one, by counting characters), which is close enough to draw a highlight over it.

export type Rect = [number, number, number, number]
/** A word on a page: `box` in the page as shown (top-left origin, points), `pdf` in the page's own space. */
export type PageWord = { text: string; page: number; box: Rect; pdf: Rect }
/** The parts of a pdf.js TextItem this needs. */
export type TextRun = { str: string; transform: number[]; width: number; height: number }

function bounds(points: Array<[number, number]>): Rect {
  const xs = points.map(([x]) => x)
  const ys = points.map(([, y]) => y)
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
}

/**
 * Splits a text run into words. `toShown` maps a point in the page's own space to the page as shown
 * (pdf.js viewport.convertToViewportPoint at scale 1).
 */
export function runWords(run: TextRun, page: number, toShown: (x: number, y: number) => [number, number], measure: (text: string) => number = (text) => text.length): PageWord[] {
  const [a, b, c, d, e, f] = run.transform
  const length = run.str.length
  if (!length || !run.str.trim()) return []
  const scale = Math.hypot(a, b) || 1
  const along: [number, number] = [a / scale, b / scale]
  const upLength = Math.hypot(c, d) || scale
  const up: [number, number] = [c / upLength, d / upLength]
  const height = run.height || scale
  // Letters reach a little below the baseline and a little short of the full size above it.
  const [below, above] = [height * 0.22, height * 0.9]
  const full = measure(run.str) || length
  const at = (index: number) => (measure(run.str.slice(0, index)) / full) * run.width
  const words: PageWord[] = []
  for (const match of run.str.matchAll(/\S+/g)) {
    const start = at(match.index!)
    const end = at(match.index! + match[0].length)
    const corners: Array<[number, number]> = [[start, -below], [end, -below], [start, above], [end, above]].map(([s, t]) => [
      e + along[0] * s + up[0] * t,
      f + along[1] * s + up[1] * t,
    ])
    words.push({ text: match[0], page, pdf: bounds(corners), box: bounds(corners.map(([x, y]) => toShown(x, y))) })
  }
  return words
}

/** A pdf.js text item as pageWords reads it: a run, and whether a line ends after it. */
export type PageRun = TextRun & { hasEOL?: boolean }

/** True when `next` starts where `run` ends, on the same line and in the same direction. */
function continues(run: TextRun, next: TextRun) {
  const [a, b, , , e, f] = run.transform
  const [na, nb, , , ne, nf] = next.transform
  const size = Math.hypot(a, b) || 1
  const nextSize = Math.hypot(na, nb) || 1
  const along: [number, number] = [a / size, b / size]
  // Same direction, within a few degrees.
  if (along[0] * (na / nextSize) + along[1] * (nb / nextSize) < 0.99) return false
  const [dx, dy] = [ne - (e + along[0] * run.width), nf - (f + along[1] * run.width)]
  const ahead = dx * along[0] + dy * along[1]
  const across = -dx * along[1] + dy * along[0]
  return Math.abs(ahead) < size * 0.25 && Math.abs(across) < size * 0.35
}

const unite = (first: Rect, second: Rect): Rect => [Math.min(first[0], second[0]), Math.min(first[1], second[1]), Math.max(first[2], second[2]), Math.max(first[3], second[3])]

/**
 * The words of a page's runs, in order. pdf.js starts a new run where the font changes, so a word set
 * partly in bold ("qu**ick**") arrives in two runs; a run that carries straight on from the last one, with
 * no space or line break between, continues its last word. Without this, formatting alone reads as a
 * changed word when two versions split their runs differently.
 */
export function pageWordsFromRuns(runs: PageRun[], page: number, toShown: (x: number, y: number) => [number, number], measureFor: (run: PageRun) => ((text: string) => number) | undefined = () => undefined): PageWord[] {
  const words: PageWord[] = []
  let previous: { run: PageRun; open: boolean } | null = null
  for (const run of runs) {
    if (!run.str) {
      // pdf.js marks line ends with empty runs.
      if (previous && run.hasEOL) previous.open = false
      continue
    }
    const found = runWords(run, page, toShown, measureFor(run))
    const last = words.at(-1)
    if (previous?.open && last && found.length && /^\S/.test(run.str) && continues(previous.run, run)) {
      const [first, ...rest] = found
      words[words.length - 1] = { text: last.text + first.text, page, box: unite(last.box, first.box), pdf: unite(last.pdf, first.pdf) }
      words.push(...rest)
    } else {
      words.push(...found)
    }
    previous = { run, open: /\S$/.test(run.str) && !run.hasEOL }
  }
  return words
}
