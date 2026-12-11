import assert from "node:assert/strict"
import { test } from "node:test"

import { clampLoops, loopJob, MAX_LOOPS, reverseJob, REVERSE_DEFAULTS } from "../../../features/video-tools/model/edit-jobs.ts"
import { muteJob } from "../../../features/video-tools/model/jobs.ts"
import { editArgs } from "../../../lib/media/model/edit-ffmpeg.ts"
import type { ConcatJob, EditJob } from "../../../lib/media/model/edit-types.ts"
import { parseProbeLog } from "../../../lib/media/model/ffmpeg-args.ts"
import { sniffFfmpegContainer } from "../../../lib/media/model/sniff.ts"
import type { MediaCapabilities, MediaProbe } from "../../../lib/media/model/types.ts"
import { chooseEditPath, ffmpegReverseError, reverseIntraBitrate, reverseLengthError } from "../../../lib/media/model/video-edit.ts"

const clip: MediaProbe = {
  container: "mp4", mimeType: "video/mp4", duration: 10, size: 10_000_000, bitrate: 8_000_000, reader: "webcodecs",
  video: { codec: "avc", width: 1920, height: 1080, fps: 30, rotation: 0, decodable: true },
  audio: { codec: "aac", channels: 2, sampleRate: 48_000, decodable: true },
}
const webm: MediaProbe = { ...clip, container: "webm", video: { ...clip.video!, codec: "vp9" }, audio: { ...clip.audio!, codec: "opus" } }
const silent: MediaProbe = { ...clip, audio: null }
const caps: MediaCapabilities = { webcodecs: true, videoEncode: ["avc", "vp9"], audioEncode: ["aac", "opus"], aacFallback: false, webassembly: true }
const file = (name: string) => Object.assign(new Blob(["x"]), { name, lastModified: 0, webkitRelativePath: "" }) as unknown as File

test("mute: drops the sound and copies the picture, keeping WebM as WebM", () => {
  const mp4 = muteJob(clip, "trip.mov")
  assert.ok("job" in mp4)
  assert.deepEqual(mp4.job, { kind: "transcode", container: "mp4", video: { codec: "avc", quality: 0.8, copy: true }, audio: null })
  assert.equal(mp4.name, "trip-muted.mp4")
  const kept = muteJob(webm, "clip.webm")
  assert.ok("job" in kept && kept.job.kind === "transcode" && kept.job.container === "webm" && kept.job.video?.codec === "vp9")
  assert.equal("job" in kept && kept.name, "clip-muted.webm")
  assert.deepEqual(muteJob(silent, "a.mp4"), { error: "This video has no sound already." })
  assert.deepEqual(muteJob({ ...clip, video: null }, "a.m4a"), { error: "This file has no video track." })
})

test("reverse: an exact edit played backwards, with the sound reversed or left out", () => {
  const planned = reverseJob(REVERSE_DEFAULTS, clip, "jump.mp4")
  assert.ok("job" in planned)
  const job = planned.job as EditJob
  assert.equal(job.kind, "edit")
  assert.equal(job.reverse, true)
  assert.equal(job.cut, "exact")
  assert.deepEqual(job.audio?.codec, "aac")
  assert.equal(planned.name, "jump-reversed.mp4")
  const mute = reverseJob({ ...REVERSE_DEFAULTS, audio: "mute", format: "webm" }, clip, "jump.mp4")
  assert.ok("job" in mute && (mute.job as EditJob).audio === null && mute.name === "jump-reversed.webm")
  assert.equal(chooseEditPath({ ...job, cut: "keyframe" }, [clip], caps).path, null, "never a packet copy")
  assert.equal(chooseEditPath(job, [clip], caps).path, "webcodecs")
})

test("reverse: long clips are turned down with how long is possible at their size", () => {
  // 1080p30: the in-between file is about 18.7 Mbit/s, so 800 MB holds about 5½ minutes.
  assert.equal(reverseIntraBitrate({ width: 1920, height: 1080 }, 30), 18_662_400)
  assert.equal(reverseLengthError({ width: 1920, height: 1080 }, 30, 300), null)
  assert.match(reverseLengthError({ width: 1920, height: 1080 }, 30, 400)!, /up to about 342 s at 1920 × 1080/)
  const long = reverseJob(REVERSE_DEFAULTS, { ...clip, video: { ...clip.video!, width: 3840, height: 2160 }, duration: 120 }, "4k.mp4")
  assert.ok("error" in long && /Trim this one first/.test(long.error))
  // ffmpeg holds every frame: 10 s of 1080p is fine, a minute isn't.
  assert.equal(ffmpegReverseError(300, { width: 1920, height: 1080 }), null)
  assert.match(ffmpegReverseError(1800, { width: 1920, height: 1080 })!, /about 12 s/)
})

test("reverse on ffmpeg: reverse after retiming, areverse on the sound", () => {
  const planned = reverseJob(REVERSE_DEFAULTS, clip, "a.mp4")
  assert.ok("job" in planned)
  const graph = editArgs(planned.job as EditJob, clip, "/in/a.mp4", "output.mp4")[editArgs(planned.job as EditJob, clip, "/in/a.mp4", "output.mp4").indexOf("-filter_complex") + 1]
  assert.match(graph, /fps=30,reverse,setpts=PTS-STARTPTS\[t0\]/)
  assert.match(graph, /atrim=duration=10\.000,areverse\[a\]/)
  const forward = editArgs({ ...(planned.job as EditJob), reverse: false }, clip, "/in/a.mp4", "output.mp4").join(" ")
  assert.doesNotMatch(forward, /reverse/)
})

test("loop: the same clip joined N times at its own (even) size and rate, within the limits", () => {
  const source = file("wave.mp4")
  const odd: MediaProbe = { ...clip, duration: 4, video: { ...clip.video!, width: 481, height: 271, fps: 24 } }
  const planned = loopJob({ times: 3, format: "mp4" }, source, odd, "3x")
  assert.ok("job" in planned)
  const job = planned.job as ConcatJob
  assert.equal(job.kind, "concat")
  assert.equal(job.clips.length, 3)
  assert.ok(job.clips.every((one) => one.file === source))
  assert.deepEqual([job.width, job.height, job.fps], [480, 270, 24])
  assert.equal(planned.name, "wave-3x.mp4")
  assert.equal(clampLoops(0), 1)
  assert.equal(clampLoops(99), MAX_LOOPS)
  assert.equal(clampLoops(Number.NaN), 1)
  const tooLong = loopJob({ times: 20, format: "mp4" }, source, { ...clip, duration: 600 }, "20x")
  assert.ok("error" in tooLong && /choose fewer/.test(tooLong.error))
  const gif = loopJob({ times: 1, format: "webm" }, file("cat.gif"), { ...silent, reader: "ffmpeg", container: "gif" }, "")
  assert.ok("job" in gif && gif.name === "cat.webm" && (gif.job as ConcatJob).audio === null)
})

test("GIFs are recognised and read by ffmpeg as video", () => {
  const head = new Uint8Array(32)
  head.set([...Buffer.from("GIF89a")])
  assert.equal(sniffFfmpegContainer(head), "gif")
  const probe = parseProbeLog([
    "Input #0, gif, from '/in/cat.gif':",
    "  Duration: 00:00:02.40, start: 0.000000, bitrate: 1200 kb/s",
    "  Stream #0:0: Video: gif, bgra, 480x270, 10 fps, 10 tbr, 100 tbn",
  ].join("\n"), 360_000, "gif")
  assert.equal(probe.container, "gif")
  assert.equal(probe.mimeType, "image/gif")
  assert.equal(probe.duration, 2.4)
  assert.deepEqual([probe.video?.width, probe.video?.height, probe.video?.fps], [480, 270, 10])
  assert.equal(chooseEditPath(loopJobFor(probe).job, [probe], caps).path, "ffmpeg")
})

function loopJobFor(probe: MediaProbe) {
  const planned = loopJob({ times: 2, format: "mp4" }, file("cat.gif"), probe, "2x")
  if (!("job" in planned)) throw new Error(planned.error)
  return planned as { job: ConcatJob }
}
