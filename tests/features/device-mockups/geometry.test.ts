import assert from "node:assert/strict"
import { test } from "node:test"

import { followsShot, frameGeometry, FRAMES, screenSize } from "../../../features/device-mockups/model/frames.ts"
import {
  affineFromTriangles, applyAffine, coverSource, growTriangle, isFlat, layoutRow, makeProjection, meshTriangles, outputSize, projectedCorners, tiltsFor,
  type Point,
} from "../../../features/device-mockups/model/geometry.ts"
import { cleanAddress, DEFAULTS, grainTile, sanitizeOptions } from "../../../features/device-mockups/model/settings.ts"

const near = (actual: number, expected: number, message?: string, tolerance = 1e-6) => assert.ok(Math.abs(actual - expected) <= tolerance, `${message ?? ""} ${actual} ≈ ${expected}`)

test("a flat projection leaves points where they are", () => {
  const project = makeProjection({ width: 1000, height: 600 }, { x: 0, y: 0, z: 0 })
  assert.deepEqual(project({ x: 120, y: -40 }), { x: 120, y: -40 })
  assert.ok(isFlat({ x: 0, y: 0, z: 0 }))
  assert.ok(!isFlat({ x: 0, y: 5, z: 0 }))
})

test("rotateZ alone turns without perspective; 90° maps right onto down", () => {
  const project = makeProjection({ width: 100, height: 100 }, { x: 0, y: 0, z: 90 })
  const p = project({ x: 10, y: 0 })
  near(p.x, 0); near(p.y, 10)
})

test("turning (y) sends the right edge away like CSS: it gets shorter, the left edge longer", () => {
  const { corners } = projectedCorners({ width: 1000, height: 600 }, { x: 0, y: 30, z: 0 })
  const [tl, tr, br, bl] = corners
  const right = br.y - tr.y
  const left = bl.y - tl.y
  assert.ok(right < 600 && left > 600, `right ${right} < 600 < left ${left}`)
  // Symmetric about the horizontal axis.
  near(tl.y, -bl.y); near(tr.y, -br.y)
})

test("tilting back (x) sends the top edge away: the top gets narrower than the bottom", () => {
  const { corners } = projectedCorners({ width: 1000, height: 600 }, { x: 25, y: 0, z: 0 })
  const [tl, tr, br, bl] = corners
  assert.ok(tr.x - tl.x < br.x - bl.x)
})

test("projection scales with the device: twice the size, twice the footprint", () => {
  const a = projectedCorners({ width: 400, height: 300 }, { x: 10, y: 20, z: 5 }).bounds
  const b = projectedCorners({ width: 800, height: 600 }, { x: 10, y: 20, z: 5 }).bounds
  near(b.width, a.width * 2, "width", 1e-6)
  near(b.height, a.height * 2, "height", 1e-6)
})

test("the affine through three point pairs maps each one exactly", () => {
  const from: [Point, Point, Point] = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 10 }]
  const to: [Point, Point, Point] = [{ x: 5, y: 7 }, { x: 25, y: 9 }, { x: 3, y: 30 }]
  const matrix = affineFromTriangles(from, to)
  from.forEach((point, index) => {
    const mapped = applyAffine(matrix, point)
    near(mapped.x, to[index].x); near(mapped.y, to[index].y)
  })
  // A skewed source triangle too.
  const skewFrom: [Point, Point, Point] = [{ x: 3, y: 4 }, { x: 17, y: 1 }, { x: 8, y: 22 }]
  const skew = affineFromTriangles(skewFrom, to)
  skewFrom.forEach((point, index) => { const m = applyAffine(skew, point); near(m.x, to[index].x); near(m.y, to[index].y) })
})

test("a degenerate triangle falls back to a plain move instead of NaN", () => {
  const matrix = affineFromTriangles([{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 2 }], [{ x: 5, y: 5 }, { x: 6, y: 6 }, { x: 7, y: 7 }])
  assert.ok(matrix.every(Number.isFinite))
})

test("growing a triangle pushes every corner out by the same distance", () => {
  const triangle: [Point, Point, Point] = [{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 0, y: 30 }]
  const grown = growTriangle(triangle, 1)
  const centre = { x: 10, y: 10 }
  grown.forEach((point, index) => near(Math.hypot(point.x - centre.x, point.y - centre.y), Math.hypot(triangle[index].x - centre.x, triangle[index].y - centre.y) + 1))
})

test("the mesh covers the image with 2·n² triangles whose corners go through the map", () => {
  const triangles = meshTriangles({ width: 100, height: 50 }, 4, ({ x, y }) => ({ x: x * 2, y: y + 1 }))
  assert.equal(triangles.length, 32)
  const area = triangles.reduce((sum, { source: [a, b, c] }) => sum + Math.abs((b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y)) / 2, 0)
  near(area, 100 * 50)
  for (const { source, target } of triangles) source.forEach((point, index) => assert.deepEqual(target[index], { x: point.x * 2, y: point.y + 1 }))
})

test("a row of devices shares one height, keeps the gaps and stays inside the padding", () => {
  const canvas = { width: 1600, height: 900 }
  const rects = layoutRow({ canvas, padding: 10, gap: 4, footprints: [{ width: 9, height: 19.5 }, { width: 9, height: 19.5 }, { width: 9, height: 19.5 }] })
  const pad = 90
  assert.equal(rects.length, 3)
  for (const rect of rects) {
    near(rect.height, rects[0].height)
    assert.ok(rect.x >= pad - 1e-6 && rect.y >= pad - 1e-6 && rect.x + rect.width <= 1600 - pad + 1e-6 && rect.y + rect.height <= 900 - pad + 1e-6)
  }
  near(rects[1].x - (rects[0].x + rects[0].width), 36, "gap is 4% of 900")
  near(rects[0].height, 720, "tall phones fill the height")
  // Centred.
  near(rects[0].x, 1600 - (rects[2].x + rects[2].width))
})

test("wide devices are limited by the width instead", () => {
  const [rect] = layoutRow({ canvas: { width: 1000, height: 1000 }, padding: 5, gap: 0, footprints: [{ width: 2, height: 1 }] })
  near(rect.width, 900); near(rect.height, 450); near(rect.y, 275)
  assert.deepEqual(layoutRow({ canvas: { width: 10, height: 10 }, padding: 0, gap: 0, footprints: [] }), [])
})

test("a fan turns the outer devices toward the middle", () => {
  const tilt = { x: 5, y: 0, z: 0 }
  assert.deepEqual(tiltsFor(3, tilt, "row"), [tilt, tilt, tilt])
  const fan = tiltsFor(3, tilt, "fan")
  assert.ok(fan[0].y > 0 && fan[1].y === 0 && fan[2].y < 0)
  assert.ok(fan.every((item) => item.x === 5))
  const two = tiltsFor(2, tilt, "fan")
  assert.equal(two[0].y, -two[1].y)
  assert.deepEqual(tiltsFor(1, tilt, "fan"), [tilt])
})

test("export sizes are the canvas shape times 1x, 2x or 3x", () => {
  assert.deepEqual(outputSize("16:9", 1), { width: 1600, height: 900 })
  assert.deepEqual(outputSize("16:9", 2), { width: 3200, height: 1800 })
  assert.deepEqual(outputSize("9:16", 3), { width: 3240, height: 5760 })
  assert.deepEqual(outputSize("1:1", 9), { width: 4200, height: 4200 }, "clamped to 3x")
})

test("cover crops the middle, or the top of a tall page", () => {
  assert.deepEqual(coverSource({ width: 2000, height: 1000 }, { width: 100, height: 100 }), { x: 500, y: 0, width: 1000, height: 1000 })
  assert.deepEqual(coverSource({ width: 1000, height: 4000 }, { width: 100, height: 100 }, "top"), { x: 0, y: 0, width: 1000, height: 1000 })
})

test("device screens keep their shape and turn sideways for wide screenshots; browsers follow the screenshot", () => {
  const portrait = { width: 1170, height: 2532 }
  const wide = { width: 2880, height: 1800 }
  near(screenSize("phone", portrait).width / screenSize("phone", portrait).height, 9 / 19.5)
  near(screenSize("phone", wide).width / screenSize("phone", wide).height, 19.5 / 9)
  near(screenSize("tablet", portrait).width / screenSize("tablet", portrait).height, 3 / 4)
  near(screenSize("laptop", portrait).width / screenSize("laptop", portrait).height, 1.6)
  near(screenSize("monitor", wide).width / screenSize("monitor", wide).height, 16 / 9)
  near(screenSize("browser-light", wide).width / screenSize("browser-light", wide).height, 1.6)
  near(screenSize("card", { width: 100, height: 10_000 }).width / 1000, 0.3, "extreme shapes are clamped")
  for (const frame of FRAMES) {
    const size = screenSize(frame.id, wide)
    assert.equal(Math.max(size.width, size.height), 1000, frame.id)
  }
})

test("every frame holds its screen inside its outline, and the shadow shapes stay inside too", () => {
  for (const { id } of FRAMES) {
    for (const shot of [{ width: 1440, height: 900 }, { width: 900, height: 1800 }]) {
      const g = frameGeometry(id, screenSize(id, shot), 3)
      const inside = (r: { x: number; y: number; width: number; height: number }) => r.x >= -1e-6 && r.y >= -1e-6 && r.x + r.width <= g.size.width + 1e-6 && r.y + r.height <= g.size.height + 1e-6
      assert.ok(inside(g.screen), `${id} screen`)
      assert.ok(g.silhouette.every(inside), `${id} silhouette`)
      for (const part of [g.base, g.foot, g.camera, ...(g.buttons ?? [])]) if (part) assert.ok(inside(part), `${id} part`)
      if (!followsShot(id)) assert.ok(g.size.width > g.screen.width && g.size.height > g.screen.height, `${id} has a bezel`)
    }
  }
  const browser = frameGeometry("browser-dark", { width: 1000, height: 625 })
  assert.equal(browser.screen.y, browser.toolbar!.height, "page starts under the bar")
  assert.equal(browser.size.height, 625 + browser.toolbar!.height)
  assert.equal(frameGeometry("card", { width: 1000, height: 500 }, 4).body.radius, 20, "radius is a % of the shorter side")
  const laptop = frameGeometry("laptop", { width: 1000, height: 625 })
  assert.ok(laptop.base!.width > laptop.body.width, "the base is wider than the lid")
})

test("remembered settings are checked: unknown values fall back, numbers are clamped", () => {
  assert.deepEqual(sanitizeOptions(undefined), DEFAULTS)
  const odd = sanitizeOptions({ frame: "fridge" as never, padding: 400, shadow: Number.NaN, scale: 5 as never, solid: "red", gradient: "nope", tilt: { x: 99, y: -99, z: 3 } })
  assert.equal(odd.frame, DEFAULTS.frame)
  assert.equal(odd.padding, 30)
  assert.equal(odd.shadow, DEFAULTS.shadow)
  assert.equal(odd.scale, DEFAULTS.scale)
  assert.equal(odd.solid, DEFAULTS.solid)
  assert.equal(odd.gradient, DEFAULTS.gradient)
  assert.deepEqual(odd.tilt, { x: 60, y: -45, z: 3 })
  assert.equal(sanitizeOptions({ frame: "phone", scale: 3 }).frame, "phone")
})

test("address text loses its scheme and spaces", () => {
  assert.equal(cleanAddress("  https://example.com/pricing "), "example.com/pricing")
  assert.equal(cleanAddress("my app . dev"), "myapp.dev")
  assert.equal(cleanAddress("x".repeat(500)).length, 120)
})

test("grain is repeatable and not flat", () => {
  const a = grainTile(32)
  assert.deepEqual(a, grainTile(32))
  assert.ok(new Set(a).size > 100)
})
