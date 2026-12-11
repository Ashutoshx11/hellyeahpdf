/**
 * The WebCodecs path for the editing jobs. Frames are decoded one at a time (VideoSampleSink), drawn onto an
 * OffscreenCanvas with the plan's crop, turn, flip, scale and pad, and encoded at a fixed frame rate; sound is
 * decoded in pieces, converted to 48 kHz stereo, time-stretched when the speed changes, and encoded alongside.
 * Nothing holds more than a frame or a few hundred milliseconds of sound, so long and HD clips stay within memory.
 * A plain keyframe cut skips all that and copies packets with Mediabunny's Conversion. Reversing is two passes (see
 * reverseEdit).
 */

import {
  AudioSample, AudioSampleSink, AudioSampleSource, Conversion, EncodedPacketSink, type Input, Mp4OutputFormat, Output, Quality, VideoSample, VideoSampleSink,
  VideoSampleSource, WebMOutputFormat,
} from "mediabunny"

import { paintCaption, type CaptionOverlay } from "../model/captions.ts"
import type { ConcatJob, EditAudioSettings, EditJob, EditVideoSettings } from "../model/edit-types.ts"
import { MediaJobError } from "../model/errors.ts"
import { CONTAINER } from "../model/formats.ts"
import { safeColor, type FramePlan } from "../model/geometry.ts"
import { PcmConverter, TimeStretcher } from "../model/time-stretch.ts"
import { clampRange } from "../model/timing.ts"
import type { MediaProbe } from "../model/types.ts"
import { EDIT_CHANNELS, EDIT_SAMPLE_RATE, planConcat, planEdit, reverseIntraBitrate, segmentFrameTimes, type Segment, type SegmentPlan } from "../model/video-edit.ts"
import { blobTarget, ensureAac, openInput, type Report } from "./webcodecs.ts"

type Clip = { file: Blob; probe: MediaProbe }

/** Keeps the video and audio pumps within a second of each other, so the muxer never has to buffer much of either. */
class Pacer {
  private times = new Map<string, number>()
  private waiting: (() => void)[] = []

  open(track: string) {
    this.times.set(track, 0)
  }

  close(track: string) {
    this.times.delete(track)
    this.wake()
  }

  async advance(track: string, time: number) {
    this.times.set(track, time)
    this.wake()
    for (;;) {
      const others = [...this.times].filter(([name]) => name !== track).map(([, value]) => value)
      if (!others.length || time <= Math.min(...others) + 1) return
      await new Promise<void>((resolve) => this.waiting.push(resolve))
    }
  }

  private wake() {
    const waiting = this.waiting
    this.waiting = []
    waiting.forEach((resolve) => resolve())
  }
}

const quality = (settings: { bitrate?: number; quality?: number }) => new Quality(settings.bitrate ? { bitrate: settings.bitrate } : { quality: settings.quality ?? 0.75 })

/** Draws one frame of a plan onto `context`. Pictures with rotation metadata are first made upright. */
class FramePainter {
  private readonly context: OffscreenCanvasRenderingContext2D
  private upright: OffscreenCanvas | null = null
  private small: OffscreenCanvas | null = null

  constructor(canvas: OffscreenCanvas) {
    const context = canvas.getContext("2d", { alpha: false })
    if (!context) throw new MediaJobError("This browser can’t draw video frames here.")
    this.context = context
  }

  paint(sample: VideoSample | null, plan: FramePlan) {
    const context = this.context
    if (!sample) return
    const source = this.uprightSource(sample)
    const { x, y, width, height } = plan.source
    const draw = (target: OffscreenCanvasRenderingContext2D, dx: number, dy: number, dw: number, dh: number) => {
      if (source instanceof OffscreenCanvas) target.drawImage(source, x, y, width, height, dx, dy, dw, dh)
      else source.draw(target, x, y, width, height, dx, dy, dw, dh)
    }
    context.setTransform(1, 0, 0, 1, 0, 0)
    context.imageSmoothingQuality = "high"
    if (plan.background?.kind === "color") {
      context.fillStyle = safeColor(plan.background.color)
      context.fillRect(0, 0, plan.width, plan.height)
    } else if (plan.background?.kind === "blur") {
      // A blurred copy behind the picture: drawn tiny, then stretched back up, which blurs cheaply and evenly.
      const small = (this.small ??= new OffscreenCanvas(Math.max(2, Math.round(plan.width / 24)), Math.max(2, Math.round(plan.height / 24))))
      const smallContext = small.getContext("2d")!
      smallContext.imageSmoothingQuality = "high"
      const scale = Math.max(small.width / width, small.height / height)
      draw(smallContext, (small.width - width * scale) / 2, (small.height - height * scale) / 2, width * scale, height * scale)
      context.drawImage(small, 0, 0, plan.width, plan.height)
      context.fillStyle = "rgba(0, 0, 0, 0.25)"
      context.fillRect(0, 0, plan.width, plan.height)
    }
    const { dest } = plan
    context.translate(dest.x + dest.width / 2, dest.y + dest.height / 2)
    // Flipping is in the frame as seen after turning; turning happens first.
    context.scale(plan.flipH ? -1 : 1, plan.flipV ? -1 : 1)
    context.rotate((plan.rotate * Math.PI) / 180)
    const turned = plan.rotate % 180 !== 0
    const dw = turned ? dest.height : dest.width
    const dh = turned ? dest.width : dest.height
    draw(context, -dw / 2, -dh / 2, dw, dh)
    context.setTransform(1, 0, 0, 1, 0, 0)
  }

  /** The sample as it's shown: crops are in these coordinates. */
  private uprightSource(sample: VideoSample): VideoSample | OffscreenCanvas {
    if (!sample.rotation && !sample.flip) return sample
    const width = sample.displayWidth
    const height = sample.displayHeight
    if (!this.upright || this.upright.width !== width || this.upright.height !== height) this.upright = new OffscreenCanvas(width, height)
    sample.drawWithFit(this.upright.getContext("2d")!, { fit: "fill" })
    return this.upright
  }
}

function makeOutput(container: "mp4" | "webm") {
  const { target, blob } = blobTarget()
  // MP4 index at the end: written as the file is made, with no second copy in memory.
  const output = new Output({ format: container === "mp4" ? new Mp4OutputFormat({ fastStart: false }) : new WebMOutputFormat(), target })
  return { output, blob: () => blob(CONTAINER[container].mime) }
}

/** Converts decoded sound to the output's rate and layout and time-stretches it, writing exactly `segment.audioFrames`. */
async function pumpSegmentAudio(input: Input | null, segment: Segment, emit: (planes: Float32Array[]) => Promise<void>) {
  let written = 0
  const send = async (planes: Float32Array[]) => {
    const room = segment.audioFrames - written
    const count = Math.min(room, planes[0]?.length ?? 0)
    if (count <= 0) return
    written += count
    await emit(planes.map((plane) => plane.subarray(0, count)))
  }
  const track = !segment.silent && input ? await input.getPrimaryAudioTrack() : null
  if (track) {
    const rate = await track.getSampleRate()
    const converter = new PcmConverter(rate, EDIT_SAMPLE_RATE, EDIT_CHANNELS)
    const stretcher = new TimeStretcher(EDIT_CHANNELS, EDIT_SAMPLE_RATE, segment.speed)
    // Where the sound written so far ends, in source frames from segment.start. Samples are placed by their
    // timestamps, so audio that starts late (or has gaps) stays in sync with the picture instead of sliding earlier.
    let cursor = 0
    for await (const sample of new AudioSampleSink(track).samples(segment.start, segment.end)) {
      try {
        const at = Math.round((sample.timestamp - segment.start) * sample.sampleRate)
        // Only the part inside the range, and not what overlaps sound already written.
        const from = Math.max(0, -at, cursor - at)
        const to = Math.min(sample.numberOfFrames, Math.round((segment.end - sample.timestamp) * sample.sampleRate))
        if (to <= from) continue
        for (let gap = at + from - cursor; gap > 0; gap -= sample.sampleRate) {
          const count = Math.min(gap, sample.sampleRate)
          await send(stretcher.push(converter.push(Array.from({ length: sample.numberOfChannels }, () => new Float32Array(count)))))
        }
        cursor = at + to
        const planes = Array.from({ length: sample.numberOfChannels }, (_, channel) => {
          const plane = new Float32Array(to - from)
          sample.copyTo(plane, { planeIndex: channel, format: "f32-planar", frameOffset: from, frameCount: to - from })
          return plane
        })
        await send(stretcher.push(converter.push(planes)))
      } finally {
        sample.close()
      }
      if (written >= segment.audioFrames) break
    }
    await send(stretcher.push(converter.flush()))
    await send(stretcher.flush())
  }
  // Silence for a clip without sound, or to make up a short one.
  while (written < segment.audioFrames) {
    const count = Math.min(EDIT_SAMPLE_RATE, segment.audioFrames - written)
    await send(Array.from({ length: EDIT_CHANNELS }, () => new Float32Array(count)))
  }
}

/** Renders segments of these clips (in order) into one file. */
type RenderSettings = {
  container: "mp4" | "webm"
  video: EditVideoSettings
  audio: EditAudioSettings | null
  overlay?: CaptionOverlay
  /** Seconds between keyframes; 0 makes every frame one. Mediabunny's default (2 s) when absent. */
  keyFrameInterval?: number
}

async function render(clips: Clip[], plan: SegmentPlan, settings: RenderSettings, report: Report) {
  if (plan.hasAudio && settings.audio?.codec === "aac") await ensureAac()
  const inputs = clips.map((clip) => openInput(clip.file))
  const { output, blob } = makeOutput(settings.container)
  try {
    const videoSource = new VideoSampleSource({ codec: settings.video.codec, quality: quality(settings.video), sizeChangeBehavior: "deny", keyFrameInterval: settings.keyFrameInterval })
    output.addVideoTrack(videoSource, { frameRate: plan.fps })
    const audioSource = plan.hasAudio && settings.audio ? new AudioSampleSource({ codec: settings.audio.codec, quality: new Quality({ bitrate: settings.audio.bitrate ?? 128_000 }) }) : null
    if (audioSource) output.addAudioTrack(audioSource)
    await output.start()

    const pacer = new Pacer()
    pacer.open("video")
    if (audioSource) pacer.open("audio")
    const canvas = new OffscreenCanvas(plan.width, plan.height)
    const painter = new FramePainter(canvas)
    const overlay = settings.overlay ? { data: settings.overlay, context: canvas.getContext("2d")! } : null
    let done = 0

    const video = async () => {
      for (const [index, segment] of plan.segments.entries()) {
        const track = await inputs[index].getPrimaryVideoTrack()
        if (!track) throw new MediaJobError(clips.length > 1 ? `Clip ${index + 1} has no video track.` : "This file has no video track.")
        const first = await track.getFirstTimestamp()
        const times = segmentFrameTimes(segment, plan.fps).map((time) => Math.max(time, first))
        let frame = 0
        for await (const sample of new VideoSampleSink(track).samplesAtTimestamps(times)) {
          try {
            painter.paint(sample, segment.frame)
            // Captions are timed in the source, so a frame shows the cue at the source time it came from.
            if (sample && overlay) paintCaption(overlay.context, overlay.data, segment.start + (frame / plan.fps) * segment.speed, plan)
          } finally {
            sample?.close()
          }
          const timestamp = (segment.firstFrame + frame) / plan.fps
          const out = new VideoSample(canvas, { timestamp, duration: 1 / plan.fps })
          try {
            await videoSource.add(out)
          } finally {
            out.close()
          }
          frame++
          report(Math.min(0.99, ++done / plan.frames))
          await pacer.advance("video", timestamp)
          if (frame >= segment.frames) break
        }
        // A clip that ran out of frames early holds its last one.
        for (; frame < segment.frames; frame++) {
          const out = new VideoSample(canvas, { timestamp: (segment.firstFrame + frame) / plan.fps, duration: 1 / plan.fps })
          await videoSource.add(out)
          out.close()
          report(Math.min(0.99, ++done / plan.frames))
        }
      }
      videoSource.close()
      pacer.close("video")
    }

    const audio = async () => {
      if (!audioSource) return
      let position = 0
      for (const [index, segment] of plan.segments.entries()) {
        position = segment.firstAudioFrame
        await pumpSegmentAudio(inputs[index], segment, async (planes) => {
          const frames = planes[0].length
          const data = new Float32Array(frames * planes.length)
          planes.forEach((plane, channel) => data.set(plane, channel * frames))
          const timestamp = position / EDIT_SAMPLE_RATE
          const sample = new AudioSample({ data, format: "f32-planar", numberOfChannels: planes.length, sampleRate: EDIT_SAMPLE_RATE, timestamp })
          try {
            await audioSource.add(sample)
          } finally {
            sample.close()
          }
          position += frames
          await pacer.advance("audio", timestamp)
        })
      }
      audioSource.close()
      pacer.close("audio")
    }

    await Promise.all([video(), audio()])
    await output.finalize()
    report(1)
    return blob()
  } catch (error) {
    if (output.state !== "finalized") await output.cancel().catch(() => undefined)
    throw error
  } finally {
    inputs.forEach((input) => input.dispose())
  }
}

export async function edit(file: Blob, job: EditJob, probe: MediaProbe, report: Report) {
  if (job.cut === "keyframe") return copyCut(file, job, probe, report)
  if (job.reverse) return reverseEdit(file, job, probe, report)
  const plan = planEdit(job, probe)
  const blob = await render([{ file, probe }], plan, job, report)
  return { blob, width: plan.width, height: plan.height, duration: plan.duration, start: plan.segments[0].start }
}

export async function concat(clips: Clip[], job: ConcatJob, report: Report) {
  const plan = planConcat(job, clips.map((clip) => clip.probe))
  const blob = await render(clips, plan, job, report)
  return { blob, width: plan.width, height: plan.height, duration: plan.duration, fps: plan.fps, hasAudio: plan.hasAudio }
}

/**
 * Plays an edit backwards in two passes, so memory stays small whatever the frame size. First the edit is rendered
 * forward, without sound, with every frame a keyframe, so any frame can be decoded on its own. Then that file is read
 * from its last frame to its first and encoded again with the job's settings. The sound is decoded whole (48 kHz
 * stereo is about 23 MB a minute), turned round, and written alongside, a second ahead of the picture at most.
 */
async function reverseEdit(file: Blob, job: EditJob, probe: MediaProbe, report: Report) {
  const plan = planEdit(job, probe)
  const segment = plan.segments[0]
  const forward = await render([{ file, probe }], plan, { container: job.container, video: { codec: job.video.codec, bitrate: reverseIntraBitrate(plan, plan.fps, job.video.bitrate) }, audio: null, keyFrameInterval: 0 }, (value) => report(value * 0.5))

  let sound: Float32Array[] | null = null
  if (plan.hasAudio && job.audio) {
    const original = openInput(file)
    try {
      const pieces: Float32Array[][] = []
      await pumpSegmentAudio(original, segment, async (planes) => { pieces.push(planes.map((plane) => plane.slice())) })
      sound = Array.from({ length: EDIT_CHANNELS }, (_, channel) => {
        const whole = new Float32Array(segment.audioFrames)
        let at = 0
        for (const piece of pieces) { whole.set(piece[channel], at); at += piece[channel].length }
        return whole.reverse()
      })
    } finally {
      original.dispose()
    }
    if (job.audio.codec === "aac") await ensureAac()
  }

  const input = openInput(forward)
  const { output, blob } = makeOutput(job.container)
  try {
    const videoSource = new VideoSampleSource({ codec: job.video.codec, quality: quality(job.video), sizeChangeBehavior: "deny" })
    output.addVideoTrack(videoSource, { frameRate: plan.fps })
    const audioSource = sound && job.audio ? new AudioSampleSource({ codec: job.audio.codec, quality: new Quality({ bitrate: job.audio.bitrate ?? 128_000 }) }) : null
    if (audioSource) output.addAudioTrack(audioSource)
    await output.start()

    let written = 0
    const writeSoundUntil = async (frames: number) => {
      if (!audioSource || !sound) return
      while (written < Math.min(frames, sound[0].length)) {
        const count = Math.min(EDIT_SAMPLE_RATE / 4, Math.min(frames, sound[0].length) - written)
        const data = new Float32Array(count * EDIT_CHANNELS)
        sound.forEach((plane, channel) => data.set(plane.subarray(written, written + count), channel * count))
        const sample = new AudioSample({ data, format: "f32-planar", numberOfChannels: EDIT_CHANNELS, sampleRate: EDIT_SAMPLE_RATE, timestamp: written / EDIT_SAMPLE_RATE })
        try {
          await audioSource.add(sample)
        } finally {
          sample.close()
        }
        written += count
      }
    }

    const track = await input.getPrimaryVideoTrack()
    if (!track) throw new MediaJobError("The reversed video couldn’t be read back.")
    const first = await track.getFirstTimestamp()
    // The forward file has a frame at every k/fps; take them last to first.
    const times = Array.from({ length: plan.frames }, (_, index) => Math.max(first, (plan.frames - 1 - index) / plan.fps + 1e-4))
    let frame = 0
    let last: VideoSample | null = null
    try {
      for await (const sample of new VideoSampleSink(track).samplesAtTimestamps(times)) {
        // A missing frame holds the one before it.
        const out = sample ?? last?.clone() ?? null
        if (sample) { last?.close(); last = sample.clone() }
        if (out) {
          out.setTimestamp(frame / plan.fps)
          out.setDuration(1 / plan.fps)
          try {
            await videoSource.add(out)
          } finally {
            out.close()
          }
        }
        frame++
        report(0.5 + Math.min(0.49, (frame / plan.frames) * 0.5))
        await writeSoundUntil(Math.round(((frame + plan.fps) / plan.fps) * EDIT_SAMPLE_RATE))
      }
    } finally {
      last?.close()
    }
    await writeSoundUntil(Infinity)
    videoSource.close()
    audioSource?.close()
    await output.finalize()
    report(1)
    return { blob: blob(), width: plan.width, height: plan.height, duration: plan.duration, start: segment.start }
  } catch (error) {
    if (output.state !== "finalized") await output.cancel().catch(() => undefined)
    throw error
  } finally {
    input.dispose()
  }
}

/**
 * A cut that copies packets. It must start on a keyframe: the one at or before the asked start is found first and
 * the cut starts there, so nothing is re-encoded (and the result says where it really starts).
 */
async function copyCut(file: Blob, job: EditJob, probe: MediaProbe, report: Report) {
  const { start, end } = clampRange(job.range, probe.duration)
  const keepAudio = Boolean(job.audio && probe.audio)
  const copyAudio = keepAudio && probe.audio!.codec === job.audio!.codec
  if (keepAudio && !copyAudio && job.audio!.codec === "aac") await ensureAac()
  const input = openInput(file)
  const { output, blob } = makeOutput(job.container)
  try {
    const track = await input.getPrimaryVideoTrack()
    if (!track) throw new MediaJobError("This file has no video track.")
    const packets = new EncodedPacketSink(track)
    const key = (await packets.getKeyPacket(start, { verifyKeyPackets: true })) ?? (await packets.getFirstKeyPacket({ verifyKeyPackets: true }))
    const from = Math.round(Math.max(0, Math.min(start, key?.timestamp ?? start)) * 1000) / 1000
    const conversion = await Conversion.init({
      input,
      output,
      tracks: "primary",
      video: {},
      audio: !keepAudio ? { discard: true } : copyAudio ? {} : { codec: job.audio!.codec, quality: new Quality({ bitrate: job.audio!.bitrate ?? 128_000 }), forceTranscode: true },
      trim: { start: from, end },
      showWarnings: false,
    })
    if (!conversion.isValid) throw new MediaJobError("This video couldn’t be cut without re-encoding. Choose an exact cut instead.")
    conversion.onProgress = (progress) => report(progress)
    await conversion.execute()
    return { blob: blob(), width: probe.video!.width, height: probe.video!.height, duration: end - from, start: from }
  } catch (error) {
    if (output.state !== "finalized") await output.cancel().catch(() => undefined)
    throw error
  } finally {
    input.dispose()
  }
}
