/**
 * The Screen Recorder's worker, one job per worker (the page cancels by terminating it):
 *
 * - prepare: reads a recording's length, size and tracks, and rewrites a MediaRecorder WebM (which has no length
 *   or index) into a seekable one, copying the packets.
 * - peaks: the sound's waveform, min and max per bucket.
 * - clicks: greyscale frames about ten times a second, for Suggest clicks (model/click-finder.ts).
 * - activity: small greyscale frames a few times a second, each compared with the last (frame differencing), for
 *   "Suggest zooms".
 * - export: renders the finished video frame by frame with the same drawing code as the preview (render/draw.ts)
 *   and encodes it with WebCodecs through Mediabunny (the shared media engine's library): MP4 (H.264/AAC), WebM
 *   (VP9/Opus) or GIF (gifenc, as lib/media does). Every take is read with its own decoders and drawn with the
 *   frame composer the preview uses (render/frame.ts: takes, title cards, crossfades). Sound is each take's
 *   recording and microphone, cut and time-stretched to match the picture, plus the background music with its
 *   fades and ducking (model/music.ts) and the click sounds (model/cursor.ts), mixed at 48 kHz.
 */

import {
  AudioSample, AudioSampleSink, AudioSampleSource, Conversion, Mp4OutputFormat, Output, Quality, VideoSample, VideoSampleSink, VideoSampleSource, WebMOutputFormat,
  type InputAudioTrack, type Input,
} from "mediabunny"

import { PcmConverter, TimeStretcher } from "../../../lib/media/model/time-stretch.ts"
import { encodeGif } from "../../../lib/media/worker/gif.ts"
import { blobTarget, ensureAac, openInput } from "../../../lib/media/worker/webcodecs.ts"
import { outputSize, wallpaper } from "../model/layout.ts"
import { loadWallpaper } from "../../../lib/graphics/wallpapers.ts"
import { clickSamples, clickSoundTimes, cursorOf } from "../model/cursor.ts"
import { musicGain, musicPosition, planMusic, voiceSources, type MusicPlan } from "../model/music.ts"
import type { ScreenProject, Source } from "../model/project.ts"
import { diffFrames, toGrey, type ActivitySample } from "../model/suggest.ts"
import { ClickFinder, type FoundClick } from "../model/click-finder.ts"
import { rampProgramAt, rampSourceAt } from "../model/ramps.ts"
import { clipAt, isTake, joinGain, placedSources, type Join, type Placed, type TakeClip } from "../model/takes.ts"
import { programDuration, programToSource, type Segment } from "../model/timeline.ts"
import { pictureOf, wallpaperKey, type Picture, type Pictures } from "../render/draw.ts"
import { drawFrame, frameClips, makeComposition } from "../render/clips.ts"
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

async function peaks(blob: Blob, perSecond: number, quiet = false) {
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
        if (!quiet) report(Math.min(0.99, sample.timestamp / duration))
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

/* ----------------------------------------------------------------- clicks */

/** Greyscale frames about ten times a second (fewer for long recordings, at most 3000), fed to the click finder. */
async function findClicks(blob: Blob, start: number, end: number): Promise<FoundClick[]> {
  const input = openInput(blob)
  try {
    const track = await input.getPrimaryVideoTrack()
    if (!track) throw new JobError("This recording has no picture to look at.")
    if (!(await track.canDecode())) throw new JobError("This browser can’t decode this recording’s video.")
    // Wide enough that the pointer is a few pixels across.
    const width = 320
    const height = Math.max(8, Math.round((width * (await track.getDisplayHeight())) / Math.max(1, await track.getDisplayWidth())))
    const step = Math.max(0.1, (end - start) / 3000)
    const times: number[] = []
    for (let time = start; time < end; time += step) times.push(time)
    const canvas = new OffscreenCanvas(width, height)
    const context = canvas.getContext("2d", { willReadFrequently: true })
    if (!context) throw new JobError("This browser can’t read video frames in a worker.")
    const finder = new ClickFinder(width, height)
    let index = 0
    for await (const sample of new VideoSampleSink(track).samplesAtTimestamps(times)) {
      const time = times[index++]
      if (!sample) continue
      try {
        sample.draw(context, 0, 0, width, height)
      } finally {
        sample.close()
      }
      finder.add(time, toGrey(context.getImageData(0, 0, width, height).data))
      report(index / times.length)
    }
    return finder.clicks()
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
  /** Where the sound queued so far ends, in source frames from the start of the range. */
  private cursor = 0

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
        // Sound that starts late or has gaps keeps them as silence, so it stays in sync with the picture.
        const at = Math.round((sample.timestamp - from) * sample.sampleRate)
        const first = Math.max(0, -at, this.cursor - at)
        const last = Math.min(sample.numberOfFrames, Math.round((this.to - sample.timestamp) * sample.sampleRate))
        if (last <= first) continue
        for (let gap = at + first - this.cursor; gap > 0; gap -= sample.sampleRate) {
          const count = Math.min(gap, sample.sampleRate)
          this.push(this.stretch(this.converter.push(Array.from({ length: sample.numberOfChannels }, () => new Float32Array(count)))))
        }
        this.cursor = at + last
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

/**
 * The finished video's sound, segment by segment, handed out in blocks as the frames are made: each segment is the
 * sound of the take it belongs to (`inputs`), dipped across crossfades, with the background music mixed in.
 */
class Soundtrack {
  private index = 0
  private voices: SegmentVoice[] = []
  private done = 0
  position = 0

  constructor(private segs: Segment[], private inputs: (segment: Segment) => AudioInput[], private joins: Join[], private music: MusicTrack | null, private clicks: ClickTrack | null = null) {}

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
        this.voices = this.inputs(segment).map((input) => new SegmentVoice(input.track, segment.sourceStart - input.offset, segment.sourceEnd - input.offset, segment.speed, input.gain, segment.toSpeed))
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
    if (this.joins.some((join) => join.fade > 0)) {
      for (let index = 0; index < count; index++) {
        const gain = joinGain(this.joins, (this.position + index) / RATE)
        if (gain < 1) { mix[0][index] *= gain; mix[1][index] *= gain }
      }
    }
    this.music?.mixInto(mix, this.position, count)
    this.clicks?.mixInto(mix, this.position, count)
    this.position += count
    return mix
  }

  close() {
    this.voices.forEach((voice) => voice.close())
  }
}

/** The click sound (model/cursor.ts) laid on the video at each click's moment, the same samples the preview plays. */
class ClickTrack {
  constructor(private starts: number[], private samples: Float32Array, private gain: number) {}

  static make(doc: ScreenProject, segs: Segment[]) {
    const style = cursorOf(doc.style)
    const times = clickSoundTimes(doc, segs)
    if (!times.length || style.sound === "none") return null
    return new ClickTrack(times.map((time) => Math.round(time * RATE)), clickSamples(style.sound, RATE), style.volume)
  }

  mixInto(mix: Float32Array[], position: number, count: number) {
    for (const start of this.starts) {
      const first = Math.max(position, start)
      const last = Math.min(position + count, start + this.samples.length)
      for (let frame = first; frame < last; frame++) {
        const value = this.samples[frame - start] * this.gain
        mix[0][frame - position] += value
        mix[1][frame - position] += value
      }
    }
  }
}

/** The background music, decoded once (as much as the video needs) and laid under the video with its gain curve. */
class MusicTrack {
  private constructor(private planes: Float32Array[], private plan: MusicPlan) {}

  static async open(input: Input, plan: MusicPlan, total: number) {
    const track = await input.getPrimaryAudioTrack()
    if (!track || !(await track.canDecode())) throw new JobError(`This browser can’t decode the music “${plan.music.file.name}”.`)
    const length = Math.min(plan.music.file.duration, total + 1)
    const frames = Math.ceil(length * RATE)
    const planes = [new Float32Array(frames), new Float32Array(frames)]
    const converter = new PcmConverter(await track.getSampleRate(), RATE, 2)
    let at = 0
    const add = (chunk: Float32Array[]) => {
      const count = Math.min(chunk[0]?.length ?? 0, frames - at)
      if (count <= 0) return
      for (let channel = 0; channel < 2; channel++) planes[channel].set(chunk[Math.min(channel, chunk.length - 1)].subarray(0, count), at)
      at += count
    }
    for await (const sample of new AudioSampleSink(track).samples(0, length)) {
      try {
        const chunk = Array.from({ length: sample.numberOfChannels }, (_, channel) => {
          const plane = new Float32Array(sample.numberOfFrames)
          sample.copyTo(plane, { planeIndex: channel, format: "f32-planar" })
          return plane
        })
        add(converter.push(chunk))
      } finally {
        sample.close()
      }
      if (at >= frames) break
    }
    add(converter.flush())
    // Shorter than its stated length (rounding): the music's real end.
    return new MusicTrack(at < frames ? planes.map((plane) => plane.subarray(0, at)) : planes, plan)
  }

  mixInto(mix: Float32Array[], position: number, count: number) {
    const length = this.planes[0].length
    if (!length) return
    for (let index = 0; index < count; index++) {
      const program = (position + index) / RATE
      const at = musicPosition(this.plan.music, program)
      if (at === null) continue
      const frame = this.plan.music.loop ? Math.round(at * RATE) % length : Math.round(at * RATE)
      if (frame >= length) continue
      const gain = musicGain(this.plan, program)
      mix[0][index] += this.planes[0][frame] * gain
      mix[1][index] += this.planes[1][frame] * gain
    }
  }
}

/** The frames one take is needed for (playing, or held during a crossfade), with the take's time at each. */
type TakeFrames = { placed: Placed<TakeClip>; frames: number[]; times: number[]; next: number; screen: FrameReader | null; camera: FrameReader | null; pictures: { screen: Picture | null; camera: Picture | null } }

async function exportVideo(doc: ScreenProject, media: Record<string, Blob>, settings: ExportSettings): Promise<Exported> {
  const composition = makeComposition(doc)
  const scene = composition.scene
  const duration = programDuration(scene.segs)
  if (!composition.placed.length || duration <= 0) throw new JobError("There’s nothing to export: the whole recording is cut.")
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
    // The wallpaper's picture, decoded the same way the preview does it, so both draw the same pixels.
    if (doc.style.background.kind === "wallpaper") {
      const paper = wallpaper(doc.style.background.id)
      const bitmap = await loadWallpaper(paper).catch(() => { throw new JobError(`The wallpaper “${paper.name}” couldn’t load. Check the connection and try again.`) })
      if (bitmap) images.set(wallpaperKey(paper.id), pictureOf(bitmap, bitmap.width, bitmap.height))
    }
    const times = Array.from({ length: frames }, (_, frame) => programToSource(scene.segs, frame / fps))

    // Which frames each take is drawn in, and at what time.
    const takes = new Map<string, TakeFrames>()
    const need = (placed: Placed, frame: number, time: number) => {
      if (!isTake(placed)) return
      let entry = takes.get(placed.clip.id)
      if (!entry) takes.set(placed.clip.id, (entry = { placed, frames: [], times: [], next: 0, screen: null, camera: null, pictures: { screen: null, camera: null } }))
      entry.frames.push(frame)
      entry.times.push(time)
    }
    for (let frame = 0; frame < frames; frame++) {
      const { main, blend } = frameClips(composition, times[frame])
      if (main) need(main, frame, times[frame])
      if (blend) need(blend.clip, frame, blend.time)
    }
    const reader = async (source: Source | null, list: number[]) => {
      const input = source ? open(source.id) : null
      const track = input ? await input.getPrimaryVideoTrack() : null
      if (!source || !track) return null
      if (!(await track.canDecode())) throw new JobError(`This browser can’t decode the video in “${source.name}”.`)
      const first = await track.getFirstTimestamp()
      const end = (await track.computeDuration()) - 1e-4
      const made = new FrameReader(new VideoSampleSink(track), list.map((time) => Math.max(first, Math.min(end, time - source.offset + 1e-4))))
      readers.push(made)
      return made
    }
    for (const entry of takes.values()) {
      const [screen, ...rest] = placedSources(entry.placed)
      entry.screen = await reader(screen, entry.times)
      if (!entry.screen) throw new JobError(`“${screen.name}” has no picture in it.`)
      const camera = rest.find((source) => source.kind === "camera") ?? null
      entry.camera = camera && doc.style.camera.visible ? await reader(camera, entry.times) : null
    }

    const canvas = new OffscreenCanvas(size.width, size.height)
    const context = canvas.getContext("2d", { alpha: false, willReadFrequently: gif })
    if (!context) throw new JobError("This browser can’t draw video frames in a worker.")
    let layer: OffscreenCanvas | null = null
    let blendLayer: OffscreenCanvas | null = null
    const scratch = () => (layer ??= new OffscreenCanvas(size.width, size.height))
    const pictures = (clipId: string | null): Pictures => {
      const entry = clipId ? takes.get(clipId) : undefined
      return { screen: entry?.pictures.screen ?? null, camera: entry?.pictures.camera ?? null, images }
    }
    const draw = async (frame: number) => {
      for (const entry of takes.values()) {
        if (entry.frames[entry.next] !== frame) continue
        entry.next++
        const [screenSample, cameraSample] = await Promise.all([entry.screen ? entry.screen.next() : null, entry.camera ? entry.camera.next() : null])
        entry.pictures = { screen: screenSample ? samplePicture(screenSample) : null, camera: cameraSample ? samplePicture(cameraSample) : null }
      }
      drawFrame(context, composition, pictures, { width: size.width, height: size.height, time: times[frame], fps, scratch, blendLayer: () => (blendLayer ??= new OffscreenCanvas(size.width, size.height)) })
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

    // Each take's sound: its recording (when it has sound) and its microphone, at the project's volumes.
    const takeAudio = new Map<string, AudioInput[]>()
    for (const placed of composition.placed) {
      if (!isTake(placed)) continue
      const list: AudioInput[] = []
      for (const source of placedSources(placed)) {
        const gain = source.kind === "screen" ? (source.hasAudio ? doc.style.screenVolume : 0) : source.kind === "mic" ? doc.style.micVolume : 0
        if (gain <= 0) continue
        const track = await open(source.id)?.getPrimaryAudioTrack()
        if (track && (await track.canDecode())) list.push({ track, offset: source.offset, gain })
      }
      takeAudio.set(placed.clip.id, list)
    }
    // Ducking reads the voice's level the way the preview does: from each voice's peaks.
    let music: MusicTrack | null = null
    if (doc.music) {
      const musicInput = open(doc.music.file.id)
      if (!musicInput) throw new JobError(`The music “${doc.music.file.name}” is missing.`)
      const levels: Record<string, { min: Float32Array; max: Float32Array; perSecond: number }> = {}
      if (doc.music.duck.on) {
        for (const voice of voiceSources(doc)) {
          const blob = media[voice.id]
          if (blob && !levels[voice.id]) levels[voice.id] = await peaks(blob, 100, true)
        }
      }
      const plan = planMusic(doc, scene.segs, levels, duration)
      if (plan) music = await MusicTrack.open(musicInput, plan, duration)
    }
    const clickTrack = ClickTrack.make(doc, scene.segs)
    const hasAudio = [...takeAudio.values()].some((list) => list.length > 0) || music !== null || clickTrack !== null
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
      const inputsFor = (segment: Segment) => {
        const placed = clipAt(composition.placed, (segment.sourceStart + segment.sourceEnd) / 2)
        return placed ? takeAudio.get(placed.clip.id) ?? [] : []
      }
      soundtrack = hasAudio ? new Soundtrack(scene.segs, inputsFor, composition.joins, music, clickTrack) : null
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
    else if (request.kind === "clicks") scope.postMessage({ type: "clicks", result: await findClicks(request.blob, request.start, request.end) })
    else scope.postMessage({ type: "exported", result: await exportVideo(request.project, request.media, request.settings) })
  } catch (error) {
    if (!(error instanceof JobError)) console.error(error)
    const message = error instanceof JobError ? error.message
      : request.kind === "export" ? "The export failed. The recording may be damaged, or this browser couldn’t encode the video."
      : "This recording couldn’t be read. It may be damaged, or in a format this browser can’t decode."
    scope.postMessage({ type: "error", message })
  }
}
