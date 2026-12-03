/**
 * The Screen Recorder's worker, one job per worker (the page cancels by terminating it):
 *
 * - prepare: reads a recording's length, size and tracks, and rewrites a MediaRecorder WebM (which has no length
 *   or index) into a seekable one, copying the packets.
 * - peaks: the sound's waveform, min and max per bucket.
 * - activity: small greyscale frames a few times a second, each compared with the last (frame differencing), for
 *   "Suggest zooms".
 * - export: renders the finished video frame by frame with the same drawing code as the preview (render/draw.ts)
 *   and encodes it with WebCodecs through Mediabunny (the shared media engine's library): MP4 (H.264/AAC), WebM
 *   (VP9/Opus) or GIF (gifenc, as lib/media does). Sound is the recording's and the microphone's, cut and
 *   time-stretched to match the picture, mixed at 48 kHz.
 */

import {
  AudioSample, AudioSampleSink, AudioSampleSource, Conversion, Mp4OutputFormat, Output, Quality, VideoSample, VideoSampleSink, VideoSampleSource, WebMOutputFormat,
  type InputAudioTrack, type Input,
} from "mediabunny"

import { PcmConverter, TimeStretcher } from "../../../lib/media/model/time-stretch.ts"
import { encodeGif } from "../../../lib/media/worker/gif.ts"
import { blobTarget, ensureAac, openInput } from "../../../lib/media/worker/webcodecs.ts"
import { outputSize } from "../model/layout.ts"
import type { ScreenProject } from "../model/project.ts"
import { diffFrames, toGrey, type ActivitySample } from "../model/suggest.ts"
import { rampProgramAt, rampSourceAt } from "../model/ramps.ts"
import { programDuration, programToSource, type Segment } from "../model/timeline.ts"
import { drawComposition, makeScene, pictureOf, type Picture, type Pictures } from "../render/draw.ts"
import { MAX_GIF_FRAMES, type Exported, type ExportSettings, type WorkerReply, type WorkerRequest } from "./protocol.ts"

const scope = self as unknown as { onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null; postMessage: (message: WorkerReply, transfer?: Transferable[]) => void }

class JobError extends Error {}

const RATE = 48_000

let lastProgress = 0
function report(value: number) {
  if (value - lastProgress >= 0.005 || value >= 1) {
    lastProgress = value
    scope.postMessage({ type: "progress", value })
  }
}

/* ---------------------------------------------------------------- prepare */

async function prepare(blob: Blob, remux: boolean) {
  let input = openInput(blob)
  let out = blob
  try {
    const format = await input.getFormat().catch(() => null)
    if (!format) throw new JobError("This file isn’t a video the browser can read.")
    // MediaRecorder's WebM has no length or index, so it can't be seeked: copy its packets into a proper one.
    if (remux && /webm|matroska/i.test(format.name)) {
      const { target, blob: result } = blobTarget()
      const output = new Output({ format: new WebMOutputFormat(), target })
      const conversion = await Conversion.init({ input, output, showWarnings: false })
      if (conversion.isValid) {
        conversion.onProgress = (value) => report(value * 0.95)
        await conversion.execute()
        out = result(blob.type.split(";")[0] || "video/webm")
        input.dispose()
        input = openInput(out)
      }
    }
    const video = await input.getPrimaryVideoTrack()
    const audio = await input.getPrimaryAudioTrack()
    const duration = await input.computeDuration()
    if (!(duration > 0)) throw new JobError("This recording is empty.")
    report(1)
    return { blob: out, duration, width: video ? await video.getDisplayWidth() : 0, height: video ? await video.getDisplayHeight() : 0, hasAudio: Boolean(audio), hasVideo: Boolean(video) }
  } finally {
    input.dispose()
  }
}

/* ------------------------------------------------------------------ peaks */

async function peaks(blob: Blob, perSecond: number) {
  const input = openInput(blob)
  try {
    const track = await input.getPrimaryAudioTrack()
    if (!track) return { min: new Float32Array(0), max: new Float32Array(0), perSecond }
    const duration = await input.computeDuration()
    const buckets = Math.max(1, Math.ceil(duration * perSecond))
    const min = new Float32Array(buckets)
    const max = new Float32Array(buckets)
    for await (const sample of new AudioSampleSink(track).samples()) {
      try {
        const frames = sample.numberOfFrames
        const plane = new Float32Array(frames)
        const mix = new Float32Array(frames)
        for (let channel = 0; channel < sample.numberOfChannels; channel++) {
          sample.copyTo(plane, { planeIndex: channel, format: "f32-planar" })
          for (let index = 0; index < frames; index++) mix[index] += plane[index] / sample.numberOfChannels
        }
        for (let index = 0; index < frames; index++) {
          const bucket = Math.min(buckets - 1, Math.floor((sample.timestamp + index / sample.sampleRate) * perSecond))
          if (bucket < 0) continue
          if (mix[index] < min[bucket]) min[bucket] = mix[index]
          if (mix[index] > max[bucket]) max[bucket] = mix[index]
        }
        report(Math.min(0.99, sample.timestamp / duration))
      } finally {
        sample.close()
      }
    }
    return { min, max, perSecond }
  } finally {
    input.dispose()
  }
}

/* --------------------------------------------------------------- activity */

async function activity(blob: Blob, start: number, end: number): Promise<ActivitySample[]> {
  const input = openInput(blob)
  try {
    const track = await input.getPrimaryVideoTrack()
    if (!track) throw new JobError("This recording has no picture to look at.")
    if (!(await track.canDecode())) throw new JobError("This browser can’t decode this recording’s video.")
    const width = 160
    const height = Math.max(8, Math.round((width * (await track.getDisplayHeight())) / Math.max(1, await track.getDisplayWidth())))
    // Four samples a second, fewer for long recordings (at most 2400 comparisons).
    const step = Math.max(0.25, (end - start) / 2400)
    const times: number[] = []
    for (let time = start; time < end; time += step) times.push(time)
    const canvas = new OffscreenCanvas(width, height)
    const context = canvas.getContext("2d", { willReadFrequently: true })
    if (!context) throw new JobError("This browser can’t read video frames in a worker.")
    const samples: ActivitySample[] = []
    let previous: Uint8Array | null = null
    let index = 0
    for await (const sample of new VideoSampleSink(track).samplesAtTimestamps(times)) {
      const time = times[index++]
      if (!sample) continue
      try {
        sample.draw(context, 0, 0, width, height)
      } finally {
        sample.close()
      }
      const grey = toGrey(context.getImageData(0, 0, width, height).data)
      if (previous) samples.push({ time, ...diffFrames(previous, grey, width, height) })
      previous = grey
      report(index / times.length)
    }
    return samples
  } finally {
    input.dispose()
  }
}

/* ----------------------------------------------------------------- export */

/** Frames at known times, in order; a missing one repeats the last. */
class FrameReader {
  private iterator: AsyncGenerator<VideoSample | null, void, unknown>
  private current: VideoSample | null = null
  private left: number

  constructor(sink: VideoSampleSink, times: number[]) {
    this.iterator = sink.samplesAtTimestamps(times)
    this.left = times.length
  }

  async next() {
    if (this.left <= 0) return this.current
    this.left--
    const step = await this.iterator.next()
    if (!step.done && step.value) {
      this.current?.close()
      this.current = step.value
    }
    if (this.left === 0) await this.iterator.return(undefined).catch(() => undefined)
    return this.current
  }

  close() {
    this.current?.close()
    this.current = null
    if (this.left > 0) void this.iterator.return(undefined).catch(() => undefined)
    this.left = 0
  }
}

const samplePicture = (sample: VideoSample): Picture => ({
  width: sample.displayWidth,
  height: sample.displayHeight,
  draw: (context, sx, sy, sw, sh, dx, dy, dw, dh) => sample.draw(context, sx, sy, sw, sh, dx, dy, dw, dh),
})

/**
 * One source's sound over one segment, at 48 kHz stereo and the segment's speed: silence where the source hadn't
 * started (or had ended), the source's samples in between.
 */
class SegmentVoice {
  private parts: Float32Array[][] = []
  private queued = 0
  private lead: number
  private source: AsyncGenerator<AudioSample, void, unknown> | null = null
  private converter: PcmConverter | null = null
  private stretcher: TimeStretcher | null
  private ended = false

  /** `toSpeed`: the segment is a speed ramp from `speed` to `toSpeed` (model/ramps.ts). */
  constructor(private track: InputAudioTrack, private from: number, private to: number, private speed: number, private gain: number, toSpeed?: number) {
    if (toSpeed === undefined) {
      this.lead = from < 0 ? Math.round((-from / speed) * RATE) : 0
      this.stretcher = Math.abs(speed - 1) > 1e-3 ? new TimeStretcher(2, RATE, speed) : null
      return
    }
    // A ramp: the input starts `x0` seconds into the segment (later when this track starts after it).
    const length = to - from
    const x0 = Math.max(0, -from)
    const t0 = rampProgramAt(length, speed, toSpeed, x0)
    this.lead = Math.round(t0 * RATE)
    this.stretcher = new TimeStretcher(2, RATE, Math.max(speed, toSpeed), {
      inputAt: (output) => (Math.min(length, rampSourceAt(length, speed, toSpeed, t0 + output / RATE)) - x0) * RATE,
      outputFor: (input) => (rampProgramAt(length, speed, toSpeed, Math.min(length, x0 + input / RATE)) - t0) * RATE,
    })
  }

  private push(planes: Float32Array[]) {
    const frames = planes[0]?.length ?? 0
    if (!frames) return
    this.parts.push(planes.length === 1 ? [planes[0], planes[0]] : planes)
    this.queued += frames
  }

  private stretch(planes: Float32Array[]) {
    return this.stretcher ? this.stretcher.push(planes) : planes
  }

  private async fill(needed: number) {
    while (this.lead > 0 && this.queued < needed) {
      const count = Math.min(this.lead, RATE)
      this.push([new Float32Array(count), new Float32Array(count)])
      this.lead -= count
    }
    if (this.lead > 0) return
    const from = Math.max(0, this.from)
    if (!this.source && !this.ended) {
      if (this.to <= from) { this.ended = true; return }
      this.converter = new PcmConverter(await this.track.getSampleRate(), RATE, 2)
      this.source = new AudioSampleSink(this.track).samples(from, this.to)
    }
    while (this.queued < needed && !this.ended && this.source && this.converter) {
      const step = await this.source.next()
      if (step.done) {
        this.push(this.stretch(this.converter.flush()))
        if (this.stretcher) this.push(this.stretcher.flush())
        this.ended = true
        break
      }
      const sample = step.value
      try {
        const first = Math.max(0, Math.round((from - sample.timestamp) * sample.sampleRate))
        const last = Math.min(sample.numberOfFrames, Math.round((this.to - sample.timestamp) * sample.sampleRate))
        if (last <= first) continue
        const planes = Array.from({ length: sample.numberOfChannels }, (_, channel) => {
          const plane = new Float32Array(last - first)
          sample.copyTo(plane, { planeIndex: channel, format: "f32-planar", frameOffset: first, frameCount: last - first })
          return plane
        })
        this.push(this.stretch(this.converter.push(planes)))
      } finally {
        sample.close()
      }
    }
  }

  /** Adds the next `count` frames into `mix` at `at` (silence once the source runs out). */
  async mixInto(mix: Float32Array[], at: number, count: number) {
    await this.fill(count)
    let done = 0
    while (done < count && this.parts.length) {
      const part = this.parts[0]
      const use = Math.min(count - done, part[0].length)
      for (let channel = 0; channel < 2; channel++) {
        const source = part[Math.min(channel, part.length - 1)]
        const target = mix[channel]
        for (let index = 0; index < use; index++) target[at + done + index] += source[index] * this.gain
      }
      if (use === part[0].length) this.parts.shift()
      else this.parts[0] = part.map((plane) => plane.subarray(use))
      done += use
      this.queued -= use
    }
  }

  close() {
    void this.source?.return(undefined).catch(() => undefined)
    this.source = null
  }
}

type AudioInput = { track: InputAudioTrack; offset: number; gain: number }

/** The finished video's sound, segment by segment, handed out in blocks as the frames are made. */
class Soundtrack {
  private index = 0
  private voices: SegmentVoice[] = []
  private done = 0
  position = 0

  constructor(private segs: Segment[], private inputs: AudioInput[]) {}

  private bounds(segment: Segment) {
    return { first: Math.round(segment.programStart * RATE), last: Math.round(segment.programEnd * RATE) }
  }

  /** The next `count` frames of the mix. */
  async read(count: number) {
    const mix = [new Float32Array(count), new Float32Array(count)]
    let at = 0
    while (at < count && this.index < this.segs.length) {
      const segment = this.segs[this.index]
      const { first, last } = this.bounds(segment)
      if (!this.voices.length && this.done === 0) {
        this.voices = this.inputs.map((input) => new SegmentVoice(input.track, segment.sourceStart - input.offset, segment.sourceEnd - input.offset, segment.speed, input.gain, segment.toSpeed))
      }
      const length = last - first
      const take = Math.min(count - at, length - this.done)
      for (const voice of this.voices) await voice.mixInto(mix, at, take)
      // A short fade at each join, so a cut doesn't click.
      const fade = Math.min(96, Math.floor(length / 4))
      for (let index = 0; index < take; index++) {
        const frame = this.done + index
        const gain = Math.min(1, frame / Math.max(1, fade), (length - frame) / Math.max(1, fade))
        if (gain < 1) { mix[0][at + index] *= gain; mix[1][at + index] *= gain }
      }
      at += take
      this.done += take
      if (this.done >= length) {
        this.voices.forEach((voice) => voice.close())
        this.voices = []
        this.done = 0
        this.index++
      }
    }
    this.position += count
    return mix
  }

  close() {
    this.voices.forEach((voice) => voice.close())
  }
}

async function exportVideo(doc: ScreenProject, media: Record<string, Blob>, settings: ExportSettings): Promise<Exported> {
  const scene = makeScene(doc)
  const duration = programDuration(scene.segs)
  if (!doc.sources.screen || duration <= 0) throw new JobError("There’s nothing to export: the whole recording is cut.")
  const gif = settings.format === "gif"
  const fps = settings.fps
  const size = gif ? gifSize(doc, settings.size) : outputSize(doc.style, settings.size)
  const frames = Math.max(1, Math.round(duration * fps))
  if (gif && frames > MAX_GIF_FRAMES) throw new JobError(`That GIF would have ${frames} frames. GIFs can have up to ${MAX_GIF_FRAMES}: lower the frame rate, or cut the video shorter.`)

  const inputs: Input[] = []
  const open = (id: string | undefined) => {
    const blob = id ? media[id] : undefined
    if (!blob) return null
    const input = openInput(blob)
    inputs.push(input)
    return input
  }
  const readers: FrameReader[] = []
  const images = new Map<string, Picture>()
  const bitmaps: ImageBitmap[] = []
  let soundtrack: Soundtrack | null = null
  try {
    for (const [id, image] of Object.entries(doc.images)) {
      const blob = media[id]
      if (!blob) throw new JobError(`The image “${image.name}” is missing.`)
      const bitmap = await createImageBitmap(blob)
      bitmaps.push(bitmap)
      images.set(id, pictureOf(bitmap, bitmap.width, bitmap.height))
    }
    const times = Array.from({ length: frames }, (_, frame) => programToSource(scene.segs, frame / fps))
    const reader = async (id: string | undefined, offset: number, name: string) => {
      const input = open(id)
      const track = input ? await input.getPrimaryVideoTrack() : null
      if (!track) return null
      if (!(await track.canDecode())) throw new JobError(`This browser can’t decode the video in “${name}”.`)
      const first = await track.getFirstTimestamp()
      const end = (await track.computeDuration()) - 1e-4
      const made = new FrameReader(new VideoSampleSink(track), times.map((time) => Math.max(first, Math.min(end, time - offset + 1e-4))))
      readers.push(made)
      return made
    }
    const screen = await reader(doc.sources.screen.id, 0, doc.sources.screen.name)
    if (!screen) throw new JobError("The recording has no picture in it.")
    const camera = doc.sources.camera && doc.style.camera.visible ? await reader(doc.sources.camera.id, doc.sources.camera.offset, doc.sources.camera.name) : null

    const canvas = new OffscreenCanvas(size.width, size.height)
    const context = canvas.getContext("2d", { alpha: false, willReadFrequently: gif })
    if (!context) throw new JobError("This browser can’t draw video frames in a worker.")
    let layer: OffscreenCanvas | null = null
    const scratch = () => (layer ??= new OffscreenCanvas(size.width, size.height))
    const draw = async (frame: number) => {
      const [screenSample, cameraSample] = await Promise.all([screen.next(), camera ? camera.next() : null])
      const pictures: Pictures = { screen: screenSample ? samplePicture(screenSample) : null, camera: cameraSample ? samplePicture(cameraSample) : null, images }
      drawComposition(context, scene, pictures, { width: size.width, height: size.height, time: times[frame], fps, scratch })
    }

    if (gif) {
      const delay = Math.max(20, Math.round(100 / fps) * 10)
      const plan = { timestamps: times, delays: times.map(() => delay), width: size.width, height: size.height, repeat: 0, start: 0, end: duration, fps }
      async function* canvases() {
        for (let frame = 0; frame < frames; frame++) {
          await draw(frame)
          yield canvas
        }
      }
      const result = await encodeGif(plan, canvases(), (value) => report(Math.min(0.99, value)))
      report(1)
      return { blob: result.blob, width: size.width, height: size.height, duration: frames / fps, frames: result.frames, hasAudio: false }
    }

    const audioInputs: AudioInput[] = []
    const addAudio = async (id: string | undefined, offset: number, gain: number) => {
      if (!id || gain <= 0) return
      const input = open(id)
      const track = input ? await input.getPrimaryAudioTrack() : null
      if (track && (await track.canDecode())) audioInputs.push({ track, offset, gain })
    }
    if (doc.sources.screen.hasAudio) await addAudio(doc.sources.screen.id, 0, doc.style.screenVolume)
    if (doc.sources.mic) await addAudio(doc.sources.mic.id, doc.sources.mic.offset, doc.style.micVolume)
    const hasAudio = audioInputs.length > 0
    const mp4 = settings.format === "mp4"
    if (hasAudio && mp4) await ensureAac()

    const { target, blob } = blobTarget()
    const output = new Output({ format: mp4 ? new Mp4OutputFormat({ fastStart: false }) : new WebMOutputFormat(), target })
    try {
      const bitrate = Math.round(Math.min(40_000_000, Math.max(1_500_000, size.width * size.height * fps * 0.12)))
      const videoSource = new VideoSampleSource({ codec: mp4 ? "avc" : "vp9", quality: new Quality({ bitrate }), sizeChangeBehavior: "deny" })
      output.addVideoTrack(videoSource, { frameRate: fps })
      const audioSource = hasAudio ? new AudioSampleSource({ codec: mp4 ? "aac" : "opus", quality: new Quality({ bitrate: 160_000 }) }) : null
      if (audioSource) output.addAudioTrack(audioSource)
      await output.start()
      soundtrack = hasAudio ? new Soundtrack(scene.segs, audioInputs) : null
      const total = Math.round((frames / fps) * RATE)
      const pump = async (until: number) => {
        if (!soundtrack || !audioSource) return
        while (soundtrack.position < until) {
          const count = Math.min(4800, until - soundtrack.position)
          const timestamp = soundtrack.position / RATE
          const mix = await soundtrack.read(count)
          const data = new Float32Array(count * 2)
          for (let channel = 0; channel < 2; channel++) for (let index = 0; index < count; index++) data[channel * count + index] = Math.max(-1, Math.min(1, mix[channel][index]))
          const sample = new AudioSample({ data, format: "f32-planar", numberOfChannels: 2, sampleRate: RATE, timestamp })
          try { await audioSource.add(sample) } finally { sample.close() }
        }
      }
      for (let frame = 0; frame < frames; frame++) {
        await draw(frame)
        const sample = new VideoSample(canvas, { timestamp: frame / fps, duration: 1 / fps })
        try { await videoSource.add(sample) } finally { sample.close() }
        await pump(Math.min(total, Math.round(((frame + 1) / fps) * RATE)))
        report(Math.min(0.99, (frame + 1) / frames))
      }
      await pump(total)
      videoSource.close()
      audioSource?.close()
      await output.finalize()
      report(1)
      return { blob: blob(mp4 ? "video/mp4" : "video/webm"), width: size.width, height: size.height, duration: frames / fps, frames, hasAudio }
    } catch (error) {
      if (output.state !== "finalized") await output.cancel().catch(() => undefined)
      throw error
    }
  } finally {
    soundtrack?.close()
    readers.forEach((item) => item.close())
    bitmaps.forEach((bitmap) => bitmap.close())
    inputs.forEach((input) => input.dispose())
  }
}

/** A GIF `width` pixels wide at the project's aspect ratio, even sides. */
function gifSize(doc: ScreenProject, width: number) {
  const full = outputSize(doc.style, 1080)
  const height = Math.max(2, Math.round((width * full.height) / full.width / 2) * 2)
  return { width: Math.round(width / 2) * 2, height }
}

scope.onmessage = async (event) => {
  const request = event.data
  lastProgress = 0
  try {
    if (request.kind === "prepare") scope.postMessage({ type: "prepared", result: await prepare(request.blob, request.remux) })
    else if (request.kind === "peaks") {
      const result = await peaks(request.blob, request.perSecond)
      scope.postMessage({ type: "peaks", result }, [result.min.buffer, result.max.buffer])
    } else if (request.kind === "activity") scope.postMessage({ type: "activity", result: await activity(request.blob, request.start, request.end) })
    else scope.postMessage({ type: "exported", result: await exportVideo(request.project, request.media, request.settings) })
  } catch (error) {
    if (!(error instanceof JobError)) console.error(error)
    const message = error instanceof JobError ? error.message
      : request.kind === "export" ? "The export failed. The recording may be damaged, or this browser couldn’t encode the video."
      : "This recording couldn’t be read. It may be damaged, or in a format this browser can’t decode."
    scope.postMessage({ type: "error", message })
  }
}
