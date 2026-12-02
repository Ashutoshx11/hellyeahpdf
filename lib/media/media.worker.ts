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
import * as ffmpeg from "./worker/ffmpeg.ts"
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
    const blob = path === "ffmpeg" || job.container === "mp3"
      ? await ffmpeg.encodeAudio(job.pcm, job.container, job.bitrate, work, loading)
      : await webcodecs.encodeAudio(job.pcm, job.container, job.bitrate, work)
    return { kind: "encode-audio", blob, path }
  }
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
  }
}

async function handle({ id, file, job }: MediaRequest) {
  const report = (stage: MediaStage, value: number) => scope.postMessage({ id, type: "progress", stage, value })
  report("reading", 0)
  const caps = await detectMediaCapabilities()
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
    // ffmpeg gets a go before the file is reported as failed.
    const retry = choice.path === "webcodecs" && caps.webassembly && !(error instanceof MediaJobError) && !(file && sizeLimitError(file.size, "ffmpeg"))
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
