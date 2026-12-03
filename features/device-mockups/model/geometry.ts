/**
 * The maths behind a mockup: the row layout that fits 1 to 3 devices inside the padding and the canvas shapes. The
 * 3D tilt and the triangle mesh live in lib/graphics/perspective.ts (shared with the Screen Recorder) and are
 * re-exported here. Plain numbers only, so it runs in Node tests.
 */

import { clamp, type Rect, type Size, type Tilt } from "../../../lib/graphics/perspective.ts"

export {
  affineFromTriangles, applyAffine, boundsOf, clamp, coverSource, FLAT, growTriangle, isFlat, makeProjection, meshTriangles, PERSPECTIVE, projectedCorners,
  type MeshTriangle, type Point, type Rect, type Size, type Tilt,
} from "../../../lib/graphics/perspective.ts"

/* ------------------------------------------------------------------ layout */

export type LayoutInput = {
  canvas: Size
  /** Space around the composition, as a % of the canvas's shorter side. */
  padding: number
  /** Space between devices, as a % of the canvas's shorter side. */
  gap: number
  /** Each device's footprint on screen after its tilt (any unit; only the shape matters). */
  footprints: Size[]
}

/** Where each device's footprint goes, all at one height, as one row centred in the canvas. */
export function layoutRow({ canvas, padding, gap, footprints }: LayoutInput): Rect[] {
  if (!footprints.length) return []
  const short = Math.min(canvas.width, canvas.height)
  const pad = (short * clamp(padding, 0, 45)) / 100
  const space = footprints.length > 1 ? (short * clamp(gap, 0, 30)) / 100 : 0
  const inner = { width: Math.max(1, canvas.width - pad * 2), height: Math.max(1, canvas.height - pad * 2) }
  const ratios = footprints.map((size) => size.width / Math.max(1e-6, size.height))
  const totalRatio = ratios.reduce((sum, ratio) => sum + ratio, 0)
  const gaps = space * (footprints.length - 1)
  const height = Math.max(1, Math.min(inner.height, (inner.width - gaps) / totalRatio))
  const rowWidth = totalRatio * height + gaps
  let x = (canvas.width - rowWidth) / 2
  const y = (canvas.height - height) / 2
  return ratios.map((ratio) => {
    const rect = { x, y, width: ratio * height, height }
    x += rect.width + space
    return rect
  })
}

/** Each device's tilt: the same for all in a row, or turned toward the middle in a fan. */
export function tiltsFor(count: number, tilt: Tilt, arrangement: "row" | "fan"): Tilt[] {
  if (arrangement === "row" || count < 2) return Array.from({ length: count }, () => tilt)
  const turn = Math.max(14, Math.abs(tilt.y))
  return Array.from({ length: count }, (_, index) => {
    const side = count === 2 ? (index === 0 ? 1 : -1) : index - 1 === 0 ? 0 : index === 0 ? 1 : -1
    return { ...tilt, y: side === 0 ? 0 : side * turn }
  })
}

/** Output pixel size for a canvas shape at 1x, then times the export scale. */
export const CANVAS_SHAPES = {
  "16:9": { label: "16:9", width: 1600, height: 900 },
  "4:3": { label: "4:3", width: 1600, height: 1200 },
  "1:1": { label: "1:1", width: 1400, height: 1400 },
  "4:5": { label: "4:5", width: 1200, height: 1500 },
  "9:16": { label: "9:16", width: 1080, height: 1920 },
} as const satisfies Record<string, { label: string } & Size>

export type CanvasShape = keyof typeof CANVAS_SHAPES

export function outputSize(shape: CanvasShape, scale: number): Size {
  const base = CANVAS_SHAPES[shape] ?? CANVAS_SHAPES["16:9"]
  const factor = clamp(Math.round(scale), 1, 3)
  return { width: base.width * factor, height: base.height * factor }
}
