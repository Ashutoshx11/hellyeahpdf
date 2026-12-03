/**
 * Scene transitions and camera moves as plain numbers. A transition gives the outgoing and incoming scene each a
 * layer state (opacity, offset as a fraction of the frame, scale, blur as a fraction of the shorter side); a camera
 * move gives a device its scale, drift and 3D tilt over the scene. Pure, unit tested.
 */

import { easeBy, lerp } from "./easing.ts"
import type { CameraMove, Transition } from "./project.ts"

export type LayerState = { opacity: number; dx: number; dy: number; scale: number; blur: number }

export const STILL: LayerState = { opacity: 1, dx: 0, dy: 0, scale: 1, blur: 0 }

/** The outgoing (`from`) and incoming (`to`) layers at progress `p` (0 → 1) through a transition. */
export function transitionLayers(kind: Transition, p: number): { from: LayerState; to: LayerState } {
  const e = easeBy("in-out", p)
  switch (kind) {
    case "cut":
      return { from: { ...STILL, opacity: p >= 1 ? 0 : 1 }, to: { ...STILL, opacity: p > 0 ? 1 : 0 } }
    case "fade":
      return { from: { ...STILL, opacity: 1 - e }, to: { ...STILL, opacity: e } }
    case "slide":
      // A push: the new scene slides in from the right while the old one moves off to the left.
      return { from: { ...STILL, dx: -e, opacity: 1 - e * 0.4 }, to: { ...STILL, dx: 1 - e } }
    case "zoom":
      // Through the old scene into the new one.
      return { from: { ...STILL, scale: lerp(1, 1.6, e), opacity: 1 - easeBy("out", p), blur: e * 0.012 }, to: { ...STILL, scale: lerp(0.82, 1, easeBy("out", p)), opacity: e } }
    case "blur":
      return { from: { ...STILL, opacity: 1 - e, blur: e * 0.03 }, to: { ...STILL, opacity: e, blur: (1 - e) * 0.03 } }
  }
}

export type CameraState = { scale: number; dx: number; dy: number; tiltX: number; tiltY: number; tiltZ: number }

export const CAMERA_REST: CameraState = { scale: 1, dx: 0, dy: 0, tiltX: 0, tiltY: 0, tiltZ: 0 }

/**
 * A device's camera at progress `p` through its scene. Offsets are fractions of the device's size; tilts are
 * degrees (lib/graphics/perspective.ts). `side` mirrors the tilt for devices on the right.
 */
export function cameraAt(move: CameraMove, p: number, side: -1 | 1 = 1): CameraState {
  const e = easeBy("in-out", p)
  switch (move) {
    case "none": return CAMERA_REST
    case "push-in": return { ...CAMERA_REST, scale: lerp(0.94, 1.06, e) }
    case "pull-out": return { ...CAMERA_REST, scale: lerp(1.08, 0.96, e) }
    case "pan": return { ...CAMERA_REST, scale: 1.02, dx: lerp(-0.035, 0.035, e) }
    // A 3D reveal: the device turns towards you as it settles.
    case "tilt": {
      const settle = easeBy("out", Math.min(1, p * 1.6))
      return { ...CAMERA_REST, scale: lerp(0.92, 1, settle), tiltX: lerp(14, 6, settle), tiltY: side * lerp(-24, -12, settle), tiltZ: side * lerp(2.5, 1, settle) }
    }
    case "float": return { ...CAMERA_REST, dy: Math.sin(p * Math.PI * 2) * 0.012, tiltX: 4 + Math.sin(p * Math.PI * 2) * 1.5, tiltY: side * (-6 + Math.cos(p * Math.PI * 2) * 2) }
  }
}
