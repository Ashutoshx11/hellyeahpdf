/**
 * Renders a timeline to MP4 (H.264/AAC) or WebM (VP9/Opus), offline and frame by frame, with WebCodecs through
 * Mediabunny. Each output frame is the compositing plan at its time (model/compose.ts) drawn by the same renderer the
 * preview uses (render/draw.ts). Video clips are decoded in order with one VideoSampleSink each, fed the exact
 * source times their frames need; sound is decoded in pieces, converted to 48 kHz stereo, time-stretched for clips
 * at another speed, mixed with the same gains as the preview and encoded alongside. Nothing holds more than a frame
 * per clip and a fraction of a second of sound, and the file is written in pieces, so long exports stay in memory.
 * The page cancels by terminating the worker.
 */

import { AudioSample, AudioSampleSink, AudioSampleSource, type Input, Mp4OutputFormat, Output, Quality, VideoSample, VideoSampleSink, VideoSampleSource, WebMOutputFormat } from "mediabunny"

import { PcmConverter, TimeStretcher } from "../../../lib/media/model/time-stretch.ts"
import { EDIT_CHANNELS, EDIT_SAMPLE_RATE } from "../../../lib/media/model/video-edit.ts"
import { blobTarget, ensureAac, openInput } from "../../../lib/media/worker/webcodecs.ts"
import { audioSpans, planFrame, type AudioSpan, type MediaLayer } from "../model/compose.ts"
import { projectDuration, type VideoProject } from "../model/document.ts"
import { exportSize, FORMATS, frameCount, videoBitrate, type ExportSettings } from "../model/export.ts"
import { drawFrame, imageSource, type PictureSource } from "../render/draw.ts"
import { loadWallpaper, wallpaper } from "../../../lib/graphics/wallpapers.ts"
import type { ExportReply, ExportRequest } from "./protocol.ts"

const scope = self as unknown as { onmessage: ((event: MessageEvent<ExportRequest>) => void) | null; postMessage: (message: ExportReply) => void }

class ExportError extends Error {}

/** Reads each video clip's frames in order, at the source times the export asks for (all known in advance). */
class FrameReader {
  private iterator: AsyncGenerator<VideoSample | null, void, unknown>
  private current: VideoSample | null = null
  private left: number

  constructor(sink: VideoSampleSink, times: number[]) {
    this.iterator = sink.samplesAtTimestamps(times)
    this.left = times.length
  }

  /** The frame for the next scheduled time; a missing one repeats the last. */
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

  get finished() {
    return this.left <= 0
  }

  close() {
    this.current?.close()
    this.current = null
    if (this.left > 0) void this.iterator.return(undefined).catch(() => undefined)
    this.left = 0
  }
}

/** Planar stereo frames waiting to be mixed. */
class Queue {
  private parts: Float32Array[][] = []
  length = 0

  push(planes: Float32Array[]) {
    const frames = planes[0]?.length ?? 0
    if (!frames) return
    this.parts.push(planes)
    this.length += frames
  }

  /** Takes up to `count` frames into `into` at `at`, multiplied by gain(i). */
  take(count: number, into: Float32Array[], at: number, gain: (index: number) => number) {
    let done = 0
    while (done < count && this.parts.length) {
      const part = this.parts[0]
      const use = Math.min(count - done, part[0].length)
      for (let channel = 0; channel < into.length; channel++) {
        const source = part[Math.min(channel, part.length - 1)]
        const target = into[channel]
        for (let index = 0; index < use; index++) target[at + done + index] += source[index] * gain(done + index)
      }
      if (use === part[0].length) this.parts.shift()
      else this.parts[0] = part.map((plane) => plane.subarray(use))
      done += use
      this.length -= use
    }
    return done
  }
}

/** One clip's sound at 48 kHz stereo over its span on the timeline: silence before the source starts and after it ends. */
class Voice {
  private queue = new Queue()
  private lead: number
  private source: AsyncGenerator<AudioSample, void, unknown> | null = null
  private converter: PcmConverter | null = null
  private stretcher: TimeStretcher
  private ended = false
  private range = { from: 0, to: 0 }
  /** Where the sound queued so far ends, in source frames from range.from: samples go by their timestamps. */
  private cursor = 0

  constructor(readonly span: AudioSpan, private input: Input) {
    // A crossfade's early start can begin before the source does: silence until it does.
    this.lead = span.sourceFrom < 0 ? Math.round((-span.sourceFrom / span.speed) * EDIT_SAMPLE_RATE) : 0
    this.stretcher = new TimeStretcher(EDIT_CHANNELS, EDIT_SAMPLE_RATE, span.speed)
  }

  private async open() {
    const track = await this.input.getPrimaryAudioTrack()
    const from = Math.max(0, this.span.sourceFrom)
    const to = Math.min(this.span.sourceDuration, this.span.sourceFrom + (this.span.to - this.span.from) * this.span.speed)
    if (!track || to <= from) { this.ended = true; return }
    this.converter = new PcmConverter(await track.getSampleRate(), EDIT_SAMPLE_RATE, EDIT_CHANNELS)
    this.source = new AudioSampleSink(track).samples(from, to)
    this.range = { from, to }
  }

  private async fill(needed: number) {
    while (this.lead > 0 && this.queue.length < needed) {
      const count = Math.min(this.lead, EDIT_SAMPLE_RATE)
      this.queue.push([new Float32Array(count), new Float32Array(count)])
      this.lead -= count
    }
    // The source's sound comes only after all of the silence before it.
    if (this.lead > 0) return
    if (!this.source && !this.ended) await this.open()
    while (this.queue.length < needed && !this.ended && this.source && this.converter) {
      const step = await this.source.next()
      if (step.done) {
        this.queue.push(this.stretcher.push(this.converter.flush()))
        this.queue.push(this.stretcher.flush())
        this.ended = true
        break
      }
      const sample = step.value
      try {
        // Audio that starts late or has gaps keeps them as silence, so it stays in sync with the picture.
        const at = Math.round((sample.timestamp - this.range.from) * sample.sampleRate)
        const from = Math.max(0, -at, this.cursor - at)
        const to = Math.min(sample.numberOfFrames, Math.round((this.range.to - sample.timestamp) * sample.sampleRate))
        if (to <= from) continue
        for (let gap = at + from - this.cursor; gap > 0; gap -= sample.sampleRate) {
          const count = Math.min(gap, sample.sampleRate)
          this.queue.push(this.stretcher.push(this.converter.push(Array.from({ length: sample.numberOfChannels }, () => new Float32Array(count)))))
        }
        this.cursor = at + to
        const planes = Array.from({ length: sample.numberOfChannels }, (_, channel) => {
          const plane = new Float32Array(to - from)
          sample.copyTo(plane, { planeIndex: channel, format: "f32-planar", frameOffset: from, frameCount: to - from })
          return plane
        })
        this.queue.push(this.stretcher.push(this.converter.push(planes)))
      } finally {
        sample.close()
      }
    }
  }

  /** Adds `count` frames of this voice into `mix` at `at`, the first being timeline frame `position`. */
  async mixInto(mix: Float32Array[], at: number, position: number, count: number) {
    await this.fill(count)
    // Gains are worked out every 128 frames and interpolated between: the curves are straight lines in between.
    const step = 128
    const gains: number[] = []
    for (let index = 0; index <= count + step; index += step) gains.push(this.span.gainAt((position + index) / EDIT_SAMPLE_RATE))
    const gain = (index: number) => {
      const slot = Math.floor(index / step)
      const fraction = (index - slot * step) / step
      return gains[slot] + (gains[slot + 1] - gains[slot]) * fraction
    }
    this.queue.take(count, mix, at, gain)
  }

  close() {
    void this.source?.return(undefined).catch(() => undefined)
    this.source = null
  }
}

async function render(doc: VideoProject, media: Record<string, Blob>, settings: ExportSettings, report: (value: number) => void) {
  const duration = projectDuration(doc)
  if (duration <= 0) throw new ExportError("The timeline is empty. Add a clip first.")
  const { width, height } = exportSize(doc, settings.scale)
  const fps = settings.fps
  const frames = frameCount(duration, fps)
  const scale = width / doc.width
  const format = FORMATS[settings.format]

  // Every video clip's source times, frame by frame, from the same plan the frames are drawn from.
  const schedules = new Map<string, number[]>()
  for (let frame = 0; frame < frames; frame++) {
    for (const layer of planFrame(doc, frame / fps).layers) {
      if (layer.type !== "media" || layer.kind !== "video") continue
      let list = schedules.get(layer.clipId)
      if (!list) schedules.set(layer.clipId, (list = []))
      list.push(layer.sourceTime)
    }
  }
  const spans = audioSpans(doc).filter((span) => span.to > span.from && span.from < frames / fps)
  const hasAudio = spans.length > 0
  if (hasAudio && format.audio === "aac") await ensureAac()

  const inputs = new Map<string, Input>()
  const inputFor = (assetId: string) => {
    let input = inputs.get(assetId)
    if (!input) {
      const blob = media[assetId]
      if (!blob) throw new ExportError(`A file this project uses (${doc.assets[assetId]?.name ?? assetId}) is missing.`)
      inputs.set(assetId, (input = openInput(blob)))
    }
    return input
  }
  const images = new Map<string, ImageBitmap>()
  const readers = new Map<string, FrameReader>()
  const voices = new Map<string, Voice>()
  const { target, blob } = blobTarget()
  const output = new Output({ format: settings.format === "mp4" ? new Mp4OutputFormat({ fastStart: false }) : new WebMOutputFormat(), target })
  try {
    const videoSource = new VideoSampleSource({ codec: format.video, quality: new Quality({ bitrate: videoBitrate(width, height, fps) }), sizeChangeBehavior: "deny" })
    output.addVideoTrack(videoSource, { frameRate: fps })
    const audioSource = hasAudio ? new AudioSampleSource({ codec: format.audio, quality: new Quality({ bitrate: 160_000 }) }) : null
    if (audioSource) output.addAudioTrack(audioSource)
    await output.start()

    const canvas = new OffscreenCanvas(width, height)
    const context = canvas.getContext("2d", { alpha: false })
    if (!context) throw new ExportError("This browser can’t draw video frames in a worker.")

    let audioPosition = 0
    const totalAudio = Math.round((frames / fps) * EDIT_SAMPLE_RATE)
    const pumpAudio = async (until: number) => {
      if (!audioSource) return
      while (audioPosition < until) {
        const count = Math.min(4800, until - audioPosition)
        const mix = [new Float32Array(count), new Float32Array(count)]
        for (const span of spans) {
          const first = Math.round(span.from * EDIT_SAMPLE_RATE)
          const last = Math.round(span.to * EDIT_SAMPLE_RATE)
          if (last <= audioPosition || first >= audioPosition + count) continue
          let voice = voices.get(span.clipId)
          if (!voice) voices.set(span.clipId, (voice = new Voice(span, inputFor(span.assetId))))
          const from = Math.max(first, audioPosition)
          const to = Math.min(last, audioPosition + count)
          await voice.mixInto(mix, from - audioPosition, from, to - from)
          if (to >= last) { voice.close(); voices.delete(span.clipId) }
        }
        const data = new Float32Array(count * 2)
        for (let channel = 0; channel < 2; channel++) {
          const plane = mix[channel]
          for (let index = 0; index < count; index++) data[channel * count + index] = Math.max(-1, Math.min(1, plane[index]))
        }
        const sample = new AudioSample({ data, format: "f32-planar", numberOfChannels: 2, sampleRate: EDIT_SAMPLE_RATE, timestamp: audioPosition / EDIT_SAMPLE_RATE })
        try { await audioSource.add(sample) } finally { sample.close() }
        audioPosition += count
      }
    }

    // The wallpaper's full picture, decoded once; the export never draws its placeholder colour.
    const backdrop = doc.wallpaper ? await loadWallpaper(wallpaper(doc.wallpaper)).catch(() => { throw new ExportError(`The wallpaper “${wallpaper(doc.wallpaper!).name}” couldn’t load. Check the connection and try again.`) }) : null
    for (let frame = 0; frame < frames; frame++) {
      const time = frame / fps
      const plan = planFrame(doc, time)
      const sources = new Map<string, PictureSource>()
      for (const layer of plan.layers) {
        if (layer.type !== "media") continue
        if (layer.kind === "image") {
          let image = images.get(layer.assetId)
          if (!image) {
            const file = media[layer.assetId]
            if (!file) throw new ExportError(`A file this project uses (${doc.assets[layer.assetId]?.name ?? layer.assetId}) is missing.`)
            images.set(layer.assetId, (image = await createImageBitmap(file)))
          }
          const asset = doc.assets[layer.assetId]
          sources.set(layer.clipId, imageSource(image, image.width, image.height, asset.width, asset.height))
          continue
        }
        let reader = readers.get(layer.clipId)
        if (!reader) {
          const track = await inputFor(layer.assetId).getPrimaryVideoTrack()
          if (!track) throw new ExportError(`“${doc.assets[layer.assetId]?.name}” has no video in it.`)
          if (!(await track.canDecode())) throw new ExportError(`This browser can’t decode the video in “${doc.assets[layer.assetId]?.name}”.`)
          const first = await track.getFirstTimestamp()
          const end = (await track.computeDuration()) - 1e-4
          const times = (schedules.get(layer.clipId) ?? []).map((value) => Math.max(first, Math.min(end, value + 1e-4)))
          readers.set(layer.clipId, (reader = new FrameReader(new VideoSampleSink(track), times)))
        }
        const sample = await reader.next()
        if (sample) sources.set(layer.clipId, { draw: (target, sx, sy, sw, sh, dx, dy, dw, dh) => sample.draw(target, sx, sy, sw, sh, dx, dy, dw, dh) })
      }
      drawFrame(context, plan, (layer: MediaLayer) => sources.get(layer.clipId) ?? null, scale, backdrop)
      for (const [clipId, reader] of readers) if (reader.finished) { reader.close(); readers.delete(clipId) }
      const out = new VideoSample(canvas, { timestamp: time, duration: 1 / fps })
      try { await videoSource.add(out) } finally { out.close() }
      await pumpAudio(Math.min(totalAudio, Math.round(((frame + 1) / fps) * EDIT_SAMPLE_RATE)))
      report(Math.min(0.99, (frame + 1) / frames))
    }
    await pumpAudio(totalAudio)
    videoSource.close()
    audioSource?.close()
    await output.finalize()
    report(1)
    return { blob: blob(format.mime), width, height, duration: frames / fps, frames, hasAudio }
  } catch (error) {
    if (output.state !== "finalized") await output.cancel().catch(() => undefined)
    throw error
  } finally {
    readers.forEach((reader) => reader.close())
    voices.forEach((voice) => voice.close())
    images.forEach((image) => image.close())
    inputs.forEach((input) => input.dispose())
  }
}

scope.onmessage = async (event) => {
  const { project, media, settings } = event.data
  let last = 0
  try {
    // Clips whose media went missing would draw nothing; say so instead.
    for (const track of project.tracks) for (const clip of track.clips) if (clip.kind !== "text" && !media[clip.assetId]) throw new ExportError(`A file a clip uses (${project.assets[clip.assetId]?.name ?? "unknown"}) is missing.`)
    const result = await render(project, media, settings, (value) => {
      // Progress at most every half percent.
      if (value - last >= 0.005 || value === 1) { last = value; scope.postMessage({ type: "progress", value }) }
    })
    scope.postMessage({ type: "done", ...result })
  } catch (error) {
    const message = error instanceof ExportError ? error.message : error instanceof Error && error.name === "MediaJobError" ? error.message : "The export failed. One of the files may be damaged, or this browser couldn’t encode the video."
    if (!(error instanceof ExportError)) console.error(error)
    scope.postMessage({ type: "error", message })
  }
}
