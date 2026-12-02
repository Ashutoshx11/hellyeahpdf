import assert from "node:assert/strict"
import { test } from "node:test"

import {
  DENOISE_FORMATS, DENOISE_MAX_SECONDS, denoiseBitrate, denoisedName, denoiseMaxSeconds, keptChannels, resolveFormat, sourceFormat,
} from "../../../lib/speech/model/denoise-output.ts"

const close = (actual: Float32Array, expected: number[]) => {
  assert.equal(actual.length, expected.length)
  actual.forEach((value, index) => assert.ok(Math.abs(value - expected[index]) < 1e-6, `${index}: ${value} ≠ ${expected[index]}`))
}

test("mono and stereo are kept as they are; quad and 5.1 mix to stereo by the speaker rules; other layouts to mono", () => {
  const mono = [Float32Array.from([0.1, 0.2])]
  assert.equal(keptChannels(mono), mono)
  const stereo = [Float32Array.from([1, 0]), Float32Array.from([0, 1])]
  assert.equal(keptChannels(stereo), stereo)

  const [ql, qr] = keptChannels([Float32Array.from([1]), Float32Array.from([0.2]), Float32Array.from([0.5]), Float32Array.from([0.4])])
  close(ql, [0.75])
  close(qr, [0.3])

  // L, R, C, LFE, SL, SR: the LFE is dropped.
  const surround = [[0.1], [0.2], [0.4], [1], [0.3], [0.5]].map((values) => Float32Array.from(values))
  const [sl, sr] = keptChannels(surround)
  close(sl, [0.1 + Math.SQRT1_2 * (0.4 + 0.3)])
  close(sr, [0.2 + Math.SQRT1_2 * (0.4 + 0.5)])

  const three = keptChannels([Float32Array.from([0.3]), Float32Array.from([0.6]), Float32Array.from([0])])
  assert.equal(three.length, 1)
  close(three[0], [0.3])
})

test("stereo gets half the length limit, so two copies stay the same size in memory", () => {
  assert.equal(denoiseMaxSeconds(1), DENOISE_MAX_SECONDS)
  assert.equal(denoiseMaxSeconds(2), DENOISE_MAX_SECONDS / 2)
  assert.equal(denoiseMaxSeconds(6), DENOISE_MAX_SECONDS / 2)
})

test("the original's format is kept when it's one Noise Reduction writes, and WAV otherwise", () => {
  assert.equal(sourceFormat("talk.MP3"), "mp3")
  assert.equal(sourceFormat("voice memo.m4a"), "m4a")
  assert.equal(sourceFormat("clip.aac"), "m4a")
  assert.equal(sourceFormat("song.opus"), "ogg")
  assert.equal(sourceFormat("song.oga"), "ogg")
  assert.equal(sourceFormat("take.flac"), "flac")
  assert.equal(sourceFormat("take.wav"), "wav")
  assert.equal(sourceFormat("noext", "audio/mpeg"), "mp3")
  assert.equal(sourceFormat("noext", "audio/x-wav"), "wav")
  assert.equal(sourceFormat("talk.webm"), null)
  assert.equal(sourceFormat("talk.aiff"), null)
  assert.equal(resolveFormat("source", "talk.mp3"), "mp3")
  assert.equal(resolveFormat("source", "talk.webm"), "wav")
  assert.equal(resolveFormat("flac", "talk.mp3"), "flac")
  assert.deepEqual(DENOISE_FORMATS.toSorted(), ["flac", "m4a", "mp3", "ogg", "wav"])
})

test("bitrates for lossy formats, none for lossless; names keep the stem and take the format's extension", () => {
  assert.equal(denoiseBitrate("wav", 2), undefined)
  assert.equal(denoiseBitrate("flac", 1), undefined)
  assert.equal(denoiseBitrate("mp3", 1), 128_000)
  assert.equal(denoiseBitrate("mp3", 2), 192_000)
  assert.equal(denoiseBitrate("m4a", 2), 192_000)
  assert.equal(denoiseBitrate("ogg", 1), 96_000)
  assert.equal(denoisedName("interview.wav", "mp3"), "interview-clean.mp3")
  assert.equal(denoisedName("a.b.m4a", "m4a"), "a.b-clean.m4a")
  assert.equal(denoisedName("song.opus", "ogg"), "song-clean.ogg")
})
