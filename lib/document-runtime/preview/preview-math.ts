export const THUMBNAIL_ROW_HEIGHT = 120
export const MAX_PREVIEW_PIXELS = 4_000_000

export function clampPage(value: number, count: number) {
  return Math.max(1, Math.min(Math.max(1, count), Number.isFinite(value) ? Math.trunc(value) : 1))
}

export function thumbnailWindow(count: number, scrollTop: number, height: number, buffer = 2) {
  const first = Math.max(0, Math.floor(Math.max(0, scrollTop) / THUMBNAIL_ROW_HEIGHT) - buffer)
  const last = Math.min(count, Math.ceil((Math.max(0, scrollTop) + Math.max(1, height)) / THUMBNAIL_ROW_HEIGHT) + buffer)
  return Array.from({ length: Math.max(0, last - first) }, (_, index) => first + index + 1)
}

/** Cap bitmap allocation independently of CSS zoom or the display's pixel ratio. */
export function canvasSize(width: number, height: number, pixelRatio: number, maximumPixels = MAX_PREVIEW_PIXELS) {
  if (![width, height].every((value) => Number.isFinite(value) && value > 0)) throw new Error("This page has invalid dimensions.")
  const ratio = Math.min(
    Math.max(1, Number.isFinite(pixelRatio) ? pixelRatio : 1),
    Math.sqrt(maximumPixels / (width * height)),
    16_000 / width,
    16_000 / height,
  )
  return { width: Math.max(1, Math.floor(width * ratio)), height: Math.max(1, Math.floor(height * ratio)), ratio }
}
