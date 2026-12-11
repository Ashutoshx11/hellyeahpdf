import assert from "node:assert/strict"
import { test } from "node:test"

import { cleanCursor, clickProgress, clickSamples, clickSoundTimes, cursorAt, DEFAULT_CURSOR, makeClick, zoomsForClicks } from "../../../features/screen-recorder/model/cursor.ts"
import { addCut, segments } from "../../../features/screen-recorder/model/timeline.ts"
import { parseProject, serializeProject } from "../../../features/screen-recorder/model/parse.ts"
import { createProject, withTake, type ClickMark, type ScreenProject } from "../../../features/screen-recorder/model/project.ts"
import { insertClips, makeTake, moveClip } from "../../../features/screen-recorder/model/takes.ts"

const close = (actual: number, expected: number, within = 1e-6, what = "") => assert.ok(Math.abs(actual - expected) <= within, `${what} ${actual} ≠ ${expected}`)
const click = (id: string, start: number, x: number, y: number, length = 1): ClickMark => ({ id, start, end: start + length, x, y })

function project(duration = 20): ScreenProject {
  return withTake(createProject(), { screen: { id: "screen-1", kind: "screen", name: "take.webm", type: "video/webm", size: 1, duration, width: 1920, height: 1080, hasAudio: false, offset: 0 }, camera: null, mic: null })
}

test("the cursor isn't drawn without clicks, nor long before the first or after the last", () => {
  assert.equal(cursorAt([], 3), null)
  const clicks = [click("a", 2, 0.2, 0.3), click("b", 6, 0.8, 0.7)]
  assert.equal(cursorAt(clicks, 0.5), null)
  assert.equal(cursorAt(clicks, 9), null)
  assert.ok(cursorAt(clicks, 1.5))
  assert.ok(cursorAt(clicks, 7))
})

test("the cursor is on each click when it happens, and rests there until it moves on", () => {
  const clicks = [click("b", 6, 0.8, 0.7), click("a", 2, 0.2, 0.3)]
  for (const [time, x, y] of [[2, 0.2, 0.3], [3.5, 0.2, 0.3], [6, 0.8, 0.7], [7, 0.8, 0.7]] as const) {
    const pose = cursorAt(clicks, time)!
    close(pose.x, x, 1e-9, `x at ${time}`)
    close(pose.y, y, 1e-9, `y at ${time}`)
  }
  // On its way, it is somewhere between the two.
  const moving = cursorAt(clicks, 5.6)!
  assert.ok(moving.x > 0.2 && moving.x < 0.8, `x ${moving.x}`)
})

test("the cursor moves smoothly: no jump bigger than a step's share of the way", () => {
  const clicks = [click("a", 1, 0.1, 0.1), click("b", 1.6, 0.9, 0.9), click("c", 4, 0.5, 0.2)]
  let previous = cursorAt(clicks, 0.2)!
  for (let time = 0.2; time <= 5; time += 1 / 60) {
    const pose = cursorAt(clicks, time)
    if (!pose) continue
    assert.ok(Math.hypot(pose.x - previous.x, pose.y - previous.y) < 0.12, `jump at ${time.toFixed(3)}`)
    previous = pose
  }
})

test("the cursor presses on a click, then lets go", () => {
  const clicks = [click("a", 2, 0.5, 0.5)]
  assert.equal(cursorAt(clicks, 1.9)!.press, 0)
  assert.ok(cursorAt(clicks, 2.07)!.press > 0.9)
  assert.equal(cursorAt(clicks, 2.5)!.press, 0)
})

test("the cursor fades in and out", () => {
  const clicks = [click("a", 2, 0.5, 0.5)]
  assert.ok(cursorAt(clicks, 1.15)!.opacity < 0.5)
  assert.equal(cursorAt(clicks, 2)!.opacity, 1)
  assert.ok(cursorAt(clicks, 3.35)!.opacity < 0.5)
})

test("a click's effect runs from its start to its end", () => {
  const item = click("a", 2, 0.5, 0.5, 0.8)
  assert.equal(clickProgress(item, 1.99), null)
  assert.equal(clickProgress(item, 2), 0)
  close(clickProgress(item, 2.4)!, 0.5)
  assert.equal(clickProgress(item, 2.81), null)
})

test("a new click sits where the cursor is, and stays inside the video", () => {
  const first = makeClick([], 3, 20)
  assert.deepEqual([first.x, first.y, first.start, first.end], [0.5, 0.5, 3, 4])
  const next = makeClick([click("a", 2, 0.25, 0.75)], 2.5, 2.8)
  assert.deepEqual([next.x, next.y], [0.25, 0.75])
  close(next.end, 2.8)
})

test("zoom to clicks: clicks close together share a zoom, and existing zooms are kept", () => {
  const clicks = [click("a", 2, 0.2, 0.2), click("b", 3, 0.4, 0.4), click("c", 10, 0.9, 0.1)]
  const zooms = zoomsForClicks(clicks, [], { start: 0, end: 20 })
  assert.equal(zooms.length, 2)
  close(zooms[0].start, 1.4)
  close(zooms[0].end, 4.4)
  close(zooms[0].x, 0.3)
  close(zooms[0].y, 0.3)
  const kept = zoomsForClicks(clicks, [zooms[0]], { start: 0, end: 20 })
  assert.equal(kept.length, 1)
  close(kept[0].x, 0.9)
  // Clicks in the trimmed-off part get none.
  assert.equal(zoomsForClicks(clicks, [], { start: 5, end: 20 }).length, 1)
})

test("clicks and the cursor style are saved and read back; older projects open without them", () => {
  const doc: ScreenProject = { ...project(), clicks: [click("click-1", 2, 0.25, 0.5)], style: { ...project().style, cursor: { kind: "light", size: 2, effect: "spotlight", sound: "soft", volume: 1.2 } } }
  const back = parseProject(serializeProject(doc))
  assert.deepEqual(back.clicks, doc.clicks)
  assert.deepEqual(back.style.cursor, doc.style.cursor)
  const old: ScreenProject = project()
  delete old.clicks
  const opened = parseProject(serializeProject(old))
  assert.equal(opened.clicks, undefined)
  assert.equal(opened.style.cursor, undefined)
  assert.throws(() => parseProject(serializeProject({ ...doc, clicks: [click("click-1", 2, 1.5, 0.5)] })), /Click 1’s position/)
})

test("damaged cursor settings fall back to the defaults, one setting at a time", () => {
  assert.deepEqual(cleanCursor({ kind: "laser", size: 99, effect: "spotlight", sound: "soft" }), { ...DEFAULT_CURSOR, size: 3, effect: "spotlight", sound: "soft" })
  // Styles the first version had become a dark pointer and a subtle ring; colour and highlight are dropped.
  assert.deepEqual(cleanCursor({ kind: "touch", size: 1.5, color: "#ff0000", effect: "ripple", highlight: true, sound: "mouse", volume: 0.7 }), { kind: "arrow", size: 1.5, effect: "subtle", sound: "mouse", volume: 0.7 })
  assert.equal(cleanCursor(null), undefined)
})

test("clicks move with their take when the takes are reordered", () => {
  const screen = (id: string, duration: number) => ({ id, kind: "screen" as const, name: `${id}.webm`, type: "video/webm", size: 1, duration, width: 1920, height: 1080, hasAudio: false, offset: 0 })
  const doc = { ...project(10), clicks: [click("click-1", 4, 0.5, 0.5)] }
  const two = insertClips(doc, [makeTake({ screen: screen("b", 5), camera: null, mic: null }, "Take 2")])
  assert.equal(two.clicks![0].start, 4)
  const swapped = moveClip(two, two.clips![1].id, 0)
  // The first take now starts after the 5 s one.
  assert.equal(swapped.clicks![0].start, 9)
})

test("each click is heard at its moment in the finished video; clicks that are cut aren't heard", () => {
  const doc = { ...project(), clicks: [click("a", 2, 0.5, 0.5), click("b", 5, 0.5, 0.5), click("c", 9, 0.5, 0.5)] }
  assert.deepEqual(clickSoundTimes(doc, segments(doc)), [2, 5, 9])
  // A cut from 4 to 6 drops the click at 5 and brings the one at 9 two seconds earlier.
  const cut = { ...doc, cuts: addCut([], 4, 6) }
  assert.deepEqual(clickSoundTimes(cut, segments(cut)), [2, 7])
  const silent = { ...doc, style: { ...doc.style, cursor: { ...DEFAULT_CURSOR, sound: "none" as const } } }
  assert.deepEqual(clickSoundTimes(silent, segments(silent)), [])
})

test("the click sound is a press and a quieter release, the same every time", () => {
  for (const sound of ["mouse", "soft"] as const) {
    const samples = clickSamples(sound, 48_000)
    assert.equal(samples.length, Math.round(48_000 * 0.13))
    close(Math.max(...samples.map(Math.abs)), 0.9, 1e-6)
    const level = (from: number, to: number) => Math.max(...samples.slice(Math.round(from * 48_000), Math.round(to * 48_000)).map(Math.abs))
    const press = level(0, 0.01)
    const release = level(0.075, 0.085)
    assert.ok(release > 0.1 && release < press, `${sound}: press ${press}, release ${release}`)
    // Silent between the two.
    assert.ok(level(0.05, 0.074) < 0.01, `${sound} gap ${level(0.05, 0.074)}`)
    assert.deepEqual(clickSamples(sound, 48_000), samples)
  }
})
