/**
 * The compatibility path for the editing jobs: ffmpeg.wasm with the filter graphs from model/edit-ffmpeg.ts. Every
 * clip is mounted read-only (WORKERFS) side by side, so joining clips copies none of them into memory.
 */

import { concatArgs, editArgs } from "../model/edit-ffmpeg.ts"
import type { ConcatJob, EditJob } from "../model/edit-types.ts"
import { CONTAINER } from "../model/formats.ts"
import { outputFile, parseProgressTime } from "../model/ffmpeg-args.ts"
import type { MediaProbe } from "../model/types.ts"
import { MediaJobError } from "../model/errors.ts"
import { ffmpegReverseError, planConcat, planEdit } from "../model/video-edit.ts"
import { extensionOf, failed, loadCore, take } from "./ffmpeg.ts"
import type { Report } from "./webcodecs.ts"

type Named = Blob & { name?: string }

/** Runs ffmpeg with each file mounted at /in/clip<i>.<ext>; progress is the output time over `duration`. */
async function runFiles(files: Named[], args: (inputs: string[]) => string[], options: { report: Report; duration: number; loading: Report }) {
  const ffmpeg = await loadCore(options.loading)
  const mounted = files.map((file, index) => new File([file], `clip${index}.${extensionOf(file.name ?? "") || "bin"}`))
  try { ffmpeg.FS.mkdir("/in") } catch { /* exists */ }
  ffmpeg.FS.mount(ffmpeg.FS.filesystems.WORKERFS, { files: mounted }, "/in")
  const log: string[] = []
  ffmpeg.setLogger(({ message }) => {
    log.push(message)
    if (log.length > 400) log.splice(0, 200)
    const time = parseProgressTime(message)
    if (time !== null && options.duration > 0) options.report(Math.min(0.99, time / options.duration))
  })
  try {
    ffmpeg.exec("-hide_banner", "-nostats", "-progress", "pipe:2", ...args(mounted.map((file) => `/in/${file.name}`)))
    return { code: ffmpeg.ret, log: log.join("\n") }
  } finally {
    ffmpeg.reset()
    ffmpeg.setLogger(() => {})
    try { ffmpeg.FS.unmount("/in") } catch { /* not mounted */ }
  }
}

async function result(code: number, log: string, output: string, container: "mp4" | "webm") {
  if (code !== 0) { await take(output).catch(() => undefined); failed(log) }
  const bytes = await take(output)
  if (!bytes.length) failed(log)
  return new Blob([bytes.slice()], { type: CONTAINER[container].mime })
}

export async function edit(file: Named, job: EditJob, probe: MediaProbe, report: Report, loading: Report) {
  const plan = planEdit(job, probe)
  const tooBig = job.reverse && probe.video ? ffmpegReverseError(plan.frames, probe.video) : null
  if (tooBig) throw new MediaJobError(tooBig)
  const output = outputFile(job.container)
  const { code, log } = await runFiles([file], ([input]) => editArgs(job, probe, input, output), { report, duration: plan.duration, loading })
  const blob = await result(code, log, output, job.container)
  return { blob, width: plan.width, height: plan.height, duration: plan.duration, start: plan.segments[0].start }
}

export async function concat(clips: { file: Named; probe: MediaProbe }[], job: ConcatJob, report: Report, loading: Report) {
  const probes = clips.map((clip) => clip.probe)
  const plan = planConcat(job, probes)
  const output = outputFile(job.container)
  const { code, log } = await runFiles(clips.map((clip) => clip.file), (inputs) => concatArgs(job, probes, inputs, output), { report, duration: plan.duration, loading })
  const blob = await result(code, log, output, job.container)
  return { blob, width: plan.width, height: plan.height, duration: plan.duration, fps: plan.fps, hasAudio: plan.hasAudio }
}
