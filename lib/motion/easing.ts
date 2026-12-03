/**
 * Easing curves for motion graphics (Launch Video and Animated Typography). Pure maths, shared by the preview and
 * the export. The CSS-style curve solver comes from the video engine's camera maths.
 */

import { cubicBezier } from "../media/model/motion.ts"

export type EasingId = "linear" | "out" | "in-out" | "expo" | "back"

export const EASING_OPTIONS: { id: EasingId; label: string }[] = [
  { id: "out", label: "Smooth" },
  { id: "expo", label: "Snappy" },
  { id: "in-out", label: "Gentle" },
  { id: "back", label: "Bounce" },
  { id: "linear", label: "Linear" },
]

export const clamp01 = (value: number) => (Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0)
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t

/** Overshoots a little past 1 before settling, for pops; exactly 0 at 0 and 1 at 1. */
function easeOutBack(t: number) {
  const c1 = 1.70158
  const c3 = c1 + 1
  return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2
}

/** Progress 0–1 through an easing curve. Every curve maps 0 → 0 and 1 → 1; only "back" leaves 0–1 on the way. */
export function easeBy(easing: EasingId, t: number) {
  const x = clamp01(t)
  if (x === 0 || x === 1) return x
  switch (easing) {
    case "linear": return x
    case "out": return cubicBezier(0.22, 1, 0.36, 1, x)
    case "in-out": return cubicBezier(0.65, 0, 0.35, 1, x)
    case "expo": return cubicBezier(0.16, 1, 0.3, 1, x)
    case "back": return easeOutBack(x)
  }
}

/** How far through a window [start, start + length) time `t` is, 0–1. A zero-length window is a step. */
export function windowProgress(t: number, start: number, length: number) {
  if (length <= 0) return t >= start ? 1 : 0
  return clamp01((t - start) / length)
}
