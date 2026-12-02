import assert from "node:assert/strict"
import { test } from "node:test"

import { concatArgs, editArgs, layoutFilter } from "../../lib/media/model/edit-ffmpeg.ts"
import type { ConcatJob, EditJob } from "../../lib/media/model/edit-types.ts"
import { applyAspect, ASPECT_RATIO, clampRect, dragRect, evenDown, fitRect, focusCrop, focusFor, isIdentityLayout, largestRect, planFrame, safeColor, turnedSize } from "../../lib/media/model/geometry.ts"
import { choosePath } from "../../lib/media/model/paths.ts"
import { PcmConverter, TimeStretcher } from "../../lib/media/model/time-stretch.ts"
import type { MediaCapabilities, MediaProbe } from "../../lib/media/model/types.ts"
import { atempoChain, chooseEditPath, clampSpeed, keyframeCut, outputFps, planConcat, planEdit, planSegments, retimedDuration, segmentFrameTimes } from "../../lib/media/model/video-edit.ts"

const chrome: MediaCapabilities = { webcodecs: true, videoEncode: ["avc", "vp9"], audioEncode: ["aac", "opus"], aacFallback: true, webassembly: true }
const hd: MediaProbe = {
  container: "mp4", mimeType: "video/mp4", duration: 10, size: 10_000_000, bitrate: 8_000_000, reader: "webcodecs",
  video: { codec: "avc", width: 1920, height: 1080, fps: 30, rotation: 0, decodable: true },
  audio: { codec: "aac", channels: 2, sampleRate: 48_000, decodable: true },
}
const silentClip: MediaProbe = { ...hd, container: "webm", duration: 4, video: { codec: "vp9", width: 640, height: 480, fps: 24, rotation: 0, decodable: true }, audio: null }
const avi: MediaProbe = { ...hd, container: "avi", reader: "ffmpeg", video: { ...hd.video!, codec: "mpeg4", decodable: false }, audio: { ...hd.audio!, codec: "mp3", decodable: false } }

const edit = (change: Partial<EditJob> = {}): EditJob => ({ kind: "edit", container: "mp4", video: { codec: "avc", quality: 0.75 }, audio: { codec: "aac", bitrate: 128_000 }, cut: "exact", ...change })
const concat = (change: Partial<ConcatJob> = {}): ConcatJob => ({ kind: "concat", clips: [{ file: new Blob() }, { file: new Blob() }], container: "mp4", video: { codec: "avc" }, audio: { codec: "aac" }, width: 1280, height: 720, fit: "contain", fps: 30, ...change })

/* ------------------------------------------------------------ geometry */

test("crop boxes stay whole, inside the picture and at least 16 px", () => {
  const size = { width: 1920, height: 1080 }
  assert.deepEqual(clampRect({ x: -10, y: 1000, width: 400.4, height: 300 }, size), { x: 0, y: 780, width: 400, height: 300 })
  assert.deepEqual(clampRect({ x: 5, y: 5, width: 3, height: 4000 }, size), { x: 5, y: 0, width: 16, height: 1080 })
  assert.equal(evenDown(721), 720)
  assert.equal(evenDown(1), 2)
  assert.deepEqual(turnedSize(size, 90), { width: 1080, height: 1920 })
  assert.deepEqual(turnedSize(size, 180), size)
})

test("aspect presets: the largest box of a shape, reshaping around the centre, and dragging corners", () => {
  const size = { width: 1920, height: 1080 }
  assert.deepEqual(largestRect(ASPECT_RATIO["9:16"]!, size), { x: 656, y: 0, width: 608, height: 1080 })
  assert.deepEqual(largestRect(1, size), { x: 420, y: 0, width: 1080, height: 1080 })
  assert.deepEqual(largestRect(ASPECT_RATIO["16:9"]!, size), { x: 0, y: 0, width: 1920, height: 1080 })
  const square = applyAspect({ x: 100, y: 100, width: 800, height: 200 }, 1, size)
  assert.equal(square.width, square.height)
  assert.equal(square.width, 400) // same area
  assert.equal(square.x + square.width / 2, 500) // same centre
  // Too big to keep its area: as big as fits.
  assert.deepEqual(applyAspect({ x: 0, y: 0, width: 1920, height: 1080 }, 4 / 5, size), { x: 528, y: 0, width: 864, height: 1080 })
  assert.deepEqual(applyAspect({ x: 10, y: 10, width: 50, height: 50 }, null, size), { x: 10, y: 10, width: 50, height: 50 })

  const start = { x: 100, y: 100, width: 400, height: 300 }
  assert.deepEqual(dragRect(start, "move", 5000, -50, null, size), { x: 1520, y: 50, width: 400, height: 300 })
  assert.deepEqual(dragRect(start, "se", 100, 50, null, size), { x: 100, y: 100, width: 500, height: 350 })
  // The north-west corner moves; the south-east one stays where it was.
  assert.deepEqual(dragRect(start, "nw", 50, 20, null, size), { x: 150, y: 120, width: 350, height: 280 })
  // With a ratio the width leads and the shape holds; it can't leave the picture.
  assert.deepEqual(dragRect(start, "se", 200, 0, 1, size), { x: 100, y: 100, width: 600, height: 600 })
  const capped = dragRect(start, "se", 5000, 0, 16 / 9, size)
  assert.ok(capped.y + capped.height <= 1080 && capped.x + capped.width <= 1920)
  assert.ok(Math.abs(capped.width / capped.height - 16 / 9) < 0.01)
})

test("fit and focus crops: contain letterboxes, cover fills, focus slides like object-position", () => {
  assert.deepEqual(fitRect({ width: 1920, height: 1080 }, { width: 1080, height: 1920 }, "contain"), { x: 0, y: 656.25, width: 1080, height: 607.5 })
  assert.deepEqual(fitRect({ width: 1920, height: 1080 }, { width: 1080, height: 1080 }, "cover"), { x: -420, y: 0, width: 1920, height: 1080 })
  const source = { width: 1920, height: 1080 }
  assert.deepEqual(focusCrop(source, 9 / 16), { x: 656.25, y: 0, width: 607.5, height: 1080 })
  assert.deepEqual(focusCrop(source, 9 / 16, { x: 0, y: 0.5 }), { x: 0, y: 0, width: 607.5, height: 1080 })
  assert.deepEqual(focusCrop(source, 9 / 16, { x: 1, y: 0.5 }), { x: 1312.5, y: 0, width: 607.5, height: 1080 })
  // Out-of-range focus is clamped; a wider target crops top and bottom instead.
  assert.equal(focusCrop(source, 9 / 16, { x: 7, y: -1 }).x, 1312.5)
  assert.deepEqual(focusCrop({ width: 1080, height: 1920 }, 16 / 9, { x: 0.5, y: 0.25 }), { x: 0, y: 328.125, width: 1080, height: 607.5 })
  assert.deepEqual(focusFor(source, focusCrop(source, 9 / 16, { x: 0.3, y: 0.5 })), { x: 0.3, y: 0.5 })
  assert.equal(safeColor("#ABCDEF"), "#abcdef")
  assert.equal(safeColor("red;drop"), "#000000")
})

test("frame plans: crop, turn, flip, fill, pad and cover", () => {
  const size = { width: 1920, height: 1080 }
  // A plain crop: the output is the crop, nothing behind it.
  const cropped = planFrame(size, { crop: { x: 100, y: 50, width: 641, height: 361 }, width: 641, height: 361, fit: "fill" })
  assert.deepEqual(cropped, { width: 640, height: 360, source: { x: 100, y: 50, width: 641, height: 361 }, rotate: 0, flipH: false, flipV: false, dest: { x: 0, y: 0, width: 640, height: 360 }, background: null })
  // Turned a quarter: the frame is portrait.
  const turned = planFrame(size, { rotate: 90, flipH: true, width: 1080, height: 1920, fit: "fill" })
  assert.equal(turned.rotate, 90)
  assert.ok(turned.flipH)
  assert.deepEqual([turned.width, turned.height], [1080, 1920])
  // Letterboxed into a portrait frame, with a colour behind.
  const padded = planFrame(size, { width: 1080, height: 1920, fit: "contain", pad: { kind: "color", color: "#ff0000" } })
  assert.deepEqual(padded.dest, { x: 0, y: 656.25, width: 1080, height: 607.5 })
  assert.deepEqual(padded.background, { kind: "color", color: "#ff0000" })
  // Same shape: contain covers it, so no background is drawn.
  assert.equal(planFrame(size, { width: 1280, height: 720, fit: "contain" }).background, null)
  // Cover crops the source around the focus.
  const covered = planFrame(size, { width: 1080, height: 1920, fit: "cover", focus: { x: 0, y: 0.5 } })
  assert.deepEqual(covered.source, { x: 0, y: 0, width: 607.5, height: 1080 })
  assert.deepEqual(covered.dest, { x: 0, y: 0, width: 1080, height: 1920 })
  assert.ok(isIdentityLayout(undefined, size))
  assert.ok(isIdentityLayout({ width: 1920, height: 1080, fit: "fill", crop: { x: 0, y: 0, width: 1920, height: 1080 } }, size))
  assert.ok(!isIdentityLayout({ width: 1920, height: 1080, fit: "fill", flipV: true }, size))
})

/* ------------------------------------------------------------ timing */

test("speed: clamped to 0.25–4×, retimed lengths and atempo chains within 0.5–2", () => {
  assert.equal(clampSpeed(10), 4)
  assert.equal(clampSpeed(0.1), 0.25)
  assert.equal(clampSpeed(Number.NaN), 1)
  assert.equal(clampSpeed(1.333), 1.33)
  assert.equal(retimedDuration({ start: 2, end: 8 }, 2), 3)
  assert.equal(retimedDuration({ start: 0, end: 3 }, 0.25), 12)
  assert.equal(atempoChain(4), "atempo=2,atempo=2")
  assert.equal(atempoChain(0.25), "atempo=0.5,atempo=0.5")
  assert.equal(atempoChain(3), "atempo=2,atempo=1.5")
  assert.equal(atempoChain(0.3), "atempo=0.5,atempo=0.6")
  assert.equal(atempoChain(1.5), "atempo=1.5")
  assert.equal(atempoChain(1), "atempo=1")
  assert.equal(outputFps(29.97), 29.97)
  assert.equal(outputFps(120), 60)
  assert.equal(outputFps(null), 30)
  assert.equal(outputFps(24, 30), 30)
})

test("an edit plan: the range divided by the speed, frames and sound the same length", () => {
  const plan = planEdit({ range: { start: 2, end: 8 }, speed: 2, audio: { codec: "aac" } }, hd)
  assert.equal(plan.fps, 30)
  assert.equal(plan.duration, 3)
  assert.equal(plan.frames, 90)
  const [segment] = plan.segments
  assert.equal(segment.audioFrames, 3 * 48_000)
  assert.deepEqual([plan.width, plan.height], [1920, 1080])
  // Frame k shows the source at start + k/fps × speed.
  const times = segmentFrameTimes(segment, plan.fps)
  assert.equal(times.length, 90)
  assert.ok(Math.abs(times[1] - (2 + 2 / 30)) < 0.001)
  assert.ok(times[89] < 8)
  // Slow motion makes more frames than the source has: the same frame repeats.
  const slow = planEdit({ range: { start: 0, end: 1 }, speed: 0.25, audio: null }, hd)
  assert.equal(slow.duration, 4)
  assert.equal(slow.frames, 120)
  assert.equal(slow.hasAudio, false)
  assert.equal(slow.segments[0].audioFrames, 0)
})

test("a concat plan: mixed sizes and frame rates in one frame, silence for clips without sound, no drift", () => {
  const plan = planConcat(concat({ clips: [{ file: new Blob(), range: { start: 0, end: 2.01 } }, { file: new Blob() }, { file: new Blob(), range: { start: 1, end: 2.345 } }] }), [hd, silentClip, hd])
  assert.equal(plan.fps, 30)
  assert.deepEqual([plan.width, plan.height], [1280, 720])
  assert.ok(plan.hasAudio)
  const [a, b, c] = plan.segments
  assert.deepEqual([a.frames, b.frames, c.frames], [60, 120, 41])
  assert.deepEqual([a.offset, b.offset, c.offset], [0, 2, 6])
  assert.deepEqual([a.silent, b.silent, c.silent], [false, true, false])
  // Sound counts follow the frames exactly: no gaps or overlaps between clips.
  assert.equal(b.firstAudioFrame, a.audioFrames)
  assert.equal(c.firstAudioFrame, a.audioFrames + b.audioFrames)
  assert.equal(a.audioFrames + b.audioFrames + c.audioFrames, Math.round(plan.duration * 48_000))
  assert.ok(Math.abs(plan.duration - (2.01 + 4 + 1.345)) < 1 / 30)
  // The 4:3 clip is letterboxed (pillarboxed) into 16:9; the 16:9 ones fill it.
  assert.deepEqual(b.frame.dest, { x: 160, y: 0, width: 960, height: 720 })
  assert.equal(a.frame.background, null)
  assert.deepEqual(b.frame.background, { kind: "color", color: "#000000" })
  // Fill (cover) crops the 4:3 clip instead.
  const filled = planConcat(concat({ fit: "cover" }), [hd, silentClip])
  assert.deepEqual(filled.segments[1].frame.source, { x: 0, y: 60, width: 640, height: 360 })
  // No clip has sound: the result is silent rather than all silence.
  assert.equal(planConcat(concat(), [silentClip, silentClip]).hasAudio, false)
  // Rounding is carried: many odd-length clips still add up to the whole.
  const many = planSegments(Array.from({ length: 7 }, () => ({ duration: 1.017, width: 640, height: 480, hasAudio: true })), { fps: 29.97, layout: () => ({ width: 640, height: 480, fit: "fill" }), keepAudio: true })
  assert.equal(many.segments.reduce((sum, segment) => sum + segment.frames, 0), Math.round(7 * 1.017 * 29.97))
})

test("trim: a keyframe copy only for a plain cut in a codec the container takes; otherwise exact", () => {
  assert.deepEqual(keyframeCut(hd, "mp4", undefined), { ok: true })
  assert.deepEqual(keyframeCut(silentClip, "webm", undefined), { ok: true })
  assert.match((keyframeCut(hd, "webm", undefined) as { reason: string }).reason, /H\.264 video can’t go into WEBM/)
  assert.match((keyframeCut(hd, "mp4", { width: 1920, height: 1080, fit: "fill", crop: { x: 0, y: 0, width: 800, height: 600 } }) as { reason: string }).reason, /Cropping/)
  assert.match((keyframeCut(hd, "mp4", undefined, 2) as { reason: string }).reason, /speed/)
  // Exact cuts re-encode on WebCodecs; a keyframe cut copies there too.
  assert.deepEqual(chooseEditPath(edit({ range: { start: 1, end: 3 } }), [hd], chrome), { path: "webcodecs", reason: "" })
  assert.deepEqual(chooseEditPath(edit({ cut: "keyframe" }), [hd], chrome), { path: "webcodecs", reason: "" })
  assert.deepEqual(chooseEditPath(edit({ cut: "keyframe", container: "webm" }), [hd], chrome).path, null)
})

test("engine choice for edits stays honest about why ffmpeg runs", () => {
  assert.deepEqual(chooseEditPath(edit(), [avi], chrome), { path: "ffmpeg", reason: "AVI files are read with ffmpeg" })
  assert.deepEqual(chooseEditPath(edit(), [hd], { ...chrome, webcodecs: false }), { path: "ffmpeg", reason: "This browser has no WebCodecs" })
  assert.deepEqual(chooseEditPath(edit(), [hd], { ...chrome, videoEncode: ["vp9"] }), { path: "ffmpeg", reason: "This browser can’t encode H.264 video" })
  assert.deepEqual(chooseEditPath(edit(), [hd], { ...chrome, audioEncode: ["opus"], aacFallback: false }), { path: "ffmpeg", reason: "This browser can’t encode AAC audio" })
  // Muting means the sound needn't be encoded at all.
  assert.deepEqual(chooseEditPath(edit({ audio: null }), [hd], { ...chrome, audioEncode: ["opus"], aacFallback: false }), { path: "webcodecs", reason: "" })
  const hevc = { ...hd, video: { ...hd.video!, codec: "hevc", decodable: false } }
  assert.deepEqual(chooseEditPath(concat(), [silentClip, hevc], chrome), { path: "ffmpeg", reason: "This browser can’t decode HEVC video" })
  assert.deepEqual(chooseEditPath(concat(), [hd, { ...hd, video: null }], chrome), { path: null, reason: "Clip 2 has no video track." })
  assert.equal(chooseEditPath(edit(), [avi], { ...chrome, webassembly: false }).path, null)
  // choosePath gives the same answer for a single-file edit.
  assert.deepEqual(choosePath(edit(), avi, chrome), chooseEditPath(edit(), [avi], chrome))
  assert.deepEqual(choosePath(edit(), hd, chrome), { path: "webcodecs", reason: "" })
})

/* ------------------------------------------------------------ ffmpeg */

test("ffmpeg layout filters: crop, transpose, flips, scale, pad and a blurred background", () => {
  const size = { width: 1920, height: 1080 }
  assert.equal(
    layoutFilter(planFrame(size, { crop: { x: 100, y: 50, width: 640, height: 360 }, rotate: 90, flipH: true, width: 360, height: 640, fit: "fill" }), "in", "out"),
    "[in]crop=640:360:100:50,transpose=clock,hflip,scale=360:640,setsar=1[out]",
  )
  assert.equal(layoutFilter(planFrame(size, { rotate: 180, flipV: true, width: 1920, height: 1080, fit: "fill" }), "in", "out"), "[in]crop=1920:1080:0:0,hflip,vflip,vflip,scale=1920:1080,setsar=1[out]")
  assert.equal(
    layoutFilter(planFrame(size, { width: 1080, height: 1920, fit: "contain", pad: { kind: "color", color: "#112233" } }), "in", "out"),
    "[in]crop=1920:1080:0:0,scale=1080:606,pad=1080:1920:0:656:color=0x112233,setsar=1[out]",
  )
  assert.equal(
    layoutFilter(planFrame(size, { width: 1080, height: 1920, fit: "contain", pad: { kind: "blur" } }), "in", "out", "3"),
    "[in]crop=1920:1080:0:0,split=2[fg3][bg3];[bg3]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=20:2[bb3];[fg3]scale=1080:606[fs3];[bb3][fs3]overlay=0:656,setsar=1[out]",
  )
  assert.equal(layoutFilter(planFrame(size, { width: 1080, height: 1080, fit: "cover", focus: { x: 1, y: 0.5 } }), "in", "out"), "[in]crop=1080:1080:840:0,scale=1080:1080,setsar=1[out]")
})

test("ffmpeg edit and concat command lines", () => {
  const trimmed = editArgs(edit({ range: { start: 1.5, end: 4 }, speed: 2, layout: { crop: { x: 0, y: 0, width: 960, height: 1080 }, width: 960, height: 1080, fit: "fill" } }), hd, "/in/a.mp4", "output.mp4")
  assert.deepEqual(trimmed.slice(0, 6), ["-ss", "1.500", "-t", "2.500", "-i", "/in/a.mp4"])
  const graph = trimmed[trimmed.indexOf("-filter_complex") + 1]
  assert.equal(graph, [
    "[0:v:0]setpts=(PTS-STARTPTS)/2,fps=30[t0]",
    "[t0]crop=960:1080:0:0,scale=960:1080,setsar=1[l0]",
    "[l0]format=yuv420p,tpad=stop=-1:stop_mode=clone,trim=end_frame=38,setpts=PTS-STARTPTS[v]",
    "[0:a:0]asetpts=PTS-STARTPTS,aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,atempo=2,apad,atrim=duration=1.267[a]",
  ].join(";"))
  assert.ok(trimmed.includes("libx264") && trimmed.includes("[a]") && trimmed.at(-1) === "output.mp4")
  assert.ok(!editArgs(edit({ audio: null }), hd, "/in/a.mp4", "o.mp4").includes("[a]"))

  const copied = editArgs(edit({ cut: "keyframe", range: { start: 2, end: 5 } }), hd, "/in/a.mp4", "output.mp4")
  assert.deepEqual(copied, ["-ss", "2.000", "-t", "3.000", "-i", "/in/a.mp4", "-map_metadata", "-1", "-map", "0:v:0", "-c:v", "copy", "-map", "0:a:0", "-c:a", "copy", "-avoid_negative_ts", "make_zero", "-movflags", "+faststart", "output.mp4"])

  const joined = concatArgs(concat({ container: "webm", video: { codec: "vp9" }, audio: { codec: "opus" } }), [hd, silentClip], ["/in/clip0.mp4", "/in/clip1.webm"], "output.webm")
  assert.deepEqual(joined.slice(0, 12), ["-ss", "0.000", "-t", "10.000", "-i", "/in/clip0.mp4", "-ss", "0.000", "-t", "4.000", "-i", "/in/clip1.webm"])
  const joinedGraph = joined[joined.indexOf("-filter_complex") + 1]
  assert.match(joinedGraph, /\[1:v:0\]setpts=PTS-STARTPTS,fps=30\[t1\];\[t1\]crop=640:480:0:0,scale=960:720,pad=1280:720:160:0:color=0x000000,setsar=1\[l1\]/)
  assert.match(joinedGraph, /anullsrc=r=48000:cl=stereo,aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,atrim=duration=4\.000\[a1\]/)
  assert.ok(joinedGraph.endsWith("[v0][a0][v1][a1]concat=n=2:v=1:a=1[v][a]"))
  assert.ok(joined.includes("libvpx-vp9") && joined.includes("libopus"))
  const mute = concatArgs(concat({ audio: null }), [hd, hd], ["/in/a", "/in/b"], "o.mp4")
  assert.ok(mute[mute.indexOf("-filter_complex") + 1].endsWith("[v0][v1]concat=n=2:v=1:a=0[v]"))
  assert.ok(mute.includes("-an"))
})

/* ------------------------------------------------------------ audio */

const sine = (frequency: number, seconds: number, rate: number) => Float32Array.from({ length: Math.round(seconds * rate) }, (_, index) => Math.sin((2 * Math.PI * frequency * index) / rate) * 0.5)

/** Pushes audio through in uneven pieces, as decoded samples arrive, then flushes. */
function stream(processor: { push(planes: Float32Array[]): Float32Array[]; flush(): Float32Array[] }, planes: Float32Array[]) {
  const pieces: Float32Array[][] = []
  for (let from = 0, size = 1000; from < planes[0].length; from += size, size = size === 1000 ? 1777 : 1000) pieces.push(processor.push(planes.map((plane) => plane.subarray(from, from + size))))
  pieces.push(processor.flush())
  return pieces[0].map((_, channel) => {
    const out = new Float32Array(pieces.reduce((sum, piece) => sum + piece[channel].length, 0))
    let at = 0
    for (const piece of pieces) { out.set(piece[channel], at); at += piece[channel].length }
    return out
  })
}

/** Frequency from upward zero crossings over the middle of the signal (away from the edges). */
function frequency(signal: Float32Array, rate: number) {
  const from = Math.floor(signal.length * 0.2)
  const to = Math.floor(signal.length * 0.8)
  let crossings = 0
  for (let index = from + 1; index < to; index++) if (signal[index - 1] < 0 && signal[index] >= 0) crossings++
  return crossings / ((to - from) / rate)
}

const rms = (signal: Float32Array, from = 0.2, to = 0.8) => {
  const a = Math.floor(signal.length * from)
  const b = Math.floor(signal.length * to)
  let sum = 0
  for (let index = a; index < b; index++) sum += signal[index] ** 2
  return Math.sqrt(sum / (b - a))
}

test("time-stretch keeps the pitch and changes the length, streamed in pieces", () => {
  const rate = 48_000
  const tone = sine(440, 2, rate)
  for (const tempo of [2, 0.5, 1.5, 4, 0.25]) {
    const [left, right] = stream(new TimeStretcher(2, rate, tempo), [tone, tone])
    assert.equal(left.length, Math.round(tone.length / tempo), `length at ${tempo}×`)
    assert.ok(Math.abs(frequency(left, rate) - 440) < 6, `pitch at ${tempo}×: ${frequency(left, rate)}`)
    // No dips where frames overlap: the level holds (a 0.5 sine has RMS 0.354).
    assert.ok(Math.abs(rms(left) - 0.354) < 0.03, `level at ${tempo}×: ${rms(left)}`)
    assert.deepEqual(left, right)
  }
  // 1× passes audio straight through.
  const [same] = stream(new TimeStretcher(1, rate, 1), [tone])
  assert.deepEqual(same, tone)
})

test("PCM conversion: mono to stereo, 44.1 to 48 kHz, same pitch and the right length", () => {
  const tone = sine(1000, 1, 44_100)
  const [left, right] = stream(new PcmConverter(44_100, 48_000, 2), [tone])
  assert.equal(left.length, 48_000)
  assert.deepEqual(left, right)
  assert.ok(Math.abs(frequency(left, 48_000) - 1000) < 3)
  assert.ok(Math.abs(rms(left) - 0.354) < 0.01)
  // Same rate: only the channels change.
  const stereo = [sine(200, 0.1, 48_000), sine(300, 0.1, 48_000), sine(400, 0.1, 48_000)]
  const kept = stream(new PcmConverter(48_000, 48_000, 2), stereo)
  assert.deepEqual(kept, stereo.slice(0, 2))
})
