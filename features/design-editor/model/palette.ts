/**
 * Our own background gradients and colours for the Screenshot Editor: calm, two or three stops each, chosen to sit well
 * behind screenshots in light and dark. The wallpapers come from lib/graphics/wallpapers.ts.
 */

export type Gradient = { id: string; label: string; stops: string[]; angle: number }

export const GRADIENTS: Gradient[] = [
  { id: "dusk", label: "Dusk", stops: ["#2e1f5e", "#7b4bd6", "#f08ab4"], angle: 135 },
  { id: "lagoon", label: "Lagoon", stops: ["#0b2239", "#0f6e86", "#7fd8d0"], angle: 145 },
  { id: "apricot", label: "Apricot", stops: ["#ffe3b0", "#ff9e6d", "#e9567b"], angle: 135 },
  { id: "meadow", label: "Meadow", stops: ["#eef7d8", "#8fd6a6", "#2a8f84"], angle: 150 },
  { id: "glacier", label: "Glacier", stops: ["#e6f3ff", "#b9c8ff", "#9b8cf2"], angle: 135 },
  { id: "ink", label: "Ink", stops: ["#07090f", "#1a2133", "#2c3a55"], angle: 140 },
  { id: "ember", label: "Ember", stops: ["#2a0d08", "#a4361a", "#f3b04a"], angle: 135 },
  { id: "linen", label: "Linen", stops: ["#fbf8f3", "#efe6da", "#dccbb5"], angle: 150 },
  { id: "forest", label: "Forest", stops: ["#08201a", "#145a46", "#5fb38a"], angle: 140 },
  { id: "mist", label: "Mist", stops: ["#f3f4f7", "#d6dbe6", "#aab3c5"], angle: 160 },
  { id: "plum", label: "Plum", stops: ["#1b1029", "#4a2366", "#b0628f"], angle: 150 },
  { id: "harbor", label: "Harbor", stops: ["#dbe8f2", "#8fb2d4", "#3f6a9a"], angle: 160 },
  { id: "clay", label: "Clay", stops: ["#f4e4d7", "#d9a385", "#9b5d4b"], angle: 145 },
  { id: "aurora", label: "Aurora", stops: ["#0a1a2a", "#1b6b73", "#9ad0a8"], angle: 120 },
  { id: "blush", label: "Blush", stops: ["#fff1ee", "#f8cdd3", "#d7a6d8"], angle: 135 },
  { id: "night", label: "Night", stops: ["#020617", "#0f172a", "#312e81"], angle: 160 },
]

/** Neutrals first, then soft tints and a few deep tones. */
export const SOLIDS = [
  "#ffffff", "#f5f4f1", "#e9e7e2", "#d4d4d8", "#18181b", "#0b0b0f",
  "#eef2ff", "#e0f2fe", "#dcfce7", "#fef3c7", "#ffe4e6", "#f3e8ff",
  "#1e293b", "#134e4a", "#3b0764", "#7c2d12", "#1e3a8a", "#831843",
]

/** Colours offered for text, shapes and annotations. */
export const INK = ["#ffffff", "#0b0b0f", "#64748b", "#ef4444", "#f97316", "#facc15", "#22c55e", "#06b6d4", "#3b82f6", "#8b5cf6", "#ec4899"]

export const gradientById = (id: string) => GRADIENTS.find((item) => item.id === id) ?? GRADIENTS[0]
export const isGradientId = (id: unknown) => typeof id === "string" && GRADIENTS.some((item) => item.id === id)

/** A CSS preview of a gradient, for swatches. */
export const gradientCss = (gradient: Gradient) => `linear-gradient(${gradient.angle}deg, ${gradient.stops.join(", ")})`

const HEX = /^#[0-9a-f]{6}$/i
export const isHex = (value: unknown): value is string => typeof value === "string" && HEX.test(value)

/** Relative luminance (0 black – 1 white) of a #rrggbb colour. */
export function luminance(hex: string) {
  const channel = (index: number) => {
    const value = parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16) / 255
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(0) + 0.7152 * channel(1) + 0.0722 * channel(2)
}
