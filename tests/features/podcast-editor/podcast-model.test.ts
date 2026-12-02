import assert from "node:assert/strict"
import { test } from "node:test"

import { LoudnessMeter } from "../../../lib/audio/loudness.ts"
import { createHistory, push, redo, undo } from "../../../lib/projects/history.ts"
import {
  addAsset, addClip, addTrack, audibleTrackIds, clipEnd, createDocument, crossfadeWithNext, cutFromClip, deleteClip, findClip, mixKey, moveClip, onGrid,
  PROJECT_RATE, remapAssets, replaceClipAsset, rippleDelete, setClip, setDucking, setTrack, snap, snapMove, snapTargets, splitAt, splitClip, timelineEnd, trimClip,
  type AssetInfo, type PodcastDocument,
} from "../../../features/podcast-editor/model/document.ts"
import { addChapter, chapterClock, chapterSpans, chaptersToJson, chaptersToText, removeChapter, setChapter } from "../../../features/podcast-editor/model/chapters.ts"
import { duckGains, gainAt, sidechainLevels } from "../../../features/podcast-editor/model/ducking.ts"
import { mixBlock, planMix, toPcm16, wavHeader, type Source } from "../../../features/podcast-editor/model/mix.ts"
import { masterGainFor, targetLufs } from "../../../features/podcast-editor/model/loudness.ts"
import { id3Length, id3Tag, readId3, withId3 } from "../../../features/podcast-editor/model/id3.ts"
import { mediaPath, parseDocument, parseProject, ProjectError, serializeProject } from "../../../features/podcast-editor/model/project.ts"
import {
  audiogramLayout, AUDIOGRAM_SIZES, bandEdges, barHeight, barLevels, captionLines, captionsForRange, clampAudiogramRange, fft, frameCount, MAX_AUDIOGRAM_SECONDS,
} from "../../../features/podcast-editor/model/audiogram.ts"
import { encodeJob, episodeName, estimateBytes } from "../../../features/podcast-editor/model/export.ts"
import { peakSpan } from "../../../components/media-tools/waveform-peaks.ts"
import { clipSilences, denoiseLimitError, MAX_DENOISE_SECONDS, PCM_BUDGET, pcmBudgetError, pcmBytes, totalSeconds } from "../../../features/podcast-editor/model/episode-tools.ts"

const R = PROJECT_RATE
const near = (actual: number, expected: number, tolerance: number, message = "") => assert.ok(Math.abs(actual - expected) <= tolerance, `${message} expected ${expected} ± ${tolerance}, got ${actual}`)

const asset = (duration: number, channels = 1): AssetInfo => ({ name: "a.wav", type: "audio/wav", duration, channels, bytes: 1000, origin: "import" })

/** A document with one voice track holding clips of `seconds`, back to back. */
function withClips(...seconds: number[]) {
  let doc = createDocument("Test")
  const track = doc.tracks[0].id
  const ids: string[] = []
  seconds.forEach((length, index) => {
    doc = addAsset(doc, `a${index}`, asset(length))
    const made = addClip(doc, track, `a${index}`)
    doc = made.doc
    ids.push(made.id)
  })
  return { doc, track, ids }
}

/** A constant source: every sample `value`, mono, `seconds` long. */
const constant = (value: number, seconds: number): Source => ({ channels: [new Float32Array(Math.round(seconds * R)).fill(value)], scale: 1 })

/* ------------------------------------------------------------ timeline operations */

test("clips are added end to end and every time stays on the 48 kHz grid", () => {
  const { doc, ids } = withClips(2, 3.3333333)
  assert.equal(findClip(doc, ids[0])!.start, 0)
  assert.equal(findClip(doc, ids[1])!.start, 2)
  for (const clip of doc.clips) for (const value of [clip.start, clip.offset, clip.duration]) assert.equal(Math.round(value * R), value * R, "on the grid")
  near(timelineEnd(doc), 5.3333333, 1 / R)
  // At a given time instead of the end.
  const placed = addClip(doc, doc.tracks[1].id, "a0", 10)
  assert.equal(findClip(placed.doc, placed.id)!.start, 10)
  // Unknown recordings and tracks add nothing.
  assert.equal(addClip(doc, doc.tracks[0].id, "missing").id, "")
})

test("trim moves an edge within the recording and keeps at least a minimum clip", () => {
  const { doc, ids } = withClips(10)
  const id = ids[0]
  let next = trimClip(doc, id, "start", 2.5)
  assert.deepEqual([findClip(next, id)!.start, findClip(next, id)!.offset, findClip(next, id)!.duration], [2.5, 2.5, 7.5])
  // The start can't go before the recording's beginning.
  next = trimClip(next, id, "start", -4)
  assert.deepEqual([findClip(next, id)!.start, findClip(next, id)!.offset, findClip(next, id)!.duration], [0, 0, 10])
  // Nor the end past its end.
  next = trimClip(next, id, "end", 30)
  assert.equal(clipEnd(findClip(next, id)!), 10)
  next = trimClip(next, id, "end", 4)
  assert.equal(findClip(next, id)!.duration, 4)
  next = trimClip(next, id, "end", 0)
  assert.equal(findClip(next, id)!.duration, 0.05)
  // A moved clip trims relative to its recording, not the timeline.
  const moved = trimClip(moveClip(doc, id, 5), id, "start", 1)
  assert.deepEqual([findClip(moved, id)!.start, findClip(moved, id)!.offset], [5, 0])
})

test("split keeps every sample exactly once, fades going to the outer ends", () => {
  const made = withClips(10)
  const ids = made.ids
  let doc = made.doc
  doc = setClip(doc, ids[0], { fadeIn: 1, fadeOut: 2 })
  const { doc: split, right } = splitClip(doc, ids[0], 4.123456)
  assert.ok(right)
  const left = findClip(split, ids[0])!
  const second = findClip(split, right)!
  assert.equal(left.start + left.duration, second.start)
  assert.equal(left.offset + left.duration, second.offset)
  assert.equal(Math.round(left.duration * R) + Math.round(second.duration * R), 10 * R)
  assert.deepEqual([left.fadeIn, left.fadeOut, second.fadeIn, second.fadeOut], [1, 0, 0, 2])
  // Outside the clip or at its very edge: nothing.
  assert.equal(splitClip(doc, ids[0], 10.5).right, null)
  assert.equal(splitClip(doc, ids[0], 0.01).right, null)
  // The mix of the split clip is the mix of the whole one.
  const source = constant(0.5, 10)
  const before = mixBlock(planMix(setClip(doc, ids[0], { fadeIn: 0, fadeOut: 0 })), () => source, 0, 10 * R, 1)[0]
  const after = mixBlock(planMix(splitClip(setClip(doc, ids[0], { fadeIn: 0, fadeOut: 0 }), ids[0], 4.123456).doc), () => source, 0, 10 * R, 1)[0]
  assert.deepEqual(after, before)
})

test("split at the playhead cuts every clip under it, on chosen tracks", () => {
  let { doc } = withClips(4, 4)
  doc = addAsset(doc, "m", asset(8))
  doc = addClip(doc, doc.tracks[2].id, "m", 0).doc
  assert.equal(splitAt(doc, 2).clips.length, 5)
  assert.equal(splitAt(doc, 2, [doc.tracks[2].id]).clips.length, 4)
  assert.equal(splitAt(doc, 4).clips.length, 4, "a clip edge isn't split again")
})

test("delete and ripple delete", () => {
  const { doc, ids } = withClips(2, 3, 4)
  const removed = deleteClip(doc, ids[1])
  assert.deepEqual(removed.clips.map((clip) => clip.start), [0, 5])
  assert.equal(removed.assets.a1, undefined, "an unused recording is forgotten")
  const rippled = rippleDelete(doc, ids[1])
  assert.deepEqual(rippled.clips.map((clip) => clip.start), [0, 2])
  // Other tracks don't move.
  const withMusic = addClip(addAsset(doc, "m", asset(3)), doc.tracks[2].id, "m", 6).doc
  assert.equal(rippleDelete(withMusic, ids[1]).clips.find((clip) => clip.assetId === "m")!.start, 6)
})

test("clip gain and fades are clamped and fades never overlap", () => {
  const { doc, ids } = withClips(4)
  let next = setClip(doc, ids[0], { gain: 40 })
  assert.equal(findClip(next, ids[0])!.gain, 12)
  next = setClip(next, ids[0], { fadeIn: 3 })
  next = setClip(next, ids[0], { fadeOut: 3 })
  assert.deepEqual([findClip(next, ids[0])!.fadeIn, findClip(next, ids[0])!.fadeOut], [1, 3])
  next = setClip(next, ids[0], { fadeIn: 10 })
  assert.deepEqual([findClip(next, ids[0])!.fadeIn, findClip(next, ids[0])!.fadeOut], [4, 0])
})

test("crossfade with the next clip overlaps them and moves the rest of the track", () => {
  const { doc, ids } = withClips(4, 4, 4)
  const next = crossfadeWithNext(doc, ids[0], 1)
  assert.deepEqual(next.clips.map((clip) => clip.start), [0, 3, 7])
  // Capped at half the shorter clip.
  assert.deepEqual(crossfadeWithNext(doc, ids[0], 10).clips.map((clip) => clip.start), [0, 2, 6])
  assert.equal(crossfadeWithNext(doc, ids[2], 1), doc, "no next clip")
})

test("cutting silence leaves the kept parts end to end and moves later clips left", () => {
  const { doc, ids } = withClips(10, 2)
  const { doc: cut, parts } = cutFromClip(doc, ids[0], [{ start: 2, end: 3.5 }, { start: 6, end: 7 }, { start: 9.5, end: 12 }])
  assert.equal(parts.length, 3)
  const pieces = parts.map((id) => findClip(cut, id)!)
  assert.deepEqual(pieces.map((clip) => [clip.start, clip.offset, clip.duration]), [[0, 0, 2], [2, 3.5, 2.5], [4.5, 7, 2.5]])
  assert.equal(findClip(cut, ids[1])!.start, 7, "10 s − 3 s cut")
  // Joins fade briefly on both sides; the outer ends keep the clip's own fades.
  assert.deepEqual([pieces[0].fadeIn, pieces[0].fadeOut, pieces[1].fadeIn, pieces[2].fadeOut], [0, 0.01, 0.01, 0])
  assert.deepEqual(cutFromClip(doc, ids[0], []).parts, [], "nothing to cut")
})

test("noise reduction's new recording replaces the clip's part", () => {
  const { doc, ids } = withClips(10)
  const trimmed = trimClip(trimClip(doc, ids[0], "start", 2), ids[0], "end", 6)
  const next = replaceClipAsset(trimmed, ids[0], "clean", { ...asset(4), origin: "denoised" })
  const clip = findClip(next, ids[0])!
  assert.deepEqual([clip.assetId, clip.start, clip.offset, clip.duration], ["clean", 2, 0, 4])
  assert.deepEqual(Object.keys(next.assets), ["clean"], "the original is no longer used")
})

test("mute and solo decide what's heard", () => {
  let doc = createDocument()
  const [host, guest, music] = doc.tracks.map((track) => track.id)
  assert.deepEqual([...audibleTrackIds(doc)], [host, guest, music])
  doc = setTrack(doc, guest, { muted: true })
  assert.deepEqual([...audibleTrackIds(doc)], [host, music])
  doc = setTrack(doc, music, { solo: true })
  assert.deepEqual([...audibleTrackIds(doc)], [music])
  doc = setTrack(doc, guest, { solo: true })
  assert.deepEqual([...audibleTrackIds(doc)], [music], "muted wins over solo")
  assert.equal(addTrack(doc, "voice").doc.tracks.at(-1)!.name, "Voice")
})

test("snapping: to the nearest edge within the tolerance, a moved clip by either end", () => {
  const { doc, ids } = withClips(2, 3)
  const targets = snapTargets(doc, ids[1], 7)
  assert.deepEqual(targets.sort((a, b) => a - b), [0, 0, 2, 7])
  assert.equal(snap(2.04, targets, 0.1), 2)
  assert.equal(snap(2.2, targets, 0.1), 2.2)
  assert.equal(snapMove(2.05, 3, targets, 0.1), 2, "start to the first clip's end")
  assert.equal(snapMove(3.97, 3, targets, 0.1), 4, "end to the playhead")
})

test("undo and redo step through timeline edits", () => {
  const { doc, ids } = withClips(4)
  let history = createHistory(doc)
  history = push(history, splitClip(history.present, ids[0], 2).doc)
  history = push(history, moveClip(history.present, ids[0], 5))
  assert.equal(history.present.clips.length, 2)
  history = undo(history)
  assert.equal(findClip(history.present, ids[0])!.start, 0)
  history = undo(history)
  assert.equal(history.present.clips.length, 1)
  history = redo(redo(history))
  assert.equal(findClip(history.present, ids[0])!.start, 5)
})

/* ------------------------------------------------------------ the mix */

test("the mix: clip and track gain, fades, and overlapping clips summed", () => {
  let doc = createDocument()
  const [host, guest, music] = doc.tracks.map((track) => track.id)
  doc = addAsset(addAsset(doc, "v", asset(2)), "m", asset(4))
  doc = addClip(doc, host, "v", 0).doc
  doc = addClip(doc, music, "m", 1).doc
  doc = setTrack(doc, music, { volume: -6 })
  const sources = (id: string) => (id === "v" ? constant(0.4, 2) : constant(0.2, 4))
  const plan = planMix(doc)
  assert.equal(plan.frames, 5 * R)
  const out = mixBlock(plan, sources, 0, plan.frames, 2)
  near(out[0][Math.round(0.5 * R)], 0.4, 1e-6, "voice alone")
  near(out[0][Math.round(1.5 * R)], 0.4 + 0.2 * 10 ** (-6 / 20), 1e-6, "voice + music at −6 dB")
  near(out[1][Math.round(3 * R)], 0.2 * 10 ** (-6 / 20), 1e-6, "music alone, both channels")
  // A fade in: half way through a 1 s smooth fade, half the level.
  const faded = mixBlock(planMix(setClip(doc, doc.clips[0].id, { fadeIn: 1 })), sources, Math.round(0.5 * R), 1, 1)
  near(faded[0][0], 0.4 * 0.5, 1e-3)
  // Muting and soloing.
  const muted = mixBlock(planMix(setTrack(doc, music, { muted: true })), sources, Math.round(1.5 * R), 1, 1)
  near(muted[0][0], 0.4, 1e-6)
  const solo = mixBlock(planMix(setTrack(doc, music, { solo: true })), sources, Math.round(1.5 * R), 1, 1)
  near(solo[0][0], 0.2 * 10 ** (-6 / 20), 1e-6)
  assert.equal(planMix(setTrack(doc, guest, { solo: true })).clips.length, 0)
  // Master gain, and clamping a loud sum.
  const loud = mixBlock({ ...plan, master: 4 }, sources, Math.round(1.5 * R), 1, 1)
  assert.equal(loud[0][0], 1)
})

test("an overlap on one track is an equal-power crossfade", () => {
  const { doc: base, ids } = withClips(4, 4)
  const doc = crossfadeWithNext(base, ids[0], 1)
  const plan = planMix(doc)
  assert.deepEqual(plan.clips.map((clip) => [clip.at / R, clip.fadeIn / R, clip.fadeOut / R, clip.fadeInShape, clip.fadeOutShape]), [
    [0, 0, 1, "smooth", "equal-power"],
    [3, 1, 0, "equal-power", "smooth"],
  ])
  const out = mixBlock(plan, () => constant(0.5, 4), 0, plan.frames, 1)[0]
  // In the middle both are at sin(45°): 2 × 0.5 × 0.7071.
  near(out[Math.round(3.5 * R)], 0.7071, 2e-3)
  near(out[Math.round(2.9 * R)], 0.5, 1e-6)
  near(out[Math.round(4.1 * R)], 0.5, 1e-6)
  // Powers add to one all the way through.
  for (const t of [3.1, 3.3, 3.7, 3.9]) {
    const a = Math.cos(((t - 3) * Math.PI) / 2)
    const b = Math.sin(((t - 3) * Math.PI) / 2)
    near(a * a + b * b, 1, 1e-9)
  }
})

test("mixing to mono averages stereo; 16-bit samples are scaled", () => {
  const { doc } = withClips(1)
  const stereo: Source = { channels: [new Float32Array(R).fill(0.6), new Float32Array(R).fill(0.2)], scale: 1 }
  near(mixBlock(planMix(doc), () => stereo, 0, 10, 1)[0][5], 0.4, 1e-6)
  const pcm: Source = { channels: [new Int16Array(R).fill(16384)], scale: 1 / 32768 }
  near(mixBlock(planMix(doc), () => pcm, 0, 10, 2)[1][5], 0.5, 1e-6)
})

test("WAV pieces: header and 16-bit samples", () => {
  const header = wavHeader(48_000, 2, 48_000)
  const view = new DataView(header.buffer)
  assert.equal(String.fromCharCode(...header.subarray(0, 4)), "RIFF")
  assert.equal(view.getUint32(40, true), 48_000 * 4)
  assert.equal(view.getUint16(22, true), 2)
  const bytes = toPcm16([Float32Array.of(1, -1, 0.5), Float32Array.of(0, 0.25, -2)])
  const samples = new DataView(bytes.buffer)
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((index) => samples.getInt16(index * 2, true)), [32767, 0, -32768, 8192, 16384, -32768])
})

/* ------------------------------------------------------------ ducking */

test("ducking: down by the amount while voices speak, ramping before and after", () => {
  const hop = 0.01
  const levels = new Float32Array(1000)
  levels.fill(0.1, 300, 600) // speech from 3 s to 6 s, -20 dBFS
  const ducking = { enabled: true, amount: 12, attack: 0.5, release: 1, threshold: -40, hold: 0.2 }
  const gains = duckGains(levels, ducking, hop)
  const db = (index: number) => 20 * Math.log10(gains[index])
  near(db(100), 0, 1e-6, "well before")
  near(db(275), -6, 0.3, "half way down, 0.25 s before speech")
  near(db(300), -12, 1e-6, "down when speech starts")
  near(db(450), -12, 1e-6, "during speech")
  near(db(650), -6, 0.3, "half way back up 0.5 s after")
  near(db(800), 0, 1e-6, "back up")
  // Short gaps are held; long ones aren't.
  const gappy = new Float32Array(1000)
  gappy.fill(0.1, 100, 200)
  gappy.fill(0.1, 215, 300)
  gappy.fill(0.1, 600, 700)
  const held = duckGains(gappy, { ...ducking, release: 0, attack: 0 }, hop)
  near(20 * Math.log10(held[207]), -12, 1e-6, "15 ms pause held")
  near(20 * Math.log10(held[450]), 0, 1e-6, "3 s pause not held")
  // Off, or nothing over the threshold: no change.
  assert.ok(duckGains(levels, { ...ducking, enabled: false }, hop).every((gain) => gain === 1))
  assert.ok(duckGains(new Float32Array(100).fill(0.001), ducking, hop).every((gain) => gain === 1))
  // Interpolated between windows.
  near(gainAt(Float32Array.of(1, 0.5), 480, 240), 0.75, 1e-9)
})

test("the sidechain reads the voice tracks' envelopes through clip and track gains", () => {
  let doc = createDocument()
  const [host, guest, music] = doc.tracks.map((track) => track.id)
  doc = addAsset(addAsset(doc, "v", asset(2)), "m", asset(2))
  doc = addClip(doc, host, "v", 1).doc
  doc = addClip(doc, music, "m", 0).doc
  doc = setClip(doc, doc.clips[0].id, { gain: -6 })
  const envelope = { rms: new Float32Array(200).fill(0.2), hop: 0.01 }
  const levels = sidechainLevels(doc, (id) => (id === "v" ? envelope : { rms: new Float32Array(200).fill(0.9), hop: 0.01 }), 400)
  near(levels[50], 0, 1e-9, "music doesn't count")
  near(levels[150], 0.2 * 10 ** (-6 / 20), 1e-6)
  assert.equal(sidechainLevels(setTrack(doc, host, { muted: true }), () => envelope, 400)[150], 0, "a muted voice doesn't duck")
  assert.ok(guest)
})

test("the plan ducks music and effects, not voices, and playback and export read the same curve", () => {
  let doc = createDocument()
  const [host, , music] = doc.tracks.map((track) => track.id)
  doc = addAsset(addAsset(doc, "v", asset(2)), "m", asset(6))
  doc = addClip(doc, host, "v", 2).doc
  doc = addClip(doc, music, "m", 0).doc
  doc = setDucking(doc, { enabled: true, amount: 10, attack: 0.2, release: 0.5 })
  const envelopes = (id: string) => (id === "v" ? { rms: new Float32Array(200).fill(0.2), hop: 0.01 } : { rms: new Float32Array(600).fill(0.2), hop: 0.01 })
  const plan = planMix(doc, envelopes)
  assert.ok(plan.duck)
  const sources = (id: string) => (id === "v" ? constant(0, 2) : constant(0.5, 6))
  const whole = mixBlock(plan, sources, 0, plan.frames, 1)[0]
  near(whole[Math.round(1 * R)], 0.5, 1e-6, "before")
  near(whole[Math.round(3 * R)], 0.5 * 10 ** (-10 / 20), 1e-4, "under the voice")
  near(whole[Math.round(5.5 * R)], 0.5, 1e-6, "after the release")
  // A block from the middle is the same samples as the whole mix there.
  const block = mixBlock(plan, sources, Math.round(1.9 * R), 9600, 1)[0]
  assert.deepEqual(block, whole.subarray(Math.round(1.9 * R), Math.round(1.9 * R) + 9600))
})

/* ------------------------------------------------------------ loudness */

test("loudness targets: −16 stereo, −19 mono, −14 streaming; the gain reaches them", () => {
  assert.equal(targetLufs("podcast", 2), -16)
  assert.equal(targetLufs("podcast", 1), -19)
  assert.equal(targetLufs("streaming", 1), -14)
  // A 1 kHz sine at 0.05 measures about −29 LUFS in mono after BS.1770 K-weighting.
  const tone = Float32Array.from({ length: R * 5 }, (_, index) => 0.05 * Math.sin((2 * Math.PI * 1000 * index) / R))
  const meter = new LoudnessMeter(R, 1)
  meter.push([tone])
  const measured = meter.integrated()
  const gain = masterGainFor(measured, 0.05, 0, -19)
  near(measured + gain, -19, 0.02)
  // Measured again with that gain applied, the answer doesn't change.
  near(masterGainFor(measured + gain, 0.05 * 10 ** (gain / 20), gain, -19), gain, 0.02)
  // The sample peak stays at or below −1 dBFS: a peaky quiet mix ends up under the target.
  assert.ok(20 * Math.log10(0.9) + masterGainFor(-30, 0.9, 0, -16) <= -1 + 0.006, "within the gain's rounding")
  assert.equal(masterGainFor(-Infinity, 0, 3, -16), 3, "silence is left alone")
})

/* ------------------------------------------------------------ chapters and ID3 */

test("chapters: added in order, edited, listed and saved as text and JSON", () => {
  let { doc } = withClips(300)
  doc = addChapter(doc, 120, "Interview").doc
  doc = addChapter(doc, 0, "Intro").doc
  const made = addChapter(doc, 250)
  doc = made.doc
  assert.deepEqual(doc.chapters.map((chapter) => [chapter.time, chapter.title]), [[0, "Intro"], [120, "Interview"], [250, "Chapter 3"]])
  assert.equal(addChapter(doc, 120).doc, doc, "one per moment")
  doc = setChapter(doc, made.id, { title: "  Wrap   up ", time: 240.5 })
  assert.deepEqual(chapterSpans(doc.chapters, 300).map((chapter) => [chapter.time, chapter.end, chapter.title]), [[0, 120, "Intro"], [120, 240.5, "Interview"], [240.5, 300, "Wrap up"]])
  assert.equal(chaptersToText(doc.chapters, 300), "00:00:00 Intro\n00:02:00 Interview\n00:04:00 Wrap up\n")
  assert.deepEqual(JSON.parse(chaptersToJson(doc.chapters, 300)), { version: "1.2.0", chapters: [{ startTime: 0, endTime: 120, title: "Intro" }, { startTime: 120, endTime: 240.5, title: "Interview" }, { startTime: 240.5, endTime: 300, title: "Wrap up" }] })
  assert.equal(chapterClock(3725.9), "01:02:05")
  assert.equal(removeChapter(doc, made.id).chapters.length, 2)
  assert.equal(chapterSpans(doc.chapters, 100).length, 1, "chapters past the end are dropped")
})

test("ID3v2.3 tag: title, table of contents and CHAP frames, read back exactly", () => {
  const tag = id3Tag({ title: "Episode 1", chapters: [{ start: 0, end: 61.5, title: "Intro" }, { start: 61.5, end: 3600, title: "Café — ünïcode ✓" }] })
  assert.equal(String.fromCharCode(...tag.subarray(0, 3)), "ID3")
  assert.deepEqual([tag[3], tag[4], tag[5]], [3, 0, 0])
  assert.equal(id3Length(tag), tag.length)
  const read = readId3(tag)!
  assert.equal(read.title, "Episode 1")
  assert.deepEqual(read.toc, ["ch0", "ch1"])
  assert.deepEqual(read.chapters, [{ id: "ch0", start: 0, end: 61.5, title: "Intro" }, { id: "ch1", start: 61.5, end: 3600, title: "Café — ünïcode ✓" }])
  // Frame sizes are plain 32-bit in v2.3, and the header's size is syncsafe (no byte over 0x7f).
  assert.ok([6, 7, 8, 9].every((index) => tag[index] < 0x80))
  // It replaces a tag the encoder wrote, keeping the audio after it.
  const audio = Uint8Array.of(0xff, 0xfb, 0x90, 0x64, 1, 2, 3)
  const old = id3Tag({ title: "Lavf", chapters: [] })
  const joined = withId3(new Uint8Array([...old, ...audio]), tag)
  assert.deepEqual([...joined.subarray(tag.length)], [...audio])
  assert.equal(readId3(joined)!.chapters.length, 2)
  assert.equal(id3Length(audio), 0)
  // Large tags have a syncsafe size over 127.
  const big = id3Tag({ chapters: Array.from({ length: 300 }, (_, index) => ({ start: index, end: index + 1, title: `Chapter ${index}` })) })
  assert.equal(readId3(big)!.chapters.length, 255, "a CTOC holds 255 entries")
  assert.equal(id3Length(big), big.length)
})

/* ------------------------------------------------------------ project files */

function sampleProject() {
  let { doc } = withClips(4, 2)
  doc = addChapter(doc, 1, "Start").doc
  doc = setDucking(doc, { enabled: true })
  return doc
}

test("a project round-trips through project.json", () => {
  const doc = sampleProject()
  const back = parseProject(serializeProject(doc))
  assert.deepEqual(back, doc)
  assert.equal(mediaPath("a0"), "media/a0")
  // Opened under new recording ids, it's the same episode.
  const renamed = remapAssets(doc, new Map([["a0", "b0"], ["a1", "b1"]]))
  assert.deepEqual(Object.keys(renamed.assets).sort(), ["b0", "b1"])
  assert.deepEqual(renamed.clips.map((clip) => clip.assetId), ["b0", "b1"])
  assert.deepEqual(parseDocument(JSON.parse(JSON.stringify(renamed))), renamed)
})

test("damaged projects are refused with a reason", () => {
  const doc = sampleProject()
  const broken = (change: (value: PodcastDocument & Record<string, unknown>) => void) => {
    const copy = JSON.parse(JSON.stringify(doc))
    change(copy)
    return () => parseDocument(copy)
  }
  assert.throws(() => parseProject("{"), /isn’t valid JSON/)
  assert.throws(() => parseProject(JSON.stringify({ format: "hellyeah-image-editor", version: 1 })), /isn’t a Podcast Editor project/)
  assert.throws(() => parseProject(JSON.stringify({ format: "hellyeah-podcast-editor", version: 9, document: doc })), /newer version/)
  assert.throws(broken((value) => { value.tracks = [] }), /no tracks/)
  assert.throws(broken((value) => { value.clips[0].trackId = "nope" }), /track that isn’t there/)
  assert.throws(broken((value) => { value.clips[0].assetId = "nope" }), /recording that isn’t in the project/)
  assert.throws(broken((value) => { value.clips[0].duration = 99 }), /past the end/)
  assert.throws(broken((value) => { value.clips[0].start = "soon" as never }), /isn’t a number/)
  assert.throws(broken((value) => { value.clips[1].id = value.clips[0].id }), /share the id/)
  assert.throws(broken((value) => { value.assets.a0.duration = -1 }), /impossible length/)
  assert.throws(broken((value) => { value.tracks[0].kind = "video" as never }), /unknown kind/)
  assert.ok(new ProjectError("x") instanceof Error)
  // Out-of-range settings are clamped rather than refused.
  const clamped = broken((value) => { value.clips[0].gain = 99; value.ducking.amount = 400 })()
  assert.equal(clamped.clips[0].gain, 12)
  assert.equal(clamped.ducking.amount, 40)
})

test("the mix key changes with what's heard, not with the master level", () => {
  const doc = sampleProject()
  const key = mixKey(doc)
  assert.equal(mixKey({ ...doc, master: { ...doc.master, gain: 5 } }), key)
  assert.equal(mixKey({ ...doc, chapters: [] }), key)
  assert.notEqual(mixKey(moveClip(doc, doc.clips[1].id, 9)), key)
  assert.notEqual(mixKey(setTrack(doc, doc.tracks[0].id, { muted: true })), key)
})

/* ------------------------------------------------------------ export */

test("export: engine jobs, names and sizes", () => {
  assert.equal(encodeJob({ format: "wav", bitrate: 128_000, channels: 2 }), null)
  assert.deepEqual(encodeJob({ format: "mp3", bitrate: 96_000, channels: 1 }), { kind: "transcode", container: "mp3", video: null, audio: { codec: "mp3", bitrate: 96_000, channels: 1, sampleRate: 48_000 } })
  assert.deepEqual(encodeJob({ format: "flac", bitrate: 96_000, channels: 2 }), { kind: "transcode", container: "flac", video: null, audio: { codec: "flac", channels: 2, sampleRate: 48_000 } })
  assert.equal((encodeJob({ format: "ogg", bitrate: 64_000, channels: 2 }) as { audio: { codec: string } }).audio.codec, "opus")
  assert.equal(episodeName("My Show: Episode 4!", "m4a"), "my-show-episode-4.m4a")
  assert.equal(estimateBytes({ format: "wav", bitrate: 0, channels: 1 }, 10), 960_044)
  assert.equal(estimateBytes({ format: "mp3", bitrate: 128_000, channels: 2 }, 60), 960_000)
  assert.equal(onGrid(1 / 3), Math.round(R / 3) / R)
})

/* ------------------------------------------------------------ audiogram */

test("audiogram range: at most two minutes, inside the episode", () => {
  assert.deepEqual(clampAudiogramRange(10, 500, 600), { start: 10, end: 10 + MAX_AUDIOGRAM_SECONDS })
  assert.deepEqual(clampAudiogramRange(-5, 20, 600), { start: 0, end: 20 })
  assert.deepEqual(clampAudiogramRange(590, 580, 600), { start: 590, end: 591 })
  assert.deepEqual(clampAudiogramRange(0, 30, 12), { start: 0, end: 12 })
  assert.equal(frameCount(2), 60)
})

test("audiogram layout: everything inside the frame, for every size", () => {
  for (const size of ["square", "portrait", "landscape"] as const) {
    const layout = audiogramLayout(size, "A rather long episode title that has to wrap onto more than one line", 48)
    const { width, height } = AUDIOGRAM_SIZES[size]
    assert.deepEqual([layout.width, layout.height], [width, height])
    const { bars, title, caption } = layout
    near(bars.count * bars.barWidth + (bars.count - 1) * bars.gap, bars.width, 1e-6, "bars fill their width")
    assert.ok(bars.x >= 0 && bars.x + bars.width <= width, size)
    assert.ok(bars.centerY - bars.maxHeight / 2 > title!.y + title!.lines.length * title!.lineHeight - title!.size, `${size}: bars below the title`)
    assert.ok(caption.y > bars.centerY + bars.maxHeight / 2 && caption.y + caption.lineHeight * 2 < height, `${size}: captions below the bars and inside`)
    assert.ok(title!.lines.length >= 2 && title!.lines.every((line) => line.length <= Math.floor(title!.maxWidth / (title!.size * 0.55))), size)
  }
  assert.equal(audiogramLayout("square", "  ").title, null)
  assert.equal(barHeight(0, 300), 4)
  assert.equal(barHeight(1, 300), 300)
})

test("FFT and bands: a tone lights the band it's in", () => {
  const n = 1024
  const re = Float32Array.from({ length: n }, (_, index) => Math.cos((2 * Math.PI * 64 * index) / n))
  const im = new Float32Array(n)
  fft(re, im)
  const magnitude = (bin: number) => Math.hypot(re[bin], im[bin])
  near(magnitude(64), n / 2, 1e-2)
  assert.ok(magnitude(63) < 1e-2 && magnitude(100) < 1e-2)
  const edges = bandEdges(32, 48_000, 2048)
  assert.equal(edges.length, 33)
  assert.ok(edges.every((edge, index) => index === 0 || edge > edges[index - 1]), "every band at least a bin wide")
})

test("bars follow the real audio: a tone, then silence, then a higher tone", () => {
  const rate = 48_000
  const tone = (hz: number, seconds: number) => Array.from({ length: seconds * rate }, (_, index) => 0.5 * Math.sin((2 * Math.PI * hz * index) / rate))
  const samples = Float32Array.from([...tone(200, 1), ...new Array(rate).fill(0), ...tone(3000, 1)])
  const count = 24
  const levels = barLevels(samples, rate, 90, count, "spectrum")
  const frame = (index: number) => levels.subarray(index * count, (index + 1) * count)
  const loudest = (index: number) => frame(index).indexOf(Math.max(...frame(index)))
  assert.ok(loudest(15) < loudest(75), "the higher tone lights a band further right")
  assert.ok(Math.max(...frame(15)) > 0.7, "a tone at half scale is a tall bar")
  assert.ok(Math.max(...frame(55)) < 0.05, "silence: bars fall to nothing")
  assert.notDeepEqual([...frame(15)], [...frame(75)], "bars move between frames")
  // The waveform style: bars are levels across time, so the front of a tone shows on the right first.
  const wave = barLevels(Float32Array.from([...new Array(rate).fill(0), ...tone(440, 1)]), rate, 60, count, "wave")
  const onset = wave.subarray(30 * count, 31 * count)
  assert.ok(onset[count - 1] > 0.5 && onset[0] < 0.05)
})

test("captions: the cue on screen, wrapped, and the cues in a range shifted to its start", () => {
  const cues = [{ start: 0, end: 2, text: "Hello there" }, { start: 2, end: 5, text: "This is a caption long enough to need wrapping onto a second and maybe a third line of text" }]
  assert.deepEqual(captionLines(cues, 1, 30), ["Hello there"])
  const lines = captionLines(cues, 3, 30)
  assert.equal(lines.length, 2)
  assert.ok(lines[1].endsWith("…") && lines.every((line) => line.length <= 30))
  assert.deepEqual(captionLines(cues, 6, 30), [])
  assert.deepEqual(captionsForRange(cues, 1, 4), [{ start: 0, end: 1, text: "Hello there" }, { start: 1, end: 3, text: cues[1].text }])
})

/* ------------------------------------------------------------ per-clip tools */

test("silence in a clip: found in the part it plays, in seconds of the recording", () => {
  // 10 s recording: sound, a 2 s pause at 3–5 s, sound, a 1 s pause at 8–9 s, sound.
  const rms = new Float32Array(1000).fill(0.2)
  rms.fill(0.0001, 300, 500)
  rms.fill(0.0001, 800, 900)
  const envelope = { rms, hop: 0.01 }
  const options = { thresholdDb: -40, minSilence: 0.5, padding: 0.1 }
  const all = clipSilences(envelope, { offset: 0, duration: 10 }, options)
  assert.deepEqual(all.map((span) => [span.start, span.end].map((value) => Math.round(value * 100) / 100)), [[3.1, 4.9], [8.1, 8.9]])
  near(totalSeconds(all), 2.6, 1e-6)
  // A clip from 4 s to 8.5 s: the first pause starts the clip (cut to its edge), the second ends it.
  const part = clipSilences(envelope, { offset: 4, duration: 4.5 }, options)
  assert.deepEqual(part.map((span) => [span.start, span.end].map((value) => Math.round(value * 100) / 100)), [[4, 4.9], [8.1, 8.5]])
  // Applied to the timeline, the clip shrinks by exactly what was found.
  const { doc, ids } = withClips(10)
  const cut = cutFromClip(doc, ids[0], all)
  near(timelineEnd(cut.doc), 10 - totalSeconds(all), 2 / R)
})

test("memory limits for noise reduction and decoded recordings", () => {
  assert.equal(denoiseLimitError(60), null)
  assert.match(denoiseLimitError(MAX_DENOISE_SECONDS + 1)!, /up to 20 minutes/)
  assert.equal(pcmBytes(1, 2), 192_000)
  assert.equal(pcmBudgetError(0, 3600, 2), null)
  assert.match(pcmBudgetError(PCM_BUDGET - pcmBytes(60, 2), 3600, 2)!, /room for about 1 more minute of stereo/)
  assert.ok(pcmBudgetError(0, 6000, 2))
})

test("waveform columns at any zoom: the extremes of the peaks they cover", () => {
  const peaks = { min: Float32Array.of(-0.1, -0.5, -0.2, 0, -0.9), max: Float32Array.of(0.1, 0.3, 0.8, 0, 0.2) }
  assert.deepEqual(peakSpan(peaks, 100, 0, 0.02), [-0.5, 0.30000001192092896])
  assert.deepEqual(peakSpan(peaks, 100, 0.021, 0.022), [-0.20000000298023224, 0.800000011920929])
  assert.deepEqual(peakSpan(peaks, 100, 0, 1), [-0.8999999761581421, 0.800000011920929])
  assert.deepEqual(peakSpan(peaks, 100, 2, 3), [0, 0], "past the end")
})
