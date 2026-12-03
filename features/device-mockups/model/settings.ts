/** What a mockup is made of, the presets, and how remembered settings are checked before use. */

import { CANVAS_SHAPES, clamp, type CanvasShape, type Tilt } from "./geometry.ts"
import { FRAMES, type FrameId } from "./frames.ts"
import { DEFAULT_WALLPAPER, isWallpaperId } from "../../../lib/graphics/wallpapers.ts"

export type BackgroundKind = "wallpaper" | "gradient" | "solid" | "image" | "transparent"
export type ExportFormat = "png" | "jpeg" | "webp"
export type Finish = "graphite" | "silver"
export type Arrangement = "row" | "fan"

export type MockupOptions = {
  frame: FrameId
  finish: Finish
  background: BackgroundKind
  gradient: string
  /** A wallpaper id from lib/graphics/wallpapers.ts. */
  wallpaper: string
  solid: string
  /** Blur for an image background, % of the canvas's shorter side. */
  imageBlur: number
  shape: CanvasShape
  padding: number
  gap: number
  radius: number
  shadow: number
  tilt: Tilt
  arrangement: Arrangement
  format: ExportFormat
  scale: 1 | 2 | 3
  quality: number
}

export const DEFAULT_ADDRESS = "yourproduct.com"

export const DEFAULTS: MockupOptions = {
  frame: "browser-light",
  finish: "graphite",
  background: "wallpaper",
  gradient: "dusk",
  wallpaper: DEFAULT_WALLPAPER,
  solid: "#f4f1ec",
  imageBlur: 0,
  shape: "16:9",
  padding: 10,
  gap: 4,
  radius: 1.5,
  shadow: 55,
  tilt: { x: 0, y: 0, z: 0 },
  arrangement: "row",
  format: "png",
  scale: 2,
  quality: 92,
}

/** Our own gradients: two or three stops on a diagonal, with a soft light from the top left. */
export const GRADIENTS: { id: string; label: string; stops: string[]; angle: number }[] = [
  { id: "dusk", label: "Dusk", stops: ["#2e1f5e", "#7b4bd6", "#f08ab4"], angle: 135 },
  { id: "lagoon", label: "Lagoon", stops: ["#0b2239", "#0f6e86", "#7fd8d0"], angle: 145 },
  { id: "apricot", label: "Apricot", stops: ["#ffe3b0", "#ff9e6d", "#e9567b"], angle: 135 },
  { id: "meadow", label: "Meadow", stops: ["#eef7d8", "#8fd6a6", "#2a8f84"], angle: 150 },
  { id: "mist", label: "Mist", stops: ["#f3f4f7", "#d6dbe6", "#aab3c5"], angle: 160 },
  { id: "ink", label: "Ink", stops: ["#07090f", "#1a2133", "#2c3a55"], angle: 140 },
  { id: "glacier", label: "Glacier", stops: ["#e6f3ff", "#b9c8ff", "#9b8cf2"], angle: 135 },
  { id: "ember", label: "Ember", stops: ["#2a0d08", "#a4361a", "#f3b04a"], angle: 135 },
  { id: "linen", label: "Linen", stops: ["#fbf8f3", "#efe6da", "#dccbb5"], angle: 150 },
  { id: "forest", label: "Forest", stops: ["#08201a", "#145a46", "#5fb38a"], angle: 140 },
]

export const gradientById = (id: string) => GRADIENTS.find((item) => item.id === id) ?? GRADIENTS[0]

export const TILT_PRESETS: { id: string; label: string; tilt: Tilt }[] = [
  { id: "flat", label: "Flat", tilt: { x: 0, y: 0, z: 0 } },
  { id: "left", label: "Turn left", tilt: { x: 6, y: 24, z: 0 } },
  { id: "right", label: "Turn right", tilt: { x: 6, y: -24, z: 0 } },
  { id: "back", label: "Lean back", tilt: { x: 26, y: 0, z: 0 } },
  { id: "float", label: "Float", tilt: { x: 34, y: 0, z: -24 } },
]

export const TILT_LIMITS = { x: [-40, 60], y: [-45, 45], z: [-45, 45] } as const

const hex = /^#[0-9a-f]{6}$/i

/** Remembered settings can be from an older version or edited by hand; anything off falls back to the default. */
export function sanitizeOptions(value: Partial<MockupOptions> | null | undefined): MockupOptions {
  const v = value ?? {}
  const pick = <T>(candidate: unknown, allowed: readonly T[], fallback: T) => (allowed.includes(candidate as T) ? (candidate as T) : fallback)
  const number = (candidate: unknown, min: number, max: number, fallback: number) => (typeof candidate === "number" && Number.isFinite(candidate) ? clamp(candidate, min, max) : fallback)
  const tilt = (v.tilt ?? DEFAULTS.tilt) as Partial<Tilt>
  return {
    frame: pick(v.frame, FRAMES.map((frame) => frame.id), DEFAULTS.frame),
    finish: pick(v.finish, ["graphite", "silver"] as const, DEFAULTS.finish),
    background: pick(v.background, ["wallpaper", "gradient", "solid", "image", "transparent"] as const, DEFAULTS.background),
    gradient: GRADIENTS.some((item) => item.id === v.gradient) ? v.gradient! : DEFAULTS.gradient,
    wallpaper: typeof v.wallpaper === "string" && isWallpaperId(v.wallpaper) ? v.wallpaper : DEFAULTS.wallpaper,
    solid: typeof v.solid === "string" && hex.test(v.solid) ? v.solid : DEFAULTS.solid,
    imageBlur: number(v.imageBlur, 0, 6, DEFAULTS.imageBlur),
    shape: pick(v.shape, Object.keys(CANVAS_SHAPES) as CanvasShape[], DEFAULTS.shape),
    padding: number(v.padding, 0, 30, DEFAULTS.padding),
    gap: number(v.gap, 0, 15, DEFAULTS.gap),
    radius: number(v.radius, 0, 8, DEFAULTS.radius),
    shadow: number(v.shadow, 0, 100, DEFAULTS.shadow),
    tilt: {
      x: number(tilt.x, TILT_LIMITS.x[0], TILT_LIMITS.x[1], 0),
      y: number(tilt.y, TILT_LIMITS.y[0], TILT_LIMITS.y[1], 0),
      z: number(tilt.z, TILT_LIMITS.z[0], TILT_LIMITS.z[1], 0),
    },
    arrangement: pick(v.arrangement, ["row", "fan"] as const, DEFAULTS.arrangement),
    format: pick(v.format, ["png", "jpeg", "webp"] as const, DEFAULTS.format),
    scale: pick(v.scale, [1, 2, 3] as const, DEFAULTS.scale),
    quality: number(v.quality, 50, 100, DEFAULTS.quality),
  }
}

/** Text for the address bar: no scheme, no spaces, kept short enough to fit. */
export function cleanAddress(text: string) {
  return text.trim().replace(/^[a-z][a-z0-9+.-]*:\/\//i, "").replace(/\s+/g, "").slice(0, 120)
}

export const MIME: Record<ExportFormat, string> = { png: "image/png", jpeg: "image/jpeg", webp: "image/webp" }
export const EXTENSION: Record<ExportFormat, string> = { png: "png", jpeg: "jpg", webp: "webp" }

/** A small repeatable noise tile (values 0–255) for film grain that hides banding in smooth gradients. */
export function grainTile(size: number, seed = 7) {
  let state = seed >>> 0 || 1
  const values = new Uint8Array(size * size)
  for (let index = 0; index < values.length; index++) {
    // xorshift32
    state ^= state << 13; state >>>= 0
    state ^= state >>> 17
    state ^= state << 5; state >>>= 0
    values[index] = state & 255
  }
  return values
}
