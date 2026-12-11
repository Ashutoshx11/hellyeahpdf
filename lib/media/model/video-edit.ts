/**
 * Timing and engine choice for the editing jobs (edit, concat): speed, frame rates, how many frames and samples
 * each clip gives so sound and picture stay together, whether a cut can copy packets, and which engine runs it.
 * Pure and unit tested.
 */

import type { ConcatJob, EditAudioSettings, EditJob, FrameLayout } from "./edit-types.ts"
import { codecLabel } from "./formats.ts"
import { isIdentityLayout, planFrame, type FramePlan, type Size } from "./geometry.ts"
import { clampRange } from "./timing.ts"
import type { MediaCapabilities, MediaPath, MediaProbe, TimeRange } from "./types.ts"

export const MIN_SPEED = 0.25
export const MAX_SPEED = 4
export const SPEED_PRESETS = [0.25, 0.5, 0.75, 1.25, 1.5, 2, 3, 4] as const

/** Speeds stay in 0.25–4×, to two decimals. */
export const clampSpeed = (speed: number | undefined) => {
  const value = Number.isFinite(speed) ? (speed as number) : 1
  return Math.round(Math.min(MAX_SPEED, Math.max(MIN_SPEED, value)) * 100) / 100
}

/** The output is always this rate and channel count: what AAC and Opus both take, so clips can be joined. */
export const EDIT_SAMPLE_RATE = 48_000
export const EDIT_CHANNELS = 2
export const MAX_EDIT_FPS = 60

/** The frame rate of an edit: the one asked for, else the source's, within 1–60; 30 when nothing is known. */
export function outputFps(sourceFps: number | null | undefined, requested?: number) {
  const fps = requested ?? sourceFps ?? 30
  return Math.min(MAX_EDIT_FPS, Math.max(1, Math.round((Number.isFinite(fps) && fps > 0 ? fps : 30) * 1000) / 1000))
}

/**
 * ffmpeg's atempo filter as a chain: each link stays within 0.5–2, the range every FFmpeg version accepts and where
 * it sounds best, so 4× is two doublings and 0.25× two halvings.
 */
export function atempoChain(speed: number) {
  const links: number[] = []
  let rest = clampSpeed(speed)
  while (rest > 2 + 1e-9) { links.push(2); rest /= 2 }
  while (rest < 0.5 - 1e-9) { links.push(0.5); rest /= 0.5 }
  if (Math.abs(rest - 1) > 1e-6 || !links.length) links.push(Math.round(rest * 1e6) / 1e6)
  return links.map((value) => `atempo=${value}`).join(",")
}

export type SegmentInput = {
  duration: number
  width: number
  height: number
  hasAudio: boolean
  range?: TimeRange
  speed?: number
}

/** One clip's place in the output. Frames and samples are counted from whole-output positions so rounding never drifts. */
export type Segment = {
  /** Seconds in the source. */
  start: number
  end: number
  speed: number
  /** Output frames this clip makes, and the first one's index. */
  frames: number
  firstFrame: number
  /** Output seconds where it starts. */
  offset: number
  /** Output audio frames (samples per channel), and the first one's index. */
  audioFrames: number
  firstAudioFrame: number
  /** No sound in the source: silence fills its time. */
  silent: boolean
  frame: FramePlan
}

export type SegmentPlan = {
  width: number
  height: number
  fps: number
  sampleRate: number
  channels: number
  /** Any clip has sound (and the job keeps sound). */
  hasAudio: boolean
  segments: Segment[]
  /** Output seconds. */
  duration: number
  frames: number
}

/**
 * Lays clips end to end at one frame rate and sample rate. Each clip's output length is its range divided by its
 * speed; its frame count is rounded from where the output stands so far, and its sound is exactly as long as its
 * frames, with silence where a clip has none.
 */
export function planSegments(clips: SegmentInput[], output: { fps: number; layout: (clip: SegmentInput) => FrameLayout; keepAudio: boolean }): SegmentPlan {
  const fps = output.fps
  const segments: Segment[] = []
  let time = 0
  let frame = 0
  let audio = 0
  const hasAudio = output.keepAudio && clips.some((clip) => clip.hasAudio)
  for (const clip of clips) {
    const { start, end } = clampRange(clip.range, clip.duration)
    const speed = clampSpeed(clip.speed)
    // The ideal running length; frames round from it, so the rounding error never builds up.
    time += (end - start) / speed
    const next = Math.max(frame + 1, Math.round(time * fps))
    const nextAudio = Math.round((next / fps) * EDIT_SAMPLE_RATE)
    const layout = output.layout(clip)
    segments.push({
      start, end, speed,
      frames: next - frame, firstFrame: frame, offset: frame / fps,
      audioFrames: hasAudio ? nextAudio - audio : 0, firstAudioFrame: hasAudio ? audio : 0,
      silent: !clip.hasAudio,
      frame: planFrame({ width: clip.width, height: clip.height }, layout),
    })
    frame = next
    audio = nextAudio
  }
  const first = segments[0]?.frame
  return { width: first?.width ?? 2, height: first?.height ?? 2, fps, sampleRate: EDIT_SAMPLE_RATE, channels: EDIT_CHANNELS, hasAudio, segments, duration: frame / fps, frames: frame }
}

/**
 * Source times of a segment's output frames: frame k shows what was on screen at start + k/fps × speed (taken a
 * hair after the slot starts, so a frame exactly on the slot is the one picked).
 */
export function segmentFrameTimes(segment: Pick<Segment, "start" | "end" | "frames" | "speed">, fps: number) {
  const times: number[] = []
  const last = Math.max(segment.start, segment.end - 1e-4)
  for (let index = 0; index < segment.frames; index++) times.push(Math.min(last, segment.start + (index / fps) * segment.speed + 1e-4))
  return times
}

/** The edit job as segments: one clip, its own size unless a layout says otherwise. */
export function planEdit(job: Pick<EditJob, "range" | "layout" | "speed" | "fps" | "audio">, probe: MediaProbe): SegmentPlan {
  const video = probe.video!
  const size = { width: video.width, height: video.height }
  const layout: FrameLayout = job.layout ?? { width: size.width, height: size.height, fit: "fill" }
  return planSegments(
    [{ duration: probe.duration, width: size.width, height: size.height, hasAudio: Boolean(probe.audio), range: job.range, speed: job.speed }],
    { fps: outputFps(video.fps, job.fps), layout: () => layout, keepAudio: job.audio !== null },
  )
}

/** The concat job as segments. `probes` are in the clips' order. */
export function planConcat(job: Pick<ConcatJob, "clips" | "width" | "height" | "fit" | "pad" | "fps" | "audio">, probes: MediaProbe[]): SegmentPlan {
  return planSegments(
    probes.map((probe, index) => ({ duration: probe.duration, width: probe.video?.width ?? job.width, height: probe.video?.height ?? job.height, hasAudio: Boolean(probe.audio), range: job.clips[index]?.range })),
    { fps: outputFps(null, job.fps), layout: () => ({ width: job.width, height: job.height, fit: job.fit, pad: job.pad }), keepAudio: job.audio !== null },
  )
}

/* ------------------------------------------------------------ copying packets on keyframes */

const CONTAINER_VIDEO: Record<"mp4" | "webm", string[]> = { mp4: ["avc", "h264"], webm: ["vp9", "vp8"] }

/**
 * Whether a cut can copy the original packets instead of re-encoding. Only a plain cut can (no crop, turn, flip,
 * resize or speed change), and only when the video is already in a codec the container takes. The cut then starts
 * on the keyframe at or before the asked start.
 */
export function keyframeCut(probe: MediaProbe, container: "mp4" | "webm", layout: FrameLayout | undefined, speed = 1): { ok: true } | { ok: false; reason: string } {
  if (!probe.video) return { ok: false, reason: "This file has no video track." }
  if (clampSpeed(speed) !== 1) return { ok: false, reason: "Changing speed needs re-encoding." }
  if (!isIdentityLayout(layout, probe.video)) return { ok: false, reason: "Cropping, turning or flipping needs re-encoding." }
  if (!CONTAINER_VIDEO[container].includes(probe.video.codec)) return { ok: false, reason: `${codecLabel(probe.video.codec)} video can’t go into ${container.toUpperCase()} without re-encoding.` }
  return { ok: true }
}

/* ------------------------------------------------------------ which engine */

export type EditPathChoice = { path: MediaPath; reason: string } | { path: null; reason: string }

/**
 * Whether WebCodecs can make this sound. The same rule as canEncodeAudio in paths.ts, repeated here so paths.ts can
 * hand editing jobs to this module without an import cycle.
 */
const encodesAudio = (codec: EditAudioSettings["codec"], caps: MediaCapabilities) =>
  codec === "aac" ? caps.audioEncode.includes("aac") || caps.aacFallback : caps.audioEncode.includes(codec)

const viaFfmpeg = (reason: string, caps: MediaCapabilities): EditPathChoice =>
  caps.webassembly ? { path: "ffmpeg", reason } : { path: null, reason: `${reason}, and this browser can’t run the WebAssembly fallback.` }

/**
 * The engine for an edit or concat job over these files. WebCodecs decodes every frame, redraws it on a canvas and
 * re-encodes it (or, for a keyframe cut, copies packets); ffmpeg's crop, scale, pad, setpts, atempo and concat
 * filters take over when the browser can't read, decode or encode something.
 */
export function chooseEditPath(job: EditJob | ConcatJob, probes: MediaProbe[], caps: MediaCapabilities): EditPathChoice {
  // Burned-in captions are drawn on the canvas renderer, so only WebCodecs can make them.
  if (job.kind === "edit" && job.overlay) {
    if (job.cut === "keyframe") return { path: null, reason: "Burning captions in needs re-encoding. Choose an exact cut." }
    const choice = chooseEditPath({ ...job, overlay: undefined }, probes, caps)
    return choice.path === "ffmpeg" ? { path: null, reason: `${choice.reason}. Burning captions in needs WebCodecs, so try a recent Chrome, Edge or Safari, or an MP4 or WebM file.` } : choice
  }
  if (job.kind === "edit" && job.reverse && job.cut === "keyframe") return { path: null, reason: "Reversing needs re-encoding. Choose an exact cut." }
  if (!probes.length) return { path: null, reason: "Add at least one video." }
  const noVideo = probes.findIndex((probe) => !probe.video)
  if (noVideo >= 0) return { path: null, reason: probes.length > 1 ? `Clip ${noVideo + 1} has no video track.` : "This file has no video track." }
  const copying = job.kind === "edit" && job.cut === "keyframe"
  if (copying) {
    const can = keyframeCut(probes[0], job.container, job.layout, job.speed)
    if (!can.ok) return { path: null, reason: can.reason }
  }
  if (!caps.webcodecs) return viaFfmpeg("This browser has no WebCodecs", caps)
  const ffmpegRead = probes.find((probe) => probe.reader === "ffmpeg")
  if (ffmpegRead) return viaFfmpeg(`${ffmpegRead.container.toUpperCase()} files are read with ffmpeg`, caps)
  if (!copying) {
    const undecodable = probes.find((probe) => !probe.video!.decodable)
    if (undecodable) return viaFfmpeg(`This browser can’t decode ${codecLabel(undecodable.video!.codec)} video`, caps)
    if (!caps.videoEncode.includes(job.video.codec)) return viaFfmpeg(`This browser can’t encode ${codecLabel(job.video.codec)} video`, caps)
  }
  if (job.audio && probes.some((probe) => probe.audio)) {
    // A keyframe cut copies sound already in the right codec; anything else is decoded, then encoded.
    const needsDecode = probes.filter((probe) => probe.audio && !(copying && probe.audio.codec === job.audio!.codec))
    const silent = needsDecode.find((probe) => !probe.audio!.decodable)
    if (silent) return viaFfmpeg(`This browser can’t decode ${codecLabel(silent.audio!.codec)} audio`, caps)
    if (needsDecode.length && !encodesAudio(job.audio.codec, caps)) return viaFfmpeg(`This browser can’t encode ${codecLabel(job.audio.codec)} audio`, caps)
  }
  return { path: "webcodecs", reason: "" }
}

/**
 * Bits per second for the in-between file of a reverse (WebCodecs path), where every frame is a keyframe: about
 * 0.15 bits a pixel, twice over, so the second encode starts from a clean picture.
 */
export function reverseIntraBitrate(size: { width: number; height: number }, fps: number, bitrate = 0) {
  return Math.round(Math.max(bitrate, size.width * size.height * fps * 0.15) * 2)
}

/** The in-between file of a reverse is kept in memory; past this, the clip is too long to reverse in a tab. */
export const REVERSE_MAX_BYTES = 800_000_000

/** A message when this clip is too long to reverse at this size, else null. */
export function reverseLengthError(size: { width: number; height: number }, fps: number, seconds: number) {
  const bytes = (reverseIntraBitrate(size, fps) * seconds) / 8
  if (bytes <= REVERSE_MAX_BYTES) return null
  const most = Math.floor((REVERSE_MAX_BYTES * 8) / reverseIntraBitrate(size, fps))
  return `Reversing works on clips up to about ${most} s at ${size.width} × ${size.height}. Trim this one first, or make it smaller.`
}

/**
 * ffmpeg's reverse filter holds every decoded frame (about 1.5 bytes a pixel) in WebAssembly memory, which tops out
 * at a few GB; this keeps it well under. A message when this clip is too big for it, else null.
 */
export const FFMPEG_REVERSE_BYTES = 1_200_000_000

export function ffmpegReverseError(frames: number, size: { width: number; height: number }) {
  if (frames * size.width * size.height * 1.5 <= FFMPEG_REVERSE_BYTES) return null
  const seconds = Math.max(1, Math.floor((FFMPEG_REVERSE_BYTES / (size.width * size.height * 1.5)) / 30))
  return `This browser reverses video with the compatibility engine, which holds the whole clip in memory: at ${size.width} × ${size.height} it takes about ${seconds} s. Trim the clip first, or try a recent Chrome, Edge or Safari.`
}

/** Output seconds for a range at a speed, for showing before running. */
export const retimedDuration = (range: { start: number; end: number }, speed: number) => (range.end - range.start) / clampSpeed(speed)

export type { Size }
