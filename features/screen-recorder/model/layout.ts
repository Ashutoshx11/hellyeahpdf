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

/** A source rectangle that fills `box` without stretching (centre crop). */
export function coverCrop(sourceWidth: number, sourceHeight: number, boxWidth: number, boxHeight: number): Rect {
  const scale = Math.max(boxWidth / Math.max(1, sourceWidth), boxHeight / Math.max(1, sourceHeight))
  const width = boxWidth / scale
  const height = boxHeight / scale
  return { x: (sourceWidth - width) / 2, y: (sourceHeight - height) / 2, width, height }
}

/**
 * Wallpapers, made here (no third-party images): a base colour under a few large soft colour glows, like a mesh
 * gradient. `css` draws the same thing for the picker's swatches.
 */
export type Wallpaper = { id: string; name: string; base: string; glows: { x: number; y: number; r: number; color: string }[] }

export const WALLPAPERS: Wallpaper[] = [
  { id: "dusk", name: "Dusk", base: "#1e1b4b", glows: [{ x: 0.15, y: 0.1, r: 0.9, color: "#7c3aed" }, { x: 0.9, y: 0.25, r: 0.8, color: "#db2777" }, { x: 0.6, y: 1, r: 0.9, color: "#f59e0b" }] },
  { id: "lagoon", name: "Lagoon", base: "#042f2e", glows: [{ x: 0.1, y: 0.9, r: 0.9, color: "#0d9488" }, { x: 0.85, y: 0.1, r: 0.8, color: "#2563eb" }, { x: 0.55, y: 0.55, r: 0.5, color: "#34d399" }] },
  { id: "peach", name: "Peach", base: "#fde2e4", glows: [{ x: 0.1, y: 0.1, r: 0.8, color: "#fb923c" }, { x: 0.95, y: 0.85, r: 0.9, color: "#f472b6" }, { x: 0.7, y: 0.15, r: 0.5, color: "#fde68a" }] },
  { id: "glacier", name: "Glacier", base: "#e0f2fe", glows: [{ x: 0.2, y: 0.85, r: 0.8, color: "#93c5fd" }, { x: 0.85, y: 0.15, r: 0.8, color: "#c4b5fd" }, { x: 0.5, y: 0.5, r: 0.4, color: "#f0f9ff" }] },
  { id: "ember", name: "Ember", base: "#1c1917", glows: [{ x: 0.85, y: 0.85, r: 0.9, color: "#dc2626" }, { x: 0.2, y: 0.2, r: 0.7, color: "#ea580c" }, { x: 0.5, y: 0.0, r: 0.5, color: "#facc15" }] },
  { id: "forest", name: "Forest", base: "#052e16", glows: [{ x: 0.1, y: 0.2, r: 0.8, color: "#15803d" }, { x: 0.9, y: 0.9, r: 0.8, color: "#65a30d" }, { x: 0.6, y: 0.4, r: 0.4, color: "#a3e635" }] },
  { id: "aurora", name: "Aurora", base: "#020617", glows: [{ x: 0.2, y: 0.0, r: 0.8, color: "#22d3ee" }, { x: 0.8, y: 0.3, r: 0.7, color: "#a855f7" }, { x: 0.4, y: 1, r: 0.8, color: "#10b981" }] },
  { id: "sand", name: "Sand", base: "#f5f0e6", glows: [{ x: 0.0, y: 1, r: 0.9, color: "#e7c9a9" }, { x: 1, y: 0, r: 0.8, color: "#f3d9b1" }, { x: 0.6, y: 0.6, r: 0.4, color: "#ffffff" }] },
  { id: "slate", name: "Slate", base: "#0f172a", glows: [{ x: 0.5, y: 0, r: 1, color: "#334155" }, { x: 0.5, y: 1.1, r: 0.7, color: "#1e293b" }] },
  { id: "rose", name: "Rose", base: "#4c0519", glows: [{ x: 0.2, y: 0.2, r: 0.9, color: "#be123c" }, { x: 0.9, y: 0.9, r: 0.8, color: "#fb7185" }] },
  { id: "ocean", name: "Ocean", base: "#172554", glows: [{ x: 0.0, y: 0.0, r: 0.9, color: "#1d4ed8" }, { x: 1, y: 1, r: 0.9, color: "#0891b2" }, { x: 0.7, y: 0.2, r: 0.4, color: "#60a5fa" }] },
  { id: "paper", name: "Paper", base: "#fafaf9", glows: [{ x: 0.5, y: 0, r: 1, color: "#ffffff" }, { x: 0.5, y: 1.2, r: 0.9, color: "#e7e5e4" }] },
]

export const wallpaper = (id: string) => WALLPAPERS.find((item) => item.id === id) ?? WALLPAPERS[0]

/** The wallpaper as CSS, for swatches. Glow radii are fractions of the frame's diagonal. */
export function wallpaperCss(paper: Wallpaper) {
  const glows = paper.glows.map((glow) => `radial-gradient(circle at ${glow.x * 100}% ${glow.y * 100}%, ${glow.color} 0%, transparent ${Math.round(glow.r * 70)}%)`)
  return [...glows, paper.base].join(", ")
}

/** Point on the edge of a `width`×`height` box for a CSS-style gradient angle (0° points up, clockwise). */
export function gradientLine(angle: number, width: number, height: number) {
  const radians = ((angle - 90) * Math.PI) / 180
  const dx = Math.cos(radians)
  const dy = Math.sin(radians)
  const half = (Math.abs(width * dx) + Math.abs(height * dy)) / 2
  return { x0: width / 2 - dx * half, y0: height / 2 - dy * half, x1: width / 2 + dx * half, y1: height / 2 + dy * half }
}
