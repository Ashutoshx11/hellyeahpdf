import assert from "node:assert/strict"
import { test } from "node:test"

import { curveAt, duckGains, fadeGain, makeMusic, musicGain, musicPosition, planMusic, VOICE_RATE, voiceLevels, type Music } from "../../../features/screen-recorder/model/music.ts"
import { parseProject, serializeProject } from "../../../features/screen-recorder/model/parse.ts"
import { assetIds, createProject, withTake, type ScreenProject, type Source } from "../../../features/screen-recorder/model/project.ts"
import { splitAt, splitRects } from "../../../features/screen-recorder/model/split.ts"
import {
  blendAt, clipCuts, clipsOf, insertClips, joinGain, joins, makeTake, moveClip, placeClips, removeClip, trimTake, updateClip, type TitleClip,
} from "../../../features/screen-recorder/model/takes.ts"
import { programDuration, programToSource, segments, sourceToProgram } from "../../../features/screen-recorder/model/timeline.ts"
import { defaultTitle, titleState, TITLE_IN, TITLE_OUT } from "../../../features/screen-recorder/model/titles.ts"

const close = (actual: number, expected: number, within = 1e-6, what = "") => assert.ok(Math.abs(actual - expected) <= within, `${what} ${actual} ≠ ${expected}`)

const file = (id: string, duration: number, kind: Source["kind"] = "screen", extra: Partial<Source> = {}): Source =>
  ({ id, kind, name: `${id}.webm`, type: kind === "mic" ? "audio/webm" : "video/webm", size: 100, duration, width: kind === "mic" ? 0 : 1920, height: kind === "mic" ? 0 : 1080, hasAudio: kind !== "camera", offset: 0, ...extra })

function title(duration = 3): TitleClip {
  const made = defaultTitle("intro")
  return { id: "title-1", kind: "title", duration, card: made.card, transition: { kind: "cut", duration: 0 } }
}

/** One take of 10 s with a zoom, a cut, a speed change, a note and a transcript word in it. */
function oneTake(): ScreenProject {
  const doc = withTake(createProject(), { screen: file("a", 10), camera: null, mic: file("a-mic", 10, "mic", { offset: 0.5 }) })
  return {
    ...doc,
    trim: { start: 1, end: 9 },
    zooms: [{ id: "z", start: 2, end: 4, scale: 2, x: 0.5, y: 0.5, easing: "smooth", ramp: 0.8 }],
    cuts: [{ id: "c", start: 5, end: 6 }],
    speeds: [{ id: "s", start: 6, end: 8, speed: 2 }],
    annotations: [{ id: "n", kind: "arrow", stick: true, start: 3, end: 5, x: 0.1, y: 0.1, x2: 0.2, y2: 0.2, color: "#ffffff", width: 8 }],
    transcript: { words: [{ start: 2.5, end: 3, text: "hi", phrase: 0 }], language: "en", model: "x", source: "mic" },
  }
}

test("a second take turns a one-take project into clips, keeping its trim and its edits where they were", () => {
  const doc = insertClips(oneTake(), [makeTake({ screen: file("b", 6), camera: null, mic: null }, "B")])
  const placed = placeClips(clipsOf(doc))
  assert.deepEqual(placed.map((item) => [item.start, item.end]), [[0, 10], [10, 16]])
  assert.deepEqual(doc.trim, { start: 0, end: 16 })
  // The first take's trim became its in and out: its ends are cut on the project's axis.
  assert.deepEqual(clipCuts(doc), [{ start: 0, end: 1 }, { start: 9, end: 10 }])
  assert.equal(doc.zooms[0].start, 2)
  const segs = segments(doc)
  // 1–5 at 1×, 6–8 at 2×, 8–9, then all of B: 4 + 1 + 1 + 6.
  close(programDuration(segs), 12)
  // The second take starts in its own segment, straight after the first one's last kept second.
  close(sourceToProgram(segs, 10), 6)
  close(programToSource(segs, 6.5), 10.5)
  assert.deepEqual(assetIds(doc).sort(), ["a", "a-mic", "b"])
})

test("reordering takes moves every edit with its take, and the time mapping follows", () => {
  const two = insertClips(oneTake(), [makeTake({ screen: file("b", 6), camera: null, mic: null }, "B")])
  const takeB = clipsOf(two)[1]
  const withNote = { ...two, zooms: [...two.zooms, { id: "zb", start: 11, end: 12, scale: 1.5, x: 0.5, y: 0.5, easing: "smooth" as const, ramp: 0.5 }] }
  const moved = moveClip(withNote, takeB.id, 0)
  const placed = placeClips(clipsOf(moved))
  assert.deepEqual(placed.map((item) => item.clip.id), [takeB.id, clipsOf(two)[0].id])
  // Take A now starts at 6: its zoom, cut, speed, note and word move by 6; B's zoom moves back by 10.
  assert.deepEqual(moved.zooms.map((zoom) => [zoom.id, zoom.start, zoom.end]), [["zb", 1, 2], ["z", 8, 10]])
  assert.deepEqual(moved.cuts.map((cut) => [cut.start, cut.end]), [[11, 12]])
  assert.deepEqual(moved.speeds.map((speed) => [speed.start, speed.end]), [[12, 14]])
  assert.deepEqual(moved.annotations.map((note) => [note.start, note.end]), [[9, 11]])
  assert.deepEqual(moved.transcript!.words.map((word) => [word.start, word.end]), [[8.5, 9]])
  assert.deepEqual(clipCuts(moved), [{ start: 6, end: 7 }, { start: 15, end: 16 }])
  // The first take's files are the project's sources (what captions transcribe and single-take code reads).
  assert.equal(moved.sources.screen?.id, "b")
  const segs = segments(moved)
  close(programDuration(segs), 12)
  // A's zoom at 2 s into A plays 1 s after A's in point, wherever A sits.
  close(sourceToProgram(segs, 8) - sourceToProgram(segs, 7), 1)
  close(sourceToProgram(segs, 7), 6)

  // Removing a take removes what was on it and closes the gap.
  const removed = removeClip(moved, takeB.id)
  assert.deepEqual(removed.zooms.map((zoom) => [zoom.id, zoom.start]), [["z", 2]])
  assert.deepEqual(removed.trim, { start: 0, end: 10 })
})

test("an intro card pushes the takes along; changing its length moves them again; trimming a take moves nothing", () => {
  const doc = insertClips(oneTake(), [title(3)], 0)
  assert.equal(doc.zooms[0].start, 5)
  const segs = segments(doc)
  close(programDuration(segs), 3 + 6)
  const longer = updateClip(doc, "title-1", (clip) => ({ ...clip, duration: 5 } as TitleClip))
  assert.equal(longer.zooms[0].start, 7)
  assert.deepEqual(longer.trim, { start: 0, end: 15 })
  const take = clipsOf(longer)[1]
  const trimmed = updateClip(longer, take.id, (clip) => (clip.kind === "take" ? trimTake(clip, 0, 8) : clip))
  assert.equal(trimmed.zooms[0].start, 7)
  assert.deepEqual(clipCuts(trimmed), [{ start: 13, end: 15 }])
  // A take can't be trimmed to nothing or past its file.
  const tiny = trimTake(take as never, 9.99, 3)
  close(tiny.out - tiny.in, 0.2)
  assert.ok(tiny.out <= 10)
})

test("a crossfade blends the held frames around the join and dips the takes' sound through it", () => {
  const b = { ...makeTake({ screen: file("b", 4), camera: null, mic: null }, "B"), transition: { kind: "fade" as const, duration: 1 } }
  const doc = insertClips(withTake(createProject(), { screen: file("a", 4), camera: null, mic: null }), [b])
  const segs = segments(doc)
  const list = joins(doc, segs)
  assert.equal(list.length, 1)
  close(list[0].program, 4)
  assert.equal(blendAt(list, 3.4), null)
  const before = blendAt(list, 3.75)!
  assert.equal(before.clip.clip.id, b.id)
  close(before.weight, 0.25)
  close(before.time, 4)
  const after = blendAt(list, 4.25)!
  close(after.weight, 0.25)
  assert.equal(after.clip.start, 0)
  close(joinGain(list, 4), 0)
  close(joinGain(list, 3.75), 0.5)
  close(joinGain(list, 5), 1)
  // The video doesn't get longer.
  close(programDuration(segs), 8)
})

test("ducking goes down by the amount before the voice, holds through short gaps and comes back over the release", () => {
  const rate = VOICE_RATE
  const levels = new Float32Array(rate * 6)
  // Voice from 2 s to 3 s, a 0.2 s gap, then 3.2 s to 4 s.
  for (let index = 2 * rate; index < 3 * rate; index++) levels[index] = 0.3
  for (let index = Math.round(3.2 * rate); index < 4 * rate; index++) levels[index] = 0.3
  const duck = { on: true, amount: 12, attack: 0.5, release: 1 }
  const gains = duckGains(levels, duck)
  const db = (program: number) => 20 * Math.log10(curveAt(gains, program))
  close(db(1), 0, 1e-6, "well before the voice")
  close(db(1.48), 0, 1e-6, "the attack starts")
  close(db(2), -12, 1e-6, "fully down when the voice starts")
  close(db(1.75), -6, 0.6, "half way down (one step is 20 ms)")
  close(db(3.1), -12, 1e-6, "held through the gap")
  close(db(4 + 0.35 + 0.5), -6, 0.6, "half way back up after the hold")
  close(db(5.5), 0, 1e-6, "back up")
  // Off, or no voice: no change.
  assert.ok(duckGains(levels, { ...duck, on: false }).every((gain) => gain === 1))
  assert.ok(duckGains(new Float32Array(100), duck).every((gain) => gain === 1))
})

test("the music fades, loops to fit, and ducks under each take's voice where it plays in the finished video", () => {
  const music: Music = { ...makeMusic({ id: "m", name: "song.mp3", type: "audio/mpeg", size: 10, duration: 4 }), fadeIn: 1, fadeOut: 2, loop: true }
  close(musicPosition(music, 9) ?? -1, 1)
  assert.equal(musicPosition({ ...music, loop: false }, 5), null)
  close(fadeGain(music, 0.5, 10), 0.5)
  close(fadeGain(music, 9, 10), 0.5)
  close(fadeGain({ ...music, loop: false }, 3, 10), 0.5, 1e-6, "fades out at its own end")

  // Intro (2 s), then a take whose microphone speaks from 1 s to 2 s into it.
  const base = withTake(createProject(), { screen: file("a", 4, "screen", { hasAudio: false }), camera: null, mic: file("mic", 4, "mic") })
  const doc = { ...insertClips(base, [title(2)], 0), music }
  const segs = segments(doc)
  const total = programDuration(segs)
  const peaks = { mic: { min: new Float32Array(400), max: new Float32Array(400).map((_, index) => (index >= 100 && index < 200 ? 0.5 : 0)), perSecond: 100 } }
  const levels = voiceLevels(doc, segs, peaks, total)
  close(levels[Math.round(3.5 * VOICE_RATE)], 0.5)
  close(levels[Math.round(1.5 * VOICE_RATE)], 0)
  const plan = planMusic(doc, segs, peaks, total)!
  const ducked = musicGain(plan, 3.5)
  const open = musicGain(plan, 2.5 - 0.4)
  close(20 * Math.log10(ducked / open), -music.duck.amount, 0.01)
})

test("title cards animate in, the subtitle follows, and both fade out at the end", () => {
  const start = titleState("rise", 0, 3)
  close(start.title.opacity, 0)
  assert.ok(start.title.offset > 0.03)
  const settled = titleState("rise", TITLE_IN + 0.3, 3)
  close(settled.title.opacity, 1)
  close(settled.title.offset, 0)
  assert.ok(titleState("rise", 0.3, 3).subtitle.opacity < titleState("rise", 0.3, 3).title.opacity)
  close(titleState("fade", 3 - TITLE_OUT / 2, 3).title.opacity, 0.5)
  close(titleState("fade", 3, 3).title.opacity, 0)
  close(titleState("type", TITLE_IN / 2, 3).title.reveal, 0.5)
  close(titleState("zoom", 0, 3).title.scale, 0.86)
  close(titleState("wipe", TITLE_IN, 3).title.reveal, 1)
})

test("split screen fills the padded frame with the screen beside or above a near-square camera", () => {
  const side = splitRects("side", 0, 1920, 1080, 1920, 1080)
  close(side.screen.height, side.camera.height, 1e-6, "same height beside")
  const ratio = side.camera.width / side.camera.height
  assert.ok(ratio >= 0.8 - 1e-6 && ratio <= 1.25 + 1e-6, `camera ${ratio}`)
  assert.ok(side.camera.x > side.screen.x + side.screen.width)
  assert.ok(side.camera.x + side.camera.width <= 1920 + 1e-6)
  const stack = splitRects("stack", 5, 1080, 1920, 1920, 1080)
  close(stack.screen.width, stack.camera.width, 1e-6, "same width under")
  assert.ok(stack.camera.y > stack.screen.y + stack.screen.height)
  assert.ok(stack.camera.y + stack.camera.height <= 1920 - 54 + 1e-6)

  const doc = { ...withTake(createProject(), { screen: file("a", 10), camera: file("cam", 10, "camera"), mic: null }), cameraLayouts: [{ id: "l", start: 2, end: 6, layout: "side" as const }] }
  const segs = segments(doc)
  assert.equal(splitAt(doc, segs, 1), null)
  close(splitAt(doc, segs, 4)!.mix, 1)
  assert.ok(splitAt(doc, segs, 2.1)!.mix < 0.2)
})

test("a version 2 project with clips, music and split screen round-trips, and version 1 files still open", () => {
  const two = insertClips(oneTake(), [title(2), { ...makeTake({ screen: file("b", 6), camera: file("b-cam", 6, "camera"), mic: null }, "B"), transition: { kind: "fade", duration: 0.5 } }])
  const doc: ScreenProject = { ...two, music: makeMusic({ id: "m", name: "song.mp3", type: "audio/mpeg", size: 10, duration: 30 }), cameraLayouts: [{ id: "l", start: 13, end: 15, layout: "stack" }] }
  const back = parseProject(serializeProject(doc))
  assert.deepEqual(back, doc)
  assert.deepEqual(assetIds(back).sort(), ["a", "a-mic", "b", "b-cam", "m"])
  const v1 = JSON.stringify({ format: "hellyeah-screen-recorder", version: 1, project: oneTake() })
  assert.deepEqual(parseProject(v1).zooms, oneTake().zooms)
})

test("speed ramps work inside a take but never cross into the next one", () => {
  // A (0–10, untrimmed) runs straight into B (10–16): a ramped 2× stretch at the end of A, right up to the join, and one inside B.
  const two = insertClips(withTake(createProject(), { screen: file("a", 10), camera: null, mic: null }), [makeTake({ screen: file("b", 6), camera: null, mic: null }, "B")])
  const doc = { ...two, speeds: [{ id: "end-of-a", start: 8, end: 10, speed: 2, ramp: 1 }, { id: "b", start: 12, end: 14, speed: 2, ramp: 1 }] }
  const segs = segments(doc)
  for (const segment of segs) assert.ok(segment.sourceEnd <= 10 + 1e-6 || segment.sourceStart >= 10 - 1e-6, `segment ${segment.sourceStart}–${segment.sourceEnd} crosses the join`)
  const ramps = segs.filter((segment) => segment.toSpeed !== undefined)
  // Into A's 2× stretch, then into and out of B's; none across the join at 10 (B starts at 1×, A ends at 2×).
  assert.deepEqual(ramps.map((segment) => [segment.sourceStart, segment.sourceEnd]), [[7.5, 8.5], [11.5, 12.5], [13.5, 14.5]])
  // The mapping stays monotonic and round-trips through the ramps.
  for (const time of [10.2, 11.8, 12.6, 13.9, 15]) close(programToSource(segs, sourceToProgram(segs, time)), time, 1e-6, `at ${time}`)
})

test("a translation's cues move with their take when takes are reordered", () => {
  const base = insertClips(oneTake(), [makeTake({ screen: file("b", 6), camera: null, mic: null }, "B")])
  const doc: ScreenProject = {
    ...base,
    transcript: { ...base.transcript!, translation: { language: "de", model: "x", show: true, cues: [{ start: 2.5, end: 3, text: "hallo" }, { start: 11, end: 12, text: "zwei" }] } },
  }
  const moved = moveClip(doc, clipsOf(doc)[1].id, 0)
  assert.deepEqual(moved.transcript?.translation?.cues.map((cue) => [cue.start, cue.end, cue.text]), [[8.5, 9, "hallo"], [1, 2, "zwei"]])
})
