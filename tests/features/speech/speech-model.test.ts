import assert from "node:assert/strict"
import { test } from "node:test"

import { downmix, mixDryWet, noiseFloor, peak, processInFrames, resampledLength, resampleLinear, rms, RNNOISE_RATE, toDb, WHISPER_RATE } from "../../../lib/speech/model/audio.ts"
import {
  activeCueIndex, cuesFromChunks, fitCues, formatClock, formatTimestamp, importSubtitles, mergeWithNext, MIN_CUE_SECONDS, nudgeCue, parseSubtitles, removeCue,
  setCueText, splitCue, toJson, toSrt, toText, toVtt, wrapText, type Cue,
} from "../../../lib/speech/model/cues.ts"
import { decodeWav, encodeWav, floatToPcm16 } from "../../../lib/speech/model/wav.ts"
import {
  downloadBytes, fileUrl, formatMegabytes, getWhisperModel, LANGUAGES, modelFiles, overallDownload, resolveDevice, windowCount, WHISPER_MODELS,
} from "../../../lib/speech/model/whisper.ts"

const cues: Cue[] = [
  { start: 0, end: 2.5, text: "Hello there." },
  { start: 2.5, end: 5, text: "General Kenobi, you are a bold one." },
  { start: 6, end: 9.25, text: "Back away." },
]

/* --------------------------------------------------------------- formats */

test("timestamps use SRT commas and WebVTT dots, with hours, and round to milliseconds", () => {
  assert.equal(formatTimestamp(0), "00:00:00,000")
  assert.equal(formatTimestamp(3725.5), "01:02:05,500")
  assert.equal(formatTimestamp(3725.5, "."), "01:02:05.500")
  assert.equal(formatTimestamp(59.9996), "00:01:00,000")
  assert.equal(formatTimestamp(-3), "00:00:00,000")
  assert.equal(formatClock(65), "1:05")
  assert.equal(formatClock(3725), "1:02:05")
})

test("SRT is numbered blocks separated by blank lines and reads back the same", () => {
  const srt = toSrt(cues)
  assert.equal(srt.split("\n\n")[0], "1\n00:00:00,000 --> 00:00:02,500\nHello there.")
  assert.ok(srt.includes("3\n00:00:06,000 --> 00:00:09,250\nBack away.\n"))
  assert.deepEqual(parseSubtitles(srt), cues)
})

test("WebVTT starts with its header, uses dots, and reads back the same", () => {
  const vtt = toVtt(cues)
  assert.ok(vtt.startsWith("WEBVTT\n\n00:00:00.000 --> 00:00:02.500\nHello there.\n"))
  assert.deepEqual(parseSubtitles(vtt), cues)
})

test("subtitle text can't break the format: no blank lines, no arrows, empty cues dropped", () => {
  const tricky: Cue[] = [{ start: 0, end: 1, text: "a\n\nb --> c" }, { start: 1, end: 2, text: "   " }]
  const srt = toSrt(tricky)
  assert.equal(parseSubtitles(srt).length, 1)
  assert.equal(srt, "1\n00:00:00,000 --> 00:00:01,000\na b → c\n")
  assert.equal(parseSubtitles(toVtt(tricky))[0].text, "a b → c")
})

test("lines wrap at the chosen length in SRT and WebVTT", () => {
  const srt = toSrt([cues[1]], { maxChars: 20 })
  assert.deepEqual(parseSubtitles(srt)[0].text.split("\n"), ["General Kenobi, you", "are a bold one."])
  assert.ok(parseSubtitles(toVtt([cues[1]], { maxChars: 20 }))[0].text.split("\n").every((line) => line.length <= 20))
})

test("plain text is one segment per line, optionally with start times", () => {
  assert.equal(toText(cues), "Hello there.\nGeneral Kenobi, you are a bold one.\nBack away.\n")
  assert.equal(toText(cues, { timestamps: true }).split("\n")[2], "[0:06] Back away.")
  assert.equal(toText([]), "")
})

test("JSON has the full text, the segments and how it was made", () => {
  const json = JSON.parse(toJson(cues, { model: "Whisper Tiny", language: "en", task: "transcribe", duration: 9.25, source: "talk.mp3" }))
  assert.equal(json.text, "Hello there. General Kenobi, you are a bold one. Back away.")
  assert.equal(json.segments.length, 3)
  assert.deepEqual(json.segments[2], { start: 6, end: 9.25, text: "Back away." })
  assert.equal(json.language, "en")
})

/* -------------------------------------------------------------- whisper */

test("Whisper chunks become tidy cues, with a missing last end filled from the media length", () => {
  const result = cuesFromChunks([
    { text: "  Hello   world. ", timestamp: [0, 2] },
    { text: "", timestamp: [2, 3] },
    { text: " Second part", timestamp: [1.5, 4] },
    { text: " Last", timestamp: [4.2, null] },
  ], 6)
  assert.deepEqual(result, [
    { start: 0, end: 2, text: "Hello world." },
    { start: 2, end: 4, text: "Second part" },
    { start: 4.2, end: 6, text: "Last" },
  ])
  // A zero-length chunk still gets a readable cue; nothing runs past the end.
  assert.deepEqual(cuesFromChunks([{ text: "Hi", timestamp: [5, 5] }], 5.1), [{ start: 5, end: 5.1, text: "Hi" }])
})

/* ---------------------------------------------------------------- edits */

test("wrapping is greedy by words and keeps an over-long word whole", () => {
  assert.deepEqual(wrapText("the quick brown fox jumps", 10), ["the quick", "brown fox", "jumps"])
  assert.deepEqual(wrapText("supercalifragilistic is long", 8), ["supercalifragilistic", "is long"])
  assert.deepEqual(wrapText("   ", 8), [])
})

test("cues longer than two lines are split, sharing their time by length", () => {
  const long: Cue = { start: 10, end: 20, text: "one two three four five six seven eight nine ten" }
  const fitted = fitCues([long], 10)
  assert.ok(fitted.length > 1)
  assert.equal(fitted[0].start, 10)
  assert.equal(fitted.at(-1)!.end, 20)
  for (let index = 1; index < fitted.length; index++) assert.equal(fitted[index].start, fitted[index - 1].end)
  assert.ok(fitted.every((cue) => wrapText(cue.text, 10).length <= 2))
  assert.equal(fitted.map((cue) => cue.text).join(" "), long.text)
  assert.deepEqual(fitCues(cues, 42), cues, "cues that fit are left alone")
})

test("editing text changes only that cue", () => {
  const edited = setCueText(cues, 1, "Changed")
  assert.equal(edited[1].text, "Changed")
  assert.equal(edited[0], cues[0])
  assert.equal(cues[1].text, "General Kenobi, you are a bold one.", "the original list isn't changed")
})

test("nudging moves one edge but never past a neighbour, below the minimum length or outside the media", () => {
  assert.equal(nudgeCue(cues, 2, "start", -0.1, 10)[2].start, 5.9)
  assert.equal(nudgeCue(cues, 2, "start", -5, 10)[2].start, 5, "stops at the previous cue's end")
  assert.equal(nudgeCue(cues, 0, "start", -1, 10)[0].start, 0)
  assert.equal(nudgeCue(cues, 1, "end", 3, 10)[1].end, 6, "stops at the next cue's start")
  assert.equal(nudgeCue(cues, 2, "end", 5, 9.5)[2].end, 9.5, "stops at the end of the media")
  assert.equal(nudgeCue(cues, 0, "start", 10, 10)[0].start, 2.5 - MIN_CUE_SECONDS)
  assert.equal(nudgeCue(cues, 0, "end", -10, 10)[0].end, MIN_CUE_SECONDS)
  assert.equal(nudgeCue(cues, 9, "end", 1, 10), cues)
})

test("merging joins a cue with the next; the last cue can't merge", () => {
  const merged = mergeWithNext(cues, 0)
  assert.equal(merged.length, 2)
  assert.deepEqual(merged[0], { start: 0, end: 5, text: "Hello there. General Kenobi, you are a bold one." })
  assert.equal(mergeWithNext(cues, 2), cues)
})

test("splitting cuts at the word break nearest the middle and shares the time by length", () => {
  const split = splitCue(cues, 1)
  assert.equal(split.length, 4)
  assert.equal(split[1].text, "General Kenobi, you")
  assert.equal(split[2].text, "are a bold one.")
  assert.equal(split[1].start, 2.5)
  assert.equal(split[2].end, 5)
  assert.equal(split[1].end, split[2].start)
  assert.ok(split[1].end > 2.5 && split[1].end < 5)
  assert.equal(splitCue(cues, 2, 0)[2].text, "Back", "a position picks the nearest break")
  assert.equal(splitCue([{ start: 0, end: 1, text: "Word" }], 0).length, 1, "one word can't split")
  assert.equal(splitCue([{ start: 0, end: 0.3, text: "Two words" }], 0).length, 1, "too short to split")
  // Split then merge gives back the original.
  assert.deepEqual(mergeWithNext(split, 1)[1], cues[1])
})

test("removing a cue and finding the one on screen", () => {
  assert.equal(removeCue(cues, 1).length, 2)
  assert.equal(activeCueIndex(cues, 3), 1)
  assert.equal(activeCueIndex(cues, 5.5), -1)
  assert.equal(activeCueIndex(cues, 2.5), 1, "a cue starts exactly at its start")
})

test("an opened SRT or WebVTT file becomes clean cues: tags gone, lines joined, bad cues dropped, sorted", () => {
  const srt = "\uFEFF1\r\n00:00:03,000 --> 00:00:04,500\r\n<i>Second</i>\r\nline\r\n\r\n2\r\n00:00:01,000 --> 00:00:02,000\r\n{\\an8}First\r\n\r\n3\r\n00:00:05,000 --> 00:00:04,000\r\nbackwards\r\n\r\n4\r\n00:00:06,000 --> 00:00:07,000\r\n<b></b>\r\n"
  assert.deepEqual(importSubtitles(srt), [
    { start: 1, end: 2, text: "First" },
    { start: 3, end: 4.5, text: "Second line" },
  ])
  assert.deepEqual(importSubtitles("WEBVTT\n\nintro\n00:01.000 --> 00:02.500 align:start\n<c.yellow>Hi</c> there\n"), [{ start: 1, end: 2.5, text: "Hi there" }])
  assert.deepEqual(importSubtitles("not subtitles"), [])
})

/* ------------------------------------------------------------------ WAV */

test("WAV files have a correct RIFF header and 16-bit samples that read back", () => {
  const left = Float32Array.from([0, 0.5, -0.5, 1, -1])
  const right = Float32Array.from([0.25, -0.25, 0, 2, -2])
  const bytes = encodeWav([left, right], 48_000)
  const view = new DataView(bytes.buffer)
  const text = (offset: number) => String.fromCharCode(...bytes.subarray(offset, offset + 4))
  assert.equal(text(0), "RIFF")
  assert.equal(text(8), "WAVE")
  assert.equal(text(12), "fmt ")
  assert.equal(text(36), "data")
  assert.equal(bytes.byteLength, 44 + 5 * 2 * 2)
  assert.equal(view.getUint32(4, true), bytes.byteLength - 8)
  assert.equal(view.getUint16(20, true), 1, "PCM")
  assert.equal(view.getUint16(22, true), 2, "channels")
  assert.equal(view.getUint32(24, true), 48_000)
  assert.equal(view.getUint32(28, true), 48_000 * 4, "byte rate")
  assert.equal(view.getUint16(32, true), 4, "block align")
  assert.equal(view.getUint16(34, true), 16)
  assert.equal(view.getInt16(44 + 2 * 6, true), 32767, "interleaved: frame 3, left channel at full scale")
  assert.equal(view.getInt16(44 + 2 * 9, true), -32768, "out of range is clipped")

  const back = decodeWav(bytes)
  assert.equal(back.sampleRate, 48_000)
  assert.equal(back.channels.length, 2)
  back.channels[0].forEach((sample, index) => assert.ok(Math.abs(sample - left[index]) < 1e-4))
  assert.equal(back.channels[1][3], 1)
})

test("the WAV writer refuses what it can't write", () => {
  assert.throws(() => encodeWav([], 16_000))
  assert.throws(() => encodeWav([new Float32Array(2), new Float32Array(3)], 16_000))
  assert.throws(() => encodeWav([new Float32Array(2)], 0))
  assert.equal(floatToPcm16(Number.NaN), 0)
  assert.equal(floatToPcm16(-0.5), -16384)
  assert.throws(() => decodeWav(new Uint8Array(20)))
})

/* ------------------------------------------------------------ resampling */

const sine = (frequency: number, rate: number, seconds: number, amplitude = 0.5) =>
  Float32Array.from({ length: Math.round(rate * seconds) }, (_, index) => amplitude * Math.sin((2 * Math.PI * frequency * index) / rate))

test("downmixing averages channels and passes mono through", () => {
  const mono = Float32Array.from([1, 2])
  assert.equal(downmix([mono]), mono)
  assert.deepEqual([...downmix([Float32Array.from([1, 0, 1]), Float32Array.from([0, 1, 1])])], [0.5, 0.5, 1])
  assert.equal(downmix([]).length, 0)
})

test("resampling keeps the duration and the tone, from 48 kHz down to 16 kHz and up again", () => {
  const input = sine(440, RNNOISE_RATE, 1)
  const down = resampleLinear(input, RNNOISE_RATE, WHISPER_RATE)
  assert.equal(down.length, WHISPER_RATE)
  assert.equal(resampledLength(44_100, 44_100, 16_000), 16_000)
  assert.ok(Math.abs(rms(down) - rms(input)) < 0.01, "level kept")
  // Compare with a 440 Hz tone made at 16 kHz directly.
  const reference = sine(440, WHISPER_RATE, 1)
  let error = 0
  for (let index = 0; index < reference.length; index++) error = Math.max(error, Math.abs(down[index] - reference[index]))
  assert.ok(error < 0.05, `close to the reference (${error})`)
  const up = resampleLinear(down, WHISPER_RATE, RNNOISE_RATE)
  assert.equal(up.length, RNNOISE_RATE)
  assert.ok(Math.abs(rms(up) - rms(input)) < 0.01)
  assert.deepEqual([...resampleLinear(Float32Array.from([1, 2, 3]), 8000, 8000)], [1, 2, 3])
})

test("downsampling filters out tones above the new Nyquist rate", () => {
  // 10 kHz can't exist at 16 kHz; a naive resampler folds it back to 6 kHz at full strength.
  const high = resampleLinear(sine(10_000, RNNOISE_RATE, 0.5), RNNOISE_RATE, WHISPER_RATE)
  assert.ok(rms(high) < 0.5 * rms(sine(10_000, RNNOISE_RATE, 0.5)))
})

/* ------------------------------------------------------- mixing, frames */

test("dry/wet mixing blends sample by sample, clamped to 0–100%", () => {
  const dry = Float32Array.from([1, 1])
  const wet = Float32Array.from([0, 0.5])
  assert.deepEqual([...mixDryWet(dry, wet, 0)], [1, 1])
  assert.deepEqual([...mixDryWet(dry, wet, 1)], [0, 0.5])
  assert.deepEqual([...mixDryWet(dry, wet, 0.5)], [0.5, 0.75])
  assert.deepEqual([...mixDryWet(dry, wet, 7)], [0, 0.5])
  assert.equal(peak(Float32Array.from([0.25, -0.75, 0.5])), 0.75)
})

test("the noise floor is the level of the quiet stretches, not the speech", () => {
  const rate = 16_000
  const signal = new Float32Array(rate * 2)
  // Faint hiss throughout, a loud tone in the second half only.
  for (let index = 0; index < signal.length; index++) signal[index] = (index % 2 ? 0.01 : -0.01) + (index >= rate ? 0.5 * Math.sin(index / 5) : 0)
  assert.ok(Math.abs(noiseFloor(signal, rate) - 0.01) < 1e-6)
  assert.ok(rms(signal) > 0.2)
  assert.equal(toDb(1), 0)
  assert.equal(toDb(0), -Infinity)
})

test("frame processing keeps the length and compensates the processor's delay", () => {
  const input = Float32Array.from({ length: 1000 }, (_, index) => Math.sin(index / 7) * 0.4)
  // A processor that delays by one frame (like RNNoise), at 16-bit scale.
  let previous = new Float32Array(480)
  const scales: number[] = []
  const delayed = (frame: Float32Array) => {
    scales.push(Math.max(...frame.map(Math.abs)))
    const current = frame.slice()
    frame.set(previous)
    previous = current
  }
  let progress = 0
  const out = processInFrames(input, 480, 480, delayed, (done) => { progress = done })
  assert.equal(out.length, input.length)
  out.forEach((sample, index) => assert.ok(Math.abs(sample - input[index]) < 1e-6, `sample ${index}`))
  assert.ok(Math.max(...scales) > 1000, "frames are scaled to 16-bit range")
  assert.equal(progress, 1)
  // With no delay and an identity processor, the output is the input.
  const same = processInFrames(input, 480, 0, () => {})
  assert.ok(same.every((sample, index) => Math.abs(sample - input[index]) < 1e-6))
})

/* ---------------------------------------------------------------- models */

test("model downloads are pinned, sized and point at Hugging Face", () => {
  const tiny = getWhisperModel("tiny")
  assert.equal(formatMegabytes(downloadBytes(tiny, "wasm")), "43.6 MB")
  assert.ok(downloadBytes(getWhisperModel("base"), "wasm") > downloadBytes(tiny, "wasm"))
  for (const model of WHISPER_MODELS) {
    assert.match(model.revision, /^[0-9a-f]{40}$/)
    assert.ok(model.repo.startsWith("onnx-community/whisper-"))
    for (const device of ["wasm", "webgpu"] as const) assert.ok(modelFiles(model, device).some((file) => file.path.startsWith("onnx/encoder_model")), device)
  }
  assert.equal(fileUrl(tiny, "config.json"), `https://huggingface.co/onnx-community/whisper-tiny/resolve/${tiny.revision}/config.json`)
  assert.equal(overallDownload(tiny, "wasm", {}), 0)
  const all = Object.fromEntries(modelFiles(tiny, "wasm").map((file) => [file.path, file.bytes * 2]))
  assert.equal(overallDownload(tiny, "wasm", all), 1, "never above 100%")
  assert.equal(resolveDevice("auto", true), "webgpu")
  assert.equal(resolveDevice("auto", false), "wasm")
  assert.equal(resolveDevice("webgpu", false), "wasm")
  assert.equal(resolveDevice("wasm", true), "wasm")
})

test("30-second windows with 5-second strides are counted like transformers.js does", () => {
  assert.equal(windowCount(16_000 * 10, 16_000), 1)
  assert.equal(windowCount(16_000 * 30, 16_000), 1)
  assert.equal(windowCount(16_000 * 31, 16_000), 2)
  assert.equal(windowCount(16_000 * 50, 16_000), 2)
  assert.equal(windowCount(16_000 * 51, 16_000), 3)
  assert.equal(new Set(LANGUAGES.map(([code]) => code)).size, LANGUAGES.length)
  assert.ok(LANGUAGES.some(([code, name]) => code === "hi" && name === "Hindi"))
})
