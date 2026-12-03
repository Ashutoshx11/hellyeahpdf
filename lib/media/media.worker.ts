/**
 * The media worker: probes a file, picks the engine (WebCodecs or ffmpeg) and runs one job at a time. The page
 * terminates it to cancel, which also frees every decoder, encoder and the ffmpeg heap at once.
 */

import { detectMediaCapabilities } from "./capabilities.ts"
import { isUserFacing, MediaJobError, MediaReadError } from "./model/errors.ts"
import { choosePath, sizeLimitError } from "./model/paths.ts"
import { sniffFfmpegContainer } from "./model/sniff.ts"
import type { MediaJob, MediaPath, MediaProbe, MediaResult, MediaStage } from "./model/types.ts"
import type { MediaReply, MediaRequest } from "./protocol.ts"
import { chooseEditPath } from "./model/video-edit.ts"
import * as ffmpeg from "./worker/ffmpeg.ts"
import * as ffmpegEdit from "./worker/ffmpeg-edit.ts"
import * as render from "./worker/render.ts"
import { renderAudiogram } from "./worker/audiogram.ts"
import * as webcodecs from "./worker/webcodecs.ts"

const scope = self as unknown as { onmessage: ((event: MessageEvent<MediaRequest>) => void) | null; postMessage: (message: MediaReply, transfer?: Transferable[]) => void }

type File = Blob & { name?: string }

async function probe(file: File, loading: (value: number) => void): Promise<MediaProbe> {
  const found = await webcodecs.probeWithMediabunny(file)
  if (found) return found
  const head = new Uint8Array(await file.slice(0, 512).arrayBuffer())
  if (!sniffFfmpegContainer(head)) throw new MediaReadError("This isn’t a video or audio file this app can read.")
  return ffmpeg.probeWithFfmpeg(file, loading)
}

async function runOn(path: MediaPath, file: File | null, job: MediaJob, info: MediaProbe | null, report: (stage: MediaStage, value: number) => void): Promise<MediaResult> {
  const work = (value: number) => report("processing", value)
  const loading = (value: number) => report("loading-engine", value)
  if (job.kind === "encode-audio") {
    const container = job.container
    const blob = path === "ffmpeg" || container === "mp3"
      ? await ffmpeg.encodeAudio(job.pcm, container, job.bitrate, work, loading)
      : await webcodecs.encodeAudio(job.pcm, container, job.bitrate, work)
    return { kind: "encode-audio", blob, path }
  }
  if (job.kind === "concat") throw new MediaJobError("Joining clips runs through runConcat.")
  if (job.kind === "audiogram") throw new MediaJobError("Audiograms run through renderAudiogram.")
  if (job.kind === "motion") throw new MediaJobError("Motion graphics run through renderMotion.")
  if (!file || !info) throw new MediaJobError("No file was given.")
  switch (job.kind) {
    case "probe":
      return { kind: "probe", probe: info, path: info.reader }
    case "transcode": {
      const blob = path === "ffmpeg" ? await ffmpeg.transcode(file, job, info, work, loading) : await webcodecs.transcode(file, job, info, work)
      return { kind: "transcode", blob, container: job.container, path }
    }
    case "gif": {
      const made = path === "ffmpeg" ? await ffmpeg.makeGif(file, job.plan, work, loading) : await webcodecs.makeGif(file, job.plan, work)
      return { kind: "gif", ...made, width: job.plan.width, height: job.plan.height, path }
    }
    case "frames": {
      const frames = path === "ffmpeg"
        ? await ffmpeg.extractFrames(file, job.timestamps, job.format, job.quality, job.maxWidth, work, loading)
        : await webcodecs.extractFrames(file, job.timestamps, job.format, job.quality, job.maxWidth, work)
      return { kind: "frames", frames, path }
    }
    case "decode-audio": {
      const pcm = path === "ffmpeg" ? await ffmpeg.decodeAudio(file, job.range, info, work, loading) : await webcodecs.decodeAudio(file, job.range, info.duration, work)
      return { kind: "decode-audio", pcm, path }
    }
    case "edit": {
      const made = path === "ffmpeg" ? await ffmpegEdit.edit(file, job, info, work, loading) : await render.edit(file, job, info, work)
      if (path === "ffmpeg" && job.cut === "keyframe") {
        // ffmpeg starts a copied cut on the keyframe before the start; the result's own length says where.
        const out = await webcodecs.probeWithMediabunny(made.blob).catch(() => null)
        if (out) Object.assign(made, { duration: out.duration, start: Math.max(0, made.start + made.duration - out.duration) })
      }
      return { kind: "edit", ...made, container: job.container, cut: job.cut, path }
    }
  }
}

/** Joining clips: each is read first, then one engine runs the lot (ffmpeg if any clip needs it). */
async function runConcat(job: Extract<MediaJob, { kind: "concat" }>, caps: Awaited<ReturnType<typeof detectMediaCapabilities>>, report: (stage: MediaStage, value: number) => void): Promise<MediaResult> {
  const clips: { file: File; probe: MediaProbe }[] = []
  for (const [index, clip] of job.clips.entries()) {
    try {
      clips.push({ file: clip.file, probe: await probe(clip.file, (value) => report("loading-engine", value)) })
    } catch (error) {
      if (error instanceof MediaJobError) throw new MediaJobError(`Clip ${index + 1} (${clip.file.name ?? "untitled"}): ${error.message}`)
      throw error
    }
  }
  const choice = chooseEditPath(job, clips.map((clip) => clip.probe), caps)
  if (!choice.path) throw new MediaJobError(choice.reason)
  const total = clips.reduce((sum, clip) => sum + clip.file.size, 0)
  const tooBig = sizeLimitError(total, choice.path)
  if (tooBig) throw new MediaJobError(tooBig)
  const work = (value: number) => report("processing", value)
  const loading = (value: number) => report("loading-engine", value)
  const viaFfmpeg = async () => ({ kind: "concat" as const, ...(await ffmpegEdit.concat(clips, job, work, loading)), container: job.container, path: "ffmpeg" as const })
  if (choice.path === "ffmpeg") return viaFfmpeg()
  try {
    return { kind: "concat", ...(await render.concat(clips, job, work)), container: job.container, path: "webcodecs" }
  } catch (error) {
    if (!caps.webassembly || error instanceof MediaJobError || sizeLimitError(total, "ffmpeg")) throw error
    return viaFfmpeg()
  }
}

/**
 * Launch Video and Animated Typography: drawn by the shared renderer and encoded with WebCodecs. Without an H.264
 * encoder (but with VP9 and WebAssembly), an MP4 is rendered as WebM and converted by ffmpeg.
 */
async function runMotion(job: Extract<MediaJob, { kind: "motion" }>, caps: Awaited<ReturnType<typeof detectMediaCapabilities>>, report: (stage: MediaStage, value: number) => void): Promise<MediaResult> {
  if (!caps.webcodecs) throw new MediaJobError("Exporting video needs WebCodecs, which this browser doesn’t have. Try a recent Chrome, Edge or Safari.")
  const { renderMotion } = await import("./worker/motion-render.ts")
  const viaFfmpeg = job.container === "mp4" && !caps.videoEncode.includes("avc")
  if (!viaFfmpeg) {
    const made = await renderMotion(job, (value) => report("processing", value))
    return { kind: "motion", ...made, container: job.container, path: "webcodecs" }
  }
  if (!caps.videoEncode.includes("vp9") || !caps.webassembly) throw new MediaJobError("This browser can’t encode H.264 (MP4) video. Try WebM instead.")
  const webm = await renderMotion({ ...job, container: "webm", alpha: false }, (value) => report("processing", value * 0.6))
  const info = await webcodecs.probeWithMediabunny(webm.blob)
  if (!info) throw new MediaJobError("The video couldn’t be converted to MP4. Try WebM instead.")
  const blob = await ffmpeg.transcode(webm.blob, { kind: "transcode", container: "mp4", video: { codec: "avc", quality: 0.8 }, audio: info.audio ? { codec: "aac", bitrate: 160_000 } : null }, info,
    (value) => report("processing", 0.6 + value * 0.4), (value) => report("loading-engine", value))
  return { kind: "motion", ...webm, blob, container: "mp4", path: "ffmpeg" }
}

async function handle({ id, file, job }: MediaRequest) {
  const report = (stage: MediaStage, value: number) => scope.postMessage({ id, type: "progress", stage, value })
  report("reading", 0)
  const caps = await detectMediaCapabilities()
  if (job.kind === "concat") return runConcat(job, caps, report)
  // Drawn and encoded with WebCodecs from PCM the page mixed; there's no file and no ffmpeg path.
  if (job.kind === "audiogram") {
    if (!caps.webcodecs) throw new MediaJobError("Audiograms need WebCodecs, which this browser doesn’t have. Try a recent Chrome or Edge.")
    const made = await renderAudiogram(job, (value) => report("processing", value))
    return { kind: "audiogram" as const, ...made, container: job.container, path: "webcodecs" as const } satisfies MediaResult
  }
  if (job.kind === "motion") return runMotion(job, caps, report)
  const info = job.kind === "encode-audio" || !file ? null : await probe(file, (value) => report("loading-engine", value))
  if (job.kind === "probe") return runOn(info!.reader, file, job, info, report)

  const choice = info ? choosePath(job, info, caps) : choosePath(job, emptyProbe, caps)
  if (!choice.path) throw new MediaJobError(choice.reason)
  const tooBig = file ? sizeLimitError(file.size, choice.path) : null
  if (tooBig) throw new MediaJobError(tooBig)
  try {
    return await runOn(choice.path, file, job, info, report)
  } catch (error) {
    // WebCodecs turned the job down part-way (a codec it couldn't configure, a stream it couldn't decode):
    // ffmpeg gets a go before the file is reported as failed (not for burned-in captions, which ffmpeg can't draw).
    const retry = choice.path === "webcodecs" && caps.webassembly && !(job.kind === "edit" && job.overlay) && !(error instanceof MediaJobError) && !(file && sizeLimitError(file.size, "ffmpeg"))
    if (!retry) throw error
    return runOn("ffmpeg", file, job, info, report)
  }
}

const emptyProbe: MediaProbe = { container: "", mimeType: "", duration: 0, size: 0, bitrate: 0, video: null, audio: null, reader: "webcodecs" }

scope.onmessage = async (event) => {
  const { id } = event.data
  try {
    const result = await handle(event.data)
    const transfer = result.kind === "decode-audio" ? result.pcm.channels.map((channel) => channel.buffer as ArrayBuffer) : []
    scope.postMessage({ id, type: "done", result }, transfer)
  } catch (error) {
    const read = error instanceof Error && error.name === "MediaReadError"
    const message = isUserFacing(error) ? error.message : "This file couldn’t be processed. It may be damaged, or use a format this browser can’t handle."
    if (!isUserFacing(error)) console.error(error)
    scope.postMessage({ id, type: "error", message, read })
  }
}
