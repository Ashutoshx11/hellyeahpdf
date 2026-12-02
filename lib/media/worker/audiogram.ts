/**
 * The audiogram job on the WebCodecs path: each frame is drawn on an OffscreenCanvas (background, bars at the
 * frame's levels, fixed text, the caption on screen) and encoded at a fixed frame rate with the mixed sound
 * alongside, a frame's worth of sound after each frame, so the muxer never buffers much of either. The background
 * and fixed text are drawn once and copied onto every frame.
 */

import { AudioSample, AudioSampleSource, canEncodeVideo, Mp4OutputFormat, Output, Quality, VideoSample, VideoSampleSource, WebMOutputFormat } from "mediabunny"

import { MAX_AUDIOGRAM_SECONDS, type AudiogramJob, type AudiogramText } from "../model/audiogram-types.ts"
import { MediaJobError } from "../model/errors.ts"
import { CONTAINER } from "../model/formats.ts"
import { safeColor } from "../model/geometry.ts"
import { blobTarget, ensureAac, type Report } from "./webcodecs.ts"

const FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, 'DejaVu Sans', sans-serif"

function drawText(context: OffscreenCanvasRenderingContext2D, text: AudiogramText) {
  context.font = `${text.weight} ${text.size}px ${FONT}`
  context.textAlign = "center"
  context.textBaseline = "alphabetic"
  context.fillStyle = safeColor(text.color)
  text.lines.forEach((line, index) => context.fillText(line, text.x, text.y + index * text.lineHeight, Math.max(1, context.canvas.width - 40)))
}

/** A caption on a rounded dark box sized to its lines. */
function drawCaption(context: OffscreenCanvasRenderingContext2D, text: AudiogramText) {
  context.font = `${text.weight} ${text.size}px ${FONT}`
  const width = Math.min(context.canvas.width - 40, Math.max(...text.lines.map((line) => context.measureText(line).width)) + text.size * 1.2)
  const height = text.lines.length * text.lineHeight + text.size * 0.6
  const top = text.y - text.size - text.size * 0.25
  context.fillStyle = "rgba(0, 0, 0, 0.55)"
  context.beginPath()
  context.roundRect(text.x - width / 2, top, width, height, text.size * 0.3)
  context.fill()
  drawText(context, text)
}

/** The background (colour, or an image cropped to cover) and the fixed text, drawn once. */
async function drawBase(job: AudiogramJob) {
  const base = new OffscreenCanvas(job.width, job.height)
  const context = base.getContext("2d", { alpha: false })
  if (!context) throw new MediaJobError("This browser can’t draw video frames here.")
  context.fillStyle = safeColor(job.background.color)
  context.fillRect(0, 0, job.width, job.height)
  if (job.background.image) {
    let bitmap: ImageBitmap
    try {
      bitmap = await createImageBitmap(job.background.image)
    } catch {
      throw new MediaJobError("The background image couldn’t be read. Try a PNG or JPEG.")
    }
    const scale = Math.max(job.width / bitmap.width, job.height / bitmap.height)
    const width = bitmap.width * scale
    const height = bitmap.height * scale
    context.imageSmoothingQuality = "high"
    context.drawImage(bitmap, (job.width - width) / 2, (job.height - height) / 2, width, height)
    bitmap.close()
    // A light shade, so bars and text stay readable on a busy picture.
    context.fillStyle = "rgba(0, 0, 0, 0.35)"
    context.fillRect(0, 0, job.width, job.height)
  }
  job.texts.forEach((text) => drawText(context, text))
  return base
}

export async function renderAudiogram(job: AudiogramJob, report: Report) {
  const rate = job.pcm.sampleRate
  const totalSamples = job.pcm.channels[0]?.length ?? 0
  const duration = totalSamples / rate
  if (!totalSamples || !job.pcm.channels.length) throw new MediaJobError("There’s no sound in that part of the episode.")
  if (duration > MAX_AUDIOGRAM_SECONDS + 0.5) throw new MediaJobError(`Audiograms are up to ${MAX_AUDIOGRAM_SECONDS / 60} minutes long.`)
  if (!(job.width >= 16 && job.height >= 16 && job.width <= 3840 && job.height <= 3840) || job.width % 2 || job.height % 2) throw new MediaJobError("That video size isn’t supported.")
  const frames = Math.max(1, Math.round(duration * job.fps))
  if (job.levels.length < frames * job.bars.count) throw new MediaJobError("The bar levels don’t cover every frame.")

  const videoCodec = job.container === "mp4" ? "avc" : "vp9"
  const audioCodec = job.container === "mp4" ? "aac" : "opus"
  if (typeof VideoEncoder === "undefined" || !(await canEncodeVideo(videoCodec, { width: job.width, height: job.height }))) {
    throw new MediaJobError(`This browser can’t encode ${videoCodec === "avc" ? "H.264" : "VP9"} video. Try ${job.container === "mp4" ? "WebM" : "MP4"}, or a recent Chrome or Edge.`)
  }
  if (audioCodec === "aac") await ensureAac()

  const { target, blob } = blobTarget()
  // MP4 index at the end: written as the file is made, with no second copy in memory.
  const output = new Output({ format: job.container === "mp4" ? new Mp4OutputFormat({ fastStart: false }) : new WebMOutputFormat(), target })
  try {
    const videoSource = new VideoSampleSource({ codec: videoCodec, quality: new Quality(job.videoBitrate ? { bitrate: job.videoBitrate } : { quality: 0.7 }), sizeChangeBehavior: "deny" })
    output.addVideoTrack(videoSource, { frameRate: job.fps })
    const audioSource = new AudioSampleSource({ codec: audioCodec, quality: new Quality({ bitrate: job.audioBitrate ?? 128_000 }) })
    output.addAudioTrack(audioSource)
    await output.start()

    const base = await drawBase(job)
    const canvas = new OffscreenCanvas(job.width, job.height)
    const context = canvas.getContext("2d", { alpha: false })!
    const { bars } = job
    const channels = job.pcm.channels
    let audioWritten = 0

    for (let frame = 0; frame < frames; frame++) {
      context.drawImage(base, 0, 0)
      context.fillStyle = safeColor(bars.color)
      for (let bar = 0; bar < bars.count; bar++) {
        const level = Math.max(0, Math.min(1, job.levels[frame * bars.count + bar] || 0))
        const height = Math.max(4, Math.round(level * bars.maxHeight))
        context.beginPath()
        context.roundRect(bars.x + bar * (bars.barWidth + bars.gap), bars.centerY - height / 2, bars.barWidth, height, Math.min(bars.barWidth / 2, 8))
        context.fill()
      }
      const time = frame / job.fps
      for (const caption of job.captions) if (caption.start <= time && time < caption.end) drawCaption(context, caption)
      const sample = new VideoSample(canvas, { timestamp: time, duration: 1 / job.fps })
      try {
        await videoSource.add(sample)
      } finally {
        sample.close()
      }
      // The sound up to the end of this frame.
      const until = frame === frames - 1 ? totalSamples : Math.min(totalSamples, Math.round(((frame + 1) / job.fps) * rate))
      if (until > audioWritten) {
        const count = until - audioWritten
        const data = new Float32Array(count * channels.length)
        channels.forEach((channel, index) => data.set(channel.subarray(audioWritten, until), index * count))
        const audio = new AudioSample({ data, format: "f32-planar", numberOfChannels: channels.length, sampleRate: rate, timestamp: audioWritten / rate })
        try {
          await audioSource.add(audio)
        } finally {
          audio.close()
        }
        audioWritten = until
      }
      report(Math.min(0.99, (frame + 1) / frames))
    }
    videoSource.close()
    audioSource.close()
    await output.finalize()
    report(1)
    return { blob: blob(CONTAINER[job.container].mime), width: job.width, height: job.height, duration, frames }
  } catch (error) {
    if (output.state !== "finalized") await output.cancel().catch(() => undefined)
    throw error
  }
}
