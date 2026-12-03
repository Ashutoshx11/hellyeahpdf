/**
 * Green-screen (chroma) key for the camera bubble, on the CPU with Canvas 2D: each pixel's colour is compared with
 * the key colour in the chroma plane of YCbCr (so shadows and highlights on the screen key out alike), made
 * transparent within the tolerance and faded over the softness, and the key colour's spill is pulled out of the
 * edges. The bubble is keyed at most 640 px across, so this is cheap enough for every frame, and it runs the same on
 * the page and in the export worker.
 */

import type { Chroma } from "../model/look.ts"

export type RGB = [number, number, number]

export function hexToRgb(hex: string): RGB {
  const value = parseInt(hex.slice(1), 16)
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255]
}

const cb = (r: number, g: number, b: number) => -0.168736 * r - 0.331264 * g + 0.5 * b
const cr = (r: number, g: number, b: number) => 0.5 * r - 0.418688 * g - 0.081312 * b

/** Distance below which a colour is fully keyed and the width of the fade above it, in chroma units (0–~180). */
export function keyRange(tolerance: number, softness: number) {
  const inner = (Math.min(100, Math.max(0, tolerance)) / 100) * 110
  const fade = 1 + (Math.min(100, Math.max(0, softness)) / 100) * 70
  return { inner, outer: inner + fade }
}

/** Alpha (0–1) for one pixel against the key. */
export function keyAlpha(r: number, g: number, b: number, key: RGB, tolerance: number, softness: number) {
  const { inner, outer } = keyRange(tolerance, softness)
  const distance = Math.hypot(cb(r, g, b) - cb(...key), cr(r, g, b) - cr(...key))
  if (distance <= inner) return 0
  if (distance >= outer) return 1
  const t = (distance - inner) / (outer - inner)
  return t * t * (3 - 2 * t)
}

/** Keys RGBA pixels in place. */
export function applyChromaKey(data: Uint8ClampedArray, chroma: Pick<Chroma, "color" | "tolerance" | "softness">) {
  const key = hexToRgb(chroma.color)
  // The key's strongest channel is the one that spills onto edges (green for a green screen).
  const spill = key.indexOf(Math.max(...key))
  const [o1, o2] = [0, 1, 2].filter((channel) => channel !== spill)
  for (let index = 0; index < data.length; index += 4) {
    const alpha = keyAlpha(data[index], data[index + 1], data[index + 2], key, chroma.tolerance, chroma.softness)
    if (alpha < 1) {
      // Pull the spill channel down to its neighbours on partly keyed pixels, so edges don't glow green.
      const limit = Math.max(data[index + o1], data[index + o2])
      if (data[index + spill] > limit) data[index + spill] = limit + (data[index + spill] - limit) * alpha
    }
    data[index + 3] = Math.round(data[index + 3] * alpha)
  }
}

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
/** Same shape as render/draw.ts's Picture. */
type Painter = { width: number; height: number; draw: (context: Ctx, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number) => void }

/** Largest side the camera is keyed at; it's scaled up from there if the bubble is bigger. */
export const KEY_SIZE = 640

let keyCanvas: OffscreenCanvas | HTMLCanvasElement | null = null

/**
 * The camera's crop `source` drawn at about the bubble's size (`width`×`height`, capped at KEY_SIZE), mirrored if
 * asked, with the key applied. Returns the canvas and the size of the drawn part.
 */
export function keyedCamera(picture: Painter, source: { x: number; y: number; width: number; height: number }, width: number, height: number, mirror: boolean, chroma: Pick<Chroma, "color" | "tolerance" | "softness">) {
  const scale = Math.min(1, KEY_SIZE / Math.max(width, height))
  const w = Math.max(1, Math.round(width * scale))
  const h = Math.max(1, Math.round(height * scale))
  if (!keyCanvas) keyCanvas = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(w, h) : document.createElement("canvas")
  if (keyCanvas.width !== w || keyCanvas.height !== h) { keyCanvas.width = w; keyCanvas.height = h }
  const context = keyCanvas.getContext("2d", { willReadFrequently: true }) as Ctx | null
  if (!context) return null
  context.setTransform(1, 0, 0, 1, 0, 0)
  context.clearRect(0, 0, w, h)
  if (mirror) context.setTransform(-1, 0, 0, 1, w, 0)
  picture.draw(context, source.x, source.y, source.width, source.height, 0, 0, w, h)
  context.setTransform(1, 0, 0, 1, 0, 0)
  const pixels = context.getImageData(0, 0, w, h)
  applyChromaKey(pixels.data, chroma)
  context.putImageData(pixels, 0, 0)
  return { canvas: keyCanvas, width: w, height: h }
}
