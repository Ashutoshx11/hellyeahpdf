/**
 * The compatibility path: ffmpeg.wasm's single-threaded core (@ffmpeg/core, GPL-2.0-or-later), self-hosted under
 * /ffmpeg/<version>/ and loaded only when a job needs it. Single-threaded means no SharedArrayBuffer, so no
 * cross-origin isolation headers. The input file is mounted read-only (WORKERFS), never copied into memory.
 */

import { ffmpegCoreUrls } from "../assets.ts"
import { MediaJobError, MediaReadError } from "../model/errors.ts"
import { CONTAINER } from "../model/formats.ts"
import { frameArgs, gifArgs, outputFile, parseProbeLog, parseProgressTime, transcodeArgs } from "../model/ffmpeg-args.ts"
import type { FrameFormat, GifPlan, MediaJob, MediaProbe, PcmAudio, TimeRange } from "../model/types.ts"
import { clampRange } from "../model/timing.ts"
import type { Report } from "./webcodecs.ts"

type FS = {
  mkdir(path: string): void
  mount(type: unknown, options: { files?: File[]; blobs?: { name: string; data: Blob }[] }, mountpoint: string): void
  unmount(mountpoint: string): void
  readFile(path: string): Uint8Array
  writeFile(path: string, data: Uint8Array): void
  unlink(path: string): void
  readdir(path: string): string[]
  filesystems: { WORKERFS: unknown }
}

type Core = {
  FS: FS
  exec(...args: string[]): number
  ret: number
  reset(): void
  setLogger(logger: (entry: { type: string; message: string }) => void): void
}

let core: Promise<Core> | null = null

/** Downloads the 31 MB core once per worker, reporting progress, then compiles it. */
export function loadCore(report: Report) {
  core ??= (async () => {
    const urls = ffmpegCoreUrls(self.location.origin)
    const response = await fetch(urls.wasm)
    if (!response.ok || !response.body) throw new MediaJobError("The compatibility engine couldn’t be downloaded. Check your connection and try again.")
    // A compressed response's length is the compressed size, but the reader counts decompressed bytes.
    const total = (!response.headers.get("content-encoding") && Number(response.headers.get("content-length"))) || 32_300_000
    const reader = response.body.getReader()
    const chunks: Uint8Array<ArrayBuffer>[] = []
    let received = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      chunks.push(value)
      received += value.length
      report(Math.min(0.99, received / total))
    }
    const wasm = URL.createObjectURL(new Blob(chunks, { type: "application/wasm" }))
    chunks.length = 0
    const { default: create } = await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ urls.script) as { default: (options: object) => Promise<Core> }
    const instance = await create({ mainScriptUrlOrBlob: `${urls.script}#${btoa(JSON.stringify({ wasmURL: wasm }))}` })
    URL.revokeObjectURL(wasm)
    report(1)
    return instance
  })()
  core.catch(() => { core = null })
  return core
}

export const extensionOf = (name: string) => name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? ""

/** Runs ffmpeg with the file mounted at /in/<name>, collecting its log and turning `time=` into progress. */
async function run(file: Blob & { name?: string }, args: (input: string) => string[], options: { report: Report; duration: number; loading: Report }) {
  const ffmpeg = await loadCore(options.loading)
  const name = `input.${extensionOf(file.name ?? "") || "bin"}`
  const mounted = file instanceof File && file.name === name ? file : new File([file], name)
  try { ffmpeg.FS.mkdir("/in") } catch { /* exists */ }
  ffmpeg.FS.mount(ffmpeg.FS.filesystems.WORKERFS, { files: [mounted] }, "/in")
  const log: string[] = []
  ffmpeg.setLogger(({ message }) => {
    log.push(message)
    if (log.length > 400) log.splice(0, 200)
    const time = parseProgressTime(message)
    if (time !== null && options.duration > 0) options.report(Math.min(0.99, time / options.duration))
  })
  try {
    ffmpeg.exec("-hide_banner", "-nostats", "-progress", "pipe:2", ...args(`/in/${name}`))
    return { code: ffmpeg.ret, log: log.join("\n") }
  } finally {
    ffmpeg.reset()
    ffmpeg.setLogger(() => {})
    try { ffmpeg.FS.unmount("/in") } catch { /* not mounted */ }
  }
}

export async function take(path: string) {
  const ffmpeg = await core!
  try {
    return ffmpeg.FS.readFile(path)
  } finally {
    try { ffmpeg.FS.unlink(path) } catch { /* not written */ }
  }
}

export function failed(log: string): never {
  if (/Invalid data found|could not find codec parameters|moov atom not found|EBML header parsing failed/i.test(log)) throw new MediaReadError()
  throw new MediaJobError("This file couldn’t be converted. It may be damaged or use a codec the compatibility engine doesn’t have.")
}

export async function probeWithFfmpeg(file: Blob & { name?: string }, loading: Report): Promise<MediaProbe> {
  // No output file: ffmpeg prints what it found, then stops with an error we expect.
  const { log } = await run(file, (input) => ["-i", input], { report: () => {}, duration: 0, loading })
  return parseProbeLog(log, file.size, extensionOf(file.name ?? ""))
}

export async function transcode(file: Blob, job: Extract<MediaJob, { kind: "transcode" }>, probe: MediaProbe, report: Report, loading: Report) {
  const range = clampRange(job.range, probe.duration)
  const output = outputFile(job.container)
  const { code, log } = await run(file, (input) => transcodeArgs({ ...job, range }, probe, input, output), { report, duration: range.end - range.start, loading })
  if (code !== 0) { await take(output).catch(() => undefined); failed(log) }
  const bytes = await take(output)
  if (!bytes.length) failed(log)
  return new Blob([bytes.slice()], { type: CONTAINER[job.container].mime })
}

export async function makeGif(file: Blob, plan: GifPlan, report: Report, loading: Report) {
  const { code, log } = await run(file, (input) => gifArgs(plan, input, "output.gif"), { report, duration: plan.end - plan.start, loading })
  if (code !== 0) { await take("output.gif").catch(() => undefined); failed(log) }
  const bytes = await take("output.gif")
  return { blob: new Blob([bytes.slice()], { type: "image/gif" }), frames: countGifFrames(bytes) }
}

/** Counts image descriptors in a GIF, walking its blocks. */
export function countGifFrames(bytes: Uint8Array) {
  let offset = 13
  if (bytes[10] & 0x80) offset += 3 * (1 << ((bytes[10] & 7) + 1))
  let frames = 0
  while (offset < bytes.length) {
    const block = bytes[offset]
    if (block === 0x3b) break
    if (block === 0x21) {
      offset += 2
      while (offset < bytes.length && bytes[offset]) offset += bytes[offset] + 1
      offset++
    } else if (block === 0x2c) {
      frames++
      const packed = bytes[offset + 9]
      offset += 10
      if (packed & 0x80) offset += 3 * (1 << ((packed & 7) + 1))
      offset++ // LZW minimum code size
      while (offset < bytes.length && bytes[offset]) offset += bytes[offset] + 1
      offset++
    } else break
  }
  return frames
}

const MIME: Record<FrameFormat, string> = { png: "image/png", jpeg: "image/jpeg", webp: "image/webp" }

export async function extractFrames(file: Blob, timestamps: number[], format: FrameFormat, quality: number, maxWidth: number | undefined, report: Report, loading: Report) {
  const frames: { blob: Blob; width: number; height: number; time: number }[] = []
  for (const [index, time] of timestamps.entries()) {
    const name = `frame-${index}.png`
    const { code } = await run(file, (input) => frameArgs(time, input, name, maxWidth), { report: () => {}, duration: 0, loading })
    const bytes = code === 0 ? await take(name).catch(() => null) : null
    report((index + 1) / timestamps.length)
    if (!bytes?.length) continue
    // ffmpeg writes PNG; the browser's encoder makes the chosen format.
    const bitmap = await createImageBitmap(new Blob([bytes.slice()], { type: "image/png" }))
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0)
    bitmap.close()
    const blob = format === "png" ? new Blob([bytes.slice()], { type: "image/png" }) : await canvas.convertToBlob({ type: MIME[format], quality })
    frames.push({ blob, width: canvas.width, height: canvas.height, time })
  }
  if (!frames.length) throw new MediaReadError("No frames could be read from this video.")
  return frames
}

export async function decodeAudio(file: Blob, range: TimeRange | undefined, probe: MediaProbe, report: Report, loading: Report): Promise<PcmAudio> {
  const { start, end } = clampRange(range, probe.duration)
  const channels = Math.max(1, probe.audio?.channels ?? 2)
  const sampleRate = probe.audio?.sampleRate || 48_000
  const { code, log } = await run(file, (input) => ["-ss", start.toFixed(3), "-i", input, "-t", (end - start).toFixed(3), "-vn", "-f", "f32le", "-ac", String(channels), "-ar", String(sampleRate), "output.raw"], { report, duration: end - start, loading })
  if (code !== 0) failed(log)
  const bytes = await take("output.raw")
  const interleaved = new Float32Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 4))
  const frames = Math.floor(interleaved.length / channels)
  const planes = Array.from({ length: channels }, () => new Float32Array(frames))
  for (let frame = 0; frame < frames; frame++) for (let channel = 0; channel < channels; channel++) planes[channel][frame] = interleaved[frame * channels + channel]
  return { sampleRate, channels: planes }
}

export async function encodeAudio(pcm: PcmAudio, container: "wav" | "m4a" | "weba" | "mp3", bitrate: number | undefined, report: Report, loading: Report) {
  const channels = pcm.channels.length
  const frames = pcm.channels[0]?.length ?? 0
  const interleaved = new Float32Array(frames * channels)
  for (let frame = 0; frame < frames; frame++) for (let channel = 0; channel < channels; channel++) interleaved[frame * channels + channel] = pcm.channels[channel][frame]
  const raw = new File([interleaved], "input.raw")
  const codec = { wav: ["-c:a", "pcm_s16le"], m4a: ["-c:a", "aac"], weba: ["-c:a", "libopus"], mp3: ["-c:a", "libmp3lame"] }[container]
  const rate = container === "wav" ? [] : ["-b:a", `${Math.round((bitrate ?? 128_000) / 1000)}k`]
  const output = outputFile(container)
  const { code, log } = await run(raw, (input) => ["-f", "f32le", "-ar", String(pcm.sampleRate), "-ac", String(channels), "-i", input, ...codec, ...rate, output], { report, duration: frames / pcm.sampleRate, loading })
  if (code !== 0) failed(log)
  return new Blob([(await take(output)).slice()], { type: CONTAINER[container].mime })
}
