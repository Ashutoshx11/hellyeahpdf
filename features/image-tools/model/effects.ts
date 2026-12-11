/**
 * The pure parts of Rotate & Flip, Watermark and Photo Filters: output sizes, where a watermark goes, and the
 * colour maths applied to each pixel. Shared by the worker, the live preview and the tests.
 */

import type { Size } from "./geometry.ts"

/* ------------------------------------------------------------ rotate & flip */

/** Clockwise quarter turns. */
export type QuarterTurn = 0 | 90 | 180 | 270

export type TurnSpec = { turn: QuarterTurn; flipH: boolean; flipV: boolean }

export const NO_TURN: TurnSpec = { turn: 0, flipH: false, flipV: false }

/** A quarter turn left or right from `turn`. */
export function turnBy(turn: QuarterTurn, by: 90 | -90): QuarterTurn {
  return (((turn + by) % 360) + 360) % 360 as QuarterTurn
}

/** The picture's size once turned: a quarter turn swaps width and height. */
export function turnedSize(size: Size, turn: QuarterTurn): Size {
  return turn % 180 ? { width: size.height, height: size.width } : { width: size.width, height: size.height }
}

export const isNoTurn = (spec: TurnSpec) => spec.turn === 0 && !spec.flipH && !spec.flipV

/** "Turned 90° right, flipped left to right" for the settings summary. */
export function describeTurn(spec: TurnSpec) {
  const parts: string[] = []
  if (spec.turn === 90) parts.push("turned 90° right")
  if (spec.turn === 180) parts.push("turned 180°")
  if (spec.turn === 270) parts.push("turned 90° left")
  if (spec.flipH) parts.push("flipped left to right")
  if (spec.flipV) parts.push("flipped top to bottom")
  if (!parts.length) return "Upright, as the photo is shown. Sideways phone photos are saved upright too."
  const text = parts.join(", ")
  return `${text[0].toUpperCase()}${text.slice(1)}.`
}

/* ------------------------------------------------------------ watermark */

/** Where a watermark sits: one of nine spots, or repeated across the whole picture. */
export type MarkPosition = "top-left" | "top" | "top-right" | "left" | "center" | "right" | "bottom-left" | "bottom" | "bottom-right" | "tile"

export const MARK_POSITIONS: MarkPosition[] = ["top-left", "top", "top-right", "left", "center", "right", "bottom-left", "bottom", "bottom-right"]

export type WatermarkSpec = {
  kind: "text" | "logo"
  text: string
  /** The logo picture, for kind "logo". */
  logo?: Blob
  /** #rrggbb, for text. */
  color: string
  /** Text: the letters' height as a percentage of the picture's shorter side. Logo: its width as a percentage of the picture's. */
  size: number
  /** 0–100. */
  opacity: number
  position: MarkPosition
  /** Degrees, counter-clockwise when positive (rising to the right); tiled marks usually lean at 30°. */
  angle: number
}

export const WATERMARK_DEFAULTS: WatermarkSpec = { kind: "text", text: "© Your name", color: "#ffffff", size: 6, opacity: 60, position: "bottom-right", angle: 0 }

/** The gap between a corner mark and the edge, as a share of the shorter side. */
export const MARK_MARGIN = 0.03

/** Text marks: the font's pixel size for this picture. `size` is a percentage of the shorter side, 1–30. */
export function markFontSize(image: Size, size: number) {
  return Math.max(6, Math.round((Math.min(image.width, image.height) * clamp(size, 1, 30)) / 100))
}

/** Logo marks: the logo's drawn size, `size` percent of the picture's width (5–80), keeping the logo's shape. */
export function markLogoSize(image: Size, logo: Size, size: number): Size {
  const width = Math.max(1, Math.round((image.width * clamp(size, 2, 80)) / 100))
  return { width, height: Math.max(1, Math.round((width * logo.height) / Math.max(1, logo.width))) }
}

/**
 * The centres of every copy of a mark `mark` big on a picture `image` big. One for a spot; for "tile", a grid laid
 * along the mark's own slant (`angle` degrees, counter-clockwise), rows offset by half a step like bricks, so copies
 * never run into each other whatever the angle. For a spot, `mark` is the box the mark covers once leaned; for
 * "tile", its upright size.
 */
export function markCentres(image: Size, mark: Size, position: MarkPosition, angle = 0): { x: number; y: number }[] {
  const margin = Math.round(Math.min(image.width, image.height) * MARK_MARGIN)
  if (position === "tile") {
    const shorter = Math.min(image.width, image.height)
    const stepU = Math.max(mark.width * 1.2 + mark.height, shorter / 12, 24)
    const stepV = Math.max(mark.height * 3.5, shorter / 16, 24)
    const radians = (angle * Math.PI) / 180
    const cos = Math.cos(radians)
    const sin = Math.sin(radians)
    const reach = Math.hypot(image.width, image.height) / 2 + Math.hypot(mark.width, mark.height)
    const pad = Math.hypot(mark.width, mark.height) / 2
    const centres: { x: number; y: number }[] = []
    for (let row = -Math.ceil(reach / stepV); row <= Math.ceil(reach / stepV); row++) {
      for (let column = -Math.ceil(reach / stepU) - 1; column <= Math.ceil(reach / stepU); column++) {
        const u = column * stepU + (row % 2 ? stepU / 2 : 0)
        const v = row * stepV
        const x = image.width / 2 + u * cos + v * sin
        const y = image.height / 2 - u * sin + v * cos
        if (x >= -pad && x <= image.width + pad && y >= -pad && y <= image.height + pad) centres.push({ x: Math.round(x), y: Math.round(y) })
      }
    }
    return centres
  }
  const column = position.endsWith("left") ? 0 : position.endsWith("right") ? 2 : 1
  const row = position.startsWith("top") ? 0 : position.startsWith("bottom") ? 2 : 1
  const x = [margin + mark.width / 2, image.width / 2, image.width - margin - mark.width / 2][column]
  const y = [margin + mark.height / 2, image.height / 2, image.height - margin - mark.height / 2][row]
  return [{ x: Math.round(x), y: Math.round(y) }]
}

/** A watermark that would draw nothing. */
export function watermarkProblem(spec: WatermarkSpec) {
  if (spec.kind === "text" && !spec.text.trim()) return "Type the watermark text."
  if (spec.kind === "logo" && !spec.logo) return "Choose a logo image."
  return null
}

/* ------------------------------------------------------------ photo filters */

export type FilterLook = "none" | "bw" | "sepia"

export type AdjustSpec = {
  /** −100…100; 0 leaves the picture as it is. */
  brightness: number
  contrast: number
  saturation: number
  /** Negative is cooler (bluer), positive warmer (more orange). */
  warmth: number
  look: FilterLook
}

export const NO_ADJUST: AdjustSpec = { brightness: 0, contrast: 0, saturation: 0, warmth: 0, look: "none" }

export type FilterPreset = "original" | "vivid" | "warm" | "cool" | "fade" | "bw" | "sepia" | "dramatic"

export const FILTER_PRESETS: Record<FilterPreset, { label: string; spec: AdjustSpec }> = {
  original: { label: "Original", spec: NO_ADJUST },
  vivid: { label: "Vivid", spec: { brightness: 4, contrast: 18, saturation: 35, warmth: 0, look: "none" } },
  warm: { label: "Warm", spec: { brightness: 3, contrast: 6, saturation: 10, warmth: 35, look: "none" } },
  cool: { label: "Cool", spec: { brightness: 2, contrast: 6, saturation: 0, warmth: -35, look: "none" } },
  fade: { label: "Fade", spec: { brightness: 8, contrast: -30, saturation: -25, warmth: 8, look: "none" } },
  dramatic: { label: "Dramatic", spec: { brightness: -6, contrast: 40, saturation: -15, warmth: 0, look: "none" } },
  bw: { label: "Black & white", spec: { brightness: 0, contrast: 12, saturation: 0, warmth: 0, look: "bw" } },
  sepia: { label: "Sepia", spec: { brightness: 2, contrast: 4, saturation: 0, warmth: 0, look: "sepia" } },
}

export const isNoAdjust = (spec: AdjustSpec) => spec.look === "none" && !spec.brightness && !spec.contrast && !spec.saturation && !spec.warmth

/** The preset these settings match, or null when they were changed by hand. */
export function matchingPreset(spec: AdjustSpec): FilterPreset | null {
  for (const [id, preset] of Object.entries(FILTER_PRESETS) as [FilterPreset, { spec: AdjustSpec }][]) {
    const p = preset.spec
    if (p.look === spec.look && p.brightness === spec.brightness && p.contrast === spec.contrast && p.saturation === spec.saturation && p.warmth === spec.warmth) return id
  }
  return null
}

/**
 * A 256-entry table per channel for brightness, contrast and warmth (each channel on its own), then saturation and
 * the look per pixel. Alpha is left alone. Works in place on RGBA bytes, as from getImageData.
 */
export function applyAdjust(data: Uint8ClampedArray, spec: AdjustSpec) {
  if (isNoAdjust(spec)) return
  const brightness = clamp(spec.brightness, -100, 100) * 1.28
  const contrast = clamp(spec.contrast, -100, 100) / 100
  // Contrast pivots on mid-grey; +100 is about 3× steeper, −100 flattens to a quarter.
  const slope = contrast >= 0 ? 1 + contrast * 2 : 1 + contrast * 0.75
  const warmth = clamp(spec.warmth, -100, 100) * 0.3
  const table = (shift: number) => {
    const lut = new Uint8ClampedArray(256)
    for (let value = 0; value < 256; value++) lut[value] = (value - 128) * slope + 128 + brightness + shift
    return lut
  }
  const red = table(warmth)
  const green = table(warmth * 0.25)
  const blue = table(-warmth)
  const saturation = 1 + clamp(spec.saturation, -100, 100) / 100
  const look = spec.look
  for (let index = 0; index < data.length; index += 4) {
    let r = red[data[index]]
    let g = green[data[index + 1]]
    let b = blue[data[index + 2]]
    // Rec. 601 luma: what the eye reads as brightness.
    const luma = 0.299 * r + 0.587 * g + 0.114 * b
    if (look === "bw") {
      r = g = b = luma
    } else if (look === "sepia") {
      r = luma * 1.07 + 20
      g = luma * 0.87 + 10
      b = luma * 0.6
    } else if (saturation !== 1) {
      r = luma + (r - luma) * saturation
      g = luma + (g - luma) * saturation
      b = luma + (b - luma) * saturation
    }
    data[index] = r
    data[index + 1] = g
    data[index + 2] = b
  }
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, Number.isFinite(value) ? value : 0))
}
