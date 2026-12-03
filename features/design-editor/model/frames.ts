/** The frames offered for screenshots, from the shared drawings in lib/graphics/device-frames.ts. */

import type { FrameId } from "../../../lib/graphics/device-frames.ts"

export const FRAMES: { id: FrameId; label: string }[] = [
  { id: "card", label: "None" },
  { id: "browser-light", label: "Browser" },
  { id: "browser-dark", label: "Browser (dark)" },
  { id: "laptop", label: "Laptop" },
  { id: "monitor", label: "Monitor" },
  { id: "tablet", label: "Tablet" },
  { id: "phone", label: "Phone" },
]

export const FRAME_IDS = FRAMES.map((frame) => frame.id)

/** Ready-made 3D tilts. */
export const TILTS: { id: string; label: string; tilt: { x: number; y: number; z: number } }[] = [
  { id: "flat", label: "Flat", tilt: { x: 0, y: 0, z: 0 } },
  { id: "left", label: "Turn left", tilt: { x: 6, y: 24, z: 0 } },
  { id: "right", label: "Turn right", tilt: { x: 6, y: -24, z: 0 } },
  { id: "back", label: "Lean back", tilt: { x: 26, y: 0, z: 0 } },
  { id: "float", label: "Float", tilt: { x: 34, y: 0, z: -24 } },
  { id: "iso", label: "Isometric", tilt: { x: 22, y: -22, z: 0 } },
]
