/**
 * The whiteboard as data: a set of elements (pen strokes, shapes, lines, text and sticky notes) keyed by id, in world
 * units (1 unit = 1 CSS pixel at 100% zoom). Plain data only, so it can be saved, sent to other people and tested.
 *
 * Every element carries a version (`v`) and who wrote it last (`by`). Two people editing the same board settle every
 * difference the same way on both sides: the higher version wins, and on a tie the larger `by`. A deleted element
 * stays as a small tombstone, so an old copy arriving late can't bring it back.
 */

export const COLORS = ["ink", "gray", "red", "orange", "yellow", "green", "blue", "violet"] as const
export type Color = (typeof COLORS)[number]

/** Stroke widths: thin, medium, bold. */
export const WIDTHS = [2, 4, 8] as const
export type StrokeWidth = (typeof WIDTHS)[number]

/** Text sizes: small, medium, large, extra large. */
export const FONT_SIZES = [16, 24, 36, 56] as const
export type FontSize = (typeof FONT_SIZES)[number]

export const FILLS = ["none", "tint", "solid"] as const
export type Fill = (typeof FILLS)[number]

type Base = {
  id: string
  /** Version: raised on every change. */
  v: number
  /** Who made this version, to break ties the same way everywhere. */
  by: string
  /** Stacking order; higher draws on top. */
  z: number
  color: Color
  deleted?: true
}

export type PenElement = Base & { type: "pen"; width: StrokeWidth; points: number[] }
export type BoxElement = Base & { type: "rect" | "ellipse"; width: StrokeWidth; fill: Fill; x: number; y: number; w: number; h: number }
export type LineElement = Base & { type: "line" | "arrow"; width: StrokeWidth; x1: number; y1: number; x2: number; y2: number }
export type TextElement = Base & { type: "text"; size: FontSize; x: number; y: number; text: string }
export type NoteElement = Base & { type: "note"; size: FontSize; x: number; y: number; w: number; h: number; text: string }
export type Element = PenElement | BoxElement | LineElement | TextElement | NoteElement
export type ElementType = Element["type"]

export type Board = Readonly<Record<string, Element>>
export type Point = { x: number; y: number }
export type Rect = { x: number; y: number; w: number; h: number }

/** Limits that keep a board (or a message from someone else) from eating the page's memory. */
export const LIMITS = {
  elements: 10_000,
  /** Numbers in a pen stroke (two per point). */
  penNumbers: 20_000,
  /** Numbers in all pen strokes on a board together, so a flood of long strokes can't eat the page's memory. */
  boardPenNumbers: 2_000_000,
  text: 4_000,
  /** How far from the origin anything may sit. */
  coordinate: 1_000_000,
} as const

export const NOTE_SIZE = 200
const LINE_HEIGHT = 1.25
/** Average glyph width as a share of the font size, for laying out text the same way on every device. */
const GLYPH = 0.56
const NOTE_PADDING = 14

// ——— Creating and changing ———

export function newId(random: (bytes: Uint8Array) => Uint8Array = (bytes) => crypto.getRandomValues(bytes)) {
  const alphabet = "0123456789abcdefghijklmnopqrstuvwxyz"
  return Array.from(random(new Uint8Array(12)), (byte) => alphabet[byte % 36]).join("")
}

/** The elements people can see, bottom to top. */
export function visible(board: Board): Element[] {
  return Object.values(board).filter((element) => !element.deleted).sort((a, b) => a.z - b.z || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
}

export function topZ(board: Board) {
  let top = 0
  for (const element of Object.values(board)) if (element.z > top) top = element.z
  return top
}

/** The next version of an element, written by `by`. */
export function bump<E extends Element>(element: E, by: string, base = element.v): E {
  return { ...element, v: base + 1, by }
}

/** Whether `incoming` should replace `current`: newer version, or the same version from a larger `by`. */
export function wins(incoming: Element, current: Element | undefined) {
  if (!current) return true
  return incoming.v > current.v || (incoming.v === current.v && incoming.by > current.by)
}

/** Applies elements that arrived from someone else (or a file); only the ones that win are taken. */
export function merge(board: Board, incoming: readonly Element[]): { board: Board; changed: Element[] } {
  const changed: Element[] = []
  let next: Record<string, Element> | null = null
  let penNumbers = penLoad(board)
  for (const element of incoming) {
    const current = (next ?? board)[element.id]
    if (!wins(element, current)) continue
    if (!current && Object.keys(next ?? board).length >= LIMITS.elements) continue
    const growth = (element.type === "pen" ? element.points.length : 0) - (current?.type === "pen" ? current.points.length : 0)
    if (growth > 0 && penNumbers + growth > LIMITS.boardPenNumbers) continue
    penNumbers += growth
    next ??= { ...board }
    next[element.id] = element
    changed.push(element)
  }
  return { board: next ?? board, changed }
}

/** How many numbers the board's pen strokes hold in all. */
export function penLoad(board: Board) {
  let total = 0
  for (const element of Object.values(board)) if (element.type === "pen") total += element.points.length
  return total
}

/** Puts elements written here onto the board as they are. */
export function put(board: Board, elements: readonly Element[]): Board {
  if (!elements.length) return board
  const next = { ...board }
  for (const element of elements) next[element.id] = element
  return next
}

export function tombstone(element: Element, by: string): Element {
  return { ...bump(element, by), deleted: true }
}

// ——— Geometry ———

export function textLines(text: string) {
  return text.split("\n")
}

export function textBox(element: Pick<TextElement, "x" | "y" | "text" | "size">): Rect {
  const lines = textLines(element.text)
  const longest = Math.max(1, ...lines.map((line) => line.length))
  return { x: element.x, y: element.y, w: Math.max(element.size * 0.6, longest * element.size * GLYPH), h: lines.length * element.size * LINE_HEIGHT }
}

/** Splits a note's text into lines that fit its width, breaking at spaces where it can. */
export function wrapNote(element: Pick<NoteElement, "w" | "text" | "size">) {
  const perLine = Math.max(4, Math.floor((element.w - NOTE_PADDING * 2) / (element.size * GLYPH)))
  const out: string[] = []
  for (const paragraph of textLines(element.text)) {
    let line = ""
    for (const word of paragraph.split(" ")) {
      let rest = word
      while (rest.length > perLine) {
        if (line) { out.push(line); line = "" }
        out.push(rest.slice(0, perLine))
        rest = rest.slice(perLine)
      }
      const candidate = line ? `${line} ${rest}` : rest
      if (candidate.length > perLine) { out.push(line); line = rest } else line = candidate
    }
    out.push(line)
  }
  return out
}

export const noteLayout = { padding: NOTE_PADDING, lineHeight: LINE_HEIGHT }

export function bounds(element: Element): Rect {
  switch (element.type) {
    case "pen": {
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
      for (let index = 0; index < element.points.length; index += 2) {
        const x = element.points[index], y = element.points[index + 1]
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
      if (minX === Infinity) return { x: 0, y: 0, w: 0, h: 0 }
      return { x: minX, y: minY, w: maxX - minX, h: maxY - minY }
    }
    case "rect":
    case "ellipse":
    case "note":
      return { x: element.x, y: element.y, w: element.w, h: element.h }
    case "line":
    case "arrow":
      return { x: Math.min(element.x1, element.x2), y: Math.min(element.y1, element.y2), w: Math.abs(element.x2 - element.x1), h: Math.abs(element.y2 - element.y1) }
    case "text":
      return textBox(element)
  }
}

export function unionBounds(elements: readonly Element[]): Rect | null {
  if (!elements.length) return null
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const element of elements) {
    const box = bounds(element)
    const pad = "width" in element ? element.width / 2 : 0
    minX = Math.min(minX, box.x - pad)
    minY = Math.min(minY, box.y - pad)
    maxX = Math.max(maxX, box.x + box.w + pad)
    maxY = Math.max(maxY, box.y + box.h + pad)
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY }
}

export function normalizeRect(a: Point, b: Point): Rect {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) }
}

function distanceToSegment(p: Point, x1: number, y1: number, x2: number, y2: number) {
  const dx = x2 - x1, dy = y2 - y1
  const length = dx * dx + dy * dy
  const t = length ? Math.max(0, Math.min(1, ((p.x - x1) * dx + (p.y - y1) * dy) / length)) : 0
  return Math.hypot(p.x - (x1 + t * dx), p.y - (y1 + t * dy))
}

const inside = (p: Point, r: Rect, pad = 0) => p.x >= r.x - pad && p.x <= r.x + r.w + pad && p.y >= r.y - pad && p.y <= r.y + r.h + pad

/** Whether a point (in world units) touches an element, within `tolerance`. Unfilled shapes are hit on their outline. */
export function hits(element: Element, p: Point, tolerance: number): boolean {
  switch (element.type) {
    case "pen": {
      const reach = element.width / 2 + tolerance
      const { points } = element
      if (points.length === 2) return Math.hypot(p.x - points[0], p.y - points[1]) <= reach
      for (let index = 2; index < points.length; index += 2) {
        if (distanceToSegment(p, points[index - 2], points[index - 1], points[index], points[index + 1]) <= reach) return true
      }
      return false
    }
    case "line":
    case "arrow":
      return distanceToSegment(p, element.x1, element.y1, element.x2, element.y2) <= element.width / 2 + tolerance
    case "rect": {
      const reach = element.width / 2 + tolerance
      if (!inside(p, element, reach)) return false
      if (element.fill !== "none") return true
      return !inside(p, { x: element.x + reach, y: element.y + reach, w: element.w - reach * 2, h: element.h - reach * 2 })
    }
    case "ellipse": {
      const rx = element.w / 2, ry = element.h / 2
      const cx = element.x + rx, cy = element.y + ry
      const reach = element.width / 2 + tolerance
      // Distance from the outline, measured along the ray from the centre: close enough for picking.
      const angle = Math.atan2(p.y - cy, p.x - cx)
      const edgeX = rx * Math.cos(angle), edgeY = ry * Math.sin(angle)
      const fromCentre = Math.hypot(p.x - cx, p.y - cy)
      const edge = Math.hypot(edgeX, edgeY)
      if (element.fill !== "none" && fromCentre <= edge) return true
      return Math.abs(fromCentre - edge) <= reach
    }
    case "text":
    case "note":
      return inside(p, bounds(element), tolerance)
  }
}

/** The top element under a point, if any. */
export function topHit(board: Board, p: Point, tolerance: number): Element | undefined {
  const list = visible(board)
  for (let index = list.length - 1; index >= 0; index--) if (hits(list[index], p, tolerance)) return list[index]
  return undefined
}

/** Elements that sit entirely inside a rectangle (a drag-to-select box). */
export function within(board: Board, area: Rect): Element[] {
  return visible(board).filter((element) => {
    const box = bounds(element)
    return box.x >= area.x && box.y >= area.y && box.x + box.w <= area.x + area.w && box.y + box.h <= area.y + area.h
  })
}

export function translate<E extends Element>(element: E, dx: number, dy: number): E {
  switch (element.type) {
    case "pen":
      return { ...element, points: element.points.map((value, index) => value + (index % 2 ? dy : dx)) }
    case "line":
    case "arrow":
      return { ...element, x1: element.x1 + dx, y1: element.y1 + dy, x2: element.x2 + dx, y2: element.y2 + dy }
    default:
      return { ...element, x: (element as BoxElement).x + dx, y: (element as BoxElement).y + dy }
  }
}

/** Maps an element from one box to another (resizing a selection). Text keeps its size and moves with its corner. */
export function rescale<E extends Element>(element: E, from: Rect, to: Rect): E {
  const sx = from.w ? to.w / from.w : 1
  const sy = from.h ? to.h / from.h : 1
  const mx = (x: number) => to.x + (x - from.x) * sx
  const my = (y: number) => to.y + (y - from.y) * sy
  switch (element.type) {
    case "pen":
      return { ...element, points: element.points.map((value, index) => (index % 2 ? my(value) : mx(value))) }
    case "line":
    case "arrow":
      return { ...element, x1: mx(element.x1), y1: my(element.y1), x2: mx(element.x2), y2: my(element.y2) }
    case "rect":
    case "ellipse":
      return { ...element, x: mx(element.x), y: my(element.y), w: Math.max(1, element.w * sx), h: Math.max(1, element.h * sy) }
    case "note":
      return { ...element, x: mx(element.x), y: my(element.y), w: Math.max(60, element.w * sx), h: Math.max(60, element.h * sy) }
    case "text":
      return { ...element, x: mx(element.x), y: my(element.y) }
  }
}

/** Holding Shift: a square or circle, or a line snapped to 45°. */
export function constrain(start: Point, end: Point, type: ElementType): Point {
  const dx = end.x - start.x, dy = end.y - start.y
  if (type === "line" || type === "arrow") {
    const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4)
    const length = Math.hypot(dx, dy)
    return { x: start.x + Math.cos(angle) * length, y: start.y + Math.sin(angle) * length }
  }
  const side = Math.max(Math.abs(dx), Math.abs(dy))
  return { x: start.x + Math.sign(dx || 1) * side, y: start.y + Math.sign(dy || 1) * side }
}

// ——— Drawing paths (shared by the screen and SVG export) ———

const round = (value: number) => Math.round(value * 100) / 100

/** A smooth path through a stroke's points: straight to the first midpoint, then curves through each point. */
export function penPath(points: readonly number[]) {
  if (points.length < 2) return ""
  const [x0, y0] = points
  if (points.length === 2) return `M${round(x0)} ${round(y0)}l0.01 0`
  if (points.length === 4) return `M${round(x0)} ${round(y0)}L${round(points[2])} ${round(points[3])}`
  let d = `M${round(x0)} ${round(y0)}`
  for (let index = 2; index < points.length - 2; index += 2) {
    const x = points[index], y = points[index + 1]
    const mx = (x + points[index + 2]) / 2, my = (y + points[index + 3]) / 2
    d += `Q${round(x)} ${round(y)} ${round(mx)} ${round(my)}`
  }
  d += `L${round(points[points.length - 2])} ${round(points[points.length - 1])}`
  return d
}

/** A line with an open arrowhead at its end, sized to the stroke. */
export function arrowPath(element: Pick<LineElement, "x1" | "y1" | "x2" | "y2" | "width">) {
  const { x1, y1, x2, y2 } = element
  const angle = Math.atan2(y2 - y1, x2 - x1)
  const length = Math.min(Math.hypot(x2 - x1, y2 - y1) * 0.5, 10 + element.width * 3)
  const spread = Math.PI / 7
  const ax = x2 - length * Math.cos(angle - spread), ay = y2 - length * Math.sin(angle - spread)
  const bx = x2 - length * Math.cos(angle + spread), by = y2 - length * Math.sin(angle + spread)
  return `M${round(x1)} ${round(y1)}L${round(x2)} ${round(y2)}M${round(ax)} ${round(ay)}L${round(x2)} ${round(y2)}L${round(bx)} ${round(by)}`
}

/** Drops points that are too close to the last one kept, so a slow stroke doesn't carry thousands of them. */
export function addPoint(points: number[], p: Point, minDistance: number) {
  const n = points.length
  if (n >= 2 && Math.hypot(p.x - points[n - 2], p.y - points[n - 1]) < minDistance) return points
  if (n + 2 > LIMITS.penNumbers) return points
  return [...points, round(p.x), round(p.y)]
}

// ——— Reading untrusted data (other people's messages, opened files, saved boards) ———

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)
const isCoordinate = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= LIMITS.coordinate
const isSize = (value: unknown): value is number => isCoordinate(value) && value >= 0
const isId = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(value)
const oneOf = <T extends readonly unknown[]>(list: T, value: unknown): value is T[number] => list.includes(value)

/** Checks one element; anything malformed or out of bounds is refused rather than trusted. */
export function readElement(value: unknown): Element | null {
  if (!isRecord(value)) return null
  const { id, v, by, z, color } = value
  if (!isId(id) || !Number.isSafeInteger(v) || (v as number) < 0 || (v as number) > 1e12 || !isId(by) || !isCoordinate(z) || !oneOf(COLORS, color)) return null
  const base = { id, v: v as number, by, z, color, ...(value.deleted === true ? { deleted: true as const } : {}) }
  switch (value.type) {
    case "pen": {
      const { points, width } = value
      if (!oneOf(WIDTHS, width) || !Array.isArray(points) || points.length < 2 || points.length % 2 || points.length > LIMITS.penNumbers || !points.every(isCoordinate)) return null
      return { ...base, type: "pen", width, points: points as number[] }
    }
    case "rect":
    case "ellipse": {
      const { x, y, w, h, width, fill } = value
      if (!isCoordinate(x) || !isCoordinate(y) || !isSize(w) || !isSize(h) || !oneOf(WIDTHS, width) || !oneOf(FILLS, fill)) return null
      return { ...base, type: value.type, width, fill, x, y, w, h }
    }
    case "line":
    case "arrow": {
      const { x1, y1, x2, y2, width } = value
      if (![x1, y1, x2, y2].every(isCoordinate) || !oneOf(WIDTHS, width)) return null
      return { ...base, type: value.type, width, x1: x1 as number, y1: y1 as number, x2: x2 as number, y2: y2 as number }
    }
    case "text": {
      const { x, y, text, size } = value
      if (!isCoordinate(x) || !isCoordinate(y) || typeof text !== "string" || text.length > LIMITS.text || !oneOf(FONT_SIZES, size)) return null
      return { ...base, type: "text", size, x, y, text: cleanText(text) }
    }
    case "note": {
      const { x, y, w, h, text, size } = value
      if (!isCoordinate(x) || !isCoordinate(y) || !isSize(w) || !isSize(h) || typeof text !== "string" || text.length > LIMITS.text || !oneOf(FONT_SIZES, size)) return null
      return { ...base, type: "note", size, x, y, w, h, text: cleanText(text) }
    }
    default:
      return null
  }
}

/** Text without control characters (keeping line breaks and tabs). */
export function cleanText(text: string) {
  return text.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "")
}

export function readElements(value: unknown, max: number = LIMITS.elements): Element[] | null {
  if (!Array.isArray(value) || value.length > max) return null
  const out: Element[] = []
  for (const item of value) {
    const element = readElement(item)
    if (element) out.push(element)
  }
  return out
}

/** The saved-file format: `{ "type": "hellyeah-whiteboard", "version": 1, "elements": [...] }`. */
export const FILE_TYPE = "hellyeah-whiteboard"

export function boardToFile(board: Board) {
  return JSON.stringify({ type: FILE_TYPE, version: 1, elements: visible(board) })
}

/** Reads a saved board, throwing a readable message when it isn't one. Tombstones are kept (autosave needs them). */
export function readBoardFile(raw: unknown): Board {
  if (!isRecord(raw) || raw.type !== FILE_TYPE || raw.version !== 1) throw new Error("This isn’t a whiteboard file.")
  const elements = readElements(raw.elements)
  if (!elements) throw new Error("This whiteboard file is damaged or too big.")
  const board: Record<string, Element> = {}
  for (const element of elements) if (wins(element, board[element.id])) board[element.id] = element
  return board
}

/** A board's saved form for autosave: every element, tombstones included, so late copies from a live session can't revive them. */
export function boardToSave(board: Board) {
  return { type: FILE_TYPE, version: 1 as const, elements: Object.values(board) }
}
