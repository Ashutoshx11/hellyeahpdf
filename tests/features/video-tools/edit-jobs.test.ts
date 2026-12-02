import assert from "node:assert/strict"
import { test } from "node:test"

import { mergeJob, mergeName, mergeSize, MERGE_DEFAULTS, SOCIAL_DEFAULTS, SOCIAL_PRESETS, socialJob, socialLayout, socialWarnings, speedJob, SPEED_DEFAULTS, TRIM_DEFAULTS, trimCutAvailability, trimJob, trimLayout, trimSize } from "../../../features/video-tools/model/edit-jobs.ts"
import type { MediaProbe } from "../../../lib/media/model/types.ts"

const clip: MediaProbe = {
  container: "mp4", mimeType: "video/mp4", duration: 10, size: 10_000_000, bitrate: 8_000_000, reader: "webcodecs",
  video: { codec: "avc", width: 1920, height: 1080, fps: 30, rotation: 0, decodable: true },
  audio: { codec: "aac", channels: 2, sampleRate: 48_000, decodable: true },
}
const silent: MediaProbe = { ...clip, container: "webm", video: { ...clip.video!, codec: "vp9", width: 640, height: 480, fps: 24 }, audio: null }

test("trim jobs: crop, turn and flip become a layout; a plain cut has none and may copy keyframes", () => {
  assert.equal(trimLayout(clip, undefined, TRIM_DEFAULTS), undefined)
  assert.equal(trimLayout(clip, { x: 0, y: 0, width: 1920, height: 1080 }, TRIM_DEFAULTS), undefined)
  assert.deepEqual(trimSize(clip, { x: 10, y: 10, width: 801, height: 451 }, { ...TRIM_DEFAULTS, rotate: 90 }), { width: 450, height: 800 })
  assert.deepEqual(trimCutAvailability(clip, undefined, TRIM_DEFAULTS), { ok: true })
  assert.equal(trimCutAvailability(clip, undefined, { ...TRIM_DEFAULTS, flipH: true }).ok, false)

  const exact = trimJob(TRIM_DEFAULTS, clip, { start: 1, end: 4 }, { x: 0, y: 0, width: 960, height: 540 }, "holiday.mov")
  assert.ok("job" in exact && exact.job.kind === "edit")
  assert.equal(exact.name, "holiday-trimmed.mp4")
  assert.deepEqual(exact.job.range, { start: 1, end: 4 })
  assert.equal(exact.job.cut, "exact")
  assert.deepEqual([exact.job.layout?.width, exact.job.layout?.height], [960, 540])
  assert.equal(exact.job.audio?.codec, "aac")

  const fast = trimJob({ ...TRIM_DEFAULTS, cut: "keyframe" }, clip, { start: 1, end: 4 }, undefined, "holiday.mp4")
  assert.ok("job" in fast && fast.job.kind === "edit" && fast.job.cut === "keyframe" && !fast.job.layout)
  assert.match((trimJob({ ...TRIM_DEFAULTS, cut: "keyframe", format: "webm" }, clip, undefined, undefined, "a.mp4") as { error: string }).error, /Choose “Exact” instead/)
  assert.equal((trimJob(TRIM_DEFAULTS, { ...clip, video: null }, undefined, undefined, "a.mp4") as { error: string }).error, "This file has no video track.")
})

test("speed jobs: the speed is clamped, muting drops the sound, the name says the speed", () => {
  const job = speedJob(SPEED_DEFAULTS, clip, "run.mp4")
  assert.ok("job" in job && job.job.kind === "edit")
  assert.equal(job.job.speed, 2)
  assert.equal(job.name, "run-2x.mp4")
  assert.equal(job.job.audio?.codec, "aac")
  const muted = speedJob({ speed: 9, audio: "mute", format: "webm" }, clip, "run.mp4")
  assert.ok("job" in muted && muted.job.kind === "edit")
  assert.equal(muted.job.speed, 4)
  assert.equal(muted.job.audio, null)
  assert.equal(muted.job.video.codec, "vp9")
  assert.equal(muted.name, "run-4x.webm")
})

test("social formats: presets, crop around a focus or fit on a pad, and warnings that state each platform's limit", () => {
  assert.deepEqual([SOCIAL_PRESETS.reel.width, SOCIAL_PRESETS.reel.height], [1080, 1920])
  assert.deepEqual([SOCIAL_PRESETS.portrait.width, SOCIAL_PRESETS.portrait.height], [1080, 1350])
  assert.deepEqual([SOCIAL_PRESETS.square.width, SOCIAL_PRESETS.square.height], [1080, 1080])
  assert.deepEqual([SOCIAL_PRESETS.youtube.width, SOCIAL_PRESETS.youtube.height], [1920, 1080])
  assert.deepEqual(socialLayout(SOCIAL_DEFAULTS, { x: 0.2, y: 0.5 }), { width: 1080, height: 1920, fit: "cover", focus: { x: 0.2, y: 0.5 } })
  assert.deepEqual(socialLayout({ ...SOCIAL_DEFAULTS, fit: "blur" }, undefined).pad, { kind: "blur" })
  assert.deepEqual(socialLayout({ ...SOCIAL_DEFAULTS, fit: "color", color: "#123456" }, undefined).pad, { kind: "color", color: "#123456" })
  const job = socialJob({ ...SOCIAL_DEFAULTS, preset: "x" }, clip, undefined, "talk.mp4")
  assert.ok("job" in job && job.job.kind === "edit")
  assert.equal(job.name, "talk-x.mp4")
  assert.deepEqual([job.job.layout?.width, job.job.layout?.height], [1280, 720])

  assert.deepEqual(socialWarnings("reel", 30, 50 * 1024 * 1024), [])
  assert.deepEqual(socialWarnings("reel", 90, 50 * 1024 * 1024), ["Instagram Stories takes videos up to 1:00; this one is 1:30."])
  assert.deepEqual(socialWarnings("x", 150, 600 * 1024 * 1024), [
    "X (without Premium) takes videos up to 2:20; this one is 2:30.",
    "X (without Premium) takes files up to 512 MB; this one will be about 600 MB.",
  ])
  assert.deepEqual(socialWarnings("youtube", 16 * 60, 1e9), ["YouTube (accounts not yet verified) takes videos up to 15:00; this one is 16:00."])
})

test("merge jobs: at least two clips, the first clip's size or a preset, sound when any clip has it", () => {
  const a = { file: new File([], "a.mp4"), probe: clip }
  const b = { file: new File([], "b.webm"), probe: silent }
  assert.deepEqual(mergeJob(MERGE_DEFAULTS, [a]), { error: "Add at least two videos to merge." })
  const joined = mergeJob(MERGE_DEFAULTS, [b, a])
  assert.ok("job" in joined)
  assert.deepEqual([joined.job.width, joined.job.height, joined.job.fps, joined.job.fit], [640, 480, 30, "contain"])
  assert.equal(joined.job.audio?.codec, "aac")
  assert.equal(joined.seconds, 20)
  assert.deepEqual(mergeSize({ ...MERGE_DEFAULTS, size: "vertical" }, clip), { width: 1080, height: 1920 })
  const quiet = mergeJob({ ...MERGE_DEFAULTS, format: "webm" }, [b, b])
  assert.ok("job" in quiet && quiet.job.audio === null && quiet.job.video.codec === "vp9")
  assert.equal(mergeName([b, a], "mp4"), "b-merged.mp4")
  assert.match((mergeJob(MERGE_DEFAULTS, [a, { file: new File([], "c.mp3"), probe: { ...clip, video: null } }]) as { error: string }).error, /c\.mp3 has no video track/)
})
