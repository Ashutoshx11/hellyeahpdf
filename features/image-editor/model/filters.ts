/**
 * Image adjustments. Browsers with canvas filters draw them with `ctx.filter`; the pixel functions below do
 * the same maths for browsers without (the CSS filter definitions, in the same order), so a picture looks the
 * same everywhere. Both preview and export go through the same path, so the download matches the screen.
 */

import { NO_ADJUSTMENTS, type Adjustments } from "./document.ts"

export function isNeutral(adjustments: Adjustments) {
  return (Object.keys(NO_ADJUSTMENTS) as (keyof Adjustments)[]).every((key) => adjustments[key] === NO_ADJUSTMENTS[key])
}

/** Colour part only, as a CSS filter list. Blur is separate because its radius depends on the drawing scale. */
export function colorFilter(adjustments: Adjustments) {
  const parts: string[] = []
  if (adjustments.brightness !== 100) parts.push(`brightness(${adjustments.brightness}%)`)
  if (adjustments.contrast !== 100) parts.push(`contrast(${adjustments.contrast}%)`)
  if (adjustments.saturation !== 100) parts.push(`saturate(${adjustments.saturation}%)`)
  if (adjustments.hue !== 0) parts.push(`hue-rotate(${adjustments.hue}deg)`)
  if (adjustments.grayscale !== 0) parts.push(`grayscale(${adjustments.grayscale}%)`)
  return parts
}

/** The full `ctx.filter` value; `blurPixels` is the blur radius in device pixels at the scale being drawn. */
export function canvasFilter(adjustments: Adjustments, blurPixels: number) {
  const parts = colorFilter(adjustments)
  if (blurPixels > 0) parts.push(`blur(${Math.round(blurPixels * 100) / 100}px)`)
  return parts.length ? parts.join(" ") : "none"
}

type Matrix = number[] // 3×3, row-major

// The matrices from the Filter Effects spec.
function saturateMatrix(s: number): Matrix {
  return [
    0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s,
    0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s,
    0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s,
  ]
}

function hueMatrix(degrees: number): Matrix {
  const a = (degrees * Math.PI) / 180
  const cos = Math.cos(a)
  const sin = Math.sin(a)
  return [
    0.213 + cos * 0.787 - sin * 0.213, 0.715 - cos * 0.715 - sin * 0.715, 0.072 - cos * 0.072 + sin * 0.928,
    0.213 - cos * 0.213 + sin * 0.143, 0.715 + cos * 0.285 + sin * 0.14, 0.072 - cos * 0.072 - sin * 0.283,
    0.213 - cos * 0.213 - sin * 0.787, 0.715 - cos * 0.715 + sin * 0.715, 0.072 + cos * 0.928 + sin * 0.072,
  ]
}

function grayscaleMatrix(g: number): Matrix {
  const a = 1 - g
  return [
    0.2126 + 0.7874 * a, 0.7152 - 0.7152 * a, 0.0722 - 0.0722 * a,
    0.2126 - 0.2126 * a, 0.7152 + 0.2848 * a, 0.0722 - 0.0722 * a,
    0.2126 - 0.2126 * a, 0.7152 - 0.7152 * a, 0.0722 + 0.9278 * a,
  ]
}

/**
 * Applies brightness, contrast, saturation, hue and grayscale to RGBA pixels (not premultiplied) in place,
 * in the same order as `colorFilter`. Each step clamps to 0–255 like the browser's filter chain.
 */
export function adjustPixels(data: Uint8ClampedArray, adjustments: Adjustments) {
  const b = adjustments.brightness / 100
  const c = adjustments.contrast / 100
  const s = adjustments.saturation / 100
  const steps: ((rgb: number[]) => number[])[] = []
  if (b !== 1) steps.push((rgb) => rgb.map((v) => v * b))
  if (c !== 1) steps.push((rgb) => rgb.map((v) => (v - 0.5) * c + 0.5))
  const matrices: Matrix[] = []
  if (s !== 1) matrices.push(saturateMatrix(s))
  if (adjustments.hue !== 0) matrices.push(hueMatrix(adjustments.hue))
  if (adjustments.grayscale !== 0) matrices.push(grayscaleMatrix(adjustments.grayscale / 100))
  for (const matrix of matrices) {
    steps.push((rgb) => [0, 1, 2].map((row) => matrix[row * 3] * rgb[0] + matrix[row * 3 + 1] * rgb[1] + matrix[row * 3 + 2] * rgb[2]))
  }
  if (!steps.length) return
  const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)
  for (let i = 0; i < data.length; i += 4) {
    let rgb = [data[i] / 255, data[i + 1] / 255, data[i + 2] / 255]
    for (const step of steps) rgb = step(rgb).map(clamp01)
    data[i] = Math.round(rgb[0] * 255)
    data[i + 1] = Math.round(rgb[1] * 255)
    data[i + 2] = Math.round(rgb[2] * 255)
  }
}

/**
 * A Gaussian-like blur of RGBA pixels: three box blurs per axis, on premultiplied colour so transparent edges
 * don't go dark. `sigma` is the Gaussian standard deviation in pixels, as CSS `blur()` takes it.
 */
export function blurPixels(data: Uint8ClampedArray, width: number, height: number, sigma: number) {
  if (sigma <= 0 || width < 1 || height < 1) return
  // Box sizes for three passes that approximate a Gaussian (Kovesi's method).
  const ideal = Math.sqrt((12 * sigma * sigma) / 3 + 1)
  let lower = Math.floor(ideal)
  if (lower % 2 === 0) lower--
  const upper = lower + 2
  const m = Math.round((12 * sigma * sigma - 3 * lower * lower - 12 * lower - 9) / (-4 * lower - 4))
  const radii = [0, 1, 2].map((index) => ((index < m ? lower : upper) - 1) / 2)

  const size = width * height
  const channels = [new Float32Array(size), new Float32Array(size), new Float32Array(size), new Float32Array(size)]
  for (let p = 0; p < size; p++) {
    const alpha = data[p * 4 + 3] / 255
    channels[0][p] = data[p * 4] * alpha
    channels[1][p] = data[p * 4 + 1] * alpha
    channels[2][p] = data[p * 4 + 2] * alpha
    channels[3][p] = data[p * 4 + 3]
  }
  const scratch = new Float32Array(size)
  for (const radius of radii) {
    if (radius < 1) continue
    for (const channel of channels) {
      boxPass(channel, scratch, width, height, radius, true)
      boxPass(scratch, channel, width, height, radius, false)
    }
  }
  for (let p = 0; p < size; p++) {
    const alpha = channels[3][p]
    data[p * 4 + 3] = Math.round(alpha)
    const scale = alpha > 0 ? 255 / alpha : 0
    data[p * 4] = Math.round(Math.min(255, channels[0][p] * scale))
    data[p * 4 + 1] = Math.round(Math.min(255, channels[1][p] * scale))
    data[p * 4 + 2] = Math.round(Math.min(255, channels[2][p] * scale))
  }
}

/** One running-sum box blur along rows (`horizontal`) or columns; pixels outside count as transparent. */
function boxPass(source: Float32Array, target: Float32Array, width: number, height: number, radius: number, horizontal: boolean) {
  const span = radius * 2 + 1
  const lines = horizontal ? height : width
  const length = horizontal ? width : height
  for (let line = 0; line < lines; line++) {
    const at = (index: number) => (horizontal ? line * width + index : index * width + line)
    let sum = 0
    for (let index = 0; index <= Math.min(radius, length - 1); index++) sum += source[at(index)]
    for (let index = 0; index < length; index++) {
      target[at(index)] = sum / span
      const add = index + radius + 1
      const drop = index - radius
      if (add < length) sum += source[at(add)]
      if (drop >= 0) sum -= source[at(drop)]
    }
  }
}
