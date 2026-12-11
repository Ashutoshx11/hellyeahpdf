import assert from "node:assert/strict"
import { test } from "node:test"

import { cleanCursor, clickProgress, clickSamples, clickSoundTimes, DEFAULT_CURSOR, makeClick, zoomsForClicks } from "../../../features/screen-recorder/model/cursor.ts"
import { addCut, segments } from "../../../features/screen-recorder/model/timeline.ts"
import { parseProject, serializeProject } from "../../../features/screen-recorder/model/parse.ts"
import { createProject, withTake, type ClickMark, type ScreenProject } from "../../../features/screen-recorder/model/project.ts"
import { insertClips, makeTake, moveClip } from "../../../features/screen-recorder/model/takes.ts"

const close = (actual: number, expected: number, within = 1e-6, what = "") => assert.ok(Math.abs(actual - expected) <= within, `${what} ${actual} ≠ ${expected}`)
const click = (id: string, start: number, x: number, y: number, length = 1): ClickMark => ({ id, start, end: start + length, x, y })

function project(duration = 20): ScreenProject {
  return withTake(createProject(), { screen: { id: "screen-1", kind: "screen", name: "take.webm", type: "video/webm", size: 1, duration, width: 1920, height: 1080, hasAudio: false, offset: 0 }, camera: null, mic: null })
}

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
  const doc: ScreenProject = { ...project(), clicks: [click("click-1", 2, 0.25, 0.5)], style: { ...project().style, cursor: { size: 2, effect: "spotlight", sound: "soft", volume: 1.2 } } }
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
  // Older styles become a subtle ring; the pointer kind, colour and highlight are dropped.
  assert.deepEqual(cleanCursor({ kind: "touch", size: 1.5, color: "#ff0000", effect: "ripple", highlight: true, sound: "mouse", volume: 0.7 }), { size: 1.5, effect: "subtle", sound: "mouse", volume: 0.7 })
  assert.deepEqual(cleanCursor({ kind: "arrow", size: 1.2, effect: "subtle", sound: "mouse", volume: 0.7 }), DEFAULT_CURSOR)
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
