/**
 * Tiling and size limits for the AI image tools. The upscaler runs on small overlapping tiles so memory stays
 * flat however big the photo is; each tile keeps only its core, so the overlap hides the seams. Pure functions.
 */

import type { Rect, Size } from "./geometry.ts"

export type Tile = {
  /** What the model reads: the core plus up to `overlap` pixels of context on each side, inside the image. */
  read: Rect
  /** The part of the image this tile is responsible for. Cores cover the image exactly once. */
  core: Rect
}

/**
 * Splits an image into tiles at most `tile` pixels square. Cores are `tile − 2 × overlap` wide (the last in
 * each row or column may be smaller) and line up on multiples of 4, so a ×4 output halves cleanly for ×2.
 */
export function planTiles(size: Size, tile: number, overlap: number): Tile[] {
  if (overlap < 0 || tile - 2 * overlap < 4) throw new RangeError("The tile must be bigger than twice its overlap")
  const step = Math.max(4, Math.floor((tile - 2 * overlap) / 4) * 4)
  const tiles: Tile[] = []
  for (let y = 0; y < size.height; y += step) {
    for (let x = 0; x < size.width; x += step) {
      const core = { x, y, width: Math.min(step, size.width - x), height: Math.min(step, size.height - y) }
      const left = Math.max(0, x - overlap)
      const top = Math.max(0, y - overlap)
      const right = Math.min(size.width, x + core.width + overlap)
      const bottom = Math.min(size.height, y + core.height + overlap)
      tiles.push({ core, read: { x: left, y: top, width: right - left, height: bottom - top } })
    }
  }
  return tiles
}

/** Larger tiles on a GPU (fewer passes), smaller on the CPU (each pass stays a few seconds, so progress moves). */
export const TILE = { webgpu: { tile: 512, overlap: 16 }, wasm: { tile: 192, overlap: 12 } } as const

export type UpscaleFactor = 2 | 4

/** The biggest upscaled image: 8192 px a side and 36 megapixels (about 144 MB of pixels while it's built). */
export const UPSCALE_MAX_SIDE = 8192
export const UPSCALE_MAX_PIXELS = 36_000_000

export function upscaledSize(size: Size, factor: UpscaleFactor): Size {
  return { width: size.width * factor, height: size.height * factor }
}

/** Why an image can't be upscaled by `factor`, or null when it can. */
export function upscaleLimit(size: Size, factor: UpscaleFactor): string | null {
  const out = upscaledSize(size, factor)
  if (out.width > UPSCALE_MAX_SIDE || out.height > UPSCALE_MAX_SIDE || out.width * out.height > UPSCALE_MAX_PIXELS) {
    const maxSide = Math.floor(Math.min(UPSCALE_MAX_SIDE, Math.sqrt(UPSCALE_MAX_PIXELS * Math.max(size.width, size.height) / Math.min(size.width, size.height))) / factor)
    // 2× is offered only when it really fits; otherwise the only way is a smaller image.
    const twoFits = factor === 4 && upscaleLimit(size, 2) === null
    return `Too large for ${factor}×: the result would be ${out.width} × ${out.height}. At ${factor}× the longest side can be up to about ${maxSide} px; ${twoFits ? "choose 2×, or resize it first." : `resize it to ${maxSide} px or less first.`}`
  }
  return null
}

/** Background removal and object removal decode the whole photo; past this they'd risk running out of memory. */
export const AI_MAX_PIXELS = 40_000_000

export function sizeLimit(size: Size): string | null {
  if (size.width * size.height > AI_MAX_PIXELS) {
    return `This image is ${(size.width * size.height / 1e6).toFixed(0)} megapixels; the limit is ${AI_MAX_PIXELS / 1e6}. Resize it first.`
  }
  return null
}
