import assert from "node:assert/strict"
import { test } from "node:test"

import { TimeStretcher } from "../../../lib/media/model/time-stretch.ts"
import { parseProject, serializeProject } from "../../../features/screen-recorder/model/parse.ts"
import { createProject, withTake, type ScreenProject } from "../../../features/screen-recorder/model/project.ts"
import { applyRamps, rampDuration, rampProgramAt, rampSourceAt, segmentSpeedAt } from "../../../features/screen-recorder/model/ramps.ts"
import { programDuration, programToSource, segments, sourceToProgram } from "../../../features/screen-recorder/model/timeline.ts"

const close = (actual: number, expected: number, within = 1e-6, what = "") => assert.ok(Math.abs(actual - expected) <= within, `${what} ${actual} ≠ ${expected}`)

function project(duration = 20): ScreenProject {
  return withTake(createProject(), { screen: { id: "screen-1", kind: "screen", name: "take.webm", type: "video/webm", size: 1, duration, width: 1920, height: 1080, hasAudio: true, offset: 0 }, camera: null, mic: null })
}

/** ∫ dx / v(x) by the midpoint rule, to check the closed forms against. */
function integrate(length: number, a: number, b: number, to = length, steps = 200_000) {
  let sum = 0
  const dx = to / steps
  for (let index = 0; index < steps; index++) {
    const x = (index + 0.5) * dx
    sum += dx / (a + ((b - a) * x) / length)
  }
  return sum
}

test("a ramp's program time is the integral of 1 / speed", () => {
  for (const [length, a, b] of [[1, 1, 2], [0.5, 2, 1], [1.5, 0.5, 4], [2, 4, 0.25], [1, 1.5, 1.5]]) {
    close(rampDuration(length, a, b), integrate(length, a, b), 1e-6, `ramp ${a}→${b}`)
    for (const x of [0, 0.1, length / 3, length * 0.9, length]) close(rampProgramAt(length, a, b, x), integrate(length, a, b, x, 20_000), 1e-6, `τ(${x})`)
  }
})

test("a ramp's source and program maps invert each other", () => {
  for (const [length, a, b] of [[1, 1, 2], [0.8, 3, 0.5], [2, 0.25, 4], [1, 2, 2]]) {
    for (const x of [0, 0.05, length / 2, length]) close(rampSourceAt(length, a, b, rampProgramAt(length, a, b, x)), x, 1e-9, `x(τ(${x}))`)
    const total = rampDuration(length, a, b)
    for (const t of [0, total / 4, total]) close(rampProgramAt(length, a, b, rampSourceAt(length, a, b, t)), t, 1e-9, `τ(x(${t}))`)
  }
})

test("without ramps the segments are exactly as before", () => {
  const doc = { ...project(), speeds: [{ id: "s", start: 4, end: 8, speed: 2 }] }
  const segs = segments(doc)
  assert.equal(segs.length, 3)
  assert.ok(segs.every((segment) => segment.toSpeed === undefined))
  close(programDuration(segs), 4 + 2 + 12)
})

test("a ramped speed region eases in and out, and the length follows the maths", () => {
  const ramp = 1
  const doc = { ...project(), speeds: [{ id: "s", start: 4, end: 8, speed: 2, ramp }] }
  const segs = segments(doc)
  // 1× · ramp 1→2 · 2× · ramp 2→1 · 1×
  assert.deepEqual(segs.map((segment) => [segment.sourceStart, segment.sourceEnd, segment.speed, segment.toSpeed]), [
    [0, 3.5, 1, undefined], [3.5, 4.5, 1, 2], [4.5, 7.5, 2, undefined], [7.5, 8.5, 2, 1], [8.5, 20, 1, undefined],
  ])
  const expected = 3.5 + rampDuration(ramp, 1, 2) + 3 / 2 + rampDuration(ramp, 2, 1) + 11.5
  close(programDuration(segs), expected, 1e-9)
  close(rampDuration(1, 1, 2), Math.log(2), 1e-12)
  // Continuous: no jump in program time, and the speed eases from 1 to 2.
  for (let index = 1; index < segs.length; index++) close(segs[index].programStart, segs[index - 1].programEnd, 1e-12)
  close(segmentSpeedAt(segs[1], 4), 1.5)
  close(segmentSpeedAt(segs[3], 8.25), 1.25)
  // Round trips through the whole map.
  for (const time of [0, 3.6, 4, 4.4, 6, 7.9, 8.4, 19]) close(programToSource(segs, sourceToProgram(segs, time)), time, 1e-9, `source ${time}`)
})

test("a ramp never takes more than either side has, and not across a cut", () => {
  const short = segments({ ...project(), speeds: [{ id: "s", start: 4, end: 4.4, speed: 3, ramp: 2 }] })
  const ramps = short.filter((segment) => segment.toSpeed !== undefined)
  assert.equal(ramps.length, 2)
  for (const segment of ramps) assert.ok(segment.sourceEnd - segment.sourceStart <= 0.4 + 1e-9)
  // The region ramps in and straight back out, with nothing at 3× left over.
  assert.ok(!short.some((segment) => segment.speed === 3 && segment.toSpeed === undefined))

  const cut = segments({ ...project(), cuts: [{ id: "c", start: 3, end: 4 }], speeds: [{ id: "s", start: 4, end: 8, speed: 2, ramp: 1 }] })
  // The speed starts right after the cut: there's no join to ease across, so 2× starts at once.
  assert.equal(cut.find((segment) => segment.sourceStart === 4)?.speed, 2)
  assert.equal(cut.filter((segment) => segment.toSpeed !== undefined).length, 1)
})

test("two speed regions that touch ease from one speed to the other", () => {
  const segs = segments({ ...project(), speeds: [{ id: "a", start: 2, end: 6, speed: 2 }, { id: "b", start: 6, end: 10, speed: 0.5, ramp: 0.6 }] })
  const join = segs.find((segment) => segment.toSpeed === 0.5)!
  close(join.sourceStart, 5.7)
  close(join.sourceEnd, 6.3)
  assert.equal(join.speed, 2)
  // applyRamps leaves segment lists without ramps alone.
  const plain = segments({ ...project(), speeds: [{ id: "a", start: 2, end: 6, speed: 2 }] })
  assert.equal(applyRamps(plain, { speeds: [{ id: "a", start: 2, end: 6, speed: 2 }] }), plain)
})

test("ramps are saved in the project file, and old files without them still open", () => {
  const doc = { ...project(), speeds: [{ id: "s", start: 4, end: 8, speed: 2, ramp: 0.75 }] }
  assert.equal(parseProject(serializeProject(doc)).speeds[0].ramp, 0.75)
  const old = { ...project(), speeds: [{ id: "s", start: 4, end: 8, speed: 2 }] }
  assert.equal(parseProject(serializeProject(old)).speeds[0].ramp, undefined)
  assert.throws(() => parseProject(serializeProject({ ...old, speeds: [{ id: "s", start: 4, end: 8, speed: 2, ramp: 9 }] })))
})

test("the stretcher follows a ramp: output as long as the ramp, pitch kept", () => {
  const rate = 16_000
  const length = 1
  const [a, b] = [1, 2]
  const tone = new Float32Array(rate * length).map((_, index) => Math.sin((2 * Math.PI * 440 * index) / rate))
  const stretcher = new TimeStretcher(1, rate, b, {
    inputAt: (output) => Math.min(length, rampSourceAt(length, a, b, output / rate)) * rate,
    outputFor: (input) => rampProgramAt(length, a, b, Math.min(length, input / rate)) * rate,
  })
  const out = [...stretcher.push([tone]), ...stretcher.flush()]
  const total = out.reduce((sum, plane) => sum + plane.length, 0)
  close(total, Math.round(rampDuration(length, a, b) * rate), 2, "output frames")
  // Still 440 Hz: count zero crossings in the middle of the output.
  const joined = new Float32Array(total)
  let at = 0
  for (const plane of out) { joined.set(plane, at); at += plane.length }
  const from = Math.round(total * 0.2)
  const to = Math.round(total * 0.8)
  let crossings = 0
  for (let index = from + 1; index < to; index++) if ((joined[index - 1] < 0) !== (joined[index] < 0)) crossings++
  close(crossings / 2 / ((to - from) / rate), 440, 15, "frequency")
})
