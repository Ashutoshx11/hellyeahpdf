/**
 * Where everything sits in the finished frame: its size, the recording inside the padding, the camera bubble, and
 * the wallpapers. Sizes in the style are relative (percent of the short side, or pixels at 1080p), so the preview
 * and an export at any resolution look the same.
 */

import { ASPECTS, clamp, type CameraStyle, type Shadow, type Style } from "./project.ts"
import type { Rect } from "./zoom.ts"

const even = (value: number) => Math.max(2, Math.round(value / 2) * 2)

/** The finished frame's size: the aspect ratio at `resolution` pixels on the short side. */
export function outputSize(style: Pick<Style, "aspect" | "resolution">, resolution: number = style.resolution) {
  const [w, h] = ASPECTS[style.aspect]
  return w >= h ? { width: even((resolution * w) / h), height: even(resolution) } : { width: even(resolution), height: even((resolution * h) / w) }
}

/** Pixels at this frame size for a length given in pixels at 1080p. */
export const at1080 = (value: number, width: number, height: number) => (value * Math.min(width, height)) / 1080

/** The part of the recording shown after the inset crop, in its own pixels. */
export function insetSource(style: Pick<Style, "inset">, width: number, height: number): Rect {
  const cut = clamp(style.inset, 0, 20) / 100
  return { x: width * cut, y: height * cut, width: width * (1 - 2 * cut), height: height * (1 - 2 * cut) }
}

/** The recording's box in the frame: as big as fits inside the padding, centred. */
export function frameRect(style: Pick<Style, "padding">, width: number, height: number, sourceWidth: number, sourceHeight: number): Rect {
  const pad = (clamp(style.padding, 0, 30) / 100) * Math.min(width, height)
  const roomW = Math.max(1, width - pad * 2)
  const roomH = Math.max(1, height - pad * 2)
  const ratio = sourceWidth > 0 && sourceHeight > 0 ? sourceWidth / sourceHeight : 16 / 9
  const fitW = Math.min(roomW, roomH * ratio)
  const fitH = fitW / ratio
  return { x: (width - fitW) / 2, y: (height - fitH) / 2, width: fitW, height: fitH }
}

export const SHADOWS: Record<Shadow, { blur: number; offset: number; alpha: number }> = {
  none: { blur: 0, offset: 0, alpha: 0 },
  light: { blur: 24, offset: 6, alpha: 0.22 },
  medium: { blur: 48, offset: 14, alpha: 0.32 },
  strong: { blur: 80, offset: 24, alpha: 0.45 },
}

/** The camera bubble's box: one of eight places along the edges, `size` percent of the short side, a margin in. */
export function cameraRect(camera: Pick<CameraStyle, "position" | "size" | "shape">, width: number, height: number, cameraWidth: number, cameraHeight: number): Rect {
  const short = Math.min(width, height)
  const base = (clamp(camera.size, 8, 50) / 100) * short
  const ratio = camera.shape === "circle" || cameraWidth <= 0 || cameraHeight <= 0 ? 1 : clamp(cameraWidth / cameraHeight, 0.75, 1.78)
  const boxW = ratio >= 1 ? base * ratio : base
  const boxH = ratio >= 1 ? base : base / ratio
  const margin = short * 0.035
  const [vertical, horizontal] = camera.position.includes("-") ? camera.position.split("-") : camera.position === "left" || camera.position === "right" ? ["middle", camera.position] : [camera.position, "center"]
  const x = horizontal === "left" ? margin : horizontal === "right" ? width - boxW - margin : (width - boxW) / 2
  const y = vertical === "top" ? margin : vertical === "bottom" ? height - boxH - margin : (height - boxH) / 2
  return { x, y, width: boxW, height: boxH }
}

/** Wallpapers live in lib/graphics/wallpapers.ts (shared with Device Mockups). */
export { coverCrop, wallpaper, WALLPAPERS, CURRENT_WALLPAPERS, OLDER_WALLPAPERS, DEFAULT_WALLPAPER, type Wallpaper } from "../../../lib/graphics/wallpapers.ts"

/** Point on the edge of a `width`×`height` box for a CSS-style gradient angle (0° points up, clockwise). */
export function gradientLine(angle: number, width: number, height: number) {
  const radians = ((angle - 90) * Math.PI) / 180
  const dx = Math.cos(radians)
  const dy = Math.sin(radians)
  const half = (Math.abs(width * dx) + Math.abs(height * dy)) / 2
  return { x0: width / 2 - dx * half, y0: height / 2 - dy * half, x1: width / 2 + dx * half, y1: height / 2 + dy * half }
}
