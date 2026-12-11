import assert from "node:assert/strict"
import { test } from "node:test"

import { ClickFinder, newClicks } from "../../../features/screen-recorder/model/click-finder.ts"

const W = 320
const H = 180
const FPS = 10

type Box = { x: number; y: number; w: number; h: number; value: number }

/** A light screen with some boxes on it and, if given, a small dark pointer with its tip at `pointer`. */
function frame(boxes: Box[], pointer: { x: number; y: number } | null) {
  const grey = new Uint8Array(W * H).fill(200)
  const paint = ({ x, y, w, h, value }: Box) => {
    for (let row = Math.max(0, y); row < Math.min(H, y + h); row++) for (let col = Math.max(0, x); col < Math.min(W, x + w); col++) grey[row * W + col] = value
  }
  boxes.forEach(paint)
  if (pointer) paint({ x: Math.round(pointer.x), y: Math.round(pointer.y), w: 3, h: 5, value: 0 })
  return grey
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * Math.min(1, Math.max(0, t))

/** Runs a scene (what's on screen at each time) through the finder at 10 frames a second. */
function find(seconds: number, scene: (time: number) => { boxes: Box[]; pointer: { x: number; y: number } | null }) {
  const finder = new ClickFinder(W, H)
  for (let index = 0; index <= seconds * FPS; index++) {
    const time = index / FPS
    const { boxes, pointer } = scene(time)
    finder.add(time, frame(boxes, pointer))
  }
  return finder.clicks()
}

const near = (actual: number, expected: number, within: number, what: string) => assert.ok(Math.abs(actual - expected) <= within, `${what}: ${actual} ≠ ${expected} ± ${within}`)

test("a click is found where the pointer rests when the screen reacts, and a hover isn't", () => {
  const clicks = find(5, (time) => {
    // The pointer goes to a button (1–2 s) and rests; at 2.5 s the button changes. Then it goes lower left (2.8–3.6 s),
    // where a hover lights up as it arrives; at 4.2 s a big panel opens.
    const pointer = time < 2.8
      ? { x: lerp(64, 192, time - 1), y: lerp(36, 90, time - 1) }
      : { x: lerp(192, 96, (time - 2.8) / 0.8), y: lerp(90, 126, (time - 2.8) / 0.8) }
    const boxes: Box[] = []
    if (time >= 2.5) boxes.push({ x: 180, y: 84, w: 50, h: 16, value: 110 })
    if (time >= 3.6) boxes.push({ x: 84, y: 120, w: 40, h: 14, value: 170 })
    if (time >= 4.2) boxes.push({ x: 140, y: 20, w: 170, h: 140, value: 60 })
    return { boxes, pointer }
  })
  assert.equal(clicks.length, 2, JSON.stringify(clicks))
  near(clicks[0].time, 2.37, 0.1, "first click's time")
  near(clicks[0].x, 0.6, 0.03, "first click's x")
  near(clicks[0].y, 0.5, 0.04, "first click's y")
  near(clicks[1].time, 4.07, 0.1, "second click's time")
  // The pointer's last step landed inside the hover, so it's placed where it was seen a frame before arriving.
  near(clicks[1].x, 0.3, 0.05, "second click's x")
  near(clicks[1].y, 0.7, 0.04, "second click's y")
})

test("with no pointer in sight, a small change is clicked in its middle and a big one is skipped", () => {
  const clicks = find(4, (time) => {
    const boxes: Box[] = []
    if (time >= 1) boxes.push({ x: 40, y: 40, w: 40, h: 20, value: 90 })
    if (time >= 2.5) boxes.push({ x: 0, y: 0, w: W, h: H, value: 30 })
    return { boxes, pointer: null }
  })
  assert.equal(clicks.length, 1, JSON.stringify(clicks))
  near(clicks[0].x, 0.1875, 0.02, "x")
  near(clicks[0].y, 0.278, 0.03, "y")
})

test("a still screen, or only the pointer moving, has no clicks", () => {
  assert.deepEqual(find(3, () => ({ boxes: [], pointer: { x: 100, y: 100 } })), [])
  assert.deepEqual(find(3, (time) => ({ boxes: [], pointer: { x: lerp(20, 300, time / 3), y: lerp(20, 160, time / 3) } })), [])
})

test("a change that keeps going (a video playing on screen) is one click at most, not one a frame", () => {
  const clicks = find(4, (time) => ({ boxes: time >= 1 ? [{ x: 40, y: 40, w: 40, h: 20, value: Math.round(time * 10) % 2 ? 60 : 140 }] : [], pointer: null }))
  assert.equal(clicks.length, 1)
})

test("found clicks already on the timeline, or outside the part looked at, are left out", () => {
  const found = [{ time: 1, x: 0.5, y: 0.5 }, { time: 3, x: 0.5, y: 0.5 }, { time: 9, x: 0.5, y: 0.5 }]
  assert.deepEqual(newClicks(found, [{ start: 2.8 }], 0, 8).map((click) => click.time), [1])
})
