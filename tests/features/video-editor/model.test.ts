import assert from "node:assert/strict"
import { test } from "node:test"

import { activeOnTrack, audioSpans, fadeFactor, planFrame, voicesAt, type MediaLayer } from "../../../features/video-editor/model/compose.ts"
import {
  addAsset, addClip, addTrack, clipEnd, createMediaClip, createProject, createTextClip, duplicateClip, findClip, freeStart, moveClip, projectDuration,
  removeAsset, removeClip, removeTrack, rippleDelete, splitAt, splitClip, trimEnd, trimStart, updateClip, updateProject, updateTrack,
  type Asset, type Clip, type MediaClip, type VideoProject,
} from "../../../features/video-editor/model/document.ts"
import { describeExport, exportBlocker, exportName, exportSize, frameCount, videoBitrate } from "../../../features/video-editor/model/export.ts"
import { describeProbe, guessKind, imageType } from "../../../features/video-editor/model/media.ts"
import { ProjectError, fileStem, parseDocument, parseProject, serializeProject } from "../../../features/video-editor/model/project.ts"
import { snapMove, snapPoints, snapTime } from "../../../features/video-editor/model/snapping.ts"
import { clampZoom, pxToTime, rulerLabel, rulerTicks, stepFrames, timeToPx, timecode, zoomAround, zoomToFit } from "../../../features/video-editor/model/timeline-scale.ts"
import { canRedo, canUndo, createHistory, push, redo, undo } from "../../../lib/editing/history.ts"
import type { MediaProbe } from "../../../lib/media/model/types.ts"

const video = (id: string, duration = 10, hasAudio = true): Asset => ({ id, name: `${id}.mp4`, type: "video/mp4", kind: "video", size: 1000, duration, width: 1920, height: 1080, hasAudio })
const image: Asset = { id: "img", name: "photo.png", type: "image/png", kind: "image", size: 500, duration: 0, width: 1000, height: 1000, hasAudio: false }
const sound: Asset = { id: "snd", name: "music.mp3", type: "audio/mpeg", kind: "audio", size: 800, duration: 30, width: 0, height: 0, hasAudio: true }

/** A project with two videos (A at 0–4, B at 4–8) on the lowest video track. */
function twoClips() {
  let doc = createProject({ width: 1920, height: 1080 })
  doc = addAsset(addAsset(addAsset(addAsset(doc, video("a")), video("b")), image), sound)
  const lowest = doc.tracks[1].id
  const a = { ...createMediaClip(doc.assets.a, 0), id: "clip-a", duration: 4 }
  const b = { ...createMediaClip(doc.assets.b, 4), id: "clip-b", duration: 4, offset: 2 }
  doc = addClip(doc, lowest, a)!
  doc = addClip(doc, lowest, b)!
  return { doc, track: lowest }
}

const clipOf = (doc: VideoProject, id: string) => findClip(doc, id)!.clip as MediaClip

test("a new project has two video tracks over one audio track, an even size and a valid frame rate", () => {
  const doc = createProject({ width: 1081, height: 721, fps: 29 })
  assert.deepEqual([doc.width, doc.height, doc.fps], [1082, 722, 30])
  assert.deepEqual(doc.tracks.map((track) => track.kind), ["video", "video", "audio"])
  assert.equal(projectDuration(doc), 0)
  const changed = updateProject(doc, { width: 1080, height: 1920, fps: 60, background: "#FF0000", name: "" })
  assert.deepEqual([changed.width, changed.height, changed.fps, changed.background, changed.name], [1080, 1920, 60, "#ff0000", "Untitled video"])
  assert.equal(updateProject(doc, { fps: 23 }).fps, 30)
})

test("clips land in free space, never overlap, and only on tracks of their kind", () => {
  const { doc, track } = twoClips()
  assert.equal(projectDuration(doc), 8)
  // Asked for 2 s, where A is: it goes to the nearest free place, after B.
  const c = { ...createMediaClip(doc.assets.a, 2), id: "clip-c", duration: 3 }
  const placed = addClip(doc, track, c)!
  assert.equal(clipOf(placed, "clip-c").start, 8)
  assert.equal(addClip(doc, doc.tracks[2].id, c), null, "a video clip doesn't go on an audio track")
  assert.equal(addClip(doc, doc.tracks[2].id, createMediaClip(sound, 0))?.tracks[2].clips.length, 1)
  const locked = updateTrack(doc, track, { locked: true })
  assert.equal(addClip(locked, track, c), null)
  assert.equal(freeStart(doc.tracks[1], 2, 3.5), 8)
  assert.equal(freeStart(doc.tracks[1], 2, 9), 9)
})

test("moving: within a track, to another track, onto a busy spot, and not on locked tracks", () => {
  const { doc, track } = twoClips()
  const later = moveClip(doc, "clip-b", 10)
  assert.equal(clipOf(later, "clip-b").start, 10)
  // Onto A: lands next to it instead.
  const busy = moveClip(later, "clip-b", 1)
  assert.equal(clipOf(busy, "clip-b").start, 4)
  const upper = doc.tracks[0].id
  const moved = moveClip(doc, "clip-b", 1, upper)
  assert.equal(findClip(moved, "clip-b")!.track.id, upper)
  assert.equal(clipOf(moved, "clip-b").start, 1)
  assert.equal(moveClip(doc, "clip-b", 1, doc.tracks[2].id), doc, "not onto an audio track")
  const locked = updateTrack(doc, track, { locked: true })
  assert.equal(moveClip(locked, "clip-b", 20), locked, "locked")
})

test("trimming moves the source offset with the start edge and stops at neighbours and the source's ends", () => {
  const { doc } = twoClips()
  // B starts 2 s into its 10 s source; trimming its start back 3 s stops at A's end (4 s): no change possible.
  assert.equal(clipOf(trimStart(doc, "clip-b", 1), "clip-b").start, 4)
  const apart = moveClip(doc, "clip-b", 10)
  const back = trimStart(apart, "clip-b", 7)
  assert.deepEqual([clipOf(back, "clip-b").start, clipOf(back, "clip-b").duration, clipOf(back, "clip-b").offset], [8, 6, 0], "only 2 s of source before the offset")
  const shorter = trimStart(apart, "clip-b", 11.5)
  assert.deepEqual([clipOf(shorter, "clip-b").start, clipOf(shorter, "clip-b").duration, clipOf(shorter, "clip-b").offset], [11.5, 2.5, 3.5])
  // The end: up to the source's end (offset 2 + 8 s of a 10 s source).
  const longer = trimEnd(apart, "clip-b", 30)
  assert.equal(clipEnd(clipOf(longer, "clip-b")), 18)
  // A's end can't pass B's start.
  assert.equal(clipEnd(clipOf(trimEnd(doc, "clip-a", 6), "clip-a")), 4)
  // Never shorter than the minimum.
  assert.equal(clipOf(trimEnd(doc, "clip-a", 0), "clip-a").duration, 0.1)
  // A still has no source limit.
  let stills = addClip(doc, doc.tracks[0].id, { ...createMediaClip(image, 0), id: "still" })!
  stills = trimEnd(stills, "still", 100)
  assert.equal(clipOf(stills, "still").duration, 100)
})

test("trimming at a faster speed uses source time at that rate", () => {
  let { doc } = twoClips()
  doc = moveClip(doc, "clip-b", 10)
  doc = updateClip(doc, "clip-b", { speed: 2 })
  assert.deepEqual([clipOf(doc, "clip-b").speed, clipOf(doc, "clip-b").duration], [2, 2], "the same 4 s of source, twice as fast")
  doc = trimEnd(doc, "clip-b", 100)
  assert.equal(clipOf(doc, "clip-b").duration, 4, "8 s of source left at 2×")
  doc = trimStart(doc, "clip-b", 11)
  assert.equal(clipOf(doc, "clip-b").offset, 4)
  assert.equal(updateClip(doc, "clip-b", { speed: 9 }).tracks[1].clips[1].kind === "video" && clipOf(updateClip(doc, "clip-b", { speed: 9 }), "clip-b").speed, 4)
})

test("split, split at the playhead, delete, ripple delete and duplicate", () => {
  const { doc, track } = twoClips()
  const split = splitClip(doc, "clip-b", 5.5)!
  const right = clipOf(split.doc, split.rightId)
  assert.deepEqual([clipOf(split.doc, "clip-b").duration, right.start, right.duration, right.offset], [1.5, 5.5, 2.5, 3.5])
  assert.equal(splitClip(doc, "clip-b", 4.05), null, "too close to the edge")
  // At the playhead with nothing selected: every clip under it.
  const both = addClip(doc, doc.tracks[0].id, { ...createTextClip(1), id: "title" })!
  const all = splitAt(both, 2)
  assert.equal(all.created.length, 2)
  const only = splitAt(both, 2, ["title"])
  assert.equal(only.created.length, 1)

  const removed = removeClip(doc, "clip-a")
  assert.equal(findClip(removed, "clip-a"), null)
  assert.equal(clipOf(removed, "clip-b").start, 4, "a plain delete leaves the gap")
  const rippled = rippleDelete(doc, "clip-a")
  assert.equal(clipOf(rippled, "clip-b").start, 0, "ripple closes it")
  const copy = duplicateClip(doc, "clip-a")!
  assert.equal(clipOf(copy.doc, copy.id).start, 8, "after A is B, so the copy goes after B")
  assert.equal(copy.doc.tracks.find((item) => item.id === track)!.clips.length, 3)
})

test("tracks: add, remove (keeping one of each kind), mute, hide and lock", () => {
  let doc = createProject()
  doc = addTrack(doc, "video")
  assert.equal(doc.tracks[0].name, "Video 3")
  doc = addTrack(doc, "audio")
  assert.equal(doc.tracks.at(-1)!.name, "Audio 2")
  doc = removeTrack(doc, doc.tracks.at(-1)!.id)
  assert.equal(removeTrack(doc, doc.tracks.at(-1)!.id), doc, "the last audio track stays")
  const audioTrack = doc.tracks.at(-1)!
  assert.equal(updateTrack(doc, audioTrack.id, { hidden: true }).tracks.at(-1)!.hidden, false, "audio tracks can't be hidden")
})

test("settings are clamped: transform, crop, volume, fades, text", () => {
  const { doc } = twoClips()
  const changed = updateClip(doc, "clip-a", { transform: { scale: 50, opacity: 2, rotation: 720 }, crop: { left: 0.8, right: 0.8 }, volume: 5, fadeIn: 3, fadeOut: 3 })
  const a = clipOf(changed, "clip-a")
  assert.deepEqual(a.transform, { x: 0, y: 0, scale: 10, rotation: 360, opacity: 1 })
  assert.ok(a.crop.left + a.crop.right <= 0.95 + 1e-9)
  assert.equal(a.volume, 2)
  assert.ok(a.fadeIn + a.fadeOut <= a.duration + 1e-9)
  let titled = addClip(doc, doc.tracks[0].id, { ...createTextClip(0), id: "title" })!
  titled = updateClip(titled, "title", { color: "nope", size: 9999, box: null, text: "Hi", duration: 2 })
  const title = findClip(titled, "title")!.clip as Extract<Clip, { kind: "text" }>
  assert.deepEqual([title.color, title.size, title.box, title.text, title.duration], ["#ffffff", 600, null, "Hi", 2])
})

test("transitions only between touching clips, no longer than either, and they go when the clips part", () => {
  const { doc } = twoClips()
  const faded = updateClip(doc, "clip-b", { transition: { kind: "crossfade", duration: 10 } })
  assert.deepEqual(clipOf(faded, "clip-b").transition, { kind: "crossfade", duration: 4 })
  assert.equal(clipOf(updateClip(doc, "clip-a", { transition: { kind: "dip", duration: 1 } }), "clip-a").transition, null, "nothing before A")
  const parted = moveClip(faded, "clip-b", 6)
  assert.equal(clipOf(parted, "clip-b").transition, null)
  const trimmed = trimEnd(updateClip(doc, "clip-b", { transition: { kind: "dip", duration: 3 } }), "clip-b", 5)
  assert.equal(clipOf(trimmed, "clip-b").transition?.duration, 1, "shortened with the clip")
})

test("fades ramp opacity and sound linearly", () => {
  const clip = { duration: 4, fadeIn: 1, fadeOut: 2 }
  assert.equal(fadeFactor(clip, 0), 0)
  assert.equal(fadeFactor(clip, 0.5), 0.5)
  assert.equal(fadeFactor(clip, 2), 1)
  assert.equal(fadeFactor(clip, 3), 0.5)
  assert.equal(fadeFactor(clip, 4), 0)
})

test("the compositing plan: tracks bottom to top, transforms, crop, hidden tracks and the background", () => {
  let { doc } = twoClips()
  doc = addClip(doc, doc.tracks[0].id, { ...createMediaClip(image, 1), id: "still", duration: 2, transform: { x: 100, y: -50, scale: 0.5, rotation: 90, opacity: 0.8 }, crop: { left: 0.5, top: 0, right: 0, bottom: 0 } })!
  doc = addClip(doc, doc.tracks[0].id, { ...createTextClip(5), id: "title" })!
  const at = planFrame(doc, 2)
  assert.equal(at.background, "#000000")
  assert.deepEqual(at.layers.map((layer) => layer.type === "fill" ? "fill" : layer.clipId), ["clip-a", "still"])
  const a = at.layers[0] as MediaLayer
  assert.deepEqual([a.cx, a.cy, a.width, a.height, a.sourceTime], [960, 540, 1920, 1080, 2])
  const still = at.layers[1] as MediaLayer
  // Half of a 1000×1000 picture (500×1000) fitted in 1920×1080 at scale 1 is 540×1080; at 0.5 it's 270×540.
  assert.deepEqual(still.source, { x: 500, y: 0, width: 500, height: 1000 })
  assert.deepEqual([still.cx, still.cy, still.width, still.height, still.rotation, still.opacity], [1060, 490, 270, 540, 90, 0.8])
  const later = planFrame(doc, 6)
  assert.deepEqual(later.layers.map((layer) => layer.type), ["media", "text"])
  assert.equal((later.layers[0] as MediaLayer).sourceTime, 4, "B's offset is 2 s, 2 s in")
  const hidden = updateTrack(doc, doc.tracks[1].id, { hidden: true })
  assert.deepEqual(planFrame(hidden, 6).layers.map((layer) => layer.type), ["text"])
  assert.deepEqual(planFrame(doc, 10.5).layers, [], "past the end: just the background")
})

test("a crossfade dissolves B over A around the cut, with A running on and the sound crossing over", () => {
  let { doc } = twoClips()
  doc = updateClip(doc, "clip-b", { transition: { kind: "crossfade", duration: 2 } })
  const before = planFrame(doc, 2.9)
  assert.deepEqual(before.layers.map((layer) => (layer as MediaLayer).clipId), ["clip-a"])
  const mid = planFrame(doc, 4)
  assert.deepEqual(mid.layers.map((layer) => [(layer as MediaLayer).clipId, layer.opacity]), [["clip-a", 1], ["clip-b", 0.5]])
  assert.equal((mid.layers[0] as MediaLayer).sourceTime, 4, "A runs on past its out point")
  assert.equal((mid.layers[1] as MediaLayer).sourceTime, 2, "B starts at its offset at the cut")
  const quarter = planFrame(doc, 3.5)
  assert.equal(quarter.layers[1].opacity, 0.25)
  assert.equal((quarter.layers[1] as MediaLayer).sourceTime, 1.5, "B's run-in comes from before its offset")
  assert.deepEqual(planFrame(doc, 5).layers.map((layer) => (layer as MediaLayer).clipId), ["clip-b"])
  const voices = voicesAt(doc, 3.5)
  assert.deepEqual(voices.map((voice) => [voice.clipId, voice.gain]), [["clip-a", 0.75], ["clip-b", 0.25]])
  const spans = audioSpans(doc)
  assert.deepEqual(spans.map((span) => [span.clipId, span.from, span.to, span.sourceFrom]), [["clip-a", 0, 5, 0], ["clip-b", 3, 8, 1]])
  assert.equal(spans[1].gainAt(4), 0.5)
})

test("a dip goes to black over A's last half and comes back over B's first", () => {
  let { doc } = twoClips()
  doc = updateClip(doc, "clip-b", { transition: { kind: "dip", duration: 2 } })
  const fills = (t: number) => planFrame(doc, t).layers.filter((layer) => layer.type === "fill").map((layer) => layer.opacity)
  assert.deepEqual(fills(2.9), [])
  assert.deepEqual(fills(3.5), [0.5])
  assert.deepEqual(fills(4), [1])
  assert.deepEqual(fills(4.5), [0.5])
  assert.deepEqual(fills(5), [])
  assert.deepEqual(voicesAt(doc, 3.5).map((voice) => voice.gain), [0.5])
  assert.deepEqual(voicesAt(doc, 4.5).map((voice) => voice.gain), [0.5])
})

test("sound: muted tracks, volume, images and stills are silent", () => {
  let { doc } = twoClips()
  doc = addClip(doc, doc.tracks[2].id, { ...createMediaClip(sound, 0), id: "music", duration: 6 })!
  doc = updateClip(doc, "music", { volume: 0.5 })
  assert.deepEqual(voicesAt(doc, 1).map((voice) => [voice.clipId, voice.gain]), [["clip-a", 1], ["music", 0.5]])
  const muted = updateTrack(doc, doc.tracks[1].id, { muted: true })
  assert.deepEqual(voicesAt(muted, 1).map((voice) => voice.clipId), ["music"])
  assert.equal(activeOnTrack(muted.tracks[1], 1)[0].gain, 0)
  const silent = addAsset(doc, video("quiet", 10, false))
  const quiet = addClip(silent, silent.tracks[0].id, { ...createMediaClip(silent.assets.quiet, 0), id: "q" })!
  assert.ok(!voicesAt(quiet, 1).some((voice) => voice.clipId === "q"))
})

test("removing media removes its clips", () => {
  const { doc } = twoClips()
  const without = removeAsset(doc, "a")
  assert.equal(findClip(without, "clip-a"), null)
  assert.ok(findClip(without, "clip-b"))
  assert.equal(without.assets.a, undefined)
})

test("snapping pulls edges to clip edges and the playhead within the threshold", () => {
  const { doc } = twoClips()
  const points = snapPoints(doc, 6.3, ["clip-b"])
  assert.deepEqual(points, [0, 4, 6.3])
  assert.deepEqual(snapTime(4.1, points, 0.2), { time: 4, snapped: 4 })
  assert.deepEqual(snapTime(5, points, 0.2), { time: 5, snapped: null })
  // A 2 s clip dragged to start at 3.9: its start snaps to A's end.
  assert.deepEqual(snapMove(3.9, 2, points, 0.2), { start: 4, snapped: 4 })
  // Dragged to 4.35: its end (6.35) is nearer the playhead than its start is to 4.
  assert.deepEqual(snapMove(4.35, 2, points, 0.2), { start: 4.3, snapped: 6.3 })
  assert.deepEqual(snapMove(-1, 2, points, 0.2), { start: 0, snapped: null })
})

test("time and pixels, zoom, ruler ticks, frame steps and timecodes", () => {
  assert.equal(timeToPx(2.5, 100), 250)
  assert.equal(pxToTime(250, 100), 2.5)
  assert.equal(pxToTime(-5, 100), 0)
  assert.equal(clampZoom(1e9), 800)
  assert.equal(clampZoom(Number.NaN), 60)
  assert.equal(zoomToFit(10, 1040), 1000 / 10.5)
  const zoomed = zoomAround(100, 200, 500, 100)
  assert.deepEqual(zoomed, { zoom: 200, scrollLeft: 1100 }, "the time under the pointer (6 s) stays under it")
  const { major, ticks } = rulerTicks(0, 10, 60)
  assert.equal(major, 2)
  assert.ok(ticks.filter((tick) => tick.major).map((tick) => tick.time).join() === "0,2,4,6,8,10")
  assert.equal(stepFrames(1, 30, 1), 31 / 30)
  assert.equal(stepFrames(0, 30, -1), 0)
  assert.equal(timecode(65.5, 30), "1:05.15")
  assert.equal(timecode(3725, 25), "1:02:05.00")
  assert.equal(rulerLabel(90, 1), "1:30")
  assert.equal(rulerLabel(2.5, 0.5), "0:02.5")
})

test("undo and redo, with bursts of the same edit merged", () => {
  const { doc } = twoClips()
  let history = createHistory(doc)
  history = push(history, updateClip(doc, "clip-a", { volume: 0.5 }), { key: "volume", now: 0 })
  history = push(history, updateClip(history.present, "clip-a", { volume: 0.2 }), { key: "volume", now: 100 })
  assert.equal(history.past.length, 1, "a slider drag is one step")
  history = push(history, removeClip(history.present, "clip-b"), { now: 2000 })
  assert.ok(canUndo(history))
  history = undo(history)
  assert.ok(findClip(history.present, "clip-b"))
  history = undo(history)
  assert.equal(clipOf(history.present, "clip-a").volume, 1)
  assert.ok(canRedo(history))
  history = redo(redo(history))
  assert.equal(findClip(history.present, "clip-b"), null)
})

test("project files: what's saved opens again, and damaged ones are refused with the reason", () => {
  let { doc } = twoClips()
  doc = updateClip(doc, "clip-b", { transition: { kind: "crossfade", duration: 1 } })
  doc = addClip(doc, doc.tracks[0].id, { ...createTextClip(1), id: "title" })!
  doc = addClip(doc, doc.tracks[2].id, { ...createMediaClip(sound, 0), id: "music" })!
  const json = serializeProject(doc)
  assert.deepEqual(parseProject(json), doc)
  const broken = (change: (value: { project: VideoProject & Record<string, unknown> }) => void) => {
    const value = JSON.parse(json)
    change(value)
    return () => parseProject(JSON.stringify(value))
  }
  assert.throws(() => parseProject("{"), /valid JSON/)
  assert.throws(() => parseProject(JSON.stringify({ format: "other" })), /isn’t a Video Editor project/)
  assert.throws(() => parseProject(JSON.stringify({ format: "hellyeah-video-editor", version: 9 })), /another version/)
  assert.throws(broken((value) => { value.project.width = 99999 }), /width/)
  assert.throws(broken((value) => { value.project.width = 1081 }), /even/)
  assert.throws(broken((value) => { value.project.fps = 29.97 }), /24, 25, 30 or 60/)
  assert.throws(broken((value) => { value.project.background = "red" }), /colour/)
  assert.throws(broken((value) => { delete (value.project.assets as Record<string, unknown>).a }), /media that isn’t in the project/)
  assert.throws(broken((value) => { (value.project.tracks[1].clips[1] as MediaClip).start = 3 }), /overlap/)
  assert.throws(broken((value) => { (value.project.tracks[1].clips[1] as MediaClip).duration = 9 }), /runs past the end/)
  assert.throws(broken((value) => { (value.project.tracks[1].clips[1] as MediaClip).speed = 10 }), /speed/)
  assert.throws(broken((value) => { (value.project.tracks[1].clips[0] as MediaClip).transition = { kind: "dip", duration: 1 } }), /touching clips/)
  assert.throws(broken((value) => { (value.project.tracks[1].clips[1] as MediaClip).transition = { kind: "wipe", duration: 1 } as never }), /unknown transition/)
  assert.throws(broken((value) => { value.project.tracks[2].clips[0] = { ...value.project.tracks[1].clips[0], id: "moved" } }), /wrong kind of track/)
  assert.throws(broken((value) => { value.project.tracks[1].clips[1].id = "clip-a" }), /repeated id/)
  assert.throws(broken((value) => { (value.project.assets.a as Asset).type = "text/html" }), /doesn’t take/)
  assert.throws(broken((value) => { value.project.tracks = [value.project.tracks[0]] }), /one video track and one audio track/)
  assert.throws(broken((value) => { (value.project.tracks[0].clips[0] as Record<string, unknown>).font = "comic" }), /font/)
  assert.throws(() => parseDocument(null), ProjectError)
  assert.equal(fileStem("My trip / day 1"), "My-trip-day-1")
})

test("export: size, frame count, names, bitrate and what the browser needs", () => {
  const { doc } = twoClips()
  assert.deepEqual(exportSize(doc, 0.5), { width: 960, height: 540 })
  assert.deepEqual(exportSize({ width: 1080, height: 1920 }, 0.5), { width: 540, height: 960 })
  assert.equal(frameCount(8, 30), 240)
  assert.equal(frameCount(0, 30), 1)
  assert.equal(exportName({ name: "Holiday cut" }, "webm"), "Holiday-cut.webm")
  assert.equal(videoBitrate(1920, 1080, 30), 6_220_800)
  assert.equal(videoBitrate(16, 16, 24), 1_000_000)
  assert.deepEqual(describeExport(doc, { format: "mp4", scale: 1, fps: 25 }), { width: 1920, height: 1080, duration: 8, frames: 200, name: "Untitled-video.mp4" })
  const caps = { webcodecs: true, videoEncode: ["avc" as const], audioEncode: [], aacFallback: true, webassembly: true }
  assert.equal(exportBlocker("mp4", caps), null)
  assert.match(exportBlocker("webm", caps)!, /VP9/)
  assert.match(exportBlocker("mp4", { ...caps, webcodecs: false })!, /needs WebCodecs/)
  assert.match(exportBlocker("mp4", { ...caps, aacFallback: false })!, /AAC/)
})

test("media: kinds from names and types, and probes turned into bin entries or reasons", () => {
  assert.equal(guessKind({ name: "a.MOV", type: "" }), "media")
  assert.equal(guessKind({ name: "a.mp3", type: "" }), "media")
  assert.equal(guessKind({ name: "a.jpg", type: "" }), "image")
  assert.equal(guessKind({ name: "a.tiff", type: "image/tiff" }), null)
  assert.equal(guessKind({ name: "notes.txt", type: "text/plain" }), null)
  assert.equal(imageType({ name: "x.JPEG", type: "" }), "image/jpeg")
  const probe: MediaProbe = { container: "mp4", mimeType: "video/mp4", duration: 5, size: 1, bitrate: 1, video: { codec: "avc", width: 1280, height: 720, fps: 30, rotation: 0, decodable: true }, audio: { codec: "aac", channels: 2, sampleRate: 48000, decodable: true }, reader: "webcodecs" }
  assert.deepEqual(describeProbe("a.mp4", probe), { kind: "video", type: "video/mp4", hasAudio: true, width: 1280, height: 720, duration: 5 })
  assert.deepEqual(describeProbe("a.m4a", { ...probe, video: null }), { kind: "audio", type: "audio/mp4", hasAudio: true, width: 0, height: 0, duration: 5 })
  assert.match((describeProbe("a.avi", { ...probe, container: "avi", reader: "ffmpeg" }) as { error: string }).error, /Convert Video/)
  assert.match((describeProbe("a.mp4", { ...probe, video: { ...probe.video!, decodable: false } }) as { error: string }).error, /can’t decode/)
})
