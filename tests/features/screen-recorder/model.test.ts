import assert from "node:assert/strict"
import { test } from "node:test"

import { cameraRect, frameRect, outputSize } from "../../../features/screen-recorder/model/layout.ts"
import { parseDocument, parseProject, ProjectError, serializeProject } from "../../../features/screen-recorder/model/parse.ts"
import { assetIds, createProject, pruneImages, withTake, type ScreenProject, type Source } from "../../../features/screen-recorder/model/project.ts"
import { diffFrames, suggestZooms, type ActivitySample } from "../../../features/screen-recorder/model/suggest.ts"
import {
  addCut, isCut, keptRanges, placeRange, playsNone, programDuration, programToSource, removeFromRanges, segments, setSpeed, sourceToProgram, trimmedRanges,
} from "../../../features/screen-recorder/model/timeline.ts"
import { captionCues, toggleWords, wordsFromPhrases } from "../../../features/screen-recorder/model/transcript.ts"
import { noteTransform, pinPoint, screenRect, unpinPoint } from "../../../features/screen-recorder/render/draw.ts"
import { cameraAt, cameraTransform, cubicBezier, defaultRamp, easeSpring, EASINGS, programZooms, scaleLerp, WIDE } from "../../../features/screen-recorder/model/zoom.ts"

const close = (actual: number, expected: number, within = 1e-6, what = "") => assert.ok(Math.abs(actual - expected) <= within, `${what} ${actual} ≠ ${expected}`)

function screen(duration = 20): Source {
  return { id: "screen-1", kind: "screen", name: "take.webm", type: "video/webm", size: 1000, duration, width: 1920, height: 1080, hasAudio: true, offset: 0 }
}

function recorded(duration = 20): ScreenProject {
  return withTake(createProject(), { screen: screen(duration), camera: null, mic: null })
}

/* --------------------------------------------------------------- project */

test("a new take keeps the look but starts the edit over", () => {
  const doc = { ...recorded(), zooms: [{ id: "z", start: 1, end: 2, scale: 2, x: 0.5, y: 0.5, easing: "smooth" as const, ramp: 0.8 }], style: { ...createProject().style, padding: 12 } }
  const next = withTake(doc, { screen: screen(30), camera: null, mic: null })
  assert.deepEqual(next.trim, { start: 0, end: 30 })
  assert.equal(next.zooms.length, 0)
  assert.equal(next.style.padding, 12)
})

test("the project round-trips through project.json and damaged files are refused with a reason", () => {
  const doc: ScreenProject = {
    ...recorded(),
    images: { "img-1": { id: "img-1", name: "logo.png", type: "image/png", size: 10, width: 64, height: 64 } },
    cuts: [{ id: "c1", start: 2, end: 3 }],
    speeds: [{ id: "s1", start: 5, end: 8, speed: 2 }],
    zooms: [{ id: "z1", start: 9, end: 11, scale: 1.8, x: 0.3, y: 0.6, easing: "snappy", ramp: 0.9 }],
    annotations: [
      { id: "a1", kind: "text", start: 1, end: 4, text: "Hello", x: 0.5, y: 0.2, size: 0.06, color: "#ffffff", bold: true, box: true, animation: "pop", stick: false },
      { id: "a2", kind: "arrow", stick: true, start: 1, end: 4, x: 0.1, y: 0.1, x2: 0.3, y2: 0.3, color: "#ff3366", width: 8 },
      { id: "a3", kind: "image", stick: false, start: 1, end: 4, assetId: "img-1", x: 0.8, y: 0.2, width: 0.1 },
    ],
    cameraHidden: [{ id: "h1", start: 12, end: 14 }],
    transcript: { words: [{ start: 1, end: 1.4, text: "Hi", phrase: 0 }], language: "en", model: "Whisper Tiny", source: "mic" },
  }
  const back = parseProject(serializeProject(doc))
  assert.deepEqual(back, doc)
  assert.deepEqual(assetIds(back).sort(), ["img-1", "screen-1"])

  // Projects from before notes could stick to the screen: arrows and images stick, text stays put.
  const old = parseDocument({ ...doc, annotations: doc.annotations.map(({ stick: _stick, ...rest }) => rest) })
  assert.deepEqual(old.annotations.map((item) => item.stick), [false, true, true])
  assert.throws(() => parseDocument({ ...doc, annotations: [{ ...doc.annotations[0], stick: "yes" }] }), /sticks to the screen/)

  assert.throws(() => parseProject("{"), ProjectError)
  assert.throws(() => parseProject(JSON.stringify({ format: "hellyeah-video-editor", version: 1, project: doc })), /isn’t a Screen Recorder project/)
  assert.throws(() => parseProject(JSON.stringify({ format: "hellyeah-screen-recorder", version: 9, project: doc })), /another version/)
  assert.throws(() => parseDocument({ ...doc, speeds: [{ id: "s", start: 1, end: 2, speed: 9 }] }), /speed is missing or out of range/)
  assert.throws(() => parseDocument({ ...doc, cuts: [{ id: "c1", start: 1, end: 2 }, { id: "c1", start: 3, end: 4 }] }), /repeated id/)
  assert.throws(() => parseDocument({ ...doc, annotations: [{ ...doc.annotations[2], assetId: "nope" }] }), /image that isn’t in the project/)
  assert.throws(() => parseDocument({ ...doc, sources: { ...doc.sources, screen: { ...doc.sources.screen, type: "application/pdf" } } }), /doesn’t take/)
})

test("images no longer used are dropped from the project", () => {
  const doc = { ...recorded(), images: { a: { id: "a", name: "a.png", type: "image/png", size: 1, width: 1, height: 1 } } }
  assert.deepEqual(pruneImages(doc).images, {})
  const used = { ...doc, style: { ...doc.style, background: { kind: "image" as const, assetId: "a" } } }
  assert.equal(pruneImages(used), used)
})

test("a note that sticks to the screen moves with the zoom onto what it points at; others stay put", () => {
  const doc = recorded()
  const W = 1920
  const H = 1080
  assert.deepEqual(noteTransform(doc, WIDE, W, H), { scale: 1, tx: 0, ty: 0 })
  const camera = { scale: 2, x: 0.4, y: 0.45 }
  const pin = noteTransform(doc, camera, W, H)
  close(pin.scale, 2)
  // The point of the recording the zoom looks at, as a fraction of the unzoomed frame, lands in the middle.
  const rect = screenRect(doc, W, H)
  const [x, y] = pinPoint(pin, (rect.x + 0.4 * rect.width) / W, (rect.y + 0.45 * rect.height) / H)
  close(x, 0.5, 1e-9, "x")
  close(y, 0.5, 1e-9, "y")
  const [bx, by] = unpinPoint(pin, ...pinPoint(pin, 0.31, 0.77))
  close(bx, 0.31, 1e-12)
  close(by, 0.77, 1e-12)
})

/* ---------------------------------------------------------- time mapping */

test("cuts and trim leave out parts of the recording; speed changes how long a part plays", () => {
  const doc = { ...recorded(20), trim: { start: 1, end: 19 }, cuts: [{ id: "a", start: 4, end: 6 }, { id: "b", start: 5, end: 7 }], speeds: [{ id: "s", start: 10, end: 14, speed: 2 }] }
  assert.deepEqual(keptRanges(doc), [{ start: 1, end: 4 }, { start: 7, end: 19 }])
  const segs = segments(doc)
  assert.deepEqual(segs.map((segment) => [segment.sourceStart, segment.sourceEnd, segment.speed]), [[1, 4, 1], [7, 10, 1], [10, 14, 2], [14, 19, 1]])
  // 3 + 3 + 4/2 + 5 seconds.
  close(programDuration(segs), 13)
  close(sourceToProgram(segs, 1), 0)
  close(sourceToProgram(segs, 5), 3, 1e-6, "a time in a cut lands where the cut is")
  close(sourceToProgram(segs, 12), 7)
  close(programToSource(segs, 7), 12)
  close(programToSource(segs, 3.5), 7.5)
  for (const time of [1.5, 3.9, 8, 11, 13.9, 16, 18.9]) close(programToSource(segs, sourceToProgram(segs, time)), time, 1e-9, `round trip at ${time}`)
  assert.ok(isCut(doc, 5) && isCut(doc, 0.5) && !isCut(doc, 8))
})

test("the timeline knows which parts are trimmed off, and which items there never play", () => {
  const doc = { ...recorded(20), trim: { start: 1, end: 15 }, cuts: [{ id: "a", start: 4, end: 6 }] }
  assert.deepEqual(trimmedRanges(doc, 20), [{ start: 0, end: 1 }, { start: 15, end: 20 }], "cuts are drawn as items, not shaded")
  assert.deepEqual(trimmedRanges({ ...doc, trim: { start: 0, end: 20 } }, 20), [], "nothing trimmed, nothing shaded")
  assert.equal(playsNone(doc, { start: 16, end: 18 }), true, "after the end")
  assert.equal(playsNone(doc, { start: 4.5, end: 5.5 }), true, "inside a cut")
  assert.equal(playsNone(doc, { start: 14, end: 17 }), false, "part of it still plays")
  assert.equal(playsNone(doc, { start: 0, end: 1 }), true, "before the start")
})

test("cuts merge when added and split when part of one is put back", () => {
  let cuts = addCut([], 2, 4)
  cuts = addCut(cuts, 3, 6)
  assert.deepEqual(cuts.map((cut) => [cut.start, cut.end]), [[2, 6]])
  cuts = addCut(cuts, 8, 9)
  const restored = removeFromRanges(cuts, 3, 4)
  assert.deepEqual(restored.map((cut) => [cut.start, cut.end]), [[2, 3], [4, 6], [8, 9]])
  assert.equal(new Set(restored.map((cut) => cut.id)).size, 3, "each piece has its own id")
})

test("setting a speed replaces overlapping speeds and 1× clears it", () => {
  let speeds = setSpeed([], 2, 6, 2)
  speeds = setSpeed(speeds, 4, 8, 0.5)
  assert.deepEqual(speeds.map((item) => [item.start, item.end, item.speed]), [[2, 4, 2], [4, 8, 0.5]])
  assert.deepEqual(setSpeed(speeds, 0, 10, 1), [])
  assert.equal(setSpeed([], 1, 2, 9)[0].speed, 4, "clamped to 4×")
})

test("moving a range keeps its length and stops at neighbours in a solid lane", () => {
  const ranges = [{ id: "a", start: 1, end: 3 }, { id: "b", start: 5, end: 6 }]
  const moved = placeRange(ranges, "a", 3.5, 5.5, { min: 0, max: 10, solid: true })
  assert.deepEqual(moved.find((range) => range.id === "a"), { id: "a", start: 3, end: 5 })
  const resized = placeRange(ranges, "a", 1, 9, { min: 0, max: 10, solid: true })
  assert.equal(resized.find((range) => range.id === "a")!.end, 5)
  const tiny = placeRange(ranges, "a", 1, 1.01, { min: 0, max: 10 })
  close(tiny.find((range) => range.id === "a")!.end, 1.1)
})

/* ----------------------------------------------------------------- zooms */

test("easing curves start at 0, end at 1 and never overshoot", () => {
  for (const ease of Object.values(EASINGS)) {
    close(ease(0), 0, 1e-9)
    close(ease(1), 1, 1e-9)
    let last = 0
    for (let step = 1; step <= 100; step++) {
      const value = ease(step / 100)
      assert.ok(value >= last - 1e-9 && value <= 1 + 1e-9, `monotonic at ${step}`)
      last = value
    }
  }
  close(cubicBezier(0.25, 0.25, 0.75, 0.75, 0.3), 0.3, 1e-4)
  assert.ok(easeSpring(0.5) > 0.8, "the spring is most of the way there by half time")
  close(scaleLerp(1, 4, 0.5), 2)
  close(defaultRamp(1.8), 0.92, 0.01)
})

test("the camera eases into a zoom, holds, eases out, and pans between zooms close together", () => {
  const doc = { ...recorded(30), zooms: [
    { id: "a", start: 5, end: 8, scale: 2, x: 0.25, y: 0.25, easing: "linear" as const, ramp: 1 },
    { id: "b", start: 9, end: 12, scale: 1.5, x: 0.75, y: 0.75, easing: "linear" as const, ramp: 1 },
    { id: "c", start: 20, end: 22, scale: 2, x: 0.5, y: 0.5, easing: "smooth" as const, ramp: 0.8 },
  ] }
  const zooms = programZooms(doc, segments(doc))
  assert.deepEqual(cameraAt(zooms, 3), { scale: 1, x: 0.5, y: 0.5 })
  const halfway = cameraAt(zooms, 4.5)
  close(halfway.scale, Math.SQRT2, 1e-9, "log-space halfway")
  close(halfway.x, 0.375)
  assert.deepEqual(cameraAt(zooms, 6), { scale: 2, x: 0.25, y: 0.25 })
  // 8 → 9 is a chained gap: never back to 1×.
  const between = cameraAt(zooms, 8.5)
  assert.ok(between.scale > 1.5 && between.scale < 2 && between.x > 0.25 && between.x < 0.75)
  assert.ok(cameraAt(zooms, 12.5).scale > 1 && cameraAt(zooms, 12.5).scale < 1.5, "eases out after the last chained zoom")
  assert.equal(cameraAt(zooms, 15).scale, 1)
})

test("zoom ramps are timed on the finished video's clock, so cuts and speed don't rush them", () => {
  const doc = { ...recorded(30), speeds: [{ id: "s", start: 0, end: 10, speed: 2 }], zooms: [{ id: "a", start: 10, end: 12, scale: 2, x: 0.5, y: 0.5, easing: "linear" as const, ramp: 1 }] }
  const segs = segments(doc)
  const zooms = programZooms(doc, segs)
  // The zoom starts at program 5; one program second before it, at source 8, it's still wide.
  assert.equal(cameraAt(zooms, sourceToProgram(segs, 8)).scale, 1)
  close(cameraAt(zooms, sourceToProgram(segs, 9)).scale, Math.SQRT2, 1e-9)
})

test("the zoom transform puts the point looked at in the middle, without showing past the recording's edge", () => {
  const frame = { x: 100, y: 100, width: 800, height: 450 }
  const centre = cameraTransform({ scale: 2, x: 0.5, y: 0.5 }, frame, 1000, 650)
  close(500 * centre.scale + centre.tx, 500)
  close(325 * centre.scale + centre.ty, 325)
  const corner = cameraTransform({ scale: 2, x: 0, y: 0 }, frame, 1000, 650)
  // Clamped: the recording's left edge stays at or left of the frame's.
  assert.ok(frame.x * corner.scale + corner.tx <= 1e-9)
  assert.deepEqual(cameraTransform({ scale: 1, x: 0.2, y: 0.2 }, frame, 1000, 650), { scale: 1, tx: 0, ty: 0 })
})

/* ----------------------------------------------------- suggested zooms */

function activity(times: number[], box: [number, number, number, number], changed = 0.02): ActivitySample[] {
  return times.map((time) => ({ time, changed, x: box[0], y: box[1], width: box[2], height: box[3] }))
}

test("frame differencing finds how much changed and where", () => {
  const width = 40
  const height = 20
  const before = new Uint8Array(width * height)
  const after = new Uint8Array(width * height)
  for (let y = 5; y < 10; y++) for (let x = 30; x < 38; x++) after[y * width + x] = 200
  const result = diffFrames(before, after, width, height)
  close(result.changed, 40 / 800)
  close(result.x, 30 / 40)
  close(result.y, 5 / 20)
  close(result.width, 8 / 40)
  close(result.height, 5 / 20)
  assert.equal(diffFrames(before, before, width, height).changed, 0)
})

test("suggested zooms frame bursts of local activity and skip noise, whole-screen changes and the opening", () => {
  const samples = [
    ...activity([0.2, 0.4], [0.1, 0.1, 0.1, 0.1]),
    ...activity([3, 3.5, 4, 4.5, 5], [0.6, 0.6, 0.15, 0.1]),
    ...activity([6, 6.2], [0.4, 0.4, 0.01, 0.01], 0.0005),
    { time: 9, changed: 0.9, x: 0, y: 0, width: 1, height: 1 },
    ...activity([12, 12.5, 13], [0.1, 0.2, 0.3, 0.2]),
  ]
  const planned = suggestZooms(samples, { start: 0, end: 20 })
  assert.equal(planned.length, 2)
  const [first, second] = planned
  assert.ok(first.start >= 1 && first.start <= 3 && first.end >= 5 + 1, "leads in and holds after the last change")
  close(first.x, 0.675, 0.01)
  close(first.y, 0.65, 0.01)
  assert.equal(first.scale, 2.2, "a small area gets a deep zoom")
  assert.ok(second.scale < first.scale, "a bigger area gets a shallower one")
  assert.ok(second.start > 9)
})

test("suggested zooms keep clear of zooms already on the timeline", () => {
  const samples = activity([3, 3.5, 4], [0.5, 0.5, 0.1, 0.1])
  assert.deepEqual(suggestZooms(samples, { start: 0, end: 20, existing: [{ start: 2, end: 6 }] }), [])
})

/* ------------------------------------------------------------ transcript */

test("words share their phrase's time by length and deleting them cuts the video", () => {
  const words = wordsFromPhrases([{ start: 1, end: 3, text: "Hello there world" }, { start: 4, end: 5, text: "Bye" }], 0.5)
  assert.deepEqual(words.map((word) => word.text), ["Hello", "there", "world", "Bye"])
  close(words[0].start, 1.5)
  close(words[2].end, 3.5)
  close(words[3].start, 4.5)
  const doc = { ...recorded(), transcript: { words, language: "en", model: "Whisper Tiny", source: "mic" as const } }
  const cuts = toggleWords(doc, words, 1, 1)
  assert.deepEqual(cuts.map((cut) => [cut.start, cut.end]), [[words[1].start, words[1].end]])
  const cutDoc = { ...doc, cuts }
  assert.deepEqual(captionCues(cutDoc).map((cue) => cue.text), ["Hello", "world", "Bye"])
  // Deleting cut words again brings them back.
  assert.deepEqual(toggleWords(cutDoc, words, 1, 1), [])
})

/* ---------------------------------------------------------------- layout */

test("output sizes follow the aspect ratio and the camera snaps to eight places", () => {
  assert.deepEqual(outputSize({ aspect: "16:9", resolution: 1080 }), { width: 1920, height: 1080 })
  assert.deepEqual(outputSize({ aspect: "9:16", resolution: 1080 }), { width: 1080, height: 1920 })
  assert.deepEqual(outputSize({ aspect: "4:3", resolution: 720 }), { width: 960, height: 720 })
  const frame = frameRect({ padding: 10 }, 1920, 1080, 1920, 1080)
  close(frame.height, 1080 - 216)
  close(frame.x + frame.width / 2, 960)
  const corner = cameraRect({ position: "bottom-right", size: 20, shape: "circle" }, 1920, 1080, 1280, 720)
  close(corner.width, 216)
  assert.ok(corner.x + corner.width < 1920 && corner.y + corner.height < 1080 && corner.x > 1500)
  const top = cameraRect({ position: "top", size: 20, shape: "rounded" }, 1920, 1080, 1280, 720)
  close(top.x + top.width / 2, 960)
  assert.ok(top.width > top.height, "a rounded camera keeps a landscape shape")
})
