import assert from "node:assert/strict"
import { test } from "node:test"

import { adaptiveThreshold, detectPageQuad, estimateSkew, warpPerspective, type Pixels, type Point, type Quad } from "../../../features/scan/model/scan-geometry.ts"

function canvas(width: number, height: number, shade: (x: number, y: number) => number): Pixels {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    const value = shade(x + 0.5, y + 0.5)
    data.set([value, value, value, 255], (y * width + x) * 4)
  }
  return { width, height, data }
}

function inside(point: Point, quad: Quad) {
  return quad.every((corner, index) => {
    const next = quad[(index + 1) % 4]
    return (next.x - corner.x) * (point.y - corner.y) - (next.y - corner.y) * (point.x - corner.x) >= 0
  })
}

const gray = (image: Pixels, x: number, y: number) => image.data[(Math.floor(y) * image.width + Math.floor(x)) * 4]

// A sheet photographed at an angle: wider at the bottom, tilted, with dark text lines across it.
const sheet: Quad = [{ x: 300, y: 140 }, { x: 900, y: 180 }, { x: 980, y: 1020 }, { x: 200, y: 960 }]
const photo = canvas(1200, 1100, (x, y) => inside({ x, y }, sheet) ? 235 : 60)

test("the four corners of a photographed sheet are found to within a few pixels", () => {
  const quad = detectPageQuad(photo)
  assert.ok(quad, "no sheet found")
  quad.forEach((corner, index) => {
    const error = Math.hypot(corner.x - sheet[index].x, corner.y - sheet[index].y)
    assert.ok(error < 12, `corner ${index} off by ${error.toFixed(1)}px: ${JSON.stringify(corner)}`)
  })
})

test("no crop when there's no clear sheet, or it already fills the frame", () => {
  assert.equal(detectPageQuad(canvas(400, 300, () => 200)), null)
  assert.equal(detectPageQuad(canvas(400, 300, (x, y) => (x > 3 && y > 3 && x < 397 && y < 297 ? 240 : 30))), null)
  assert.equal(detectPageQuad(canvas(400, 300, (x) => 100 + x / 20)), null, "a soft gradient is not an edge")
})

test("perspective correction maps the sheet onto an upright rectangle", () => {
  // Through a perspective, the rectangle's centre is where the sheet's diagonals cross: mark it there.
  const [a, b, c, d] = sheet
  const t = ((d.x - a.x) * (d.y - b.y) - (d.y - a.y) * (d.x - b.x)) / ((c.x - a.x) * (d.y - b.y) - (c.y - a.y) * (d.x - b.x))
  const centre = { x: a.x + (c.x - a.x) * t, y: a.y + (c.y - a.y) * t }
  const marked = canvas(1200, 1100, (x, y) => Math.hypot(x - centre.x, y - centre.y) < 10 ? 0 : inside({ x, y }, sheet) ? 235 : 60)
  const flat = warpPerspective(marked, sheet)
  // The longest top/bottom and left/right edges: 782 and 844 px.
  assert.deepEqual([flat.width, flat.height], [782, 844])
  assert.equal(gray(flat, flat.width / 2, flat.height / 2), 0, "the centre mark lands in the middle")
  for (const [u, v] of [[0.3, 0.5], [0.7, 0.5], [0.5, 0.3], [0.5, 0.7]]) assert.equal(gray(flat, flat.width * u, flat.height * v), 235)
  // Corners of the output sample just inside the sheet, never the dark table.
  for (const [x, y] of [[2, 2], [flat.width - 3, 2], [flat.width - 3, flat.height - 3], [2, flat.height - 3]]) assert.ok(gray(flat, x, y) > 200, `corner ${x},${y}`)
  assert.ok(warpPerspective(marked, sheet, 400).height === 400, "big pages are capped")
})

test("skew of text lines is measured to within half a degree, in both directions", () => {
  for (const tilt of [-4, -1.5, 2.5, 6]) {
    const slope = Math.tan((tilt * Math.PI) / 180)
    const page = canvas(800, 1000, (x, y) => {
      if (x < 80 || x > 720) return 250
      const line = (y - 100 - (x - 400) * slope) % 40
      return line > 0 && line < 6 && y > 60 && y < 940 ? 20 : 250
    })
    const measured = estimateSkew(page)
    assert.ok(Math.abs(measured - tilt) <= 0.5, `tilt ${tilt}° measured ${measured}°`)
  }
  assert.equal(estimateSkew(canvas(300, 300, () => 255)), 0, "a blank page has no skew")
})

test("black and white keeps text readable in a shadow that a fixed threshold would black out", () => {
  // Left half in deep shadow (paper 110, ink 40), right half bright (paper 240, ink 90).
  const page = canvas(400, 200, (x, y) => {
    const paper = x < 200 ? 110 : 240
    const ink = x < 200 ? 40 : 90
    return y % 20 < 3 && x % 50 > 10 ? ink : paper
  })
  const bw = adaptiveThreshold(page)
  assert.equal(gray(bw, 30, 10), 255, "shadowed paper stays white")
  assert.equal(gray(bw, 30, 1), 0, "shadowed ink is black")
  assert.equal(gray(bw, 330, 10), 255)
  assert.equal(gray(bw, 330, 1), 0)
})
