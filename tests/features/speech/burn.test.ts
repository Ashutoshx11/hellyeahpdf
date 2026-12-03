import assert from "node:assert/strict"
import { test } from "node:test"

import { burnedName, burnJob } from "../../../lib/speech/model/burn.ts"
import { DEFAULT_CAPTION_STYLE } from "../../../lib/media/model/captions.ts"
import type { MediaProbe } from "../../../lib/media/model/types.ts"

const probe: MediaProbe = {
  container: "mp4", mimeType: "video/mp4", duration: 10, size: 5_000_000, bitrate: 4_128_000, reader: "webcodecs",
  video: { codec: "avc", width: 1280, height: 720, fps: 30, rotation: 0, decodable: true },
  audio: { codec: "aac", channels: 2, sampleRate: 48_000, decodable: true },
}

const cues = [
  { start: 4, end: 5, text: "later" },
  { start: 0.5, end: 2, text: "And so my fellow Americans, ask not" },
  { start: 6, end: 7, text: "   " },
]

test("a burn job re-encodes the whole video exactly, with the cues wrapped as in the preview", () => {
  const job = burnJob(cues, 20, { ...DEFAULT_CAPTION_STYLE, color: "#FFEB3B", position: "top" }, "mp4", probe)
  assert.equal(job.kind, "edit")
  assert.equal(job.container, "mp4")
  assert.equal(job.cut, "exact")
  assert.equal(job.range, undefined)
  assert.equal(job.layout, undefined)
  assert.equal(job.video.codec, "avc")
  assert.deepEqual(job.audio, { codec: "aac", bitrate: 160_000 })
  // Wrapped at 20 characters, sorted, blank cues dropped; the style is cleaned.
  assert.deepEqual(job.overlay, {
    kind: "captions",
    cues: [{ start: 0.5, end: 2, text: "And so my fellow\nAmericans, ask not" }, { start: 4, end: 5, text: "later" }],
    style: { ...DEFAULT_CAPTION_STYLE, color: "#ffeb3b", position: "top" },
  })
})

test("a burn job's bitrate is high quality but never above the source's; WebM uses VP9 and Opus; silent videos stay silent", () => {
  // "High" at 1280×720, 30 fps: 0.11 bits a pixel a frame.
  assert.equal(burnJob(cues, 42, DEFAULT_CAPTION_STYLE, "mp4", probe).video.bitrate, 3_041_280)
  // A leaner source (1 Mb/s of video, the total less 128 kb/s for sound) keeps its own rate, not 85% of it.
  assert.equal(burnJob(cues, 42, DEFAULT_CAPTION_STYLE, "mp4", { ...probe, bitrate: 1_128_000 }).video.bitrate, 1_000_000)
  assert.equal(burnJob(cues, 42, DEFAULT_CAPTION_STYLE, "mp4", { ...probe, bitrate: 0 }).video.bitrate, 3_041_280)
  const webm = burnJob(cues, 42, DEFAULT_CAPTION_STYLE, "webm", { ...probe, audio: null })
  assert.equal(webm.video.codec, "vp9")
  assert.equal(webm.audio, null)
  assert.throws(() => burnJob(cues, 42, DEFAULT_CAPTION_STYLE, "mp4", { ...probe, video: null }), /no video track/)
})

test("burned files are named after the source", () => {
  assert.equal(burnedName("talk.final.mov", "mp4"), "talk.final-captioned.mp4")
  assert.equal(burnedName("clip", "webm"), "clip-captioned.webm")
  assert.equal(burnedName(".mp4", "mp4"), "video-captioned.mp4")
})
