/**
 * The long-running episode jobs: measuring loudness, exporting, a WAV for transcription, noise reduction on a clip
 * and audiograms. Each mixes in pieces from the worker (so memory stays bounded however long the episode is),
 * reports progress from 0 to 1 and stops when `signal` is aborted.
 */

import { MediaEngine } from "@/lib/media/engine"
import { MediaCancelledError, MediaJobError } from "@/lib/media/model/errors"
import type { AudiogramJob } from "@/lib/media/model/types"
import { encodeWav } from "@/lib/speech/model/wav"
import { Denoiser } from "@/lib/speech/runtime/denoiser"
import { CancelledError } from "@/lib/speech/runtime/transcriber"

import { AUDIOGRAM_FPS, audiogramLayout, captionsForRange, wrapCaption, type AudiogramSettings } from "../model/audiogram"
import { chapterSpans } from "../model/chapters"
import { PROJECT_RATE, type Chapter, type Transcript } from "../model/document"
import { encodeJob, type ExportSettings } from "../model/export"
import { id3Tag, withId3 } from "../model/id3"
import { MAX_WAV_BYTES, wavHeader } from "../model/mix"
import type { PodcastWorker } from "./client"
import type { AudiogramMix, MeterResult } from "./protocol"

export type Progress = (value: number, stage: string) => void

/** Five seconds a request: big enough to be quick, small enough that cancel is immediate. */
const STEP = PROJECT_RATE * 5

const check = (signal?: AbortSignal) => { if (signal?.aborted) throw new MediaCancelledError() }

/** Integrated loudness (BS.1770) and sample peak of the mix `key` as it would be exported in `channels`. */
export async function measureMix(worker: PodcastWorker, key: string, frames: number, channels: 1 | 2, onProgress: Progress, signal?: AbortSignal): Promise<MeterResult> {
  await worker.call({ type: "meter-begin", channels })
  for (let start = 0; start < frames; start += STEP) {
    check(signal)
    await worker.mix(key, start, Math.min(STEP, frames - start), channels, "none", true)
    onProgress(Math.min(1, (start + STEP) / frames), "Measuring loudness")
  }
  return worker.call<MeterResult>({ type: "meter-end" })
}

/**
 * The mix as a 16-bit WAV Blob, written a piece at a time. Pieces are gathered into Blobs every 64 MB, which the
 * browser may keep on disk, so a long episode doesn't sit in memory twice.
 */
async function mixToWav(worker: PodcastWorker, key: string, frames: number, channels: number, onProgress: (value: number) => void, signal?: AbortSignal, output: "s16" | "s16-16k" = "s16") {
  const rate = output === "s16" ? PROJECT_RATE : 16_000
  const outFrames = output === "s16" ? frames : Math.round((frames * 16_000) / PROJECT_RATE)
  if (outFrames * channels * 2 > MAX_WAV_BYTES) throw new MediaJobError("This episode is too long for a WAV file (about 6 hours of stereo). Choose MP3, M4A or OGG.")
  let parts: BlobPart[] = []
  let gathered = 0
  let written = 0
  // 16 kHz output: whole seconds a piece, so the 3:1 resampling joins exactly.
  for (let start = 0; start < frames; start += STEP) {
    check(signal)
    const bytes = await worker.mix<Uint8Array<ArrayBuffer>>(key, start, Math.min(STEP, frames - start), channels, output)
    parts.push(bytes)
    gathered += bytes.length
    written += bytes.length
    if (gathered > 64 * 1024 * 1024) {
      parts = [new Blob(parts)]
      gathered = 0
    }
    onProgress(Math.min(1, (start + STEP) / frames))
  }
  // The header comes last, from what was really written.
  return new Blob([wavHeader(written / (channels * 2), channels, rate), ...parts], { type: "audio/wav" })
}

export type ExportInput = {
  worker: PodcastWorker
  key: string
  frames: number
  settings: ExportSettings
  title: string
  chapters: Chapter[]
  onProgress: Progress
  signal?: AbortSignal
}

/**
 * Mixes the episode to WAV and, for other formats, has the media engine encode it (streaming the WAV, so it isn't
 * read into memory). MP3s get an ID3 tag with the title and chapters.
 */
export async function exportEpisode({ worker, key, frames, settings, title, chapters, onProgress, signal }: ExportInput): Promise<{ blob: Blob; path: string }> {
  const job = encodeJob(settings)
  const mixShare = job ? 0.5 : 1
  const wav = await mixToWav(worker, key, frames, settings.channels, (value) => onProgress(value * mixShare, "Mixing"), signal)
  if (!job) return { blob: wav, path: "webcodecs" }
  check(signal)
  const engine = new MediaEngine()
  try {
    const result = await engine.run(wav, job, {
      signal,
      onProgress: (progress) => onProgress(mixShare + (1 - mixShare) * (progress.stage === "processing" ? progress.value : 0), progress.stage === "loading-engine" ? "Loading the encoder" : "Encoding"),
    })
    if (result.kind !== "transcode") throw new MediaJobError("The encoder gave back something unexpected.")
    if (settings.format !== "mp3") return { blob: result.blob, path: result.path }
    const tag = id3Tag({ title, chapters: chapterSpans(chapters, frames / PROJECT_RATE).map((chapter) => ({ start: chapter.time, end: chapter.end, title: chapter.title })) })
    const bytes = new Uint8Array(await result.blob.arrayBuffer())
    return { blob: new Blob([withId3(bytes, tag)], { type: "audio/mpeg" }), path: result.path }
  } finally {
    engine.dispose()
  }
}

/** The episode as 16 kHz mono WAV, what Whisper listens to, as a File the transcription hook reads. */
export async function transcriptionWav(worker: PodcastWorker, key: string, frames: number, onProgress: Progress, signal?: AbortSignal) {
  const wav = await mixToWav(worker, key, frames, 1, (value) => onProgress(value, "Mixing for the transcript"), signal, "s16-16k")
  return new File([wav], "episode.wav", { type: "audio/wav" })
}

/**
 * Cleans part of a recording with RNNoise (the Noise Reduction tool's engine), as a new mono 48 kHz WAV. RNNoise
 * works on one channel, so stereo is mixed down first.
 */
/** `from` and `to` are seconds of the recording. */
export async function denoisePart(worker: PodcastWorker, asset: string, from: number, to: number, onProgress: Progress, signal?: AbortSignal): Promise<Blob> {
  const samples = await worker.call<Float32Array>({ type: "extract", asset, from: Math.round(from * PROJECT_RATE), to: Math.round(to * PROJECT_RATE) })
  check(signal)
  const denoiser = new Denoiser()
  const stop = () => denoiser.cancel()
  signal?.addEventListener("abort", stop, { once: true })
  try {
    const [wet] = await denoiser.run([samples], (value) => onProgress(value * 0.95, "Reducing noise"))
    return new Blob([encodeWav([wet], PROJECT_RATE)], { type: "audio/wav" })
  } catch (error) {
    if (error instanceof CancelledError) throw new MediaCancelledError()
    throw error
  } finally {
    signal?.removeEventListener("abort", stop)
  }
}

export type AudiogramInput = {
  worker: PodcastWorker
  key: string
  settings: AudiogramSettings
  image: Blob | null
  transcript: Transcript | null
  onProgress: Progress
  signal?: AbortSignal
}

const BAR_COUNT = 48

/** Mixes the range, works out the bars, and has the media engine draw and encode the video. */
export async function renderAudiogram({ worker, key, settings, image, transcript, onProgress, signal }: AudiogramInput) {
  const start = Math.round(settings.start * PROJECT_RATE)
  const frames = Math.round((settings.end - settings.start) * PROJECT_RATE)
  if (frames <= 0) throw new MediaJobError("Choose a part of the episode to turn into a video.")
  onProgress(0, "Mixing the sound")
  const { pcm, levels } = await worker.call<AudiogramMix>({ type: "audiogram", key, start, frames, fps: AUDIOGRAM_FPS, count: BAR_COUNT, style: settings.style })
  check(signal)
  const layout = audiogramLayout(settings.size, settings.title, BAR_COUNT)
  const text = (lines: string[], block: { x: number; y: number; size: number; lineHeight: number; weight: number }) => ({ lines, x: block.x, y: block.y, size: block.size, lineHeight: block.lineHeight, weight: block.weight, color: settings.foreground })
  const captions = settings.captions && transcript
    ? captionsForRange(transcript.cues, settings.start, settings.end).map((cue) => ({ ...text(wrapCaption(cue.text, layout.caption.maxChars), layout.caption), color: "#ffffff", start: cue.start, end: cue.end }))
    : []
  const job: AudiogramJob = {
    kind: "audiogram",
    container: settings.container,
    width: layout.width,
    height: layout.height,
    fps: AUDIOGRAM_FPS,
    pcm,
    levels,
    background: { color: settings.background, ...(image ? { image } : {}) },
    bars: { count: BAR_COUNT, x: layout.bars.x, barWidth: layout.bars.barWidth, gap: layout.bars.gap, centerY: layout.bars.centerY, maxHeight: layout.bars.maxHeight, color: settings.foreground },
    texts: layout.title ? [text(layout.title.lines, layout.title)] : [],
    captions,
    audioBitrate: 128_000,
  }
  const engine = new MediaEngine()
  try {
    return await engine.run(null, job, {
      signal,
      transfer: [...pcm.channels.map((channel) => channel.buffer as ArrayBuffer), levels.buffer as ArrayBuffer],
      onProgress: (progress) => onProgress(progress.stage === "processing" ? progress.value : 0, progress.stage === "processing" ? "Drawing and encoding" : "Starting the encoder"),
    })
  } finally {
    engine.dispose()
  }
}
