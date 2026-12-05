import assert from "node:assert/strict"
import { test } from "node:test"

import { activeOnTrack, audioSpans, planFrame, ZOOM_THROUGH_IN, type MediaLayer } from "../../../features/video-editor/model/compose.ts"
import {
  addAsset, addClip, addMotionKey, detachAudio, addZoom, applyKenBurns, createMediaClip, createProject, findClip, moveZoom, removeMotionKey, removeZoom, splitClip,
  trimStart, trimZoomEnd, trimZoomStart, updateClip, updateMotionKey, updateZoom, zoomEnd,
  type Asset, type MediaClip, type VideoProject,
} from "../../../features/video-editor/model/document.ts"
import { parseProject, serializeProject } from "../../../features/video-editor/model/project.ts"
import { snapPoints } from "../../../features/video-editor/model/snapping.ts"
import { createHistory, push, redo, undo } from "../../../lib/editing/history.ts"

const video = (id: string, duration = 10): Asset => ({ id, name: `${id}.mp4`, type: "video/mp4", kind: "video", size: 1000, duration, width: 1920, height: 1080, hasAudio: true })

function oneClip() {
  let doc = addAsset(addAsset(createProject({ width: 1920, height: 1080 }), video("a")), video("b"))
  doc = addClip(doc, doc.tracks[1].id, { ...createMediaClip(doc.assets.a, 0), id: "clip-a", duration: 4 })!
  return doc
}
const clipOf = (doc: VideoProject, id: string) => findClip(doc, id)!.clip as MediaClip
const media = (doc: VideoProject, t: number, options?: { camera?: boolean }) => {
  const plan = planFrame(doc, t, options)
  return { plan, layers: plan.layers.filter((layer): layer is MediaLayer => layer.type === "media") }
}

test("zoom regions: added on the Zoom lane in free space, moved, trimmed and changed within limits", () => {
  let doc = oneClip()
  const first = addZoom(doc, 1)
  doc = first.doc
  assert.deepEqual(doc.zooms.map((zoom) => [zoom.start, zoom.duration, zoom.depth, zoom.easing]), [[1, 3, 2, "smooth"]])
  // Asked for 2 s, inside the first: lands after it.
  const second = addZoom(doc, 2.6, { duration: 1 })
  doc = second.doc
  assert.equal(doc.zooms[1].start, 4)
  // Moving into the first lands next to it, never over it.
  assert.equal(moveZoom(doc, second.id, 2.8).zooms.find((zoom) => zoom.id === second.id)!.start, 4)
  assert.equal(moveZoom(doc, second.id, 0).zooms[0].id, second.id, "moved before the first, the lane stays in order")
  // Trims stop at the neighbour and at the shortest length.
  assert.equal(zoomEnd(trimZoomEnd(doc, first.id, 9).zooms[0]), 4)
  assert.equal(trimZoomStart(doc, second.id, 0).zooms[1].start, 4)
  assert.equal(trimZoomStart(doc, first.id, 3.95).zooms[0].duration, 0.2)
  // Depth 1.1–4, target inside the frame, eases inside the region.
  const changed = updateZoom(doc, first.id, { depth: 9, focus: { x: 2, y: -1 }, easeIn: 2.8, easeOut: 1, easing: "spring" })
  assert.deepEqual(changed.zooms[0], { ...changed.zooms[0], depth: 4, focus: { x: 1, y: 0 }, easeIn: 2, easeOut: 1, easing: "spring" })
  assert.equal(updateZoom(doc, first.id, { depth: 1 }).zooms[0].depth, 1.1)
  assert.equal(updateZoom(doc, first.id, { duration: 1 }).zooms[0].easeOut, 0.4, "a shorter region shortens its eases")
  assert.deepEqual(removeZoom(doc, first.id).zooms.map((zoom) => zoom.id), [second.id])
  // Their edges are snap points for clips and other regions.
  assert.ok(snapPoints(doc, null, [second.id]).includes(1))
  assert.ok(!snapPoints(doc, null, [first.id]).includes(1))
})

test("the camera zooms the pictures into the target and leaves titles alone; outside a region nothing changes", () => {
  let doc = oneClip()
  doc = addZoom(doc, 1, { duration: 2, depth: 2, focus: { x: 1, y: 1 }, easeIn: 0.5, easeOut: 0.5 }).doc
  assert.deepEqual(media(doc, 0.5).plan.camera, { scale: 1, x: 0, y: 0 })
  assert.deepEqual(media(doc, 3.5).plan.camera, { scale: 1, x: 0, y: 0 })
  // Fully in, the bottom-right quarter fills the frame.
  assert.deepEqual(media(doc, 2).plan.camera, { scale: 2, x: -1920, y: -1080 })
  assert.deepEqual(media(doc, 2, { camera: false }).plan.camera, { scale: 1, x: 0, y: 0 })
  const easing = media(doc, 1.25).plan.camera.scale
  assert.ok(easing > 1 && easing < 2)
})

test("keyframes: Ken Burns presets move the picture, are editable, and stay with the picture when trimmed or split", () => {
  let doc = applyKenBurns(oneClip(), "clip-a", "zoom-in")
  assert.deepEqual(clipOf(doc, "clip-a").motion.map((key) => [key.time, key.scale]), [[0, 1], [4, 1.2]])
  assert.equal(media(doc, 0).layers[0].width, 1920)
  assert.ok(Math.abs(media(doc, 3.999).layers[0].width - 1920 * 1.2) < 1)
  doc = applyKenBurns(doc, "clip-a", "pan-left")
  const left = clipOf(doc, "clip-a").motion
  assert.ok(left[0].x < 0 && left[1].x > 0 && left.every((key) => key.scale === 1.2))
  // The pan never shows past the picture's edge: 1.2 × 1920 reaches 192 px past each side.
  assert.ok(Math.abs(left[0].x) <= 192)
  assert.ok(media(doc, 0).layers[0].cx < 960 && media(doc, 3.9).layers[0].cx > 960)

  doc = addMotionKey(doc, "clip-a", 2)
  assert.equal(clipOf(doc, "clip-a").motion.length, 3)
  assert.equal(addMotionKey(doc, "clip-a", 2.01), doc, "no second key at the same moment")
  doc = updateMotionKey(doc, "clip-a", 1, { scale: 2, y: 50 })
  assert.equal(clipOf(doc, "clip-a").motion[1].scale, 2)
  assert.equal(media(doc, 2).layers[0].cy, 540 + 50)
  doc = removeMotionKey(doc, "clip-a", 1)
  assert.equal(clipOf(doc, "clip-a").motion.length, 2)

  // Trimming the start by 1 s keeps the move on the same source frames.
  const trimmed = trimStart(doc, "clip-a", 1)
  assert.deepEqual(clipOf(trimmed, "clip-a").motion.map((key) => key.time), [-1, 3])
  assert.equal(media(trimmed, 2).layers[0].cx, media(doc, 2).layers[0].cx)
  const split = splitClip(doc, "clip-a", 3)!
  assert.deepEqual(clipOf(split.doc, split.rightId).motion.map((key) => key.time), [-3, 1])
  assert.equal(media(split.doc, 3.5).layers[0].cx, media(doc, 3.5).layers[0].cx)
})

test("zoom-through transition: timed like a crossfade, the outgoing picture rushes in while the incoming settles", () => {
  let doc = oneClip()
  doc = addClip(doc, doc.tracks[1].id, { ...createMediaClip(doc.assets.b, 4), id: "clip-b", duration: 4 })!
  doc = updateClip(doc, "clip-b", { transition: { kind: "zoom", duration: 1 } })
  assert.equal(clipOf(doc, "clip-b").transition?.kind, "zoom")
  const track = doc.tracks[1]
  assert.deepEqual(activeOnTrack(track, 3.4).map((active) => active.clip.id), ["clip-a"])
  const atCut = activeOnTrack(track, 4)
  assert.deepEqual(atCut.map((active) => active.clip.id), ["clip-a", "clip-b"])
  assert.ok(atCut[0].zoom > 1, "the outgoing picture is zooming in")
  assert.ok(atCut[1].zoom > 1 && atCut[1].zoom < ZOOM_THROUGH_IN)
  assert.ok(atCut[1].visibility > 0 && atCut[1].visibility < 1)
  const layers = media(doc, 4).layers
  assert.ok(layers[0].width > 1920 && layers[1].width > 1920)
  assert.deepEqual(activeOnTrack(track, 4.5).map((active) => [active.clip.id, active.zoom, active.visibility]), [["clip-b", 1, 1]])
})

test("version 2 project files keep zooms and keyframes; version 1 files still open", () => {
  let doc = applyKenBurns(oneClip(), "clip-a", "zoom-out")
  doc = addZoom(doc, 0.5, { focus: { x: 0.2, y: 0.8 }, easing: "spring" }).doc
  const json = serializeProject(doc)
  assert.equal(JSON.parse(json).version, 2)
  assert.deepEqual(parseProject(json), doc)
  // A version 1 file: no zooms, no keyframes.
  const old = JSON.parse(json)
  old.version = 1
  delete old.project.zooms
  for (const track of old.project.tracks) for (const clip of track.clips) delete clip.motion
  const opened = parseProject(JSON.stringify(old))
  assert.deepEqual(opened.zooms, [])
  assert.deepEqual(clipOf(opened, "clip-a").motion, [])
  const damaged = JSON.parse(json)
  damaged.project.zooms[0].depth = 8
  assert.throws(() => parseProject(JSON.stringify(damaged)), /depth/)
  damaged.project.zooms[0].depth = 2
  damaged.project.zooms[0].easeIn = 3
  assert.throws(() => parseProject(JSON.stringify(damaged)), /eases/)
})

test("zoom edits undo and redo as single steps", () => {
  const doc = oneClip()
  let history = createHistory(doc)
  const added = addZoom(doc, 0)
  history = push(history, added.doc)
  history = push(history, updateZoom(history.present, added.id, { depth: 3 }), { key: "depth", now: 1000 })
  history = push(history, updateZoom(history.present, added.id, { depth: 3.5 }), { key: "depth", now: 1100 })
  assert.equal(history.present.zooms[0].depth, 3.5)
  history = undo(history)
  assert.equal(history.present.zooms[0].depth, 2)
  history = undo(history)
  assert.deepEqual(history.present.zooms, [])
  history = redo(redo(history))
  assert.equal(history.present.zooms[0].depth, 3.5)
})

test("opacity and volume keys change a clip's picture and sound over time, and survive a save", () => {
  let doc = oneClip()
  doc = updateMotionKey(addMotionKey(addMotionKey(doc, "clip-a", 0), "clip-a", 4), "clip-a", 1, { opacity: 0, volume: 0, easing: "linear" })
  const track = doc.tracks[1]
  assert.equal(media(doc, 0).layers[0].opacity, 1)
  assert.ok(Math.abs(media(doc, 2).layers[0].opacity - 0.5) < 1e-6)
  assert.ok(media(doc, 3.999).layers[0].opacity < 0.01)
  assert.equal(activeOnTrack(track, 0)[0].gain, 1)
  assert.ok(Math.abs(activeOnTrack(track, 2)[0].gain - 0.5) < 1e-6)
  assert.deepEqual(clipOf(parseProject(serializeProject(doc)), "clip-a").motion, clipOf(doc, "clip-a").motion)
  assert.equal(clipOf(applyKenBurns(doc, "clip-a", "zoom-in"), "clip-a").motion[1].volume, 0)
})

test("separating audio moves a video's sound onto its own track and silences the video", () => {
  let doc = updateClip(oneClip(), "clip-a", { volume: 0.5, fadeIn: 1 })
  const result = detachAudio(doc, "clip-a")!
  doc = result.doc
  const sound = clipOf(doc, result.id)
  assert.equal(sound.kind, "audio")
  assert.deepEqual([sound.assetId, sound.start, sound.duration, sound.offset, sound.volume, sound.fadeIn], ["a", 0, 4, 0, 0.5, 1])
  assert.equal(findClip(doc, result.id)!.track.kind, "audio")
  assert.equal(clipOf(doc, "clip-a").volume, 0)
  assert.deepEqual(audioSpans(doc).map((span) => span.clipId), [result.id])
  assert.equal(detachAudio(doc, "clip-a"), null, "nothing left to separate")
  assert.deepEqual(clipOf(parseProject(serializeProject(doc)), result.id), sound)
})

test("separated audio keeps the video's volume keys, and the picture keeps its move", () => {
  let doc = oneClip()
  doc = updateMotionKey(addMotionKey(addMotionKey(doc, "clip-a", 0), "clip-a", 4), "clip-a", 1, { scale: 2, opacity: 0.5, volume: 0, easing: "linear" })
  const result = detachAudio(doc, "clip-a")!
  const sound = clipOf(result.doc, result.id)
  assert.deepEqual(sound.motion.map((key) => [key.time, key.volume, key.scale, key.opacity]), [[0, 1, 1, undefined], [4, 0, 1, undefined]])
  const audioTrack = findClip(result.doc, result.id)!.track
  assert.ok(Math.abs(activeOnTrack(audioTrack, 2)[0].gain - 0.5) < 1e-6, "the volume ramp still plays")
  assert.deepEqual(clipOf(result.doc, "clip-a").motion, clipOf(doc, "clip-a").motion)
})
