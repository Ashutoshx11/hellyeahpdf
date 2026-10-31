// Turns positioned text runs (from pdf.js or OCR) into paragraphs and headings, for PDF to Word, PDF to Text and OCR.

import type { PageText, PageTextItem } from "../preview/contracts.ts"

export type Block = { kind: "heading" | "paragraph"; level?: 1 | 2; text: string; fontSize: number; align: "left" | "center" }
type Line = { text: string; y: number; x: number; right: number; fontSize: number }

const median = (values: number[]) => {
  if (!values.length) return 0
  const sorted = [...values].sort((first, second) => first - second)
  return sorted[Math.floor(sorted.length / 2)]
}

/** Groups text runs into lines (top to bottom), joining runs with a space where there's a visible gap. */
export function linesOf(items: PageTextItem[]): Line[] {
  const runs = items.filter((item) => item.text.trim() || item.text === " ").sort((first, second) => second.y - first.y || first.x - second.x)
  const lines: Array<{ runs: PageTextItem[]; y: number }> = []
  for (const run of runs) {
    const line = lines.find((candidate) => Math.abs(candidate.y - run.y) <= Math.max(2, run.fontSize * 0.5))
    if (line) line.runs.push(run)
    else lines.push({ runs: [run], y: run.y })
  }
  return lines.map(({ runs: lineRuns, y }) => {
    lineRuns.sort((first, second) => first.x - second.x)
    let text = ""
    let end = -Infinity
    for (const run of lineRuns) {
      const gap = run.x - end
      if (text && gap > run.fontSize * 0.2 && !text.endsWith(" ") && !run.text.startsWith(" ")) text += " "
      text += run.text
      end = run.x + run.width
    }
    const fontSize = median(lineRuns.map((run) => run.fontSize))
    return { text: text.replace(/\s+/g, " ").trim(), y, x: lineRuns[0].x, right: end, fontSize }
  }).filter((line) => line.text)
}

/**
 * Turns one page's text into headings and paragraphs. Lines join into a paragraph unless the gap,
 * font size or a list marker says a new one starts; noticeably larger text becomes a heading.
 */
export function blocksOf(page: PageText, bodySize?: number): Block[] {
  const lines = linesOf(page.items)
  if (!lines.length) return []
  const body = bodySize ?? median(lines.map((line) => line.fontSize))
  const spacing = median(lines.slice(1).map((line, index) => lines[index].y - line.y).filter((gap) => gap > 0)) || body * 1.2
  const blocks: Array<Block & { lines: Line[] }> = []
  lines.forEach((line, index) => {
    const previous = lines[index - 1]
    const current = blocks.at(-1)
    const sizeChanged = previous && Math.abs(line.fontSize - previous.fontSize) > previous.fontSize * 0.15
    const bigGap = previous && previous.y - line.y > spacing * 1.5
    const listItem = /^([•▪◦\-–*]|\d{1,3}[.)]|[a-z][.)])\s/i.test(line.text)
    if (!current || sizeChanged || bigGap || listItem) {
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
    // A short single line centred on the page reads as centred text (titles, signatures).
    const [only] = blockLines
    const centred = blockLines.length === 1 && Math.abs((only.x + only.right) / 2 - page.width / 2) < page.width * 0.05 && only.right - only.x < page.width * 0.7
    return { ...block, align: centred ? "center" : "left" }
  })
}

/** The most common line size across the document, so headings are judged consistently on every page. */
export function bodyFontSize(pages: PageText[]) {
  return median(pages.flatMap((page) => linesOf(page.items).map((line) => line.fontSize)))
}

/** Plain text: paragraphs separated by a blank line, pages by a form feed so printers and editors can split them. */
export function plainText(pages: Block[][]) {
  return pages.map((blocks) => blocks.map((block) => block.text).join("\n\n")).join("\n\n\f") + "\n"
}
