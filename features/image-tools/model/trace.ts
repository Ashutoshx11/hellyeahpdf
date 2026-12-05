/**
 * Image to SVG: the settings people see, how they map onto the tracer's options, and the pixel work around
 * the tracer (size cap, palettes, background). Pure functions, shared by the trace worker and the tests.
 */

import type { Size } from "./geometry.ts"

export type PaletteMode = "color" | "grayscale" | "bw"

export type TraceSettings = {
  palette: PaletteMode
  /** Colours in the result (ignored for black and white). */
  colors: number
  /** 1 (simple shapes) … 5 (fine detail). */
  detail: number
  /** 0 (crisp) … 5 (very smooth). */
  smoothing: number
  removeBackground: boolean
}

export const TRACE_DEFAULTS: TraceSettings = { palette: "color", colors: 8, detail: 3, smoothing: 1, removeBackground: false }

export const COLOR_RANGE = { min: 2, max: 32 }

/**
 * Tracing works on at most this many pixels. Tracing time and memory grow with the pixel count and colours;
 * one megapixel keeps even 32 colours to a few seconds, and the SVG scales back up losslessly anyway.
 */
export const TRACE_MAX_PIXELS = 1_000_000

/** Larger sources are refused before decoding: a browser can't hold them reliably. */
export const SOURCE_MAX_PIXELS = 100_000_000
export const SOURCE_MAX_SIDE = 16_384

/** The size to trace at: the source, or scaled down to fit the cap. `null` when the source is too big to open. */
export function traceSize(source: Size): (Size & { scaled: boolean }) | null {
  if (source.width < 1 || source.height < 1) return null
  if (source.width > SOURCE_MAX_SIDE || source.height > SOURCE_MAX_SIDE || source.width * source.height > SOURCE_MAX_PIXELS) return null
  const pixels = source.width * source.height
  if (pixels <= TRACE_MAX_PIXELS) return { ...source, scaled: false }
  const scale = Math.sqrt(TRACE_MAX_PIXELS / pixels)
  return { width: Math.max(1, Math.floor(source.width * scale)), height: Math.max(1, Math.floor(source.height * scale)), scaled: true }
}

/** Below this on either side there are too few pixels to find shapes in, and the SVG comes back empty. */
export const TRACE_MIN_SIDE = 8

/** Why an image this small can't be traced, or `null` when it's big enough. */
export function tooSmallMessage(source: Size) {
  if (source.width >= TRACE_MIN_SIDE && source.height >= TRACE_MIN_SIDE) return null
  return `${source.width} × ${source.height} px is too small to trace. Use an image at least ${TRACE_MIN_SIDE} px on each side.`
}

export function tooLargeMessage(source: Size) {
  return `${source.width} × ${source.height} px is too big to trace in a browser (the limit is ${SOURCE_MAX_PIXELS / 1_000_000} megapixels and ${SOURCE_MAX_SIDE.toLocaleString("en-US")} px a side). Make it smaller first with Resize Images.`
}

const clampInt = (value: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(Number.isFinite(value) ? value : min)))

/** The colours the tracer will use. */
export const colorCount = (settings: TraceSettings) => (settings.palette === "bw" ? 2 : clampInt(settings.colors, COLOR_RANGE.min, COLOR_RANGE.max))

/** Options for imagetracerjs. See its options.md; anything not set here keeps the library default. */
export type TracerOptions = {
  ltres: number
  qtres: number
  pathomit: number
  rightangleenhance: boolean
  colorsampling: number
  numberofcolors: number
  mincolorratio: number
  colorquantcycles: number
  layering: number
  strokewidth: number
  linefilter: boolean
  scale: number
  roundcoords: number
  viewbox: boolean
  desc: boolean
  lcpr: number
  qcpr: number
  blurradius: number
  blurdelta: number
}

/**
 * Detail: how small a speck is kept (`pathomit`, in traced pixels) and how closely lines and curves follow
 * the edge (`ltres`/`qtres`; smaller is closer). Smoothing: a selective blur before tracing, and from 2 on,
 * right angles are rounded and stray one-pixel lines filtered.
 */
export function tracerOptions(settings: TraceSettings): TracerOptions {
  const detail = clampInt(settings.detail, 1, 5)
  const smoothing = clampInt(settings.smoothing, 0, 5)
  const PATHOMIT = [0, 40, 16, 8, 3, 0]
  const TOLERANCE = [0, 2.5, 1.6, 1, 0.6, 0.3]
  return {
    ltres: TOLERANCE[detail],
    qtres: TOLERANCE[detail],
    pathomit: PATHOMIT[detail],
    rightangleenhance: smoothing < 2,
    // The palette is always passed in (see `buildPalette`); colour sampling is then unused.
    colorsampling: 2,
    numberofcolors: colorCount(settings),
    mincolorratio: 0,
    colorquantcycles: settings.palette === "bw" ? 1 : 3,
    layering: 0,
    // Hairline strokes in each path's own colour close the slivers between neighbouring shapes.
    strokewidth: 1,
    linefilter: smoothing >= 2,
    scale: 1,
    roundcoords: 1,
    viewbox: true,
    desc: false,
    lcpr: 0,
    qcpr: 0,
    blurradius: smoothing,
    blurdelta: 20 + smoothing * 16,
  }
}

export type Rgba = { r: number; g: number; b: number; a: number }

/** Greys or pure black and white before tracing. Alpha is kept, so transparent areas stay one colour. */
export function preparePixels(data: Uint8ClampedArray, palette: PaletteMode) {
  if (palette === "color") return data
  for (let index = 0; index < data.length; index += 4) {
    const luma = Math.round(0.2126 * data[index] + 0.7152 * data[index + 1] + 0.0722 * data[index + 2])
    const value = palette === "bw" ? (luma < 128 ? 0 : 255) : luma
    data[index] = data[index + 1] = data[index + 2] = value
    if (palette === "bw") data[index + 3] = data[index + 3] < 128 ? 0 : 255
  }
  return data
}

/**
 * A starting palette by a median-cut style split over a sample of pixels: deterministic (the same image always traces the
 * same way) and it finds small but distinct colours the tracer's own grid sampling misses.
 */
export function buildPalette(data: Uint8ClampedArray, count: number, maxSamples = 40_000): Rgba[] {
  const pixels = data.length / 4
  const step = Math.max(1, Math.floor(pixels / maxSamples))
  const samples: number[][] = []
  for (let pixel = 0; pixel < pixels; pixel += step) {
    const index = pixel * 4
    samples.push([data[index], data[index + 1], data[index + 2], data[index + 3]])
  }
  if (!samples.length) return [{ r: 0, g: 0, b: 0, a: 255 }]
  let boxes: number[][][] = [samples]
  while (boxes.length < count) {
    // Split the box with the widest channel range at its median.
    let best = -1
    let bestChannel = 0
    let bestRange = 0
    boxes.forEach((box, index) => {
      if (box.length < 2) return
      for (let channel = 0; channel < 4; channel++) {
        let min = 255
        let max = 0
        for (const sample of box) { if (sample[channel] < min) min = sample[channel]; if (sample[channel] > max) max = sample[channel] }
        if (max - min > bestRange) { bestRange = max - min; best = index; bestChannel = channel }
      }
    })
    if (best < 0 || bestRange === 0) break
    // Split at the middle of the range, not the median count: a small but distinct colour (a red logo on a
    // white page) then gets a box of its own instead of being averaged into the background.
    const box = boxes[best].slice().sort((a, b) => a[bestChannel] - b[bestChannel])
    const cut = (box[0][bestChannel] + box[box.length - 1][bestChannel]) / 2
    const middle = Math.max(1, box.findIndex((sample) => sample[bestChannel] > cut))
    boxes = [...boxes.slice(0, best), box.slice(0, middle), box.slice(middle), ...boxes.slice(best + 1)]
  }
  const palette = boxes.map((box) => {
    const sum = [0, 0, 0, 0]
    for (const sample of box) for (let channel = 0; channel < 4; channel++) sum[channel] += sample[channel]
    return { r: Math.round(sum[0] / box.length), g: Math.round(sum[1] / box.length), b: Math.round(sum[2] / box.length), a: Math.round(sum[3] / box.length) }
  })
  // Fewer distinct colours than asked for: repeat the last so the tracer still gets `count` entries.
  while (palette.length < count) palette.push({ ...palette[palette.length - 1] })
  return palette
}

/** The fixed palette for black and white. */
export const BW_PALETTE: Rgba[] = [{ r: 0, g: 0, b: 0, a: 255 }, { r: 255, g: 255, b: 255, a: 255 }]

/**
 * The background: the palette colour found most often along the image's edge, from the tracer's indexed
 * array (which has a one-cell border of -1 round the image).
 */
export function backgroundIndex(indexed: number[][], colors: number) {
  const counts = new Array<number>(colors).fill(0)
  const height = indexed.length - 2
  const width = (indexed[0]?.length ?? 2) - 2
  const count = (row: number, column: number) => {
    const value = indexed[row]?.[column]
    if (value !== undefined && value >= 0 && value < colors) counts[value]++
  }
  for (let column = 1; column <= width; column++) { count(1, column); count(height, column) }
  for (let row = 2; row < height; row++) { count(row, 1); count(row, width) }
  let best = 0
  for (let index = 1; index < colors; index++) if (counts[index] > counts[best]) best = index
  return best
}

/**
 * The finished SVG's opening tag: the traced shapes keep their own coordinates in the viewBox, and the
 * width and height are the original image's, so it opens at the same size.
 */
export function svgHeader(traced: Size, original: Size) {
  return `<svg xmlns="http://www.w3.org/2000/svg" version="1.1" width="${original.width}" height="${original.height}" viewBox="0 0 ${traced.width} ${traced.height}">`
}

/** Replaces the tracer's own opening tag (which carries a non-standard `desc` attribute) with ours. */
export function finishSvg(svg: string, traced: Size, original: Size) {
  const end = svg.indexOf(">")
  if (!svg.startsWith("<svg") || end < 0) throw new Error("The tracer returned something that isn’t an SVG.")
  return `<?xml version="1.0" encoding="UTF-8"?>\n${svgHeader(traced, original)}${svg.slice(end + 1)}`
}
