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
