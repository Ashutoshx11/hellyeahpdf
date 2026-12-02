import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

import { FFMPEG_CORE_VERSION } from "../../lib/media/assets.ts"
import { estimateBytes, presetVideoBitrate, scaledSize, sourceVideoBitrate, targetSizeBitrates, vp9Crf, x264Crf } from "../../lib/media/model/bitrate.ts"
import { ChunkWriter } from "../../lib/media/model/blob-writer.ts"
import { MediaReadError } from "../../lib/media/model/errors.ts"
import { frameArgs, gifArgs, parseProbeLog, parseProgressTime, transcodeArgs } from "../../lib/media/model/ffmpeg-args.ts"
import { formatTime, outputName, sizeChange, uniqueNames } from "../../lib/media/model/formats.ts"
import { choosePath, sizeLimitError, SIZE_LIMIT } from "../../lib/media/model/paths.ts"
import { sniffFfmpegContainer } from "../../lib/media/model/sniff.ts"
import { clampRange, estimateGifBytes, evenlySpaced, everyInterval, frameCount, gifDelays, MAX_FRAMES, planGif } from "../../lib/media/model/timing.ts"
import type { MediaCapabilities, MediaJob, MediaProbe } from "../../lib/media/model/types.ts"

const chrome: MediaCapabilities = { webcodecs: true, videoEncode: ["avc", "vp9"], audioEncode: ["aac", "opus"], aacFallback: true, webassembly: true }
// Chromium on Linux and Firefox: no AAC encoder of their own.
const noAac: MediaCapabilities = { ...chrome, audioEncode: ["opus"] }
const noWebCodecs: MediaCapabilities = { webcodecs: false, videoEncode: [], audioEncode: [], aacFallback: false, webassembly: true }

const mp4: MediaProbe = {
  container: "mp4", mimeType: "video/mp4", duration: 10, size: 10_000_000, bitrate: 8_000_000, reader: "webcodecs",
  video: { codec: "avc", width: 1920, height: 1080, fps: 30, rotation: 0, decodable: true },
  audio: { codec: "aac", channels: 2, sampleRate: 48_000, decodable: true },
}
const avi: MediaProbe = { ...mp4, container: "avi", reader: "ffmpeg", video: { ...mp4.video!, codec: "mpeg4", decodable: false }, audio: { ...mp4.audio!, codec: "pcm_u8", decodable: false } }

const transcode = (change: Partial<Extract<MediaJob, { kind: "transcode" }>> = {}): MediaJob => ({ kind: "transcode", container: "mp4", video: { codec: "avc", quality: 0.7 }, audio: { codec: "aac", bitrate: 128_000 }, ...change })

test("path selection prefers WebCodecs and falls back to ffmpeg with a reason", () => {
  assert.deepEqual(choosePath(transcode(), mp4, chrome), { path: "webcodecs", reason: "" })
  // AAC without a native encoder still runs on WebCodecs, through the WebAssembly AAC encoder.
  assert.equal(choosePath(transcode(), mp4, noAac).path, "webcodecs")
  assert.deepEqual(choosePath(transcode(), mp4, { ...noAac, aacFallback: false }), { path: "ffmpeg", reason: "This browser can’t encode AAC audio" })
  assert.deepEqual(choosePath(transcode(), avi, chrome), { path: "ffmpeg", reason: "AVI files are read with ffmpeg" })
  assert.deepEqual(choosePath(transcode({ container: "mp3", video: null, audio: { codec: "mp3" } }), mp4, chrome), { path: "ffmpeg", reason: "MP3 is encoded with ffmpeg" })
  assert.equal(choosePath(transcode(), mp4, noWebCodecs).path, "ffmpeg")
  assert.deepEqual(choosePath(transcode(), mp4, { ...chrome, videoEncode: ["vp9"] }), { path: "ffmpeg", reason: "This browser can’t encode H.264 video" })
  const hevc = { ...mp4, video: { ...mp4.video!, codec: "hevc", decodable: false } }
  assert.deepEqual(choosePath({ kind: "frames", timestamps: [1], format: "png", quality: 1 }, hevc, chrome), { path: "ffmpeg", reason: "This browser can’t decode HEVC video" })
  // Copying audio needs no decoder or encoder for it.
  const undecodableAudio = { ...mp4, audio: { ...mp4.audio!, decodable: false } }
  assert.equal(choosePath(transcode({ audio: { codec: "aac", copy: true } }), undecodableAudio, { ...noAac, aacFallback: false }).path, "webcodecs")
  assert.equal(choosePath(transcode({ audio: { codec: "aac" } }), undecodableAudio, chrome).path, "ffmpeg")
})

test("path selection refuses what no engine can do, in words", () => {
  const silent = { ...mp4, audio: null }
  assert.deepEqual(choosePath(transcode({ video: null, container: "m4a" }), silent, chrome), { path: null, reason: "This file has no audio track." })
  assert.deepEqual(choosePath({ kind: "gif", plan: planGif({ start: 0, end: 1, fps: 10, width: 320, loop: true }, { width: 640, height: 360, duration: 2 }) as never }, { ...mp4, video: null }, chrome).path, null)
  const noWasm = { ...noWebCodecs, webassembly: false }
  assert.equal(choosePath(transcode(), mp4, noWasm).path, null)
  assert.match(choosePath(transcode(), mp4, noWasm).reason, /can’t run the WebAssembly fallback/)
  assert.equal(choosePath({ kind: "encode-audio", pcm: { sampleRate: 48_000, channels: [] }, container: "wav" }, mp4, noWebCodecs).path, "webcodecs", "WAV needs no encoder")
  assert.equal(choosePath({ kind: "encode-audio", pcm: { sampleRate: 48_000, channels: [] }, container: "mp3" }, mp4, chrome).path, "ffmpeg")
})

test("size limits per engine", () => {
  assert.equal(sizeLimitError(SIZE_LIMIT.webcodecs, "webcodecs"), null)
  assert.match(sizeLimitError(SIZE_LIMIT.webcodecs + 1, "webcodecs")!, /too big to process in a browser tab \(up to 2 GB\)/)
  assert.match(sizeLimitError(SIZE_LIMIT.ffmpeg + 1, "ffmpeg")!, /compatibility engine \(up to 1 GB/)
  assert.ok(SIZE_LIMIT.ffmpeg < SIZE_LIMIT.webcodecs)
})

test("scaling caps the shorter side, never upscales, and keeps sides even", () => {
  assert.deepEqual(scaledSize({ width: 1920, height: 1080 }, 720), { width: 1280, height: 720 })
  assert.deepEqual(scaledSize({ width: 1080, height: 1920 }, 720), { width: 720, height: 1280 }, "portrait: 720p means 720 wide")
  assert.deepEqual(scaledSize({ width: 1280, height: 720 }, 480), { width: 854, height: 480 })
  assert.deepEqual(scaledSize({ width: 640, height: 360 }, 1080), { width: 640, height: 360 })
  assert.deepEqual(scaledSize({ width: 641, height: 361 }), { width: 642, height: 362 })
})

test("bitrate maths: presets, the source's own rate as a ceiling, and target sizes", () => {
  const hd = { width: 1280, height: 720 }
  assert.equal(presetVideoBitrate("balanced", hd, 30), Math.round(1280 * 720 * 30 * 0.07))
  assert.ok(presetVideoBitrate("smaller", hd, 30) < presetVideoBitrate("balanced", hd, 30))
  assert.ok(presetVideoBitrate("balanced", hd, 30) < presetVideoBitrate("high", hd, 30))
  // Never more than 85% of what the file already spends on video, never below 100 kb/s.
  assert.equal(presetVideoBitrate("high", hd, 30, 1_000_000), 850_000)
  assert.equal(presetVideoBitrate("smaller", { width: 160, height: 90 }, 15), 100_000)
  assert.equal(sourceVideoBitrate(1_128_000, true), 1_000_000)

  const plan = targetSizeBitrates(10 * 1024 * 1024, 60, 96_000)
  assert.ok(!("error" in plan))
  if (!("error" in plan)) {
    assert.equal(plan.audio, 96_000)
    const bytes = estimateBytes(plan.video, plan.audio, 60)
    assert.ok(bytes <= 10 * 1024 * 1024 && bytes > 9.9 * 1024 * 1024, `${bytes}`)
  }
  // Audio gives way when the budget is tight.
  const tight = targetSizeBitrates(1024 * 1024, 30, 128_000)
  assert.ok(!("error" in tight) && tight.audio < 128_000 && tight.audio >= 32_000)
  const impossible = targetSizeBitrates(100 * 1024, 600, 96_000)
  assert.ok("error" in impossible)
  if ("error" in impossible) assert.match(impossible.error, /smallest that works is about 9\.\d MB/)
  assert.equal(x264Crf(1), 18)
  assert.equal(x264Crf(0), 35)
  assert.equal(vp9Crf(0.5), 35)
})

test("frame timestamps: every N seconds, N evenly spaced (centred in their slices), capped", () => {
  assert.deepEqual(everyInterval(1, { start: 0, end: 3.5 }), [0, 1, 2, 3])
  assert.deepEqual(everyInterval(0.5, { start: 1, end: 2 }), [1, 1.5])
  assert.equal(everyInterval(0.01, { start: 0, end: 3600 }).length, MAX_FRAMES)
  assert.deepEqual(evenlySpaced(4, { start: 0, end: 2 }), [0.25, 0.75, 1.25, 1.75])
  assert.deepEqual(evenlySpaced(1, { start: 0, end: 10 }), [5])
  assert.equal(evenlySpaced(10_000, { start: 0, end: 10 }).length, MAX_FRAMES)
  assert.equal(frameCount("single", 99, { start: 0, end: 10 }), 1)
  assert.equal(frameCount("interval", 2, { start: 0, end: 10 }), 5)
  assert.deepEqual(clampRange({ start: -3, end: 99 }, 10), { start: 0, end: 10 })
  assert.deepEqual(clampRange({ start: 9.99, end: 5 }, 10), { start: 9.9, end: 10 }, "start is pulled back to leave a clip")
  assert.deepEqual(clampRange(undefined, 0.05), { start: 0, end: 0.05 })
})

test("GIF option mapping: exact frames, real-time delays in hundredths, size, loop and limits", () => {
  const plan = planGif({ start: 0.5, end: 2.5, fps: 10, width: 320, loop: true }, { width: 640, height: 360, duration: 3 })
  assert.ok(!("error" in plan))
  if ("error" in plan) return
  assert.equal(plan.timestamps.length, 20)
  assert.deepEqual(plan.timestamps.slice(0, 3), [0.5, 0.6, 0.7])
  assert.deepEqual([plan.width, plan.height, plan.repeat], [320, 180, 0])
  assert.ok(plan.delays.every((delay) => delay === 100))
  // 15 fps can't be exact in hundredths; the error is carried so a second still lasts a second.
  const delays = gifDelays(15, 15)
  assert.deepEqual(delays.slice(0, 6), [70, 60, 70, 70, 60, 70])
  assert.equal(delays.reduce((sum, delay) => sum + delay, 0), 1000)
  assert.ok(gifDelays(5, 100).every((delay) => delay >= 20), "browsers slow down delays under 20 ms")
  const once = planGif({ start: 0, end: 1, fps: 10, width: 4000, loop: false }, { width: 640, height: 480, duration: 1 })
  assert.ok(!("error" in once) && once.repeat === -1 && once.width === 640 && once.height === 480, "never wider than the source")
  const long = planGif({ start: 0, end: 60, fps: 30, width: 480, loop: true }, { width: 1920, height: 1080, duration: 120 })
  assert.ok("error" in long && /1800 frames; a GIF can have up to 600/.test(long.error))
  assert.ok(estimateGifBytes(plan) > 320 * 180 * 20 * 0.2)
})

test("ffmpeg command lines for transcode, GIF and frames", () => {
  const compress = transcodeArgs({ kind: "transcode", container: "mp4", video: { codec: "avc", bitrate: 2_000_000, maxShortSide: 720 }, audio: { codec: "aac", bitrate: 96_000 }, range: { start: 2, end: 5 } }, mp4, "/in/input.mp4", "output.mp4")
  assert.deepEqual(compress, [
    "-ss", "2.000", "-i", "/in/input.mp4", "-t", "3.000", "-map_metadata", "-1",
    "-map", "0:v:0", "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-b:v", "2000k", "-maxrate", "3000k", "-bufsize", "4000k", "-vf", "scale=1280:720",
    "-map", "0:a:0", "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", "output.mp4",
  ])
  const remux = transcodeArgs({ kind: "transcode", container: "mp4", video: { codec: "avc", quality: 0.8, copy: true }, audio: { codec: "aac", copy: true } }, { ...mp4, video: { ...mp4.video!, codec: "h264" } }, "in.mov", "out.mp4")
  assert.ok(remux.join(" ").includes("-c:v copy") && remux.join(" ").includes("-c:a copy") && !remux.includes("-ss"))
  const mp3 = transcodeArgs({ kind: "transcode", container: "mp3", video: null, audio: { codec: "mp3", bitrate: 192_000 } }, mp4, "in", "out.mp3")
  assert.ok(mp3.includes("-vn") && mp3.includes("libmp3lame") && mp3.includes("192k"))
  const webm = transcodeArgs({ kind: "transcode", container: "webm", video: { codec: "vp9", quality: 0.5 }, audio: null }, mp4, "in", "out.webm")
  assert.ok(webm.includes("libvpx-vp9") && webm.includes("-an") && webm.join(" ").includes("-crf 35 -b:v 0"))
  const plan = planGif({ start: 1, end: 3, fps: 12, width: 480, loop: false }, { width: 1920, height: 1080, duration: 5 })
  if (!("error" in plan)) {
    const gif = gifArgs(plan, "in", "out.gif")
    assert.deepEqual(gif.slice(0, 6), ["-ss", "1.000", "-t", "2.000", "-i", "in"])
    assert.match(gif[7], /^fps=12,scale=480:270:flags=lanczos,split\[a\]\[b\];\[a\]palettegen/)
    assert.deepEqual(gif.slice(-3), ["-loop", "-1", "out.gif"])
  }
  assert.deepEqual(frameArgs(1.5, "in", "f.png"), ["-ss", "1.500", "-i", "in", "-frames:v", "1", "-f", "image2", "f.png"])
})

test("reading ffmpeg's description of a file", () => {
  const log = [
    "Input #0, avi, from '/in/input.avi':",
    "  Duration: 00:01:02.50, start: 0.000000, bitrate: 1234 kb/s",
    "  Stream #0:0: Video: mpeg4 (Simple Profile) (FMP4 / 0x34504D46), yuv420p, 320x240 [SAR 1:1 DAR 4:3], 1000 kb/s, 12 fps, 12 tbr, 12 tbn",
    "  Stream #0:1: Audio: pcm_u8 ([1][0][0][0] / 0x0001), 11025 Hz, mono, u8, 88 kb/s",
    "At least one output file must be specified",
  ].join("\n")
  const probe = parseProbeLog(log, 5_000_000, "avi")
  assert.equal(probe.container, "avi")
  assert.equal(probe.duration, 62.5)
  assert.equal(probe.bitrate, 1_234_000)
  assert.deepEqual(probe.video, { codec: "mpeg4", width: 320, height: 240, fps: 12, rotation: 0, decodable: false })
  assert.deepEqual(probe.audio, { codec: "pcm_u8", channels: 1, sampleRate: 11_025, decodable: false })
  assert.equal(probe.reader, "ffmpeg")

  const rotated = parseProbeLog([
    "Input #0, mov,mp4,m4a,3gp,3g2,mj2, from 'x.mov':",
    "  Duration: 00:00:05.00, start: 0.000000, bitrate: 900 kb/s",
    "  Stream #0:0[0x1](und): Video: h264 (High) (avc1 / 0x31637661), yuv420p(tv, bt709), 1920x1080, 800 kb/s, 29.97 fps, 29.97 tbr, 600 tbn (default)",
    "      displaymatrix: rotation of -90.00 degrees",
    "  Stream #0:1[0x2](und): Audio: aac (LC) (mp4a / 0x6134706D), 48000 Hz, 5.1, fltp, 384 kb/s (default)",
  ].join("\n"), 1, "mov")
  assert.equal(rotated.container, "mov")
  assert.deepEqual([rotated.video!.width, rotated.video!.height, rotated.video!.rotation, rotated.video!.fps], [1080, 1920, 90, 29.97])
  assert.equal(rotated.audio!.channels, 6)

  const coverArt = parseProbeLog("Input #0, mp3, from 'a.mp3':\n  Duration: 00:03:00.00, start: 0.0, bitrate: 320 kb/s\n  Stream #0:0: Audio: mp3, 44100 Hz, stereo, fltp, 320 kb/s\n  Stream #0:1: Video: mjpeg (Baseline), yuvj420p, 500x500, 90k tbr (attached pic)", 1)
  assert.equal(coverArt.video, null, "album art isn't a video")
  assert.throws(() => parseProbeLog("/in/x.mp4: Invalid data found when processing input", 1), MediaReadError)
  assert.equal(parseProgressTime("out_time=00:01:02.500000"), 62.5)
  assert.equal(parseProgressTime("frame=10 fps=0.0"), null)
})

test("containers worth handing to ffmpeg are recognised from their first bytes; other files aren't", () => {
  const bytes = (text: string, length = 400) => { const out = new Uint8Array(length); out.set([...text].map((char) => char.charCodeAt(0))); return out }
  assert.equal(sniffFfmpegContainer(bytes("RIFF\0\0\0\0AVI LIST")), "avi")
  assert.equal(sniffFfmpegContainer(bytes("FLV\x01")), "flv")
  assert.equal(sniffFfmpegContainer(bytes("\0\0\0\x18ftypqt  ")), "mov")
  const ts = new Uint8Array(400)
  ts[0] = 0x47
  ts[188] = 0x47
  assert.equal(sniffFfmpegContainer(ts), "ts")
  assert.equal(sniffFfmpegContainer(bytes("%PDF-1.7")), null)
  assert.equal(sniffFfmpegContainer(bytes("hello, this is just text")), null)
  assert.equal(sniffFfmpegContainer(new Uint8Array(4)), null)
})

test("the blob writer handles appends, gaps and patches over earlier bytes", () => {
  const writer = new ChunkWriter()
  writer.write(0, new Uint8Array([1, 2, 3, 4]))
  writer.write(4, new Uint8Array([5, 6]))
  writer.write(1, new Uint8Array([9, 9])) // a header patch across one chunk
  writer.write(3, new Uint8Array([7, 7, 7, 8])) // across a chunk boundary and past the end
  writer.write(9, new Uint8Array([1])) // a gap is zero-filled
  assert.equal(writer.size, 10)
  const flat = Uint8Array.from(writer.take().flatMap((part) => [...part]))
  assert.deepEqual([...flat], [1, 9, 9, 7, 7, 7, 8, 0, 0, 1])
  assert.equal(writer.size, 0)
})

test("names, sizes and times read the way people expect", () => {
  assert.equal(outputName("holiday.MOV", "", "mp4"), "holiday.mp4")
  assert.equal(outputName("clip.mp4", "compressed", "mp4"), "clip-compressed.mp4")
  assert.deepEqual(uniqueNames(["a.mp4", "A.mp4", "b.mp4"]), ["a.mp4", "A (2).mp4", "b.mp4"])
  assert.equal(sizeChange(100, 42), "−58%")
  assert.equal(formatTime(75.5), "1:15")
  assert.equal(formatTime(75.55, { tenths: true }), "1:15.5")
  assert.equal(formatTime(3725), "1:02:05")
})

test("the ffmpeg core URL is pinned to the installed package", () => {
  const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"))
  assert.equal(pkg.dependencies["@ffmpeg/core"], FFMPEG_CORE_VERSION)
  const config = readFileSync(new URL("../../next.config.ts", import.meta.url), "utf8")
  assert.match(config, /:engine\([^)]*\|ffmpeg[|)]/, "served with immutable caching")
})
