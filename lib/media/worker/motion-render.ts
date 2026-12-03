/**
 * The motion job on the WebCodecs path: every frame of a Launch Video or Animated Typography document is drawn on
 * an OffscreenCanvas by the same renderer as the preview (lib/motion/render.ts), then encoded at a fixed frame rate
 * with the mixed music alongside. Video clips are decoded in order with Mediabunny just ahead of the frame that
 * shows them. GIFs go through gifenc instead.
 */

import { ALL_FORMATS, AudioSample, AudioSampleSource, BlobSource, canEncodeVideo, Input, Mp4OutputFormat, Output, Quality, VideoSample, VideoSampleSink, VideoSampleSource, WebMOutputFormat } from "mediabunny"

import { clipTime, documentDuration, mediaRequests, renderLaunchFrame, renderTypographyFrame, type MediaFrame, type MediaSource } from "../../motion/render.ts"
import { MediaJobError } from "../model/errors.ts"
import { CONTAINER } from "../model/formats.ts"
import { MAX_GIF_SECONDS, MAX_MOTION_SECONDS, type MotionRenderJob } from "../model/motion-render-types.ts"
import { encodeGif } from "./gif.ts"
import { blobTarget, ensureAac, type Report } from "./webcodecs.ts"

type Clip = { duration: number; next: () => Promise<VideoSample | null>; current: VideoSample | null; input: Input }

/** Pictures as bitmaps; clips as decoders fed the exact times the frames will ask for, in order. */
async function openMedia(job: MotionRenderJob, times: number[]) {
  const stills = new Map<string, MediaFrame>()
  const clips = new Map<string, Clip>()
  for (const item of job.media) {
    if (item.kind === "image") {
      try {
        const bitmap = await createImageBitmap(item.blob)
        stills.set(item.id, { source: bitmap, width: bitmap.width, height: bitmap.height, still: true })
      } catch {
        throw new MediaJobError("A picture in this video couldn’t be read. Try a PNG or JPEG.")
      }
    } else if (item.kind === "video") {
      const input = new Input({ source: new BlobSource(item.blob), formats: ALL_FORMATS })
      const track = await input.getPrimaryVideoTrack().catch(() => null)
      if (!track || !(await track.canDecode())) throw new MediaJobError("A clip in this video can’t be decoded by this browser. Try an MP4 (H.264) or WebM clip.")
      const wanted = times.flatMap((t) => mediaRequests(job.doc, t).filter((request) => request.id === item.id).map((request) => clipTime(request.time, item.duration, job.fps)))
      const iterator = new VideoSampleSink(track).samplesAtTimestamps(wanted)[Symbol.asyncIterator]()
      clips.set(item.id, { duration: item.duration, current: null, input, next: async () => (await iterator.next()).value ?? null })
    }
  }
  return { stills, clips }
}

export async function renderMotion(job: MotionRenderJob, report: Report) {
  const duration = documentDuration(job.doc)
  if (!(duration > 0)) throw new MediaJobError("There’s nothing to export yet. Add a scene first.")
  if (duration > MAX_MOTION_SECONDS + 0.01) throw new MediaJobError(`Videos are up to ${MAX_MOTION_SECONDS / 60} minutes long.`)
  if (job.container === "gif" && duration > MAX_GIF_SECONDS + 0.01) throw new MediaJobError(`GIFs are up to ${MAX_GIF_SECONDS} seconds. Shorten the video or export MP4.`)
  if (!(job.width >= 16 && job.height >= 16 && job.width <= 3840 && job.height <= 3840) || job.width % 2 || job.height % 2) throw new MediaJobError("That video size isn’t supported.")
  const fps = Math.min(60, Math.max(5, job.fps))
  const frames = Math.max(1, Math.round(duration * fps))
  const times = Array.from({ length: frames }, (_, index) => index / fps)
  const alpha = job.container === "webm" && Boolean(job.alpha)

  const canvas = new OffscreenCanvas(job.width, job.height)
  const ctx = canvas.getContext("2d", { alpha: alpha || job.container === "gif", willReadFrequently: job.container === "gif" })
  if (!ctx) throw new MediaJobError("This browser can’t draw video frames here.")
  const size = { width: job.width, height: job.height }
  const { stills, clips } = await openMedia(job, times)
  const source: MediaSource = {
    frame(id) {
      const still = stills.get(id)
      if (still) return still
      const clip = clips.get(id)?.current
      if (!clip) return null
      return { source: clip.toCanvasImageSource(), width: clip.displayWidth, height: clip.displayHeight, still: false }
    },
  }
  const draw = async (t: number) => {
    for (const request of mediaRequests(job.doc, t)) {
      const clip = clips.get(request.id)
      if (!clip) continue
      const sample = await clip.next()
      if (sample) { clip.current?.close(); clip.current = sample }
    }
    if (alpha) ctx.clearRect(0, 0, size.width, size.height)
    if (job.doc.kind === "launch") renderLaunchFrame(ctx, size, job.doc, source, t)
    else renderTypographyFrame(ctx, size, job.doc, source, t)
  }
  const cleanup = () => {
    for (const clip of clips.values()) { clip.current?.close(); clip.input.dispose() }
    for (const still of stills.values()) (still.source as ImageBitmap).close?.()
  }

  try {
    if (job.container === "gif") {
      const delays = times.map((_, index) => Math.round(((index + 1) * 100) / fps) * 10 - Math.round((index * 100) / fps) * 10)
      const plan = { timestamps: times, delays, width: job.width, height: job.height, repeat: 0, start: 0, end: duration, fps }
      async function* gifFrames() {
        for (const t of times) {
          await draw(t)
          yield canvas
        }
      }
      const made = await encodeGif(plan, gifFrames(), (value) => report(Math.min(0.99, value)))
      report(1)
      return { blob: made.blob, width: job.width, height: job.height, duration, frames: made.frames, alpha: false }
    }

    const videoCodec = job.container === "mp4" ? "avc" : "vp9"
    if (typeof VideoEncoder === "undefined" || !(await canEncodeVideo(videoCodec, { width: job.width, height: job.height }))) {
      throw new MediaJobError(`This browser can’t encode ${videoCodec === "avc" ? "H.264" : "VP9"} video.`)
    }
    const audioCodec = job.container === "mp4" ? "aac" : "opus"
    const pcm = job.pcm && job.pcm.channels.length && job.pcm.channels[0].length ? job.pcm : null
    if (pcm && audioCodec === "aac") await ensureAac()

    const { target, blob } = blobTarget()
    const output = new Output({ format: job.container === "mp4" ? new Mp4OutputFormat({ fastStart: false }) : new WebMOutputFormat(), target })
    try {
      const bitrate = job.videoBitrate ?? Math.round(job.width * job.height * fps * 0.11)
      const videoSource = new VideoSampleSource({ codec: videoCodec, quality: new Quality({ bitrate }), keyFrameInterval: 2, sizeChangeBehavior: "deny", ...(alpha ? { alpha: "keep" as const } : {}) })
      output.addVideoTrack(videoSource, { frameRate: fps })
      const audioSource = pcm ? new AudioSampleSource({ codec: audioCodec, quality: new Quality({ bitrate: 160_000 }) }) : null
      if (audioSource) output.addAudioTrack(audioSource)
      await output.start()
      const rate = pcm?.sampleRate ?? 48_000
      const total = pcm ? Math.min(pcm.channels[0].length, Math.round(duration * rate)) : 0
      let audioWritten = 0
      for (let frame = 0; frame < frames; frame++) {
        const t = times[frame]
        await draw(t)
        const sample = new VideoSample(canvas, { timestamp: t, duration: 1 / fps })
        try {
          await videoSource.add(sample)
        } finally {
          sample.close()
        }
        if (pcm && audioSource) {
          const until = frame === frames - 1 ? total : Math.min(total, Math.round(((frame + 1) / fps) * rate))
          if (until > audioWritten) {
            const count = until - audioWritten
            const data = new Float32Array(count * pcm.channels.length)
            pcm.channels.forEach((channel, index) => data.set(channel.subarray(audioWritten, until), index * count))
            const audio = new AudioSample({ data, format: "f32-planar", numberOfChannels: pcm.channels.length, sampleRate: rate, timestamp: audioWritten / rate })
            try {
              await audioSource.add(audio)
            } finally {
              audio.close()
            }
            audioWritten = until
          }
        }
        report(Math.min(0.99, (frame + 1) / frames))
      }
      videoSource.close()
      audioSource?.close()
      await output.finalize()
      report(1)
      return { blob: blob(CONTAINER[job.container].mime), width: job.width, height: job.height, duration, frames, alpha }
    } catch (error) {
      if (output.state !== "finalized") await output.cancel().catch(() => undefined)
      throw error
    }
  } finally {
    cleanup()
  }
}
