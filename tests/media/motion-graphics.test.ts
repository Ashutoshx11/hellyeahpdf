import assert from "node:assert/strict"
import { test } from "node:test"

import { EASING_OPTIONS, easeBy, windowProgress } from "../../lib/motion/easing.ts"
import {
  animatedUnit, counterText, exitProgress, parseCounter, presetUnit, SETTLED, TEXT_PRESETS, unitState, unitWindow, wrapLines,
  type TextAnimation,
} from "../../lib/motion/text-animations.ts"
import { fitScenes, LOOP_CROSSFADE, momentAt, musicEnvelope, overlapInto, planMusic, renderMusic, sceneStarts, totalDuration, type Timed } from "../../lib/motion/timing.ts"
import { CAMERA_REST, cameraAt, STILL, transitionLayers } from "../../lib/motion/transitions.ts"
import { CAMERA_MOVES, frameSize, TRANSITIONS, usedMedia } from "../../lib/motion/project.ts"

const near = (actual: number, expected: number, tolerance = 1e-6, what = "") => assert.ok(Math.abs(actual - expected) <= tolerance, `${what} ${actual} ≠ ${expected}`)

test("every easing maps 0 → 0 and 1 → 1; all but bounce stay within 0–1", () => {
  for (const { id } of EASING_OPTIONS) {
    near(easeBy(id, 0), 0, 1e-9, id)
    near(easeBy(id, 1), 1, 1e-9, id)
    for (let i = 1; i < 100; i++) {
      const value = easeBy(id, i / 100)
      if (id !== "back") assert.ok(value >= -1e-9 && value <= 1 + 1e-9, `${id} at ${i}`)
    }
  }
  assert.ok(Math.max(...Array.from({ length: 99 }, (_, i) => easeBy("back", (i + 1) / 100))) > 1, "bounce overshoots")
  assert.equal(windowProgress(2, 1, 0), 1)
  assert.equal(windowProgress(0.5, 1, 0), 0)
  near(windowProgress(1.5, 1, 2), 0.25)
})

/* ------------------------------------------------------------- text */

const anim = (preset: TextAnimation["preset"], delay = 0.5, duration = 1.2): TextAnimation => ({ preset, delay, duration, easing: "out" })

test("staggered units start at the delay and the last settles exactly at delay + duration", () => {
  for (const { id } of TEXT_PRESETS) {
    for (const count of [1, 2, 7, 40]) {
      const a = anim(id)
      const first = unitWindow(a, 0, count)
      const last = unitWindow(a, count - 1, count)
      near(last.start + last.length, 1.7, 1e-9, `${id} × ${count} end`)
      if (id === "type-on") near(first.start, 0.5 + 1.2 / count, 1e-9, `${id} first letter`)
      else near(first.start, 0.5, 1e-9, `${id} × ${count} start`)
      // Starts never go backwards.
      for (let i = 1; i < count; i++) assert.ok(unitWindow(a, i, count).start >= unitWindow(a, i - 1, count).start - 1e-12)
    }
  }
})

test("before a unit starts it's hidden (or unrevealed); once the block ends every preset is settled", () => {
  for (const { id } of TEXT_PRESETS) {
    const a = anim(id)
    for (let index = 0; index < 5; index++) assert.deepEqual(animatedUnit(a, index, 5, 10), SETTLED, `${id} settled`)
    if (id === "none") continue
    const before = animatedUnit(a, 0, 5, 0)
    assert.ok(before.opacity === 0 || before.reveal === 0, `${id} hidden before`)
  }
})

test("presets animate the unit they promise", () => {
  assert.equal(presetUnit("rise"), "word")
  assert.equal(presetUnit("word-pop"), "word")
  assert.equal(presetUnit("type-on"), "char")
  assert.equal(presetUnit("split-letters"), "char")
  assert.equal(presetUnit("mask-wipe"), "line")
  assert.equal(presetUnit("highlight"), "line")
  assert.equal(presetUnit("scale-blur"), "block")
  assert.equal(presetUnit("counter"), "block")
})

test("preset maths: rise lifts, pop scales up, wipe reveals, blur clears, letters split both ways, marker sweeps late", () => {
  const mid = (preset: TextAnimation["preset"], index = 0) => unitState(preset, 0.5, "linear", index)
  assert.ok(mid("rise").dy > 0 && mid("rise").dy < 0.7)
  assert.ok(mid("word-pop").scale > 0.3 && mid("word-pop").scale < 1)
  near(mid("mask-wipe").reveal, 0.5)
  assert.ok(mid("scale-blur").blur > 0 && mid("scale-blur").scale > 1)
  assert.ok(mid("split-letters", 0).dy > 0 && mid("split-letters", 1).dy < 0)
  assert.equal(unitState("highlight", 0.2, "linear").marker, 0)
  assert.ok(unitState("highlight", 0.8, "linear").marker > 0.5)
  assert.equal(unitState("type-on", 0, "linear").opacity, 0)
  assert.equal(unitState("type-on", 0.01, "linear").opacity, 1)
})

test("leaving fades over the last moments before the end", () => {
  assert.equal(exitProgress(1, 3), 0)
  assert.equal(exitProgress(3, 3), 1)
  const middle = exitProgress(3 - 0.225, 3)
  assert.ok(middle > 0.3 && middle < 0.7)
})

test("counter keeps prefix, suffix, decimals and thousands separators", () => {
  assert.deepEqual(parseCounter("$12.5k ARR"), { prefix: "$", value: 12.5, decimals: 1, grouping: false, suffix: "k ARR" })
  assert.equal(counterText("10,000+ teams", 1), "10,000+ teams")
  assert.equal(counterText("10,000+ teams", 0.5), "5,000+ teams")
  assert.equal(counterText("10,000+ teams", 0), "0+ teams")
  assert.equal(counterText("4.9★", 0.5), "2.5★")
  assert.equal(counterText("1,234,567", 1), "1,234,567")
  assert.equal(counterText("No number", 0.5), "No number")
})

test("word wrap keeps explicit breaks and gives long words their own line", () => {
  const measure = (text: string) => text.length * 10
  assert.deepEqual(wrapLines("one two three", 75, measure), ["one two", "three"])
  assert.deepEqual(wrapLines("a\nb c", 1000, measure), ["a", "b c"])
  assert.deepEqual(wrapLines("supercalifragilistic x", 50, measure), ["supercalifragilistic", "x"])
})

/* ------------------------------------------------------------- scenes */

const scenes: Timed[] = [
  { duration: 3, transition: "fade" },
  { duration: 4, transition: "slide" },
  { duration: 2, transition: "cut" },
  { duration: 3, transition: "zoom" },
]

test("scenes overlap by the transition length, cuts don't, and overlaps never exceed half a scene", () => {
  assert.equal(overlapInto(scenes, 0, 0.6), 0)
  assert.equal(overlapInto(scenes, 1, 0.6), 0.6)
  assert.equal(overlapInto(scenes, 2, 0.6), 0)
  assert.equal(overlapInto(scenes, 3, 5), 1) // half of the 2 s scene before it
  sceneStarts(scenes, 0.6).forEach((start, index) => near(start, [0, 2.4, 6.4, 7.8][index], 1e-9, `start ${index}`))
  near(totalDuration(scenes, 0.6), 10.8)
  assert.equal(totalDuration([], 0.6), 0)
})

test("the moment at a time names the scene, its local time and the transition's progress", () => {
  const start = momentAt(scenes, 0.6, 0)!
  assert.deepEqual(start, { scene: { index: 0, local: 0 }, from: null, progress: 1 })
  const crossing = momentAt(scenes, 0.6, 2.7)!
  assert.equal(crossing.scene.index, 1)
  near(crossing.scene.local, 0.3)
  assert.equal(crossing.from?.index, 0)
  near(crossing.from!.local, 2.7)
  near(crossing.progress, 0.5)
  const cut = momentAt(scenes, 0.6, 6.5)!
  assert.equal(cut.scene.index, 2)
  assert.equal(cut.from, null)
  // Past the end holds the last frame.
  assert.equal(momentAt(scenes, 0.6, 999)!.scene.index, 3)
  assert.equal(momentAt([], 0.6, 1), null)
})

test("fitting scenes to a length scales them evenly within limits", () => {
  const fitted = fitScenes(scenes, 21.6 - 1.2, 0.6)
  near(totalDuration(fitted, 0.6), 20.4, 0.3)
  assert.ok(fitted.every((scene) => scene.duration >= 1 && scene.duration <= 20))
})

test("transitions start fully on the old scene and end fully on the new one", () => {
  for (const { id } of TRANSITIONS) {
    const start = transitionLayers(id, 0)
    const end = transitionLayers(id, 1)
    near(start.from.opacity, 1, 1e-9, `${id} from at 0`)
    assert.ok(start.to.opacity <= 0.0001 || start.to.dx >= 1, `${id} to hidden (or off screen) at 0`)
    assert.deepEqual({ ...end.to }, STILL, `${id} to at 1`)
    assert.ok(end.from.opacity <= 0.6 || id === "slide", `${id} from fades`)
  }
  assert.ok(transitionLayers("slide", 0.5).to.dx > 0 && transitionLayers("slide", 0.5).from.dx < 0)
  assert.ok(transitionLayers("zoom", 0.5).from.scale > 1)
  assert.ok(transitionLayers("blur", 0.5).to.blur > 0)
})

test("camera moves: push in grows, tilt settles towards the viewer and mirrors by side, still is still", () => {
  assert.deepEqual(cameraAt("none", 0.5), CAMERA_REST)
  assert.ok(cameraAt("push-in", 1).scale > cameraAt("push-in", 0).scale)
  assert.ok(cameraAt("pull-out", 1).scale < cameraAt("pull-out", 0).scale)
  const early = cameraAt("tilt", 0)
  const late = cameraAt("tilt", 1)
  assert.ok(Math.abs(late.tiltY) < Math.abs(early.tiltY))
  near(cameraAt("tilt", 0.5, -1).tiltY, -cameraAt("tilt", 0.5, 1).tiltY)
  assert.ok(CAMERA_MOVES.length >= 5)
})

/* ------------------------------------------------------------- music */

test("a long song is cut to the video; a short one loops with crossfades that cover the video exactly", () => {
  assert.deepEqual(planMusic(60, 20, 5), [{ at: 0, from: 5, length: 20, fadeIn: 0, fadeOut: 0 }])
  const pieces = planMusic(8, 20, 2)
  assert.equal(pieces[0].from, 2)
  assert.equal(pieces[0].fadeIn, 0)
  for (let i = 1; i < pieces.length; i++) {
    near(pieces[i].at, pieces[i - 1].at + pieces[i - 1].length - LOOP_CROSSFADE, 1e-9, "crossfade overlap")
    assert.equal(pieces[i].from, 0)
  }
  const last = pieces.at(-1)!
  near(last.at + last.length, 20)
  assert.equal(last.fadeOut, 0)
  assert.deepEqual(planMusic(0, 10, 0), [])
})

test("the music envelope fades in and out, and the mix is the video's length", () => {
  assert.equal(musicEnvelope(0, 10, 1, 2), 0)
  assert.equal(musicEnvelope(5, 10, 1, 2), 1)
  near(musicEnvelope(9, 10, 1, 2), 0.5)
  const rate = 1000
  const song = new Float32Array(3 * rate).fill(0.5)
  const [mixed] = renderMusic([song], rate, 5, { offset: 0, volume: 0.8, fadeIn: 0.5, fadeOut: 1 })
  assert.equal(mixed.length, 5 * rate)
  assert.equal(mixed[0], 0)
  near(mixed[2 * rate], 0.4, 1e-3, "full level mid-song")
  assert.ok(Math.abs(mixed[5 * rate - 1]) < 0.01, "silent at the end")
  // Through the crossfade the level stays close to the song's (equal power on a steady tone dips a little, never jumps).
  for (let i = Math.round(1.6 * rate); i < 3 * rate; i += 50) assert.ok(mixed[i] > 0.25 && mixed[i] < 0.6, `level at ${i}: ${mixed[i]}`)
})

test("frame sizes are even and 1080 on the short side; used media follows the document", () => {
  assert.deepEqual(frameSize("16:9"), { width: 1920, height: 1080 })
  assert.deepEqual(frameSize("4:5", 720), { width: 720, height: 900 })
  assert.deepEqual(frameSize("9:16", 720), { width: 720, height: 1280 })
  const media = { a: { id: "a", name: "a.png", type: "image/png", size: 1, kind: "image" as const, width: 1, height: 1, duration: 0 } }
  const doc = {
    version: 1 as const, kind: "typography" as const, name: "x", aspect: "1:1" as const, duration: 5, align: "center" as const,
    brand: { accent: "#ff0000", font: "system" as const, theme: "dark" as const }, textColor: "",
    background: { kind: "image" as const, gradient: "aurora" as const, color: "#000000", imageId: "a", shade: 0.3, glow: false }, lines: [], media,
  }
  assert.deepEqual(usedMedia(doc), ["a"])
  assert.deepEqual(usedMedia({ ...doc, background: { ...doc.background, kind: "gradient" } }), [])
})
