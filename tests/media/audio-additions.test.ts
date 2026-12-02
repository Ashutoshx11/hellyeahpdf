import assert from "node:assert/strict"
import { test } from "node:test"

import { audioEncoderArgs, outputFile, reshapeArgs, transcodeArgs } from "../../lib/media/model/ffmpeg-args.ts"
import { AUDIO_ACCEPT, CONTAINER } from "../../lib/media/model/formats.ts"
import { choosePath, reshapesAudio } from "../../lib/media/model/paths.ts"
import type { MediaCapabilities, MediaJob, MediaProbe } from "../../lib/media/model/types.ts"

// The Audio Studio's additions to the engine: OGG and FLAC out, and a new rate, channel count or level on the way.

const chrome: MediaCapabilities = { webcodecs: true, videoEncode: ["avc", "vp9"], audioEncode: ["opus"], aacFallback: true, webassembly: true }
const flacFile: MediaProbe = { container: "flac", mimeType: "audio/flac", duration: 60, size: 20_000_000, bitrate: 2_600_000, reader: "webcodecs", video: null, audio: { codec: "flac", channels: 2, sampleRate: 44_100, decodable: true } }
const audioOnly = (container: Extract<MediaJob, { kind: "transcode" }>["container"], audio: Extract<MediaJob, { kind: "transcode" }>["audio"]): Extract<MediaJob, { kind: "transcode" }> => ({ kind: "transcode", container, video: null, audio })

test("OGG (Opus) and FLAC are containers the engine writes", () => {
  assert.deepEqual(CONTAINER.ogg, { extension: "ogg", mime: "audio/ogg", label: "OGG", video: [], audio: ["opus"] })
  assert.deepEqual(CONTAINER.flac, { extension: "flac", mime: "audio/flac", label: "FLAC", video: [], audio: ["flac"] })
  assert.equal(outputFile("ogg"), "output.ogg")
  assert.equal(outputFile("flac"), "output.flac")
  assert.ok(AUDIO_ACCEPT.includes(".flac") && AUDIO_ACCEPT.includes(".mp4"), "audio tools take videos too, for their sound")
})

test("Opus in OGG runs on WebCodecs; FLAC, which no browser encodes, on ffmpeg", () => {
  assert.equal(choosePath(audioOnly("ogg", { codec: "opus", bitrate: 96_000 }), flacFile, chrome).path, "webcodecs")
  assert.deepEqual(choosePath(audioOnly("flac", { codec: "flac" }), { ...flacFile, audio: { ...flacFile.audio!, codec: "mp3" } }, chrome), { path: "ffmpeg", reason: "This browser can’t encode FLAC audio" })
  assert.equal(choosePath({ kind: "encode-audio", pcm: { sampleRate: 48_000, channels: [] }, container: "flac" }, flacFile, chrome).path, "ffmpeg")
  assert.equal(choosePath({ kind: "encode-audio", pcm: { sampleRate: 48_000, channels: [] }, container: "ogg" }, flacFile, chrome).path, "webcodecs")
  // Copying FLAC into FLAC needs no encoder, but a new rate does.
  assert.equal(choosePath(audioOnly("flac", { codec: "flac", copy: true }), flacFile, chrome).path, "webcodecs")
  assert.equal(choosePath(audioOnly("flac", { codec: "flac", copy: true, sampleRate: 22_050 }), flacFile, chrome).path, "ffmpeg")
})

test("a rate, channel count or level change means re-encoding, even into the same codec", () => {
  assert.equal(reshapesAudio({}), false)
  assert.equal(reshapesAudio({ sampleRate: 16_000 }), true)
  assert.equal(reshapesAudio({ channels: 1 }), true)
  assert.equal(reshapesAudio({ gain: -3 }), true)
  const mp3 = { ...flacFile, container: "mp3", audio: { ...flacFile.audio!, codec: "mp3" } }
  const copied = transcodeArgs(audioOnly("mp3", { codec: "mp3", copy: true }), mp3, "/in/a.mp3", "output.mp3")
  assert.ok(copied.join(" ").includes("-c:a copy"))
  const reshaped = transcodeArgs(audioOnly("mp3", { codec: "mp3", copy: true, bitrate: 96_000, sampleRate: 22_050, channels: 1, gain: 4.5 }), mp3, "/in/a.mp3", "output.mp3")
  assert.deepEqual(reshaped.slice(reshaped.indexOf("-c:a")), ["-c:a", "libmp3lame", "-b:a", "96k", "-ar", "22050", "-ac", "1", "-af", "volume=4.50dB", "output.mp3"])
})

test("ffmpeg's encoders: FLAC and WAV take no bitrate, Opus picks its own rate", () => {
  assert.deepEqual(audioEncoderArgs("flac"), ["-c:a", "flac"])
  assert.deepEqual(audioEncoderArgs("pcm-s16", 128_000), ["-c:a", "pcm_s16le"])
  assert.deepEqual(audioEncoderArgs("opus", 64_000), ["-c:a", "libopus", "-b:a", "64k"])
  assert.deepEqual(reshapeArgs({ codec: "opus", sampleRate: 44_100, channels: 2 }), ["-ac", "2"])
  assert.deepEqual(reshapeArgs({ codec: "aac", gain: -2 }), ["-af", "volume=-2.00dB"])
})
