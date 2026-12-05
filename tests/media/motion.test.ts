import assert from "node:assert/strict"
import { test } from "node:test"

import {
  cameraAt, cameraTransform, cubicBezier, ease, EASINGS, kenBurnsKeys, levelsAt, motionAt, NO_ZOOM, scaleLerp,
  type MotionKey, type ZoomRegion,
} from "../../lib/media/model/motion.ts"

const near = (actual: number, expected: number, tolerance = 1e-6, what = "") => assert.ok(Math.abs(actual - expected) <= tolerance, `${what} ${actual} ≠ ${expected}`)

const region = (start: number, duration: number, change: Partial<ZoomRegion> = {}): ZoomRegion => ({
  id: `z${start}`, start, duration, depth: 2, focus: { x: 1, y: 1 }, easeIn: 0.5, easeOut: 0.5, easing: "linear", ...change,
})

test("easing curves start at 0, end at 1 and only rise (spring settles without overshoot)", () => {
  for (const easing of EASINGS) {
    near(ease(easing, 0), 0, 1e-9, easing)
    near(ease(easing, 1), 1, 1e-9, easing)
    let last = 0
    for (let i = 1; i <= 100; i++) {
      const value = ease(easing, i / 100)
      assert.ok(value >= last - 1e-9 && value <= 1 + 1e-9, `${easing} at ${i / 100}`)
      last = value
    }
    // Outside 0–1 is clamped.
    near(ease(easing, -2), 0, 1e-9)
    near(ease(easing, 3), 1, 1e-9)
  }
  near(ease("linear", 0.3), 0.3)
  near(ease("smooth", 0.5), 0.5)
  // CSS `ease` is ahead of linear early on; cubicBezier(0,0,1,1) is linear.
  assert.ok(ease("ease", 0.25) > 0.25)
  near(cubicBezier(0, 0, 1, 1, 0.42), 0.42, 1e-5)
  near(cubicBezier(0.25, 0.1, 0.25, 1, 0.5), 0.8024033877399112, 1e-4)
})

test("scaleLerp zooms in log space", () => {
  near(scaleLerp(1, 4, 0.5), 2)
  near(scaleLerp(2, 2, 0.7), 2)
  near(scaleLerp(1, 3, 0), 1)
  near(scaleLerp(1, 3, 1), 3)
})

test("a zoom region eases in from the whole frame, holds, and eases out", () => {
  const regions = [region(2, 4, { depth: 4, focus: { x: 0.25, y: 0.75 } })]
  assert.deepEqual(cameraAt(regions, 1.99), NO_ZOOM)
  assert.deepEqual(cameraAt(regions, 2), NO_ZOOM)
  const quarter = cameraAt(regions, 2.25)
  near(quarter.scale, 2, 1e-9, "halfway through the ease-in is 2× of 4× in log space")
  near(quarter.x, 0.375)
  near(quarter.y, 0.625)
  assert.deepEqual(cameraAt(regions, 3), { scale: 4, x: 0.25, y: 0.75 })
  assert.deepEqual(cameraAt(regions, 5.4), { scale: 4, x: 0.25, y: 0.75 })
  near(cameraAt(regions, 5.75).scale, 2, 1e-9)
  near(cameraAt(regions, 5.999).scale, 1, 0.01)
  assert.deepEqual(cameraAt(regions, 6), NO_ZOOM)
  // No ease is a cut.
  assert.equal(cameraAt([region(0, 1, { easeIn: 0, easeOut: 0 })], 0).scale, 2)
})

test("chained regions pan from one target to the next without zooming out", () => {
  const a = region(0, 3, { depth: 2, focus: { x: 0.2, y: 0.2 } })
  const b = region(3.5, 3, { depth: 3, focus: { x: 0.8, y: 0.6 }, easeIn: 0.5 })
  const regions = [a, b]
  // The pan runs from a's zoom-out (2.5) to b's zoom-in end (4.0), through the gap.
  assert.deepEqual(cameraAt(regions, 2.4), { scale: 2, x: 0.2, y: 0.2 })
  const middle = cameraAt(regions, 3.25)
  near(middle.scale, Math.sqrt(6), 1e-9)
  near(middle.x, 0.5)
  near(middle.y, 0.4)
  // Never back to the whole frame in between.
  for (let t = 2.5; t <= 4; t += 0.05) assert.ok(cameraAt(regions, t).scale >= 2 - 1e-9, `scale at ${t}`)
  assert.deepEqual(cameraAt(regions, 4.1), { scale: 3, x: 0.8, y: 0.6 })
  // Continuous across every boundary.
  for (const t of [2.5, 3, 3.5, 4]) {
    const before = cameraAt(regions, t - 1e-6)
    const after = cameraAt(regions, t)
    near(before.scale, after.scale, 1e-4, `scale at ${t}`)
    near(before.x, after.x, 1e-4, `x at ${t}`)
  }
  // Too far apart: zooms out in between.
  assert.deepEqual(cameraAt([a, region(4.5, 2)], 4), NO_ZOOM)
})

test("the camera transform puts the target in the middle and never shows past the frame's edges", () => {
  const centre = cameraTransform({ scale: 2, x: 0.5, y: 0.5 }, 200, 100)
  assert.deepEqual(centre, { scale: 2, x: -100, y: -50 })
  // A corner target is held back so the zoomed picture still covers the frame: the corner lands in the corner.
  const corner = cameraTransform({ scale: 2, x: 1, y: 1 }, 200, 100)
  near(200 * corner.scale + corner.x, 200)
  near(100 * corner.scale + corner.y, 100)
  near(corner.x, -200)
  const identity = cameraTransform(NO_ZOOM, 200, 100)
  assert.deepEqual(identity, { scale: 1, x: 0, y: 0 })
  for (const state of [{ scale: 1.3, x: 0, y: 1 }, { scale: 3.7, x: 0.9, y: 0.1 }]) {
    const { scale, x, y } = cameraTransform(state, 320, 180)
    assert.ok(x <= 1e-9 && y <= 1e-9 && 320 * scale + x >= 320 - 1e-9 && 180 * scale + y >= 180 - 1e-9)
  }
})

test("keyframes hold before the first and after the last, and ease between", () => {
  const keys: MotionKey[] = [
    { time: 1, x: 0, y: 0, scale: 1, easing: "linear" },
    { time: 3, x: 100, y: -50, scale: 4, easing: "linear" },
    { time: 4, x: 100, y: -50, scale: 4, easing: "smooth" },
  ]
  assert.deepEqual(motionAt([], 2), { x: 0, y: 0, scale: 1 })
  assert.deepEqual(motionAt(keys, 0), { x: 0, y: 0, scale: 1 })
  const middle = motionAt(keys, 2)
  near(middle.x, 50)
  near(middle.y, -25)
  near(middle.scale, 2)
  assert.deepEqual(motionAt(keys, 9), { x: 100, y: -50, scale: 4 })
  assert.deepEqual(motionAt([keys[1]], 0), { x: 100, y: -50, scale: 4 })
})

test("Ken Burns presets are plain keyframes over the clip", () => {
  const zoomIn = kenBurnsKeys("zoom-in", 6, 80)
  assert.deepEqual(zoomIn.map((key) => [key.time, key.scale]), [[0, 1], [6, 1.2]])
  near(motionAt(zoomIn, 3).scale, Math.sqrt(1.2))
  assert.deepEqual(kenBurnsKeys("zoom-out", 6, 80).map((key) => key.scale), [1.2, 1])
  const left = kenBurnsKeys("pan-left", 4, 80)
  assert.deepEqual(left.map((key) => key.x), [-80, 80])
  near(motionAt(left, 2).x, 0)
  assert.deepEqual(kenBurnsKeys("pan-right", 4, 80).map((key) => key.x), [80, -80])
})

test("opacity and volume keys ease between their own keys and leave keys without them alone", () => {
  const keys: MotionKey[] = [
    { time: 0, x: 0, y: 0, scale: 1, opacity: 1, easing: "linear" },
    { time: 2, x: 0, y: 0, scale: 1, volume: 0.2, easing: "linear" },
    { time: 4, x: 0, y: 0, scale: 1, opacity: 0, volume: 1, easing: "linear" },
  ]
  assert.deepEqual(levelsAt([], 1), { opacity: 1, volume: 1 })
  assert.deepEqual(levelsAt(keys, 0), { opacity: 1, volume: 0.2 })
  near(levelsAt(keys, 2).opacity, 0.5)
  near(levelsAt(keys, 3).volume, 0.6)
  assert.deepEqual(levelsAt(keys, 9), { opacity: 0, volume: 1 })
})
