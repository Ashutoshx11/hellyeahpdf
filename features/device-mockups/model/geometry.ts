/**
 * The maths behind a mockup: a CSS-like 3D tilt projected onto the canvas, the affine pieces that let Canvas 2D
 * draw that projection as a mesh of triangles, and the row layout that fits 1 to 3 devices inside the padding.
 * Plain numbers only, so it runs in Node tests.
 */

export type Point = { x: number; y: number }
export type Size = { width: number; height: number }
export type Rect = Point & Size

/** Degrees, applied like CSS `rotateX(x) rotateY(y) rotateZ(z)`: z turns first, then y, then x. */
export type Tilt = { x: number; y: number; z: number }

export const FLAT: Tilt = { x: 0, y: 0, z: 0 }

/** How far the eye sits from the device, in multiples of the device's longer side, like CSS `perspective`. */
export const PERSPECTIVE = 2.6

const RAD = Math.PI / 180

export const isFlat = (tilt: Tilt) => Math.abs(tilt.x) < 0.01 && Math.abs(tilt.y) < 0.01 && Math.abs(tilt.z) < 0.01

/**
 * Projects a point on a device of this size (origin at its centre, y down, in the device's own units) after the
 * tilt, onto the screen. Positive y tilt sends the right edge away; positive x tilt sends the top edge away.
 */
export function makeProjection(size: Size, tilt: Tilt, perspective = PERSPECTIVE) {
  const [cx, sx] = [Math.cos(tilt.x * RAD), Math.sin(tilt.x * RAD)]
  const [cy, sy] = [Math.cos(tilt.y * RAD), Math.sin(tilt.y * RAD)]
  const [cz, sz] = [Math.cos(tilt.z * RAD), Math.sin(tilt.z * RAD)]
  const distance = perspective * Math.max(size.width, size.height)
  return (point: Point): Point => {
    // rotateZ
    const x1 = point.x * cz - point.y * sz
    const y1 = point.x * sz + point.y * cz
    // rotateY (z starts at 0, toward the viewer is +z)
    const x2 = x1 * cy
    const z2 = -x1 * sy
    // rotateX
    const y3 = y1 * cx - z2 * sx
    const z3 = y1 * sx + z2 * cx
    const scale = distance / (distance - z3)
    return { x: x2 * scale, y: y3 * scale }
  }
}

export function boundsOf(points: Point[]): Rect {
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const { x, y } of points) {
    minX = Math.min(minX, x); minY = Math.min(minY, y)
    maxX = Math.max(maxX, x); maxY = Math.max(maxY, y)
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
}

/** The four corners of a device after the tilt, clockwise from top left, with their bounding box. */
export function projectedCorners(size: Size, tilt: Tilt) {
  const project = makeProjection(size, tilt)
  const [w, h] = [size.width / 2, size.height / 2]
  const corners = [{ x: -w, y: -h }, { x: w, y: -h }, { x: w, y: h }, { x: -w, y: h }].map(project)
  return { corners, bounds: boundsOf(corners) }
}

/** The 2D affine [a, b, c, d, e, f] (Canvas `setTransform` order) that maps three source points onto three targets. */
export function affineFromTriangles(from: [Point, Point, Point], to: [Point, Point, Point]): [number, number, number, number, number, number] {
  const [p0, p1, p2] = from
  const [q0, q1, q2] = to
  const det = (p1.x - p0.x) * (p2.y - p0.y) - (p2.x - p0.x) * (p1.y - p0.y)
  if (Math.abs(det) < 1e-12) return [1, 0, 0, 1, q0.x - p0.x, q0.y - p0.y]
  // Solve for the linear part from the two edge vectors, then the translation from p0 → q0.
  const ux = [p1.x - p0.x, p1.y - p0.y]
  const vx = [p2.x - p0.x, p2.y - p0.y]
  const du = [q1.x - q0.x, q1.y - q0.y]
  const dv = [q2.x - q0.x, q2.y - q0.y]
  const a = (du[0] * vx[1] - dv[0] * ux[1]) / det
  const c = (dv[0] * ux[0] - du[0] * vx[0]) / det
  const b = (du[1] * vx[1] - dv[1] * ux[1]) / det
  const d = (dv[1] * ux[0] - du[1] * vx[0]) / det
  return [a, b, c, d, q0.x - a * p0.x - c * p0.y, q0.y - b * p0.x - d * p0.y]
}

export const applyAffine = ([a, b, c, d, e, f]: readonly number[], { x, y }: Point): Point => ({ x: a * x + c * y + e, y: b * x + d * y + f })

/** Pushes a triangle's corners out from its centre by `by` units, so neighbouring triangles overlap and no seam shows. */
export function growTriangle(points: [Point, Point, Point], by: number): [Point, Point, Point] {
  const cx = (points[0].x + points[1].x + points[2].x) / 3
  const cy = (points[0].y + points[1].y + points[2].y) / 3
  return points.map(({ x, y }) => {
    const length = Math.hypot(x - cx, y - cy) || 1
    return { x: x + ((x - cx) / length) * by, y: y + ((y - cy) / length) * by }
  }) as [Point, Point, Point]
}

export type MeshTriangle = { source: [Point, Point, Point]; target: [Point, Point, Point] }

/**
 * Splits a w×h image into a grid of triangle pairs and maps each corner through `map`. Drawn one by one with
 * their own affine transform, the triangles approximate a perspective warp that Canvas 2D can't do directly.
 */
export function meshTriangles(size: Size, divisions: number, map: (point: Point) => Point): MeshTriangle[] {
  const n = Math.max(1, Math.round(divisions))
  const grid: { source: Point; target: Point }[][] = []
  for (let row = 0; row <= n; row++) {
    const line: { source: Point; target: Point }[] = []
    for (let col = 0; col <= n; col++) {
      const source = { x: (size.width * col) / n, y: (size.height * row) / n }
      line.push({ source, target: map(source) })
    }
    grid.push(line)
  }
  const triangles: MeshTriangle[] = []
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      const [a, b, c, d] = [grid[row][col], grid[row][col + 1], grid[row + 1][col + 1], grid[row + 1][col]]
      triangles.push({ source: [a.source, b.source, c.source], target: [a.target, b.target, c.target] })
      triangles.push({ source: [a.source, c.source, d.source], target: [a.target, c.target, d.target] })
    }
  }
  return triangles
}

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

export function clamp(value: number, min: number, max: number) {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min
}

/** Scales and centres `size` to cover `box`, returning the part of `size` to show. `top` keeps tall pages' tops. */
export function coverSource(size: Size, box: Size, anchor: "center" | "top" = "center"): Rect {
  const scale = Math.max(box.width / size.width, box.height / size.height)
  const width = box.width / scale
  const height = box.height / scale
  return { x: (size.width - width) / 2, y: anchor === "top" ? 0 : (size.height - height) / 2, width, height }
}
