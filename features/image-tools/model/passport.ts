/**
 * Passport and ID photo sizes, print sheets and the pixel maths behind them. Pure functions, shared by the
 * page, the renderer and the tests.
 */

import type { Rect, Size } from "./geometry.ts"
import { coverScale, type Placement } from "./placement.ts"

export type Unit = "mm" | "in"

export const PRINT_DPI = 300
export const MM_PER_INCH = 25.4

export type PassportPreset = {
  id: string
  label: string
  /** Where the size is used, shown under the label. */
  region: string
  width: number
  height: number
  unit: Unit
  /** Head height (chin to crown) the rules ask for, in `unit`. The guide is drawn at the middle of the range. */
  head: [number, number]
}

/**
 * Common official sizes. Rules change and differ by office, so the page says to check them; the guide is
 * a placement aid, not a compliance check.
 */
export const PASSPORT_PRESETS: PassportPreset[] = [
  { id: "india", label: "India", region: "Passport, visa and most Indian IDs", width: 35, height: 45, unit: "mm", head: [32, 36] },
  { id: "us", label: "United States", region: "Passport and visa, 2 × 2 in", width: 2, height: 2, unit: "in", head: [1, 1.375] },
  { id: "uk-eu", label: "UK / EU / Schengen", region: "Passports and Schengen visas", width: 35, height: 45, unit: "mm", head: [29, 36] },
  { id: "canada", label: "Canada", region: "Passport", width: 50, height: 70, unit: "mm", head: [31, 36] },
  { id: "china", label: "China", region: "Passport and visa", width: 33, height: 48, unit: "mm", head: [28, 33] },
  { id: "japan", label: "Japan", region: "Passport and visa", width: 35, height: 45, unit: "mm", head: [32, 36] },
]

export type CustomSize = { width: number; height: number; unit: Unit }

/** Sensible bounds for a custom photo: from a stamp-sized 10 mm up to a 6-inch print side. */
export const CUSTOM_LIMITS: Record<Unit, { min: number; max: number; step: number }> = {
  mm: { min: 10, max: 150, step: 1 },
  in: { min: 0.4, max: 6, step: 0.05 },
}

export function clampCustom(size: CustomSize): CustomSize {
  const { min, max } = CUSTOM_LIMITS[size.unit]
  const fit = (value: number) => (Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min)
  return { unit: size.unit, width: fit(size.width), height: fit(size.height) }
}

/** A custom size as a preset, with a typical head guide (about 75% of the height). */
export function customPreset(size: CustomSize): PassportPreset {
  const { width, height, unit } = clampCustom(size)
  return { id: "custom", label: "Custom", region: `${formatLength(width, unit)} × ${formatLength(height, unit)}`, width, height, unit, head: [height * 0.68, height * 0.8] }
}

export const toMillimetres = (value: number, unit: Unit) => (unit === "mm" ? value : value * MM_PER_INCH)

/** A printed length in whole pixels at `dpi`: 35 mm at 300 dpi is 413 px, 2 in is 600 px. */
export function lengthToPixels(value: number, unit: Unit, dpi = PRINT_DPI) {
  return Math.max(1, Math.round((toMillimetres(value, unit) / MM_PER_INCH) * dpi))
}

/** The photo's exact pixel size for printing at `dpi`. */
export function presetPixels(preset: Pick<PassportPreset, "width" | "height" | "unit">, dpi = PRINT_DPI): Size {
  return { width: lengthToPixels(preset.width, preset.unit, dpi), height: lengthToPixels(preset.height, preset.unit, dpi) }
}

/** Enlarging the photo more than this to fill the frame makes a print that looks soft, so it's pointed out. */
export const PASSPORT_MAX_ENLARGE = 1.5

/** How many output pixels each photo pixel becomes at this placement; over 1 means the photo is enlarged. */
export function enlargement(photo: Size, frame: Size, placement: Pick<Placement, "zoom">) {
  return coverScale(photo, frame) * placement.zoom
}

export function presetMillimetres(preset: Pick<PassportPreset, "width" | "height" | "unit">): Size {
  return { width: toMillimetres(preset.width, preset.unit), height: toMillimetres(preset.height, preset.unit) }
}

export function formatLength(value: number, unit: Unit) {
  const rounded = unit === "mm" ? Math.round(value * 10) / 10 : Math.round(value * 1000) / 1000
  return `${rounded} ${unit}`
}

/** "35 × 45 mm", "2 × 2 in". */
export function formatSize(preset: Pick<PassportPreset, "width" | "height" | "unit">) {
  const number = (value: number) => String(preset.unit === "mm" ? Math.round(value * 10) / 10 : Math.round(value * 1000) / 1000)
  return `${number(preset.width)} × ${number(preset.height)} ${preset.unit}`
}

/**
 * Where the head should go, as fractions of the photo: an oval for the middle of the allowed head height,
 * with a bit more room under the chin than above the crown, and the eye line about 45% down the head.
 */
export function headGuide(preset: PassportPreset) {
  const height = preset.height
  const head = Math.min(height * 0.95, (preset.head[0] + preset.head[1]) / 2)
  const top = (height - head) * 0.35
  const ovalHeight = head / height
  const ovalWidth = Math.min(0.95, (head * 0.74) / preset.width)
  return {
    crown: top / height,
    chin: (top + head) / height,
    eyes: (top + head * 0.45) / height,
    oval: { x: 0.5 - ovalWidth / 2, y: top / height, width: ovalWidth, height: ovalHeight },
    /** The allowed range, as fractions of the photo's height. */
    range: [preset.head[0] / height, preset.head[1] / height] as [number, number],
  }
}

/* ------------------------------------------------------------ print sheets */

export type SheetId = "4x6" | "a4"

export const SHEETS: Record<SheetId, { label: string; width: number; height: number }> = {
  "4x6": { label: "4 × 6 in", width: 101.6, height: 152.4 },
  a4: { label: "A4", width: 210, height: 297 },
}

export type SheetLayout = {
  /** The sheet as printed, in mm, turned whichever way fits more copies. */
  width: number
  height: number
  landscape: boolean
  columns: number
  rows: number
  /** Each copy, in mm from the top-left of the sheet. */
  cells: Rect[]
  /** Cut lines along every column and row edge, in mm. */
  cuts: { x: number[]; y: number[] }
}

export type SheetSpacing = { margin: number; gap: number }

/** 3 mm round the edge (inside what photo printers can print) and 2 mm between copies for the scissors. */
export const SHEET_SPACING: SheetSpacing = { margin: 3, gap: 2 }

const EPSILON = 1e-6

function fit(length: number, item: number, { margin, gap }: SheetSpacing) {
  const usable = length - 2 * margin
  return usable < item - EPSILON ? 0 : Math.floor((usable + gap + EPSILON) / (item + gap))
}

/**
 * As many copies of a photo (in mm) as fit on a sheet, in a centred grid. The sheet is turned to landscape
 * when that fits more; the photo itself always stays upright.
 */
export function tileSheet(sheet: Size, photo: Size, spacing: SheetSpacing = SHEET_SPACING): SheetLayout {
  const layout = (width: number, height: number) => {
    const columns = fit(width, photo.width, spacing)
    const rows = fit(height, photo.height, spacing)
    return { width, height, columns, rows, count: columns * rows }
  }
  const portrait = layout(Math.min(sheet.width, sheet.height), Math.max(sheet.width, sheet.height))
  const landscape = layout(portrait.height, portrait.width)
  const best = landscape.count > portrait.count ? landscape : portrait
  const blockWidth = best.columns * photo.width + Math.max(0, best.columns - 1) * spacing.gap
  const blockHeight = best.rows * photo.height + Math.max(0, best.rows - 1) * spacing.gap
  const left = (best.width - blockWidth) / 2
  const top = (best.height - blockHeight) / 2
  const cells: Rect[] = []
  for (let row = 0; row < best.rows; row++) {
    for (let column = 0; column < best.columns; column++) {
      cells.push({ x: left + column * (photo.width + spacing.gap), y: top + row * (photo.height + spacing.gap), width: photo.width, height: photo.height })
    }
  }
  const unique = (values: number[]) => [...new Set(values.map((value) => Math.round(value * 1000) / 1000))].sort((a, b) => a - b)
  return {
    width: best.width,
    height: best.height,
    landscape: best === landscape,
    columns: best.columns,
    rows: best.rows,
    cells,
    cuts: { x: unique(cells.flatMap((cell) => [cell.x, cell.x + cell.width])), y: unique(cells.flatMap((cell) => [cell.y, cell.y + cell.height])) },
  }
}

/** Millimetres on a sheet to whole pixels at `dpi`. */
export const mmToPixels = (mm: number, dpi = PRINT_DPI) => Math.round((mm / MM_PER_INCH) * dpi)

/** Millimetres to PDF points (1/72 in). */
export const mmToPoints = (mm: number) => (mm / MM_PER_INCH) * 72

/* ----------------------------------------------------------- adjustments */

/** −50…+50 slider values to the factors CSS `brightness()` and `contrast()` take. */
export const adjustFactor = (value: number) => Math.max(0, 1 + value / 100)

/** The same adjustment as a CSS filter, for the live preview. */
export function adjustFilter(brightness: number, contrast: number) {
  if (!brightness && !contrast) return undefined
  return `brightness(${adjustFactor(brightness)}) contrast(${adjustFactor(contrast)})`
}

/** A 256-entry table: brightness, then contrast, exactly as the CSS filter `brightness(b) contrast(c)` does. */
export function adjustTable(brightness: number, contrast: number) {
  const b = adjustFactor(brightness)
  const c = adjustFactor(contrast)
  const table = new Uint8ClampedArray(256)
  for (let value = 0; value < 256; value++) {
    const bright = Math.min(255, value * b)
    table[value] = Math.round((bright - 127.5) * c + 127.5)
  }
  return table
}

/** Applies brightness and contrast to RGBA pixels in place. Alpha is left alone. */
export function adjustPixels(data: Uint8ClampedArray, brightness: number, contrast: number) {
  if (!brightness && !contrast) return data
  const table = adjustTable(brightness, contrast)
  for (let index = 0; index < data.length; index += 4) {
    data[index] = table[data[index]]
    data[index + 1] = table[data[index + 1]]
    data[index + 2] = table[data[index + 2]]
  }
  return data
}

/* ------------------------------------------------------------- JPEG DPI */

/**
 * Sets a JPEG's print resolution in its JFIF header, so printers and photo shops print it at the right size.
 * Browsers write JFIF with no resolution (0 or 1:1); a JPEG without JFIF gets one inserted.
 */
export function setJpegDpi(bytes: Uint8Array, dpi: number): Uint8Array {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new Error("Not a JPEG")
  const density = Math.max(1, Math.min(65535, Math.round(dpi)))
  const isJfif = bytes[2] === 0xff && bytes[3] === 0xe0 && String.fromCharCode(...bytes.subarray(6, 11)) === "JFIF\0"
  if (isJfif) {
    const copy = bytes.slice()
    copy[13] = 1 // dots per inch
    copy[14] = density >> 8
    copy[15] = density & 0xff
    copy[16] = density >> 8
    copy[17] = density & 0xff
    return copy
  }
  const app0 = new Uint8Array([0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x01, density >> 8, density & 0xff, density >> 8, density & 0xff, 0x00, 0x00])
  const out = new Uint8Array(bytes.length + app0.length)
  out.set(bytes.subarray(0, 2), 0)
  out.set(app0, 2)
  out.set(bytes.subarray(2), 2 + app0.length)
  return out
}

/** The resolution in a JPEG's JFIF header, or null when it has none in dots per inch. */
export function readJpegDpi(bytes: Uint8Array): number | null {
  const isJfif = bytes[2] === 0xff && bytes[3] === 0xe0 && String.fromCharCode(...bytes.subarray(6, 11)) === "JFIF\0"
  if (!isJfif || bytes[13] !== 1) return null
  return (bytes[14] << 8) | bytes[15]
}
