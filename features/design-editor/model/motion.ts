/*
 * Motion presets for the Screenshot Editor: short reveals and gentle loops for the hero, exported as MP4, WebM or GIF.
 *
 * The presets (names, timings, keyframe values and easings) are derived from Screenshot Studio
 * (https://github.com/opennookorg/screenshot-studio, lib/animation/presets.ts and lib/animation/interpolation.ts).
 * Copyright 2025 Kartik Labhshetwar. Licensed under the Apache License, Version 2.0
 * (http://www.apache.org/licenses/LICENSE-2.0).
 *
 * Modified for HellYeah: a smaller set, keyframes as plain data without ids or tracks, translation as % of the
 * canvas, the perspective fixed (lib/graphics/perspective.ts), and a pure `poseAt` that the renderer samples per
 * frame. Plain numbers only, so it runs in Node tests.
 */

import type { Pose } from "./layout.ts"

type Easing = "linear" | "ease-out" | "ease-out-cubic" | "ease-in-out"
type Props = { rotateX?: number; rotateY?: number; rotateZ?: number; translateX?: number; translateY?: number; scale?: number; opacity?: number }
type Keyframe = { at: number; props: Props; easing: Easing }

export type MotionPreset = {
  id: string
  label: string
  /** Reveals play once and hold; loops repeat for the whole clip. */
  kind: "reveal" | "loop"
  /** Natural length in seconds. */
  duration: number
  keys: Keyframe[]
}

const k = (at: number, props: Props, easing: Easing = "ease-out"): Keyframe => ({ at, props, easing })

export const MOTION_PRESETS: MotionPreset[] = [
  { id: "hero-landing", label: "Hero landing", kind: "reveal", duration: 1.2, keys: [k(0, { rotateX: 25, scale: 0.95, opacity: 0 }), k(0.6, { opacity: 1 }), k(1.2, { rotateX: 0, scale: 1, opacity: 1 }, "ease-out-cubic")] },
  { id: "rise", label: "Rise and settle", kind: "reveal", duration: 1, keys: [k(0, { translateY: 25, rotateX: -15, scale: 0.97, opacity: 0 }), k(0.5, { opacity: 1 }), k(1, { translateY: 0, rotateX: 0, scale: 1, opacity: 1 }, "ease-out-cubic")] },
  { id: "slide-in-3d", label: "Slide in 3D", kind: "reveal", duration: 1, keys: [k(0, { rotateY: 30, translateX: 35, opacity: 0 }), k(0.5, { opacity: 1 }), k(1, { rotateY: 0, translateX: 0, opacity: 1 }, "ease-out-cubic")] },
  { id: "slide-up", label: "Slide up", kind: "reveal", duration: 0.8, keys: [k(0, { translateY: 30, opacity: 0 }), k(0.4, { opacity: 1 }), k(0.8, { translateY: 0, opacity: 1 }, "ease-out-cubic")] },
  { id: "fade-scale", label: "Fade and scale", kind: "reveal", duration: 0.8, keys: [k(0, { scale: 0.96, opacity: 0 }), k(0.6, { opacity: 1 }), k(0.8, { scale: 1, opacity: 1 }, "ease-out-cubic")] },
  { id: "showcase", label: "Showcase", kind: "reveal", duration: 1.5, keys: [k(0, { rotateX: 20, rotateY: -15, scale: 0.96, opacity: 0 }), k(0.6, { opacity: 1 }), k(1.5, { rotateX: 5, rotateY: -8, scale: 1, opacity: 1 }, "ease-out-cubic")] },
  { id: "pull-close", label: "Pull close", kind: "reveal", duration: 1.2, keys: [k(0, { scale: 0.95, rotateX: -4 }), k(1.2, { scale: 1.03, rotateX: 0 }, "ease-out-cubic")] },
  { id: "hover", label: "Hover float", kind: "loop", duration: 3, keys: [k(0, { rotateX: 0, translateY: 0, scale: 1 }, "ease-in-out"), k(0.75, { rotateX: 4, translateY: -3, scale: 1.01 }, "ease-in-out"), k(1.5, { rotateX: 0, translateY: 0, scale: 1 }, "ease-in-out"), k(2.25, { rotateX: -4, translateY: 3, scale: 1.01 }, "ease-in-out"), k(3, { rotateX: 0, translateY: 0, scale: 1 }, "ease-in-out")] },
  { id: "orbit", label: "Orbit", kind: "loop", duration: 2.5, keys: [k(0, { rotateY: 0, scale: 1 }, "ease-in-out"), k(1.25, { rotateY: -25, scale: 0.97 }, "ease-in-out"), k(2.5, { rotateY: 0, scale: 1 }, "ease-in-out")] },
  { id: "breathe", label: "Breathe", kind: "loop", duration: 3, keys: [k(0, { scale: 1, rotateX: 0, rotateY: 0 }, "ease-in-out"), k(1.5, { scale: 1.03, rotateX: 2, rotateY: -2 }, "ease-in-out"), k(3, { scale: 1, rotateX: 0, rotateY: 0 }, "ease-in-out")] },
  { id: "swing", label: "Swing", kind: "loop", duration: 2, keys: [k(0, { rotateZ: 0, rotateY: 0 }, "ease-in-out"), k(0.5, { rotateZ: -8, rotateY: -10 }, "ease-in-out"), k(1, { rotateZ: 0, rotateY: 0 }, "ease-in-out"), k(1.5, { rotateZ: 6, rotateY: 8 }, "ease-in-out"), k(2, { rotateZ: 0, rotateY: 0 }, "ease-in-out")] },
]

export const motionById = (id: string) => MOTION_PRESETS.find((preset) => preset.id === id)
export const isMotionId = (id: unknown) => id === "none" || MOTION_PRESETS.some((preset) => preset.id === id)

export const MOTION_LIMITS = { min: 1, max: 10 } as const

function ease(easing: Easing, t: number) {
  if (easing === "linear") return t
  if (easing === "ease-out") return 1 - (1 - t) ** 2
  if (easing === "ease-out-cubic") return 1 - (1 - t) ** 3
  return t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2
}

const DEFAULTS: Required<Props> = { rotateX: 0, rotateY: 0, rotateZ: 0, translateX: 0, translateY: 0, scale: 1, opacity: 1 }

/** One property at time `t`: between the keyframes that set it, eased by the later one's easing. */
function sample(keys: Keyframe[], name: keyof Props, t: number) {
  const set = keys.filter((key) => key.props[name] !== undefined)
  if (!set.length) return DEFAULTS[name]
  if (t <= set[0].at) return set[0].props[name]!
  for (let index = 1; index < set.length; index++) {
    const from = set[index - 1]
    const to = set[index]
    if (t <= to.at) {
      const span = Math.max(1e-6, to.at - from.at)
      const p = ease(to.easing, (t - from.at) / span)
      return from.props[name]! + (to.props[name]! - from.props[name]!) * p
    }
  }
  return set[set.length - 1].props[name]!
}

/** The hero's pose `time` seconds into the clip. "none" (or an unknown id) is always at rest. */
export function poseAt(id: string, time: number): Pose {
  const preset = motionById(id)
  if (!preset) return { opacity: 1, dx: 0, dy: 0, scale: 1, tilt: { x: 0, y: 0, z: 0 } }
  const t = preset.kind === "loop" ? ((time % preset.duration) + preset.duration) % preset.duration : Math.min(Math.max(0, time), preset.duration)
  const get = (name: keyof Props) => sample(preset.keys, name, t)
  return {
    opacity: Math.min(1, Math.max(0, get("opacity"))),
    dx: get("translateX"),
    dy: get("translateY"),
    scale: get("scale"),
    tilt: { x: get("rotateX"), y: get("rotateY"), z: get("rotateZ") },
  }
}

/** How long an export runs: at least the preset's own length, and a whole number of loops for a loop. */
export function clipLength(id: string, duration: number) {
  const preset = motionById(id)
  const wanted = Math.min(MOTION_LIMITS.max, Math.max(MOTION_LIMITS.min, duration))
  if (!preset) return wanted
  if (preset.kind === "reveal") return Math.max(wanted, preset.duration + 0.5)
  return Math.max(1, Math.round(wanted / preset.duration)) * preset.duration
}
