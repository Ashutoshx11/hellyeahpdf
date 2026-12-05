// Turns positioned text runs (from pdf.js or OCR) into paragraphs, headings and tables, for PDF to Word,
// PDF to Text and OCR. Columns are read one after another, the way a person reads the page.

import type { PageText, PageTextItem } from "../preview/contracts.ts"

export type Block = {
  kind: "heading" | "paragraph" | "table"
  level?: 1 | 2
  text: string
  fontSize: number
  align: "left" | "center"
  /** For tables: the cell text of each row. `text` then holds the rows as tab-separated lines. */
  rows?: string[][]
}
type Cell = { text: string; x: number; right: number }
type Line = { text: string; y: number; x: number; right: number; fontSize: number; cells: Cell[] }
type Segment = Cell & { y: number; fontSize: number; row: number }

const median = (values: number[]) => {
  if (!values.length) return 0
  const sorted = [...values].sort((first, second) => first - second)
  return sorted[Math.floor(sorted.length / 2)]
}

/** Joins runs left to right, with a space only where there's a visible gap. */
function joinRuns(runs: PageTextItem[]) {
  let text = ""
  let end = -Infinity
  for (const run of runs) {
    const gap = run.x - end
    if (text && gap > run.fontSize * 0.2 && !text.endsWith(" ") && !run.text.startsWith(" ")) text += " "
    text += run.text
    // pdf.js fills gaps with space runs as wide as the gap; they don't make the text any wider.
    if (run.text.trim()) end = Math.max(end, run.x + run.width)
  }
  return { text: text.replace(/\s+/g, " ").trim(), x: runs[0].x, right: end }
}

/** Splits every baseline into segments wherever the gap is wider than a word space: table cells or columns. */
function segmentsOf(items: PageTextItem[]): Segment[] {
  const runs = items.filter((item) => item.text.trim() || item.text === " ").sort((first, second) => second.y - first.y || first.x - second.x)
  const rows: Array<{ runs: PageTextItem[]; y: number }> = []
  for (const run of runs) {
    const row = rows.find((candidate) => Math.abs(candidate.y - run.y) <= Math.max(2, run.fontSize * 0.5))
    if (row) row.runs.push(run)
    else rows.push({ runs: [run], y: run.y })
  }
  return rows.flatMap(({ runs: rowRuns, y }, row) => {
    rowRuns.sort((first, second) => first.x - second.x)
    const pieces: PageTextItem[][] = []
    let end = -Infinity
    for (const run of rowRuns) {
      const wide = Math.max(6, run.fontSize * 1.2)
      if (!pieces.length || (run.x - end > wide && run.text.trim())) pieces.push([run])
      else pieces.at(-1)!.push(run)
      if (run.text.trim()) end = Math.max(end, run.x + run.width)
    }
    return pieces.flatMap((piece) => {
      const joined = joinRuns(piece)
      return joined.text ? [{ ...joined, y, row, fontSize: median(piece.map((run) => run.fontSize)) }] : []
    })
  })
}

const byPosition = (first: Segment, second: Segment) => first.row - second.row || first.x - second.x
const proseLike = (segments: Segment[]) => median(segments.map((segment) => segment.text.length)) >= 15

/**
 * A vertical strip of white space with full columns of text on both sides. Only a few lines (a title,
 * a footer) may cross it; tables and short labels don't count as columns, so they still read row by row.
 */
function findGutter(segments: Segment[]) {
  const left = Math.floor(Math.min(...segments.map((segment) => segment.x)))
  const right = Math.ceil(Math.max(...segments.map((segment) => segment.right)))
  const span = right - left
  if (span < 120) return null
  const coverage = new Uint16Array(span + 1)
  for (const segment of segments) {
    for (let x = Math.max(0, Math.floor(segment.x) - left); x <= Math.min(span, Math.ceil(segment.right) - left); x += 1) coverage[x] += 1
  }
  // A few crossing lines are allowed, but always clearly fewer than a column holds.
  const typical = median(Array.from(coverage).filter((count) => count > 0))
  const allowed = Math.min(Math.max(2, Math.floor(segments.length * 0.15)), Math.floor(typical / 2))
  const minimumWidth = Math.max(4, median(segments.map((segment) => segment.fontSize)) * 0.6)
  let best: { start: number; end: number; score: number } | null = null
  let start = -1
  for (let x = Math.floor(span * 0.15); x <= Math.ceil(span * 0.85) + 1; x += 1) {
    const open = x <= span && coverage[x] <= allowed
    if (open && start < 0) start = x
    if (open || start < 0) continue
    const gutter = { start: left + start, end: left + x }
    start = -1
    if (gutter.end - gutter.start < minimumWidth) continue
    const leftSide = segments.filter((segment) => segment.right <= gutter.start + 1)
    const rightSide = segments.filter((segment) => segment.x >= gutter.end - 1)
    if (leftSide.length < 2 || rightSide.length < 2 || !proseLike(leftSide) || !proseLike(rightSide)) continue
    const score = Math.min(leftSide.length, rightSide.length)
    if (!best || score > best.score) best = { ...gutter, score }
  }
  return best
}

/** Reading order: lines that cross the gutter stay in place; between them, the left column is read before the right. */
function readingOrder(segments: Segment[], depth = 0): Segment[] {
  const sorted = [...segments].sort(byPosition)
  if (depth > 3 || sorted.length < 4) return sorted
  return bands(sorted).flatMap((band) => columnOrder(band, depth))
}

/**
 * Splits the page where several blank lines' worth of space runs across it, so a table, figure caption or
 * footer is judged apart from the columns above it.
 */
function bands(sorted: Segment[]) {
  const rows: Array<{ row: number; y: number }> = []
  for (const segment of sorted) if (rows.at(-1)?.row !== segment.row) rows.push({ row: segment.row, y: segment.y })
  const gaps = rows.slice(1).map((row, index) => rows[index].y - row.y)
  const font = median(sorted.map((segment) => segment.fontSize))
  const wide = Math.max(3 * (median(gaps.filter((gap) => gap > 0)) || font * 1.2), 3 * font)
  const cuts = new Set(rows.slice(1).filter((_, index) => gaps[index] > wide).map((row) => row.row))
  const groups: Segment[][] = [[]]
  for (const segment of sorted) {
    if (cuts.has(segment.row) && groups.at(-1)!.length && groups.at(-1)!.at(-1)!.row !== segment.row) groups.push([])
    groups.at(-1)!.push(segment)
  }
  return groups
}

function columnOrder(sorted: Segment[], depth: number): Segment[] {
  if (sorted.length < 4) return sorted
  const gutter = findGutter(sorted)
  if (!gutter) return sorted
  const ordered: Segment[] = []
  let band: Segment[] = []
  const flush = () => {
    const leftSide = band.filter((segment) => segment.right <= gutter.start + 1)
    const rightSide = band.filter((segment) => segment.x >= gutter.end - 1)
    if (leftSide.length >= 2 && rightSide.length >= 2) ordered.push(...readingOrder(leftSide, depth + 1), ...readingOrder(rightSide, depth + 1))
    else ordered.push(...band)
    band = []
  }
  for (const segment of sorted) {
    if (segment.x < gutter.end - 1 && segment.right > gutter.start + 1) {
      flush()
      ordered.push(segment)
    } else band.push(segment)
  }
  flush()
  return ordered
}

/** Groups text runs into lines in reading order, joining runs with a space where there's a visible gap. */
export function linesOf(items: PageTextItem[]): Line[] {
  const lines: Line[] = []
  let previous: Segment | null = null
  for (const segment of readingOrder(segmentsOf(items))) {
    const line = lines.at(-1)
    const cell = { text: segment.text, x: segment.x, right: segment.right }
    if (line && previous && previous.row === segment.row && segment.x >= previous.right) {
      line.text = `${line.text} ${segment.text}`
      line.right = segment.right
      line.cells.push(cell)
      line.fontSize = Math.max(line.fontSize, segment.fontSize)
    } else lines.push({ text: segment.text, y: segment.y, x: segment.x, right: segment.right, fontSize: segment.fontSize, cells: [cell] })
    previous = segment
  }
  return lines
}

/** Two rows line up as one table when they have the same number of cells and each cell sits under the one above. */
function sameColumns(first: Line, second: Line) {
  if (first.cells.length < 2 || first.cells.length !== second.cells.length) return false
  return first.cells.every((cell, index) => {
    const other = second.cells[index]
    return cell.x <= other.right && other.x <= cell.right
  })
}

const endsSentence = (text: string) => /[.!?:;"”)\]]$/.test(text)

/**
 * Turns one page's text into headings, paragraphs and tables. Lines join into a paragraph unless the gap,
 * font size, an indent or a list marker says a new one starts; noticeably larger text becomes a heading.
 */
export function blocksOf(page: PageText, bodySize?: number): Block[] {
  const lines = linesOf(page.items)
  if (!lines.length) return []
  const body = bodySize ?? median(lines.map((line) => line.fontSize))
  const spacing = median(lines.slice(1).map((line, index) => lines[index].y - line.y).filter((gap) => gap > 0)) || body * 1.2
  const tableRows = new Set<number>()
  for (let index = 0; index < lines.length - 1; index += 1) {
    const gap = lines[index].y - lines[index + 1].y
    if (gap > 0 && gap <= spacing * 3 && sameColumns(lines[index], lines[index + 1])) tableRows.add(index).add(index + 1)
  }
  const blocks: Array<Block & { lines: Line[] }> = []
  lines.forEach((line, index) => {
    const previous = lines[index - 1]
    const current = blocks.at(-1)
    if (tableRows.has(index)) {
      const row = line.cells.map((cell) => cell.text)
      if (current?.kind === "table" && tableRows.has(index - 1)) {
        current.rows!.push(row)
        current.text += `\n${row.join("\t")}`
        current.lines.push(line)
      } else blocks.push({ kind: "table", rows: [row], text: row.join("\t"), fontSize: line.fontSize, align: "left", lines: [line] })
      return
    }
    const sizeChanged = previous && Math.abs(line.fontSize - previous.fontSize) > previous.fontSize * 0.15
    const bigGap = previous && previous.y - line.y > spacing * 1.5
    // Moving up the page means the next column started; it carries on the paragraph only mid-sentence.
    const newColumn = previous && line.y > previous.y + 1 && endsSentence(previous.text)
    const indented = previous && line.x - previous.x >= line.fontSize * 0.8 && line.x - previous.x <= line.fontSize * 4 && endsSentence(previous.text)
    const listItem = /^([•▪◦\-–*]|\d{1,3}[.)]|[a-z][.)])\s/i.test(line.text)
    if (!current || current.kind === "table" || sizeChanged || bigGap || newColumn || indented || listItem) {
      const ratio = line.fontSize / body
      const kind = ratio >= 1.25 ? "heading" : "paragraph"
      blocks.push({ kind, ...(kind === "heading" ? { level: ratio >= 1.6 ? 1 : 2 } : {}), text: line.text, fontSize: line.fontSize, align: "left", lines: [line] })
    } else {
      // Rejoin words split across lines with a hyphen.
      current.text = current.text.endsWith("-") ? `${current.text.slice(0, -1)}${line.text}` : `${current.text} ${line.text}`
      current.lines.push(line)
    }
  })
  return blocks.map(({ lines: blockLines, ...block }) => {
    if (block.kind === "table") return block
    // A short single line centred on the page reads as centred text (titles, signatures).
    const [only] = blockLines
    const centred = blockLines.length === 1 && Math.abs((only.x + only.right) / 2 - page.width / 2) < page.width * 0.05 && only.right - only.x < page.width * 0.7
    return { ...block, align: centred ? "center" : "left" }
  })
}

/**
 * Whether any page has selectable text. A scanned PDF has none; a real document with only a word or two
 * (a signature page, a short label) still counts, so it's converted rather than sent to OCR.
 */
export function hasSelectableText(pages: PageText[]) {
  return pages.some((page) => page.items.some((item) => item.text.trim().length > 0))
}

/** The most common line size across the document, so headings are judged consistently on every page. */
export function bodyFontSize(pages: PageText[]) {
  return median(pages.flatMap((page) => linesOf(page.items).map((line) => line.fontSize)))
}

/** Plain text: paragraphs separated by a blank line, table cells by tabs, pages by a form feed so printers and editors can split them. */
export function plainText(pages: Block[][]) {
  return pages.map((blocks) => blocks.map((block) => block.text).join("\n\n")).join("\n\n\f") + "\n"
}
