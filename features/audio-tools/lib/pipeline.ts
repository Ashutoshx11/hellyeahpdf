/**
 * The steps the trim, merge and silence tools share: read a file in pieces through the media engine, analyse it
 * (waveform, envelope, loudness) or mix it onto an output in the audio worker, then encode the output with the
 * engine. Nothing here holds more than one decoded piece plus the output.
 */

import { MediaEngine } from "@/lib/media/engine"
import { MediaCancelledError } from "@/lib/media/model/errors"
import type { MediaPath, MediaProbe, MediaStage, PcmAudio } from "@/lib/media/model/types"

import type { Analysis } from "@/lib/audio/analysis"
import { CHUNK_SECONDS, type AudioFormat } from "../model/jobs"
import type { Placement } from "@/lib/audio/render"
import type { AudioWorkerReply, AudioWorkerRequest } from "./audio-protocol"

type Body = AudioWorkerRequest extends infer R ? (R extends { id: number } ? Omit<R, "id"> : never) : never

/** The audio worker, one request at a time. `dispose()` stops it at once. */
export class AudioWorker {
  private worker: Worker | null = null
  private next = 0
  private waiting = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>()

  call<T = void>(body: Body, transfer: Transferable[] = []): Promise<T> {
    const worker = (this.worker ??= this.start())
    const id = ++this.next
    return new Promise<T>((resolve, reject) => {
      this.waiting.set(id, { resolve: resolve as (value: unknown) => void, reject })
      worker.postMessage({ ...body, id } as AudioWorkerRequest, transfer)
    })
  }

  private start() {
    const worker = new Worker(new URL("./audio.worker.ts", import.meta.url), { type: "module", name: "hellyeah-audio" })
    worker.onmessage = (event: MessageEvent<AudioWorkerReply>) => {
      const reply = event.data
      const waiting = this.waiting.get(reply.id)
      if (!waiting) return
      this.waiting.delete(reply.id)
      if (reply.ok) waiting.resolve(reply.result)
      else waiting.reject(new Error(reply.message))
    }
    worker.onerror = (event) => {
      event.preventDefault()
      this.fail(new Error("The browser stopped this job, probably because it ran out of memory. Try a shorter part, or close other tabs."))
    }
    return worker
  }

  private fail(error: Error) {
    this.worker?.terminate()
    this.worker = null
    const waiting = [...this.waiting.values()]
    this.waiting.clear()
    waiting.forEach((entry) => entry.reject(error))
  }

  dispose() {
    this.fail(new MediaCancelledError())
  }
}

export type Report = (value: number, stage: MediaStage | "analysing" | "mixing" | "encoding") => void

/** A media engine and an audio worker for one job, stopped together. */
export class AudioJob {
  readonly engine = new MediaEngine()
  readonly worker = new AudioWorker()
  private stopped = false

  get cancelled() {
    return this.stopped
  }

  check() {
    if (this.stopped) throw new MediaCancelledError()
  }

  dispose() {
    this.stopped = true
    this.engine.dispose()
    this.worker.dispose()
  }
}

const buffers = (pcm: PcmAudio) => pcm.channels.map((channel) => channel.buffer as ArrayBuffer)

/**
 * Back-to-back ranges from `start` to `end`, each starting on a whole sample at `rate`, so pieces decoded
 * separately join without a sample lost or doubled.
 */
export function alignedChunks(start: number, end: number, rate: number, chunk = CHUNK_SECONDS) {
  const first = Math.floor(start * rate)
  const last = Math.ceil(end * rate)
  const step = Math.round(chunk * rate)
  const ranges: { start: number; end: number; frame: number }[] = []
  for (let frame = first; frame < last; frame += step) ranges.push({ start: frame / rate, end: Math.min(last, frame + step) / rate, frame })
  return ranges.length ? ranges : [{ start: first / rate, end: last / rate, frame: first }]
}

/** Waveform peaks, the RMS envelope and loudness of a whole file, read a minute at a time. */
export async function analyseFile(job: AudioJob, file: File, probe: MediaProbe, report: Report): Promise<Analysis> {
  const rate = probe.audio?.sampleRate || 48_000
  const ranges = alignedChunks(0, probe.duration, rate)
  let started = false
  for (const [index, range] of ranges.entries()) {
    job.check()
    const { pcm } = await job.engine.run(file, { kind: "decode-audio", range: { start: range.start, end: range.end } }, {
      onProgress: (progress) => report((index + (progress.stage === "processing" ? progress.value : 0)) / ranges.length, progress.stage === "processing" ? "analysing" : progress.stage),
    })
    if (!started) {
      await job.worker.call({ type: "analyse-start", sampleRate: pcm.sampleRate, channels: pcm.channels.length, frames: Math.round(probe.duration * pcm.sampleRate) })
      started = true
    }
    await job.worker.call({ type: "analyse-chunk", channels: pcm.channels }, buffers(pcm))
  }
  return job.worker.call<Analysis>({ type: "analyse-finish" })
}

/** One file's part of an output: the seconds it's read from and where its frames go. */
export type RenderSource = {
  file: File
  /** Seconds of the file to read. */
  start: number
  end: number
  /** The file's sample rate as decoded (from its analysis). */
  sampleRate: number
  /**
   * Placements in frames. At the output's rate `from` is a frame of the file at that rate, so pieces of a file at
   * the output's rate stream through; a file at another rate is read whole and resampled first.
   */
  placements: Placement[]
}

export type RenderTarget = { frames: number; channels: number; sampleRate: number; format: AudioFormat; bitrate: number }

/** Mixes every source onto the output and encodes it. Progress: reading and mixing, then encoding. */
export async function renderToBlob(job: AudioJob, target: RenderTarget, sources: RenderSource[], report: Report): Promise<{ blob: Blob; path: MediaPath; seconds: number }> {
  const total = sources.reduce((sum, source) => sum + (source.end - source.start), 0) || 1
  let done = 0
  await job.worker.call({ type: "render-start", frames: target.frames, channels: target.channels, sampleRate: target.sampleRate })
  for (const source of sources) {
    const streams = source.sampleRate === target.sampleRate
    const ranges = streams ? alignedChunks(source.start, source.end, source.sampleRate) : [{ start: source.start, end: source.end, frame: Math.round(source.start * source.sampleRate) }]
    for (const range of ranges) {
      job.check()
      const { pcm } = await job.engine.run(source.file, { kind: "decode-audio", range: { start: range.start, end: range.end } }, {
        onProgress: (progress) => report(Math.min(0.99, (done + (range.end - range.start) * (progress.stage === "processing" ? progress.value : 0)) / total) * 0.6, progress.stage === "processing" ? "mixing" : progress.stage),
      })
      await job.worker.call({ type: "render-add", channels: pcm.channels, sampleRate: pcm.sampleRate, sourceStart: range.frame, placements: source.placements }, buffers(pcm))
      done += range.end - range.start
    }
  }
  job.check()
  const pcm = await job.worker.call<PcmAudio>({ type: "render-finish" })
  const seconds = (pcm.channels[0]?.length ?? 0) / pcm.sampleRate
  const { blob, path } = await job.engine.run(null, { kind: "encode-audio", pcm, container: target.format, bitrate: target.bitrate }, {
    transfer: buffers(pcm),
    onProgress: (progress) => report(0.6 + 0.4 * (progress.stage === "processing" ? progress.value : 0), progress.stage === "loading-engine" ? "loading-engine" : "encoding"),
  })
  return { blob, path, seconds }
}
