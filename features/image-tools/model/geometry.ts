/** Sizes and crop boxes for the image tools, in image pixels. Pure functions shared by the worker, pages and tests. */

export type Size = { width: number; height: number }
export type Rect = { x: number; y: number; width: number; height: number }

export type ResizeOptions =
  | { mode: "percent"; percent: number; allowUpscale: boolean }
  /** `width` or `height` may be left out to follow the other one. */
  | { mode: "exact"; width?: number; height?: number; fit: "inside" | "fill" | "stretch"; allowUpscale: boolean }
  | { mode: "longest"; size: number; allowUpscale: boolean }

/** Browsers refuse canvases past these limits (Chromium: 32767 px a side, 268 million pixels). */
export const MAX_SIDE = 32_767
export const MAX_PIXELS = 268_000_000

const whole = (value: number) => Math.max(1, Math.round(value))
const positive = (value: number | undefined) => (value !== undefined && Number.isFinite(value) && value > 0 ? value : undefined)

/** What to draw: which part of the source, and how big the output is. */
export type RenderPlan = { source: Rect; width: number; height: number }

const full = (size: Size): Rect => ({ x: 0, y: 0, width: size.width, height: size.height })

/** The output of a resize. Never larger than the source unless `allowUpscale` is on. */
export function planResize(size: Size, options: ResizeOptions): RenderPlan {
  const cap = (scale: number) => (options.allowUpscale ? scale : Math.min(1, scale))
  const scaled = (scale: number): RenderPlan => ({ source: full(size), width: whole(size.width * scale), height: whole(size.height * scale) })

  if (options.mode === "percent") return scaled(cap((positive(options.percent) ?? 100) / 100))
  if (options.mode === "longest") return scaled(cap((positive(options.size) ?? Math.max(size.width, size.height)) / Math.max(size.width, size.height)))

  const width = positive(options.width)
  const height = positive(options.height)
  if (!width && !height) return scaled(1)
  // One side given: the other follows the image's shape, whatever the fit.
  if (!width || !height) return scaled(cap(width ? width / size.width : height! / size.height))

  if (options.fit === "inside") return scaled(cap(Math.min(width / size.width, height / size.height)))
  if (options.fit === "stretch") {
    return { source: full(size), width: whole(options.allowUpscale ? width : Math.min(width, size.width)), height: whole(options.allowUpscale ? height : Math.min(height, size.height)) }
  }
  // Fill: cover the box, then cut the overflow from the middle. Without upscaling, a small source keeps the
  // box's shape at its own resolution instead of being enlarged.
  const scale = cap(Math.max(width / size.width, height / size.height))
  const source = centeredCrop(size, width / height)
  if (scale >= Math.max(width / size.width, height / size.height)) return { source, width: whole(width), height: whole(height) }
  return { source, width: whole(source.width), height: whole(source.height) }
}

/** The largest box of this shape (width ÷ height) in the middle of the image. `null` keeps the whole image. */
export function centeredCrop(size: Size, aspect: number | null): Rect {
  if (!aspect || !Number.isFinite(aspect) || aspect <= 0) return full(size)
  let width = size.width
  let height = width / aspect
  if (height > size.height) {
    height = size.height
    width = height * aspect
  }
  width = Math.min(size.width, whole(width))
  height = Math.min(size.height, whole(height))
  return { x: Math.floor((size.width - width) / 2), y: Math.floor((size.height - height) / 2), width, height }
}

/** A crop box as fractions of the image, so it survives the preview being shown at any size. */
export type RelativeRect = Rect

export function toRelative(rect: Rect, size: Size): RelativeRect {
  return { x: rect.x / size.width, y: rect.y / size.height, width: rect.width / size.width, height: rect.height / size.height }
}

/** Back to whole pixels, always inside the image and at least 1 px. */
export function toPixels(rect: RelativeRect, size: Size): Rect {
  const x = Math.min(size.width - 1, Math.max(0, Math.round(rect.x * size.width)))
  const y = Math.min(size.height - 1, Math.max(0, Math.round(rect.y * size.height)))
  return {
    x, y,
    width: Math.max(1, Math.min(size.width - x, Math.round(rect.width * size.width))),
    height: Math.max(1, Math.min(size.height - y, Math.round(rect.height * size.height))),
  }
}

export function clampRect(rect: Rect, bounds: Size): Rect {
  const width = Math.min(bounds.width, Math.max(1, rect.width))
  const height = Math.min(bounds.height, Math.max(1, rect.height))
  return { x: Math.min(bounds.width - width, Math.max(0, rect.x)), y: Math.min(bounds.height - height, Math.max(0, rect.y)), width, height }
}

/** Moves the box without resizing it; it stops at the image's edges. */
export function moveRect(rect: Rect, dx: number, dy: number, bounds: Size): Rect {
  return clampRect({ ...rect, x: rect.x + dx, y: rect.y + dy }, bounds)
}

export type Corner = "nw" | "ne" | "sw" | "se"

/**
 * Drags one corner while the opposite one stays put. With an aspect (width ÷ height, in the same units as the
 * rect) the box keeps that shape, following whichever direction moved further. Never smaller than `min`.
 */
export function resizeRect(rect: Rect, corner: Corner, dx: number, dy: number, bounds: Size, aspect: number | null, min = 1): Rect {
  const west = corner === "nw" || corner === "sw"
  const north = corner === "nw" || corner === "ne"
  // The fixed corner, and how far the box may grow from it before leaving the image.
  const anchorX = west ? rect.x + rect.width : rect.x
  const anchorY = north ? rect.y + rect.height : rect.y
  const roomX = west ? anchorX : bounds.width - anchorX
  const roomY = north ? anchorY : bounds.height - anchorY
  let width = Math.min(roomX, Math.max(min, rect.width + (west ? -dx : dx)))
  let height = Math.min(roomY, Math.max(min, rect.height + (north ? -dy : dy)))
  if (aspect && aspect > 0) {
    // Follow the larger change, then shrink both until the box fits its room.
    if (Math.abs(dx) >= Math.abs(dy * aspect)) height = width / aspect
    else width = height * aspect
    const fit = Math.min(1, roomX / width, roomY / height)
    width *= fit
    height *= fit
    const grow = Math.max(1, min / width, min / height)
    if (width * grow <= roomX && height * grow <= roomY) {
      width *= grow
      height *= grow
    }
  }
  return { x: west ? anchorX - width : anchorX, y: north ? anchorY - height : anchorY, width, height }
}

/** Why a canvas this size can't be made, or null when it can. */
export function canvasLimitError(size: Size) {
  if (size.width > MAX_SIDE || size.height > MAX_SIDE || size.width * size.height > MAX_PIXELS) {
    return `${size.width} × ${size.height} px is larger than a browser can handle. Try a smaller size.`
  }
  return null
}
