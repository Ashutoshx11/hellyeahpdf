import assert from "node:assert/strict"
import { test } from "node:test"

import { analyse, AudioAnalyser, ENVELOPE_HOP } from "../../../lib/audio/analysis.ts"
import { peaksForWidth } from "../../../components/media-tools/waveform-peaks.ts"
import { audioFormatPath, audioOutputName, chunkRanges, clampBitrate, COMPRESS_AUDIO_DEFAULTS, compressAudioJob, estimateAudioBytes, keepsOriginal, maxPcmSeconds, pcmLimitError, sameFormat } from "../../../features/audio-tools/model/jobs.ts"
import { LoudnessMeter, normalisationGain, TruePeakMeter } from "../../../lib/audio/loudness.ts"
import { fadeCurve, mergeFormat, mixInto, render, resample, sequence, spansToParts } from "../../../lib/audio/render.ts"
import { detectSilence, keptSpans, SILENCE_DEFAULTS, spanKey } from "../../../lib/audio/silence.ts"
import type { MediaCapabilities, MediaProbe } from "../../../lib/media/model/types.ts"

const RATE = 8_000

/** A test signal: tones (amplitude, Hz) and silences, in seconds. */
function signal(parts: { seconds: number; amplitude?: number; hz?: number }[], rate = RATE) {
  const total = parts.reduce((sum, part) => sum + Math.round(part.seconds * rate), 0)
  const out = new Float32Array(total)
  let at = 0
  for (const part of parts) {
    const frames = Math.round(part.seconds * rate)
    for (let index = 0; index < frames; index++) out[at + index] = (part.amplitude ?? 0) * Math.sin((2 * Math.PI * (part.hz ?? 440) * index) / rate)
    at += frames
  }
  return out
}

const near = (actual: number, expected: number, tolerance: number, message?: string) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${message ?? ""} expected ${expected} ± ${tolerance}, got ${actual}`)

/* ------------------------------------------------------------ peaks and envelope */

test("peaks are the extremes of each bucket, and reading in chunks gives the same answer as all at once", () => {
  const tone = signal([{ seconds: 1, amplitude: 0.5 }, { seconds: 1 }, { seconds: 1, amplitude: 0.25 }])
  const whole = analyse([tone], RATE, 30)
  assert.equal(whole.peaks.max.length, 30)
  near(whole.peaks.max[5], 0.5, 0.01, "first second is loud")
  near(whole.peaks.min[5], -0.5, 0.01)
  assert.equal(whole.peaks.max[15], 0, "the middle second is silent")
  near(whole.peaks.max[25], 0.25, 0.01)
  near(whole.peak, 0.5, 0.001)

  const chunked = new AudioAnalyser(RATE, 1, tone.length, 30)
  for (let at = 0; at < tone.length; at += 3001) chunked.push([tone.subarray(at, at + 3001)])
  const result = chunked.finish()
  assert.deepEqual([...result.peaks.max], [...whole.peaks.max])
  assert.deepEqual([...result.envelope.rms], [...whole.envelope.rms])
  near(result.loudness, whole.loudness, 1e-9)
  assert.equal(result.frames, tone.length)
})

test("peaks take every channel and re-bucket to a width without losing spikes", () => {
  const left = new Float32Array(1000)
  const right = new Float32Array(1000)
  left[100] = 0.9
  right[700] = -0.8
  const result = analyse([left, right], RATE, 100)
  near(result.peaks.max[10], 0.9, 1e-6)
  near(result.peaks.min[70], -0.8, 1e-6)
  const narrow = peaksForWidth(result.peaks, 4)
  assert.equal(narrow.max.length, 4)
  near(narrow.max[0], 0.9, 1e-6)
  near(narrow.min[2], -0.8, 1e-6)
})

test("the RMS envelope has one value per 10 ms: a sine's RMS is its amplitude over √2", () => {
  const tone = signal([{ seconds: 0.5, amplitude: 0.4, hz: 400 }, { seconds: 0.5 }])
  const { envelope } = analyse([tone], RATE)
  assert.equal(envelope.hop, ENVELOPE_HOP)
  assert.equal(envelope.rms.length, 100)
  near(envelope.rms[20], 0.4 / Math.SQRT2, 0.005)
  assert.equal(envelope.rms[80], 0)
})

/* ------------------------------------------------------------ silence */

test("silence detection finds the known gaps, with padding kept next to the sound", () => {
  // 1 s tone, 1 s gap, 1 s tone, 0.3 s gap (too short), 1 s tone, 2 s gap at the end.
  const audio = signal([{ seconds: 1, amplitude: 0.5 }, { seconds: 1 }, { seconds: 1, amplitude: 0.5 }, { seconds: 0.3 }, { seconds: 1, amplitude: 0.5 }, { seconds: 2 }])
  const { envelope } = analyse([audio], RATE)
  const duration = audio.length / RATE
  const regions = detectSilence(envelope, duration, SILENCE_DEFAULTS)
  assert.equal(regions.length, 2)
  near(regions[0].start, 1.1, 0.011)
  near(regions[0].end, 1.9, 0.011)
  // The trailing pause is cut right to the end, keeping only the padding after the last word.
  near(regions[1].start, 4.4, 0.011)
  assert.equal(regions[1].end, duration)

  const kept = keptSpans(duration, regions)
  assert.equal(kept.length, 2)
  near(kept[0].end - kept[0].start + kept[1].end - kept[1].start, duration - 0.8 - 1.9, 0.03)

  // A lower minimum also finds the 0.3 s pause; a threshold above the tone finds the whole file silent.
  assert.equal(detectSilence(envelope, duration, { ...SILENCE_DEFAULTS, minSilence: 0.25 }).length, 3)
  assert.deepEqual(detectSilence(envelope, duration, { ...SILENCE_DEFAULTS, thresholdDb: 0 }), [{ start: 0, end: duration }])
})

test("a leading pause is cut to the start, quiet noise under the threshold counts as silence, and keys are stable", () => {
  const audio = signal([{ seconds: 1.5, amplitude: 0.003 }, { seconds: 1, amplitude: 0.5 }])
  const { envelope } = analyse([audio], RATE)
  const regions = detectSilence(envelope, 2.5, { thresholdDb: -40, minSilence: 0.5, padding: 0.2 })
  assert.equal(regions.length, 1)
  assert.equal(regions[0].start, 0)
  near(regions[0].end, 1.3, 0.011)
  assert.equal(spanKey(regions[0]), spanKey({ ...regions[0] }))
  assert.deepEqual(detectSilence(envelope, 2.5, { thresholdDb: -60, minSilence: 0.5, padding: 0.2 }), [], "-50 dB noise is sound at -60")
})

test("kept spans skip cuts that overlap or touch the edges", () => {
  assert.deepEqual(keptSpans(10, [{ start: 0, end: 1 }, { start: 4, end: 6 }, { start: 5, end: 7 }, { start: 9, end: 10 }]), [{ start: 1, end: 4 }, { start: 7, end: 9 }])
  assert.deepEqual(keptSpans(10, []), [{ start: 0, end: 10 }])
})

/* ------------------------------------------------------------ fades and crossfades */

test("fade curves run 0 → 1, and two equal-power halves keep the power constant", () => {
  for (const shape of ["linear", "equal-power", "smooth"] as const) {
    assert.equal(fadeCurve(0, shape), 0)
    near(fadeCurve(1, shape), 1, 1e-12)
  }
  near(fadeCurve(0.5, "linear"), 0.5, 1e-12)
  for (const t of [0.1, 0.3, 0.5, 0.9]) near(fadeCurve(t, "equal-power") ** 2 + fadeCurve(1 - t, "equal-power") ** 2, 1, 1e-12)
})

test("a trim with fades: silent at the edges, full in the middle, exact length", () => {
  const ones = new Float32Array(1000).fill(1)
  const layout = sequence([{ source: 0, from: 100, length: 800 }], { fadeIn: 100, fadeOut: 200, edgeShape: "linear" })
  assert.equal(layout.frames, 800)
  const [out] = render([[ones]], layout, 1)
  assert.equal(out.length, 800)
  near(out[0], 0.005, 1e-6, "first frame of a 100-frame linear fade")
  near(out[50], 0.505, 1e-6)
  assert.equal(out[400], 1)
  near(out[799], 0.0025, 1e-6, "last frame of the 200-frame fade out")
})

test("a crossfade overlaps the joins by the chosen length and never dips: equal power on uncorrelated signals", () => {
  const a = new Float32Array(1000).fill(0.5)
  const b = new Float32Array(1000).fill(0.5)
  const layout = sequence([{ source: 0, from: 0, length: 1000 }, { source: 1, from: 0, length: 1000 }], { overlap: 200 })
  assert.equal(layout.frames, 1800)
  assert.deepEqual(layout.placements.map((p) => [p.at, p.fadeIn, p.fadeOut]), [[0, 0, 200], [800, 200, 0]])
  const [out] = render([[a], [b]], layout, 1)
  // Mid-crossfade each side is at cos/sin(45°): 0.5·√2 in amplitude, the same power as one signal.
  near(out[900], 0.5 * Math.SQRT2, 0.003)
  assert.equal(out[799], 0.5)
  near(out[1000], 0.5, 0.003)
})

test("crossfades are capped at half the shorter clip; gaps add silence; mono fills stereo and stereo averages to mono", () => {
  const capped = sequence([{ source: 0, from: 0, length: 100 }, { source: 1, from: 0, length: 1000 }], { overlap: 500 })
  assert.equal(capped.placements[1].fadeIn, 50)
  assert.equal(capped.frames, 1050)
  const gapped = sequence([{ source: 0, from: 0, length: 100 }, { source: 1, from: 0, length: 100 }, { source: 2, from: 0, length: 100 }], { gap: 50 })
  assert.deepEqual(gapped.placements.map((p) => p.at), [0, 150, 300])
  assert.equal(gapped.frames, 400)

  const mono = new Float32Array(10).fill(0.25)
  const stereo = render([[mono]], sequence([{ source: 0, from: 0, length: 10 }]), 2)
  assert.equal(stereo[1][5], 0.25)
  const down = render([[new Float32Array(4).fill(1), new Float32Array(4).fill(0)]], sequence([{ source: 0, from: 0, length: 4 }]), 1)
  assert.equal(down[0][2], 0.5)
})

test("cutting silence in chunks lands every frame where cutting it whole does, with short crossfades at each cut", () => {
  const audio = signal([{ seconds: 1, amplitude: 0.5 }, { seconds: 1 }, { seconds: 1, amplitude: 0.5, hz: 300 }])
  const duration = audio.length / RATE
  const cuts = detectSilence(analyse([audio], RATE).envelope, duration, SILENCE_DEFAULTS)
  const crossfade = Math.round(0.01 * RATE)
  const layout = sequence(spansToParts(keptSpans(duration, cuts), RATE), { overlap: crossfade })
  // 3 s minus the 0.8 s cut minus the 10 ms crossfade.
  near(layout.frames / RATE, 3 - 0.8 - 0.01, 0.012)
  const [whole] = render([[audio]], layout, 1)
  const out = [new Float32Array(layout.frames)]
  for (let at = 0; at < audio.length; at += 777) for (const placement of layout.placements) mixInto(out, [audio.subarray(at, at + 777)], at, placement)
  assert.deepEqual([...out[0]], [...whole])
  // No click: next to the join the signal moves no more than a 440 Hz sine at 0.5 can in one sample.
  const join = layout.placements[1].at
  let jump = 0
  for (let index = join - crossfade; index < join + 2 * crossfade; index++) jump = Math.max(jump, Math.abs(whole[index + 1] - whole[index]))
  assert.ok(jump < 0.5 * 2 * Math.PI * 440 / RATE + 0.01, `largest step ${jump}`)
})

/* ------------------------------------------------------------ merge timing and format */

test("merging: the output length, each clip's start, and the format it's mixed at", () => {
  const rate = 48_000
  const lengths = [2, 3.5, 1].map((seconds) => seconds * rate)
  const plain = sequence(lengths.map((length, source) => ({ source, from: 0, length })))
  assert.equal(plain.frames / rate, 6.5)
  const crossfaded = sequence(lengths.map((length, source) => ({ source, from: 0, length })), { overlap: 0.5 * rate })
  assert.equal(crossfaded.frames / rate, 5.5)
  assert.deepEqual(crossfaded.placements.map((p) => p.at / rate), [0, 1.5, 4.5])
  const gapped = sequence(lengths.map((length, source) => ({ source, from: 0, length })), { gap: 0.25 * rate, fadeIn: rate, fadeOut: rate })
  assert.equal(gapped.frames / rate, 7)
  assert.equal(gapped.placements[0].fadeIn, rate)
  assert.equal(gapped.placements[2].fadeOut, rate)
  assert.deepEqual(mergeFormat([{ sampleRate: 44_100, channels: 1 }, { sampleRate: 48_000, channels: 2 }]), { sampleRate: 48_000, channels: 2 })
  assert.deepEqual(mergeFormat([{ sampleRate: 22_050, channels: 6 }]), { sampleRate: 22_050, channels: 2 })
})

test("resampling keeps the length in time and the shape of the wave", () => {
  const tone = signal([{ seconds: 1, amplitude: 0.5, hz: 100 }], 44_100)
  const up = resample(tone, 44_100, 48_000)
  assert.equal(up.length, 48_000)
  for (const index of [1000, 12_345, 40_000]) near(up[index], 0.5 * Math.sin((2 * Math.PI * 100 * index) / 48_000), 0.001)
  assert.equal(resample(tone, 44_100, 44_100), tone)
})

/* ------------------------------------------------------------ loudness */

test("true peak: a quarter-rate sine sampled off its crest reads 1.0, not the 0.707 sample peak", () => {
  const tone = Float32Array.from({ length: 4800 }, (_, index) => Math.sin((Math.PI / 2) * index + Math.PI / 4))
  const meter = new TruePeakMeter(1)
  meter.push([tone.subarray(0, 1000)])
  meter.push([tone.subarray(1000)])
  meter.finish()
  near(meter.peak, 1, 0.02)
  const silent = new TruePeakMeter(2)
  silent.push([new Float32Array(100), new Float32Array(100)])
  silent.finish()
  assert.equal(silent.peak, 0)
})

test("true peak: the same answer however the audio is split into blocks, and the last sample is still read", () => {
  const audio = Float32Array.from({ length: 5000 }, (_, index) => 0.4 * Math.sin(index * 0.9) + 0.2 * Math.sin(index * 2.3 + 1))
  const whole = new TruePeakMeter(1)
  whole.push([audio])
  whole.finish()
  for (const sizes of [[1, 4999], [7, 11, 13, 4969], [2500, 0, 2500]]) {
    const meter = new TruePeakMeter(1)
    let start = 0
    for (const size of sizes) { meter.push([audio.subarray(start, start + size)]); start += size }
    meter.finish()
    assert.equal(meter.peak, whole.peak)
  }
  const spike = new Float32Array(300)
  spike[299] = -0.5
  const end = new TruePeakMeter(2)
  end.push([new Float32Array(300), spike])
  assert.ok(end.peak < 0.5, "held back until finish()")
  end.finish()
  assert.ok(end.peak >= 0.5)
})

test("loudness: a stereo 1 kHz sine at -20 dBFS peak measures -20 LUFS, mono 3 LU less, silence -∞", () => {
  const rate = 48_000
  const tone = signal([{ seconds: 5, amplitude: 0.1, hz: 1000 }], rate)
  const stereo = new LoudnessMeter(rate, 2)
  stereo.push([tone, tone])
  near(stereo.integrated(), -20, 0.1)
  const mono = new LoudnessMeter(rate, 1)
  mono.push([tone])
  near(mono.integrated(), -23.01, 0.1)
  const quiet = new LoudnessMeter(rate, 1)
  quiet.push([new Float32Array(rate)])
  assert.equal(quiet.integrated(), -Infinity)
  // At 44.1 kHz the filters are recomputed, and the answer is the same.
  const other = new LoudnessMeter(44_100, 2)
  const tone44 = signal([{ seconds: 5, amplitude: 0.1, hz: 1000 }], 44_100)
  other.push([tone44, tone44])
  near(other.integrated(), -20, 0.1)
})

test("loudness gating ignores the silent half of a recording", () => {
  const rate = 48_000
  const half = signal([{ seconds: 4, amplitude: 0.1, hz: 1000 }, { seconds: 4 }], rate)
  const meter = new LoudnessMeter(rate, 2)
  meter.push([half, half])
  near(meter.integrated(), -20, 0.2)
})

test("normalising aims at the target but never lets the highest sample pass -1 dBFS", () => {
  assert.equal(normalisationGain(-26, 0.1, -16), 10)
  // Peak at -6 dBFS: +10 dB would clip, so it stops at +5.
  near(normalisationGain(-26, 10 ** (-6 / 20), -16), 5, 0.01)
  assert.equal(normalisationGain(-10, 0.9, -16), -6)
  assert.equal(normalisationGain(-Infinity, 0, -16), 0)
})

/* ------------------------------------------------------------ compress & convert */

const caps: MediaCapabilities = { webcodecs: true, videoEncode: ["avc", "vp9"], audioEncode: ["opus"], aacFallback: true, webassembly: true }
const mp3: MediaProbe = { container: "mp3", mimeType: "audio/mpeg", duration: 180, size: 7_200_000, bitrate: 320_000, reader: "webcodecs", video: null, audio: { codec: "mp3", channels: 2, sampleRate: 44_100, decodable: true } }

test("compress: a transcode with no video, the codec and bitrate, and only the changes asked for", () => {
  const planned = compressAudioJob({ ...COMPRESS_AUDIO_DEFAULTS, format: "m4a", bitrate: 96_000, channels: "1", sampleRate: "44100" }, mp3, "talk.mp3")
  assert.ok(!("error" in planned) && planned.job.kind === "transcode")
  if ("error" in planned || planned.job.kind !== "transcode") return
  assert.equal(planned.name, "talk.m4a")
  assert.equal(planned.job.video, null)
  assert.deepEqual(planned.job.audio, { codec: "aac", bitrate: 96_000, channels: 1 }, "44.1 kHz is what it already is")
  const same = compressAudioJob({ ...COMPRESS_AUDIO_DEFAULTS, format: "mp3", bitrate: 64_000 }, mp3, "talk.mp3", 3.5)
  assert.ok(!("error" in same) && same.name === "talk-compressed.mp3")
  assert.deepEqual((same as { job: { audio: unknown } }).job.audio, { codec: "mp3", bitrate: 64_000, gain: 3.5 })
  const wav = compressAudioJob({ ...COMPRESS_AUDIO_DEFAULTS, format: "wav", sampleRate: "16000" }, mp3, "talk.mp3") as { job: { audio: unknown } }
  assert.deepEqual(wav.job.audio, { codec: "pcm-s16", sampleRate: 16_000 })
  const opus = compressAudioJob({ ...COMPRESS_AUDIO_DEFAULTS, format: "ogg", sampleRate: "22050" }, mp3, "talk.mp3") as { job: { audio: { sampleRate?: number } }; name: string }
  assert.equal(opus.job.audio.sampleRate, undefined, "Opus picks its own rate")
  assert.equal(opus.name, "talk.ogg")
  assert.equal((compressAudioJob(COMPRESS_AUDIO_DEFAULTS, { ...mp3, container: "mp4", audio: { codec: "aac", channels: 2, sampleRate: 48_000, decodable: true }, video: { codec: "avc", width: 640, height: 360, fps: 30, rotation: 0, decodable: true } }, "clip.mp4") as { name: string }).name, "clip.mp3", "a video's soundtrack")
  assert.match((compressAudioJob(COMPRESS_AUDIO_DEFAULTS, { ...mp3, audio: null }, "x.mp3") as { error: string }).error, /no audio track/)
  assert.equal(clampBitrate(1), 8_000)
  assert.equal(clampBitrate(999_999), 320_000)
})

test("compress: the original stays when the same format came out bigger, and estimates are bitrate × length", () => {
  assert.ok(sameFormat(mp3, "mp3"))
  assert.ok(!sameFormat(mp3, "m4a"))
  assert.ok(keepsOriginal(mp3, "mp3", 1000, 1200, COMPRESS_AUDIO_DEFAULTS))
  assert.ok(!keepsOriginal(mp3, "mp3", 1000, 800, COMPRESS_AUDIO_DEFAULTS))
  assert.ok(!keepsOriginal(mp3, "m4a", 1000, 1200, COMPRESS_AUDIO_DEFAULTS), "a new format is what was asked for")
  assert.ok(!keepsOriginal(mp3, "mp3", 1000, 1200, { ...COMPRESS_AUDIO_DEFAULTS, normalise: true }), "a level change is a change")
  assert.equal(estimateAudioBytes({ ...COMPRESS_AUDIO_DEFAULTS, bitrate: 128_000 }, mp3), 2_880_000)
  assert.equal(estimateAudioBytes({ ...COMPRESS_AUDIO_DEFAULTS, format: "wav", channels: "1", sampleRate: "16000" }, mp3), 180 * 16_000 * 2 + 44)
  assert.equal(estimateAudioBytes({ ...COMPRESS_AUDIO_DEFAULTS, format: "flac" }, mp3), null)
})

test("formats: which engine makes each, and names that don't overwrite the source", () => {
  assert.equal(audioFormatPath("mp3", caps).path, "ffmpeg")
  assert.equal(audioFormatPath("flac", caps).path, "ffmpeg")
  assert.equal(audioFormatPath("ogg", caps).path, "webcodecs")
  assert.equal(audioFormatPath("wav", { ...caps, webcodecs: false }).path, "webcodecs", "WAV needs no encoder")
  assert.match(audioFormatPath("m4a", caps).reason, /AAC is encoded in WebAssembly/)
  assert.equal(audioFormatPath("mp3", { ...caps, webassembly: false }).path, null)
  assert.equal(audioOutputName("a.wav", "wav", ""), "a-audio.wav")
  assert.equal(audioOutputName("a.wav", "wav", "trimmed"), "a-trimmed.wav")
  assert.equal(audioOutputName("clip.webm", "weba", ""), "clip-audio.webm")
})

test("memory limits are worded, and long files are read in back-to-back pieces", () => {
  assert.equal(pcmLimitError(600, 48_000, 2), null)
  near(maxPcmSeconds(48_000, 2) / 60, 35, 0.1)
  assert.match(pcmLimitError(3600, 48_000, 2)!, /1:00:00 of stereo audio at 48 kHz, more than a browser tab can hold at once \(about 34:57\)/)
  assert.match(pcmLimitError(7200, 44_100, 1)!, /mono audio at 44\.1 kHz/)
  assert.deepEqual(chunkRanges(130, 60), [{ start: 0, end: 60 }, { start: 60, end: 120 }, { start: 120, end: 130 }])
  assert.deepEqual(chunkRanges(0.5, 60), [{ start: 0, end: 0.5 }])
})

test("a merge plan: kept parts in order, joins, edge fades, and the output's length in seconds", async () => {
  const { clipSpan, planMerge } = await import("../../../features/audio-tools/model/merge.ts")
  const clips = [
    { sampleRate: 44_100, channels: 1, duration: 10, range: { start: 2, end: 6 } },
    { sampleRate: 48_000, channels: 2, duration: 3 },
  ]
  assert.deepEqual(clipSpan(clips[0]), { start: 2, end: 6 })
  assert.deepEqual(clipSpan({ duration: 3, range: { start: 5 } }), { start: 3, end: 3 }, "clamped to the file")
  const straight = planMerge(clips, { join: "none", joinSeconds: 1, fadeIn: 0, fadeOut: 0 })
  assert.equal(straight.sampleRate, 48_000)
  assert.equal(straight.channels, 2)
  assert.equal(straight.seconds, 7)
  assert.deepEqual(straight.layout.placements.map((p) => [p.source, p.from / 48_000, p.at / 48_000]), [[0, 2, 0], [1, 0, 4]])
  assert.equal(planMerge(clips, { join: "crossfade", joinSeconds: 1, fadeIn: 0, fadeOut: 0 }).seconds, 6)
  assert.equal(planMerge(clips, { join: "gap", joinSeconds: 0.5, fadeIn: 0, fadeOut: 0 }).seconds, 7.5)
  const faded = planMerge(clips.slice(0, 1), { join: "none", joinSeconds: 0, fadeIn: 1, fadeOut: 2 })
  assert.equal(faded.seconds, 4)
  assert.deepEqual([faded.layout.placements[0].fadeIn, faded.layout.placements[0].fadeOut], [44_100, 88_200])
})
