import assert from "node:assert/strict"
import { test } from "node:test"

import { extendTrail, LASER_FADE_MS, LASER_GAP_MS, pruneTrail, trailStrokes } from "../../../features/whiteboard/model/laser.ts"
import { cleanName, MAX_NAME, readCursor, readHello } from "../../../features/whiteboard/model/session.ts"

test("names: tidied, capped, control and invisible characters removed, empty is no name", () => {
  assert.equal(cleanName("  Asha   K "), "Asha K")
  assert.equal(cleanName("a\u0000b\u202Ec\u200Bd\ne"), "abcde")
  assert.equal(cleanName("x".repeat(500))?.length, MAX_NAME)
  assert.equal(cleanName("😀".repeat(30)), "😀".repeat(MAX_NAME), "counts characters, never splits an emoji")
  assert.equal(cleanName("   "), null)
  assert.equal(cleanName(42), null)
  assert.deepEqual(readHello({ name: " Ravi " }), { name: "Ravi" })
  assert.deepEqual(readHello({ name: null }), { name: null })
  assert.equal(readHello({ name: 7 }), null)
  assert.equal(readHello("Ravi"), null)
  assert.equal(readHello(null), null)
})

test("cursor messages carry the laser flag only when it's exactly true", () => {
  assert.deepEqual(readCursor({ x: 1, y: 2, laser: true }), { x: 1, y: 2, laser: true })
  assert.deepEqual(readCursor({ x: 1, y: 2, laser: "yes" }), { x: 1, y: 2 })
  assert.deepEqual(readCursor({ x: 1, y: 2, extra: "<script>" }), { x: 1, y: 2 })
})

test("laser trail: fades, splits strokes at pauses, and stays short", () => {
  let trail = extendTrail([], { x: 0, y: 0 }, 0)
  trail = extendTrail(trail, { x: 10, y: 0 }, 16)
  trail = extendTrail(trail, { x: 20, y: 0 }, 32)
  const [fresh] = trailStrokes(trail, 32)
  assert.equal(fresh.at(-1)!.alpha, 1, "the newest point is solid")
  assert.ok(fresh[0].alpha < 1, "older points have faded a little")
  assert.ok(fresh.every((point, index) => index === 0 || point.alpha >= fresh[index - 1].alpha))
  assert.deepEqual([fresh[0].x, fresh.at(-1)!.x], [0, 20], "the curve passes through the ends")

  // Far-apart points (another screen's laser) are joined by a curve, not one straight jump.
  const sparse = extendTrail(extendTrail(extendTrail([], { x: 0, y: 0 }, 0), { x: 60, y: 60 }, 30), { x: 120, y: 0 }, 60)
  const [curve] = trailStrokes(sparse, 60)
  assert.ok(curve.length > 20)
  assert.ok(curve.some((point) => Math.abs(point.x - 60) < 0.01 && Math.abs(point.y - 60) < 0.01), "it passes through the middle point")
  // Straight lines would meet at a sharp peak (y = x on the way up); the curve rounds it, staying above that.
  assert.ok(curve.some((point) => point.x > 50 && point.x < 56 && point.y > point.x + 4), "it rounds the corner")

  // A pause starts a new stroke: nothing joins the two.
  trail = extendTrail(trail, { x: 500, y: 500 }, 32 + LASER_GAP_MS + 1)
  trail = extendTrail(trail, { x: 510, y: 500 }, 32 + LASER_GAP_MS + 17)
  const strokes = trailStrokes(trail, 32 + LASER_GAP_MS + 17)
  assert.equal(strokes.length, 2)
  assert.ok(strokes[0].every((point) => point.x <= 20))

  // Everything fades out.
  assert.equal(pruneTrail(trail, 32 + LASER_GAP_MS + 17 + LASER_FADE_MS).length, 0)
  const same = pruneTrail(trail, 33)
  assert.equal(same, trail, "nothing faded: the same array")

  // A long flick keeps only the newest points.
  let long = extendTrail([], { x: 0, y: 0 }, 0)
  for (let index = 1; index < 1000; index++) long = extendTrail(long, { x: index, y: 0 }, index * 0.1)
  assert.ok(long.length <= 160)
  assert.equal(long.at(-1)!.x, 999)
})
