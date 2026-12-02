import assert from "node:assert/strict"
import { test } from "node:test"

import type { MediaCapabilities, MediaProbe } from "../../../lib/media/model/types.ts"
import { audioJob, COMPRESS_DEFAULTS, compressContainer, compressJob, convertJob, formatPath, frameName, frameTimes, FRAMES_DEFAULTS, GIF_DEFAULTS, gifJob, gifRange } from "../../../features/video-tools/model/jobs.ts"

const caps: MediaCapabilities = { webcodecs: true, videoEncode: ["avc", "vp9"], audioEncode: ["opus"], aacFallback: true, webassembly: true }
const clip: MediaProbe = {
  container: "mov", mimeType: "video/quicktime", duration: 20, size: 40 * 1024 * 1024, bitrate: 16_000_000, reader: "webcodecs",
  video: { codec: "avc", width: 1920, height: 1080, fps: 30, rotation: 0, decodable: true },
  audio: { codec: "aac", channels: 2, sampleRate: 48_000, decodable: true },
}

test("compress: MP4 out (WebM stays WebM), preset bitrates, resolution caps and audio removal", () => {
  assert.equal(compressContainer(clip, caps), "mp4")
  assert.equal(compressContainer({ ...clip, container: "webm" }, caps), "webm")
  assert.equal(compressContainer(clip, { ...caps, videoEncode: ["vp9"] }), "webm", "no H.264 encoder: WebM rather than slow ffmpeg")
  const planned = compressJob({ ...COMPRESS_DEFAULTS, resolution: "720", removeAudio: true }, clip, caps, "trip.mov")
  assert.ok(!("error" in planned))
  if ("error" in planned || planned.job.kind !== "transcode") return
  assert.equal(planned.name, "trip-compressed.mp4")
  assert.equal(planned.job.audio, null)
  assert.equal(planned.job.video?.maxShortSide, 720)
  assert.equal(planned.job.video?.bitrate, Math.round(1280 * 720 * 30 * 0.07))
  const sized = compressJob({ ...COMPRESS_DEFAULTS, mode: "size", targetMb: 8 }, clip, caps, "trip.mov")
  assert.ok(!("error" in sized) && sized.job.kind === "transcode" && sized.job.audio?.codec === "aac")
  assert.match((compressJob({ ...COMPRESS_DEFAULTS, mode: "size", targetMb: 50 }, clip, caps, "trip.mov") as { error: string }).error, /already 40\.0 MB, under the 50 MB target/)
  assert.match((compressJob({ ...COMPRESS_DEFAULTS, mode: "size", targetMb: 0.1 }, clip, caps, "trip.mov") as { error: string }).error, /Too small/)
})

test("convert copies streams that are already right and names the result by its format", () => {
  const planned = convertJob({ format: "mp4" }, clip, "holiday.MOV")
  assert.ok(!("error" in planned) && planned.job.kind === "transcode")
  if ("error" in planned || planned.job.kind !== "transcode") return
  assert.equal(planned.name, "holiday.mp4")
  assert.equal(planned.job.video?.copy, true)
  assert.equal(planned.job.audio?.copy, true)
  assert.equal((convertJob({ format: "mp4" }, clip, "a.mp4") as { name: string }).name, "a-converted.mp4")
  assert.equal((convertJob({ format: "webm" }, { ...clip, audio: null }, "a.mp4") as { job: { audio: unknown } }).job.audio, null)
})

test("extract audio keeps the original sound when it can, and only applies a range that isn't the whole file", () => {
  const m4a = audioJob({ format: "m4a", bitrate: 192_000 }, clip, undefined, "talk.mov")
  assert.ok(!("error" in m4a) && m4a.job.kind === "transcode")
  if ("error" in m4a || m4a.job.kind !== "transcode") return
  assert.deepEqual([m4a.name, m4a.job.video, m4a.job.audio?.copy, m4a.job.range], ["talk.m4a", null, true, undefined])
  const part = audioJob({ format: "wav", bitrate: 192_000 }, clip, { start: 2, end: 4 }, "talk.mov") as { job: { range: unknown; audio: { copy: boolean } } }
  assert.deepEqual(part.job.range, { start: 2, end: 4 })
  assert.equal(part.job.audio.copy, false)
  assert.equal((audioJob({ format: "weba", bitrate: 128_000 }, clip, undefined, "talk.webm") as { name: string }).name, "talk-audio.webm", "never shadows the source")
  assert.deepEqual(audioJob({ format: "mp3", bitrate: 128_000 }, { ...clip, audio: null }, undefined, "x.mp4"), { error: "This video has no sound to extract." })
})

test("GIFs default to the first five seconds; frames follow the mode and name themselves by time", () => {
  assert.deepEqual(gifRange(undefined, 20), { start: 0, end: 5 })
  assert.deepEqual(gifRange({ start: 18 }, 20), { start: 18, end: 20 })
  const gif = gifJob(GIF_DEFAULTS, clip, undefined, "cat.mov")
  assert.ok(!("error" in gif) && gif.name === "cat.gif" && gif.job.kind === "gif" && gif.job.plan.timestamps.length === 60 && gif.job.plan.width === 480)
  assert.deepEqual(frameTimes({ ...FRAMES_DEFAULTS, mode: "interval", interval: 5 }, 20), [0, 5, 10, 15])
  assert.deepEqual(frameTimes({ ...FRAMES_DEFAULTS, mode: "count", count: 2 }, 20), [5, 15])
  assert.deepEqual(frameTimes({ ...FRAMES_DEFAULTS, mode: "single" }, 20, 25), [19.99], "a scrubber past the end takes the last frame")
  assert.equal(frameName("clip.mp4", 75.25, "jpeg"), "clip-01m15.250s.jpg")
})

test("the engine note says which path each format takes here", () => {
  assert.equal(formatPath("webm", caps).path, "webcodecs")
  assert.match(formatPath("mp4", caps).reason, /AAC audio is encoded in WebAssembly/)
  assert.equal(formatPath("mp3", caps, { withVideo: false }).path, "ffmpeg")
  assert.equal(formatPath("mp4", { ...caps, webcodecs: false, webassembly: false }).path, null)
})
