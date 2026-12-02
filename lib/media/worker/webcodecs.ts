/**
 * The WebCodecs path, through Mediabunny: files are read in pieces (BlobSource), decoded and encoded by the
 * browser's codecs, and written in pieces. Runs inside the media worker.
 */

import {
  ALL_FORMATS, AudioSample, AudioSampleSink, AudioSampleSource, BlobSource, CanvasSink, Conversion, FlacOutputFormat, Input, Mp4OutputFormat, OggOutputFormat, Output, Quality,
  StreamTarget, WavOutputFormat, WebMOutputFormat, canEncodeAudio, type InputAudioTrack, type InputVideoTrack, type OutputFormat, type StreamTargetChunk,
} from "mediabunny"

import { ChunkWriter } from "../model/blob-writer.ts"
import { scaledSize } from "../model/bitrate.ts"
import { MediaJobError, MediaReadError } from "../model/errors.ts"
import { CONTAINER } from "../model/formats.ts"
import { canCopyAudio, reshapesAudio } from "../model/paths.ts"
import { clampRange, isWholeFile } from "../model/timing.ts"
import type { AudioOutputContainer, AudioSettings, FrameFormat, GifPlan, MediaJob, MediaProbe, OutputContainer, PcmAudio, TimeRange, VideoSettings } from "../model/types.ts"
import { encodeGif } from "./gif.ts"

export type Report = (value: number) => void

/** Thrown when Mediabunny can't do this job here, so the worker should hand it to ffmpeg instead. */
export class NeedsFallback extends Error {
  constructor(reason: string) {
    super(reason)
    this.name = "NeedsFallback"
  }
}

export const openInput = (file: Blob) => new Input({ source: new BlobSource(file), formats: ALL_FORMATS })

const FORMAT_NAMES: Record<string, string> = {
  mp4: "mp4", "quicktime file format": "mov", webm: "webm", matroska: "mkv", mp3: "mp3", wave: "wav", ogg: "ogg", adts: "aac", flac: "flac", "mpeg-ts": "ts", "mpeg transport stream": "ts",
}

/**
 * Reads what's in a file. Returns null when Mediabunny doesn't know the container at all (the worker then asks
 * ffmpeg); throws MediaReadError when it knows the container but the file is broken.
 */
export async function probeWithMediabunny(file: Blob): Promise<MediaProbe | null> {
  const input = openInput(file)
  try {
    if (!(await input.canRead())) return null
    const format = await input.getFormat()
    const name = format.name.toLowerCase()
    let video: MediaProbe["video"] = null
    let audio: MediaProbe["audio"] = null
    let duration: number
    try {
      const videoTrack = await input.getPrimaryVideoTrack()
      const audioTrack = await input.getPrimaryAudioTrack()
      if (videoTrack) {
        const metrics = await videoTrack.computeFrameRateMetrics({ targetPacketCount: 120 }).catch(() => null)
        video = {
          codec: (await videoTrack.getCodec()) ?? "unknown",
          width: await videoTrack.getDisplayWidth(),
          height: await videoTrack.getDisplayHeight(),
          fps: metrics?.bestGuessFrameRate && Number.isFinite(metrics.bestGuessFrameRate) ? Math.round(metrics.bestGuessFrameRate * 100) / 100 : null,
          rotation: await videoTrack.getRotation(),
          decodable: await videoTrack.canDecode().catch(() => false),
        }
      }
      if (audioTrack) {
        audio = {
          codec: (await audioTrack.getCodec()) ?? "unknown",
          channels: await audioTrack.getNumberOfChannels(),
          sampleRate: await audioTrack.getSampleRate(),
          decodable: await audioTrack.canDecode().catch(() => false),
        }
      }
      duration = await input.computeDuration()
    } catch {
      throw new MediaReadError()
    }
    if (!video && !audio) throw new MediaReadError("This file has no video or audio in it.")
    if (!Number.isFinite(duration) || duration <= 0) throw new MediaReadError()
    return {
      container: FORMAT_NAMES[name] ?? name,
      mimeType: format.mimeType,
      duration,
      size: file.size,
      bitrate: Math.round((file.size * 8) / duration),
      video,
      audio,
      reader: "webcodecs",
    }
  } finally {
    input.dispose()
  }
}

/** A streaming target whose writes become blob parts, so the result never needs one big buffer. */
export function blobTarget() {
  const writer = new ChunkWriter()
  const target = new StreamTarget(new WritableStream<StreamTargetChunk>({ write: (chunk) => writer.write(chunk.position, chunk.data) }), { chunked: true })
  return { target, blob: (type: string) => new Blob(writer.take(), { type }) }
}

function outputFormat(container: OutputContainer): OutputFormat {
  // MP4 index at the end: written as the file is made, with no second copy of the media in memory.
  if (container === "mp4" || container === "m4a") return new Mp4OutputFormat({ fastStart: false })
  if (container === "webm" || container === "weba") return new WebMOutputFormat()
  if (container === "wav") return new WavOutputFormat()
  if (container === "ogg") return new OggOutputFormat()
  if (container === "flac") return new FlacOutputFormat()
  throw new NeedsFallback(`${container} is written by ffmpeg`)
}

let aacRegistered: Promise<void> | null = null

/** Browsers without an AAC encoder (Firefox, Chromium on Linux) get Mediabunny's WebAssembly one. */
export function ensureAac() {
  aacRegistered ??= (async () => {
    if (await canEncodeAudio("aac", { numberOfChannels: 2, sampleRate: 48_000, bitrate: 128_000 })) return
    const { registerAacEncoder } = await import("@mediabunny/aac-encoder")
    registerAacEncoder()
  })()
  return aacRegistered
}

const quality = (settings: { bitrate?: number; quality?: number }) =>
  new Quality(settings.bitrate ? { bitrate: settings.bitrate } : { quality: settings.quality ?? 0.7 })

function videoOptions(settings: VideoSettings | null, track: InputVideoTrack | null, probe: MediaProbe, force: boolean) {
  if (!settings || !track || !probe.video) return { discard: true }
  const size = scaledSize(probe.video, settings.maxShortSide)
  const resized = size.width !== probe.video.width || size.height !== probe.video.height
  // Asking for a quality would make Mediabunny re-encode; without one it copies a stream that's already right.
  if (settings.copy && !force && !resized && probe.video.codec === settings.codec) return { codec: settings.codec }
  return {
    codec: settings.codec,
    quality: quality(settings),
    // Odd sizes can't be encoded; scaledSize makes them even.
    ...(resized || probe.video.width % 2 || probe.video.height % 2 ? { width: size.width, height: size.height, fit: "fill" as const } : {}),
    forceTranscode: force || resized,
  }
}

function audioOptions(settings: AudioSettings | null, track: InputAudioTrack | null, probe: MediaProbe) {
  if (!settings || !track) return { discard: true }
  const copy = Boolean(settings.copy) && canCopyAudio(probe, settings.codec) && !reshapesAudio(settings)
  if (copy) return { codec: settings.codec }
  return {
    codec: settings.codec,
    ...(settings.codec === "pcm-s16" || settings.codec === "flac" ? {} : { quality: new Quality({ bitrate: settings.bitrate ?? 128_000 }) }),
    forceTranscode: true,
    // Opus runs at 48 kHz; Mediabunny resamples for it.
    ...(settings.sampleRate && settings.codec !== "opus" ? { sampleRate: settings.sampleRate } : {}),
    ...(settings.channels ? { numberOfChannels: settings.channels } : {}),
    ...(settings.gain ? { process: gainProcess(settings.gain) } : {}),
  }
}

/** Scales every sample by a level change in decibels. */
function gainProcess(decibels: number) {
  const factor = 10 ** (decibels / 20)
  return (sample: AudioSample) => {
    const frames = sample.numberOfFrames
    const channels = sample.numberOfChannels
    const data = new Float32Array(frames * channels)
    for (let channel = 0; channel < channels; channel++) {
      sample.copyTo(data.subarray(channel * frames, (channel + 1) * frames), { planeIndex: channel, format: "f32-planar" })
    }
    for (let index = 0; index < data.length; index++) data[index] *= factor
    const scaled = new AudioSample({ data, format: "f32-planar", numberOfChannels: channels, sampleRate: sample.sampleRate, timestamp: sample.timestamp })
    sample.close()
    return scaled
  }
}

export async function transcode(file: Blob, job: Extract<MediaJob, { kind: "transcode" }>, probe: MediaProbe, report: Report) {
  if (job.audio?.codec === "aac" && !(job.audio.copy && canCopyAudio(probe, "aac"))) await ensureAac()
  const input = openInput(file)
  const { target, blob } = blobTarget()
  const output = new Output({ format: outputFormat(job.container), target })
  try {
    const range = clampRange(job.range, probe.duration)
    const videoTrack = await input.getPrimaryVideoTrack()
    const audioTrack = await input.getPrimaryAudioTrack()
    // Compressing always re-encodes; converting copies a stream that's already right (MOV with H.264 → MP4).
    const force = Boolean(job.video?.bitrate)
    const conversion = await Conversion.init({
      input,
      output,
      tracks: "primary",
      video: videoOptions(job.video, videoTrack, probe, force),
      audio: audioOptions(job.audio, audioTrack, probe),
      trim: isWholeFile(range, probe.duration) ? undefined : range,
      showWarnings: false,
    })
    if (!conversion.isValid) {
      const reasons = conversion.discardedTracks.map((track) => track.reason).join(", ")
      throw new NeedsFallback(reasons || "no usable tracks")
    }
    conversion.onProgress = (progress) => report(progress)
    await conversion.execute()
    return blob(CONTAINER[job.container].mime)
  } catch (error) {
    if (output.state !== "finalized") await output.cancel().catch(() => undefined)
    throw error
  } finally {
    input.dispose()
  }
}

/** Frames of the clip, drawn at the GIF's size, then quantised and written by gifenc. */
export async function makeGif(file: Blob, plan: GifPlan, report: Report) {
  const input = openInput(file)
  try {
    const track = await input.getPrimaryVideoTrack()
    if (!track) throw new MediaJobError("This file has no video track.")
    const first = await input.getFirstTimestamp([track])
    const sink = new CanvasSink(track, { width: plan.width, height: plan.height, fit: "fill", poolSize: 2 })
    const frames = sink.canvasesAtTimestamps(plan.timestamps.map((time) => Math.max(time, first)))
    return await encodeGif(plan, (async function* () {
      for await (const wrapped of frames) yield wrapped ? (wrapped.canvas as OffscreenCanvas) : null
    })(), report)
  } finally {
    input.dispose()
  }
}

const MIME: Record<FrameFormat, string> = { png: "image/png", jpeg: "image/jpeg", webp: "image/webp" }

export async function extractFrames(file: Blob, timestamps: number[], format: FrameFormat, imageQuality: number, maxWidth: number | undefined, report: Report) {
  const input = openInput(file)
  try {
    const track = await input.getPrimaryVideoTrack()
    if (!track) throw new MediaJobError("This file has no video track.")
    const width = await track.getDisplayWidth()
    const first = await input.getFirstTimestamp([track])
    const sink = new CanvasSink(track, maxWidth && maxWidth < width ? { width: maxWidth } : {})
    const frames: { blob: Blob; width: number; height: number; time: number }[] = []
    let index = 0
    for await (const wrapped of sink.canvasesAtTimestamps(timestamps.map((time) => Math.max(time, first)))) {
      const time = timestamps[index++]
      if (!wrapped) continue
      const canvas = wrapped.canvas as OffscreenCanvas
      const blob = await canvas.convertToBlob({ type: MIME[format], quality: imageQuality })
      if (blob.type !== MIME[format]) throw new MediaJobError(`This browser can’t save ${format.toUpperCase()} images.`)
      frames.push({ blob, width: canvas.width, height: canvas.height, time })
      report(index / timestamps.length)
    }
    if (!frames.length) throw new MediaReadError("No frames could be read from this video.")
    return frames
  } finally {
    input.dispose()
  }
}

/** Decodes the audio to 32-bit float PCM, one array per channel, at the file's own rate and channel count. */
export async function decodeAudio(file: Blob, range: TimeRange | undefined, duration: number, report: Report): Promise<PcmAudio> {
  const input = openInput(file)
  try {
    const track = await input.getPrimaryAudioTrack()
    if (!track) throw new MediaJobError("This file has no audio track.")
    const { start, end } = clampRange(range, duration)
    const sampleRate = await track.getSampleRate()
    const channelCount = await track.getNumberOfChannels()
    const total = Math.max(1, Math.round((end - start) * sampleRate))
    const channels = Array.from({ length: channelCount }, () => new Float32Array(total))
    let written = 0
    for await (const sample of new AudioSampleSink(track).samples(start, end)) {
      // Trim the sample to the range and place it by its timestamp, so gaps stay silent.
      const offset = Math.round((sample.timestamp - start) * sampleRate)
      const from = Math.max(0, -offset)
      const count = Math.min(sample.numberOfFrames - from, total - Math.max(0, offset))
      if (count > 0) {
        for (let channel = 0; channel < channelCount; channel++) {
          const plane = new Float32Array(count)
          sample.copyTo(plane, { planeIndex: Math.min(channel, sample.numberOfChannels - 1), format: "f32-planar", frameOffset: from, frameCount: count })
          channels[channel].set(plane, Math.max(0, offset))
        }
        written = Math.max(written, Math.max(0, offset) + count)
      }
      sample.close()
      report(Math.min(1, written / total))
    }
    return { sampleRate, channels: channels.map((channel) => channel.subarray(0, Math.max(written, 1)).slice()) }
  } finally {
    input.dispose()
  }
}

/** Encodes PCM to WAV, M4A (AAC), WebM or Ogg (Opus). */
export async function encodeAudio(pcm: PcmAudio, container: Exclude<AudioOutputContainer, "mp3">, bitrate: number | undefined, report: Report) {
  const codec = CONTAINER[container].audio[0]
  if (codec === "aac") await ensureAac()
  const { target, blob } = blobTarget()
  const output = new Output({ format: outputFormat(container), target })
  // Opus encodes at 48 kHz and a few lower rates only; anything else (44.1 kHz) is resampled on the way in.
  const resample = codec === "opus" && ![8_000, 12_000, 16_000, 24_000, 48_000].includes(pcm.sampleRate) ? { transform: { sampleRate: 48_000 } } : {}
  const source = new AudioSampleSource({ codec, ...(codec === "pcm-s16" || codec === "flac" ? {} : { quality: new Quality({ bitrate: bitrate ?? 128_000 }) }), ...resample })
  output.addAudioTrack(source)
  try {
    await output.start()
    const length = pcm.channels[0]?.length ?? 0
    const step = pcm.sampleRate // one second at a time
    for (let from = 0; from < length; from += step) {
      const frames = Math.min(step, length - from)
      const data = new Float32Array(frames * pcm.channels.length)
      pcm.channels.forEach((channel, index) => data.set(channel.subarray(from, from + frames), index * frames))
      const sample = new AudioSample({ data, format: "f32-planar", numberOfChannels: pcm.channels.length, sampleRate: pcm.sampleRate, timestamp: from / pcm.sampleRate })
      await source.add(sample)
      sample.close()
      report((from + frames) / length)
    }
    await output.finalize()
    return blob(CONTAINER[container].mime)
  } catch (error) {
    if (output.state !== "finalized") await output.cancel().catch(() => undefined)
    throw error
  }
}
