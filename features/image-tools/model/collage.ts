/**
 * Collage layouts and their geometry. A layout is a grid with cells that may span several columns or rows,
 * so plain grids and uneven layouts ("one big photo and three small") share one description. Pure functions,
 * shared by the editor, the renderer and the tests.
 */

import type { Rect, Size } from "./geometry.ts"

/** [column, row, columns spanned, rows spanned] */
export type CellSpan = [number, number, number, number]

export type CollageLayout = { id: string; label: string; columns: number; rows: number; cells: CellSpan[] }

/** A plain grid, filled row by row. */
function grid(columns: number, rows: number): CellSpan[] {
  const cells: CellSpan[] = []
  for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) cells.push([column, row, 1, 1])
  return cells
}

/** Rows with their own number of photos each, such as 2 on top and 3 below, on a shared grid. */
function rowsOf(counts: number[]): Omit<CollageLayout, "id" | "label"> {
  const columns = counts.reduce((lcm, count) => (lcm * count) / gcd(lcm, count), 1)
  const cells = counts.flatMap((count, row) => Array.from({ length: count }, (_, index): CellSpan => [index * (columns / count), row, columns / count, 1]))
  return { columns, rows: counts.length, cells }
}

function columnsOf(counts: number[]): Omit<CollageLayout, "id" | "label"> {
  const turned = rowsOf(counts)
  return { columns: turned.rows, rows: turned.columns, cells: turned.cells.map(([column, row, spanColumns, spanRows]) => [row, column, spanRows, spanColumns]) }
}

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a)

export const COLLAGE_LAYOUTS: CollageLayout[] = [
  { id: "2-columns", label: "2 side by side", columns: 2, rows: 1, cells: grid(2, 1) },
  { id: "2-rows", label: "2 stacked", columns: 1, rows: 2, cells: grid(1, 2) },
  { id: "3-columns", label: "3 in a row", columns: 3, rows: 1, cells: grid(3, 1) },
  { id: "1-2-right", label: "1 big, 2 on the right", ...columnsOf([1, 2]) },
  { id: "1-2-below", label: "1 big, 2 below", ...rowsOf([1, 2]) },
  { id: "2x2", label: "2 × 2 grid", columns: 2, rows: 2, cells: grid(2, 2) },
  { id: "1-3-right", label: "1 big, 3 on the right", ...columnsOf([1, 3]) },
  { id: "1-3-below", label: "1 big, 3 below", ...rowsOf([1, 3]) },
  { id: "2-3", label: "2 on top, 3 below", ...rowsOf([2, 3]) },
  { id: "1-4", label: "1 big, 4 beside it", columns: 4, rows: 2, cells: [[0, 0, 2, 2], [2, 0, 1, 1], [3, 0, 1, 1], [2, 1, 1, 1], [3, 1, 1, 1]] },
  { id: "3x2", label: "3 × 2 grid", columns: 3, rows: 2, cells: grid(3, 2) },
  { id: "2x3", label: "2 × 3 grid", columns: 2, rows: 3, cells: grid(2, 3) },
  { id: "1-5", label: "1 big, 5 around it", columns: 3, rows: 3, cells: [[0, 0, 2, 2], [2, 0, 1, 1], [2, 1, 1, 1], [0, 2, 1, 1], [1, 2, 1, 1], [2, 2, 1, 1]] },
  { id: "1-3-3", label: "1 wide, 6 below", ...rowsOf([1, 3, 3]) },
  { id: "4x2", label: "4 × 2 grid", columns: 4, rows: 2, cells: grid(4, 2) },
  { id: "3-2-3", label: "3, 2, 3 rows", ...rowsOf([3, 2, 3]) },
  { id: "3x3", label: "3 × 3 grid", columns: 3, rows: 3, cells: grid(3, 3) },
]

export const getLayout = (id: string) => COLLAGE_LAYOUTS.find((layout) => layout.id === id) ?? COLLAGE_LAYOUTS[0]

/* ---------------------------------------------------------------- canvas */

export type AspectId = "1:1" | "4:5" | "16:9" | "9:16" | "a4"

/** Width ÷ height. A4 is portrait, 210 × 297 mm. */
export const ASPECTS: Record<AspectId, { label: string; ratio: number }> = {
  "1:1": { label: "1:1", ratio: 1 },
  "4:5": { label: "4:5", ratio: 4 / 5 },
  "16:9": { label: "16:9", ratio: 16 / 9 },
  "9:16": { label: "9:16", ratio: 9 / 16 },
  a4: { label: "A4", ratio: 210 / 297 },
}

/** Export sizes, by the longest side in pixels. 3508 is A4 at 300 dpi. */
export const LONG_SIDES = [1080, 2048, 3508, 4096] as const

/** The canvas in whole pixels for a shape and its longest side. */
export function canvasSize(ratio: number, longSide: number): Size {
  return ratio >= 1
    ? { width: Math.round(longSide), height: Math.max(1, Math.round(longSide / ratio)) }
    : { width: Math.max(1, Math.round(longSide * ratio)), height: Math.round(longSide) }
}

export type CollageStyle = {
  /** Space round the edge and between photos, as a percentage of the canvas's shorter side. */
  spacing: number
  /** Corner radius, as a percentage of the canvas's shorter side. */
  radius: number
}

/** Spacing and radius in pixels for a canvas. */
export function styleInPixels(canvas: Size, style: CollageStyle) {
  const short = Math.min(canvas.width, canvas.height)
  return { spacing: (short * Math.max(0, style.spacing)) / 100, radius: (short * Math.max(0, style.radius)) / 100 }
}

/**
 * Every cell's rectangle on a canvas: the spacing is the same round the edge and between photos, and every
 * cell keeps a size of at least 1 unit even with extreme spacing.
 */
export function cellRects(layout: CollageLayout, canvas: Size, spacing: number): Rect[] {
  const maxSpacing = Math.min(canvas.width / (layout.columns + 1), canvas.height / (layout.rows + 1)) * 0.9
  const gap = Math.min(Math.max(0, spacing), maxSpacing)
  const unitWidth = (canvas.width - gap * (layout.columns + 1)) / layout.columns
  const unitHeight = (canvas.height - gap * (layout.rows + 1)) / layout.rows
  return layout.cells.map(([column, row, spanColumns, spanRows]) => ({
    x: gap + column * (unitWidth + gap),
    y: gap + row * (unitHeight + gap),
    width: spanColumns * unitWidth + (spanColumns - 1) * gap,
    height: spanRows * unitHeight + (spanRows - 1) * gap,
  }))
}

/** A corner radius never larger than half the cell's shorter side. */
export const cellRadius = (cell: Rect, radius: number) => Math.max(0, Math.min(radius, cell.width / 2, cell.height / 2))

/** Swaps two cells' contents. */
export function swapCells<T>(cells: T[], a: number, b: number): T[] {
  if (a === b || a < 0 || b < 0 || a >= cells.length || b >= cells.length) return cells
  const next = cells.slice()
  ;[next[a], next[b]] = [next[b], next[a]]
  return next
}

/**
 * Fits the cell contents to a layout with `count` cells: kept in order, and photos not shown yet fill the
 * empty cells, in the order they were added.
 */
export function fillCells<T extends { photo: string } | null>(cells: T[], count: number, photos: string[], make: (photo: string) => T): T[] {
  const next = Array.from({ length: count }, (_, index) => cells[index] ?? null) as T[]
  const used = new Set(next.filter((cell): cell is NonNullable<T> => cell !== null).map((cell) => cell.photo))
  const waiting = photos.filter((photo) => !used.has(photo))
  for (let index = 0; index < next.length && waiting.length; index++) {
    if (next[index] === null) next[index] = make(waiting.shift()!)
  }
  return next
}
