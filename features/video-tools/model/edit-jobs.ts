/** What the editing tools (Trim & Crop, Change Speed, Social Formats, Merge) ask the engine for, and the facts they show. */

import { presetVideoBitrate } from "../../../lib/media/model/bitrate.ts"
import type { ConcatJob, EditAudioSettings, EditVideoSettings, FrameLayout, QuarterTurn, Rect } from "../../../lib/media/model/edit-types.ts"
import { CONTAINER, formatTime, outputName } from "../../../lib/media/model/formats.ts"
import { evenDown, isIdentityLayout, turnedSize, type AspectPreset, type Size } from "../../../lib/media/model/geometry.ts"
import { clampRange } from "../../../lib/media/model/timing.ts"
import type { MediaProbe, TimeRange } from "../../../lib/media/model/types.ts"
import { clampSpeed, keyframeCut, outputFps, retimedDuration, reverseLengthError } from "../../../lib/media/model/video-edit.ts"
import type { Planned } from "./jobs.ts"

export type EditFormat = "mp4" | "webm"

const AUDIO_BITRATE = 160_000

/** High-quality settings for a re-encoded edit at this size and rate. */
function encodeSettings(format: EditFormat, size: Size, fps: number): { video: EditVideoSettings; audio: EditAudioSettings } {
  return {
    video: { codec: format === "mp4" ? "avc" : "vp9", bitrate: presetVideoBitrate("high", size, fps) },
    audio: { codec: format === "mp4" ? "aac" : "opus", bitrate: AUDIO_BITRATE },
  }
}

/** Roughly how big an edit's output is, for warnings before running. */
export function estimateEditBytes(size: Size, fps: number, seconds: number, withAudio: boolean) {
  return Math.round(((presetVideoBitrate("high", size, fps) + (withAudio ? AUDIO_BITRATE : 0)) * seconds) / 8)
}

/* ------------------------------------------------------------ trim & crop */

export type TrimOptions = {
  format: EditFormat
  /** "exact" re-encodes; "keyframe" copies packets from the keyframe at or before the start. */
  cut: "exact" | "keyframe"
  rotate: QuarterTurn
  flipH: boolean
  flipV: boolean
  aspect: AspectPreset
}

export const TRIM_DEFAULTS: TrimOptions = { format: "mp4", cut: "exact", rotate: 0, flipH: false, flipV: false, aspect: "free" }

/** The picture changes as a layout, or undefined when there are none. */
export function trimLayout(probe: MediaProbe, crop: Rect | undefined, options: Pick<TrimOptions, "rotate" | "flipH" | "flipV">): FrameLayout | undefined {
  const video = probe.video
  if (!video) return undefined
  const region = crop ?? { x: 0, y: 0, width: video.width, height: video.height }
  const size = turnedSize(region, options.rotate)
  const layout: FrameLayout = { crop, rotate: options.rotate, flipH: options.flipH, flipV: options.flipV, width: evenDown(size.width), height: evenDown(size.height), fit: "fill" }
  return isIdentityLayout(layout, video) ? undefined : layout
}

/** Output size of a trim: the crop (turned), even. */
export function trimSize(probe: MediaProbe, crop: Rect | undefined, options: Pick<TrimOptions, "rotate" | "flipH" | "flipV">): Size {
  const layout = trimLayout(probe, crop, options)
  return layout ? { width: layout.width, height: layout.height } : { width: probe.video?.width ?? 0, height: probe.video?.height ?? 0 }
}

/** Whether "keyframe" can be used for this file with these settings, and why not. */
export function trimCutAvailability(probe: MediaProbe, crop: Rect | undefined, options: TrimOptions) {
  return keyframeCut(probe, options.format, trimLayout(probe, crop, options))
}

export function trimJob(options: TrimOptions, probe: MediaProbe, range: TimeRange | undefined, crop: Rect | undefined, fileName: string): Planned {
  if (!probe.video) return { error: "This file has no video track." }
  const layout = trimLayout(probe, crop, options)
  const { start, end } = clampRange(range, probe.duration)
  if (options.cut === "keyframe") {
    const can = keyframeCut(probe, options.format, layout)
    if (!can.ok) return { error: `${can.reason} Choose “Exact” instead.` }
  }
  const size = layout ? { width: layout.width, height: layout.height } : probe.video
  const fps = outputFps(probe.video.fps)
  return {
    job: { kind: "edit", container: options.format, ...encodeSettings(options.format, size, fps), audio: probe.audio ? encodeSettings(options.format, size, fps).audio : null, range: { start, end }, layout, cut: options.cut },
    name: outputName(fileName, "trimmed", CONTAINER[options.format].extension),
  }
}

/* ------------------------------------------------------------ change speed */

export type SpeedOptions = {
  speed: number
  /** "keep" time-stretches the sound at its own pitch; "mute" drops it. */
  audio: "keep" | "mute"
  format: EditFormat
}

export const SPEED_DEFAULTS: SpeedOptions = { speed: 2, audio: "keep", format: "mp4" }

/** "1.5" → "1.5x", "0.25" → "0.25x" for file names and labels. */
export const speedLabel = (speed: number) => `${clampSpeed(speed)}×`

export function speedJob(options: SpeedOptions, probe: MediaProbe, fileName: string): Planned {
  if (!probe.video) return { error: "This file has no video track." }
  const speed = clampSpeed(options.speed)
  const fps = outputFps(probe.video.fps)
  const settings = encodeSettings(options.format, probe.video, fps)
  return {
    job: { kind: "edit", container: options.format, video: settings.video, audio: probe.audio && options.audio === "keep" ? settings.audio : null, speed, cut: "exact" },
    name: outputName(fileName, `${speed}x`, CONTAINER[options.format].extension),
  }
}

/* ------------------------------------------------------------ reverse */

export type ReverseOptions = {
  /** "reverse" plays the sound backwards too; "mute" drops it. */
  audio: "reverse" | "mute"
  format: EditFormat
}

export const REVERSE_DEFAULTS: ReverseOptions = { audio: "reverse", format: "mp4" }

export function reverseJob(options: ReverseOptions, probe: MediaProbe, fileName: string): Planned {
  if (!probe.video) return { error: "This file has no video track." }
  const fps = outputFps(probe.video.fps)
  const tooLong = reverseLengthError(probe.video, fps, probe.duration)
  if (tooLong) return { error: tooLong }
  const settings = encodeSettings(options.format, probe.video, fps)
  return {
    job: { kind: "edit", container: options.format, video: settings.video, audio: probe.audio && options.audio === "reverse" ? settings.audio : null, cut: "exact", reverse: true },
    name: outputName(fileName, "reversed", CONTAINER[options.format].extension),
  }
}

/* ------------------------------------------------------------ loop (and GIF to video) */

export type LoopOptions = { times: number; format: EditFormat }

export const LOOP_DEFAULTS: LoopOptions = { times: 3, format: "mp4" }
export const MAX_LOOPS = 20
/** Longer than this and a loop is better made by the player than by a file. */
export const MAX_LOOP_SECONDS = 60 * 60

export const clampLoops = (times: number) => Math.min(MAX_LOOPS, Math.max(1, Math.round(Number.isFinite(times) ? times : 1)))

/**
 * The clip played `times` times in a row, as one file: the merge engine with the same clip repeated, so it works
 * on both engines. GIFs go through it too (read by ffmpeg), which is how GIF to MP4 is made.
 */
export function loopJob(options: LoopOptions, file: File, probe: MediaProbe, suffix: string): Planned {
  if (!probe.video) return { error: "This file has no video track." }
  const times = clampLoops(options.times)
  if (probe.duration <= 0) return { error: "This file’s length couldn’t be read." }
  if (probe.duration * times > MAX_LOOP_SECONDS) return { error: `That would be ${formatTime(probe.duration * times)} long. Loops are made up to ${formatTime(MAX_LOOP_SECONDS)}; choose fewer.` }
  const size = { width: evenDown(probe.video.width), height: evenDown(probe.video.height) }
  const fps = outputFps(probe.video.fps)
  const settings = encodeSettings(options.format, size, fps)
  return {
    job: { kind: "concat", clips: Array.from({ length: times }, () => ({ file })), container: options.format, video: settings.video, audio: probe.audio ? settings.audio : null, width: size.width, height: size.height, fit: "contain", fps },
    name: outputName(file.name, suffix, CONTAINER[options.format].extension),
  }
}

/* ------------------------------------------------------------ social formats */

export type SocialPresetId = "reel" | "square" | "portrait" | "youtube" | "x"

/** A platform's published limit. Each one cites where it's published, so the warnings state facts, not guesses. */
export type PlatformLimit = { platform: string; maxSeconds?: number; maxBytes?: number }

const MB = 1024 * 1024
const GB = 1024 * MB

// Instagram Graph API, IG User Media reference ("Reel specifications" and "Story video specifications"):
// https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/media
// Reels: 3 s – 15 min, up to 300 MB, 9:16 recommended at 1080×1920. Stories: up to 60 s and 100 MB.
// Instagram publishes feed videos as Reels, so the same limits apply to the square and 4:5 presets.
const INSTAGRAM_REELS: PlatformLimit = { platform: "Instagram Reels", maxSeconds: 15 * 60, maxBytes: 300 * MB }
const INSTAGRAM_STORIES: PlatformLimit = { platform: "Instagram Stories", maxSeconds: 60, maxBytes: 100 * MB }
// YouTube Help, "Upload videos longer than 15 minutes": https://support.google.com/youtube/answer/71673
// Accounts that haven't verified a phone number can upload up to 15 minutes; files up to 256 GB.
const YOUTUBE_UNVERIFIED: PlatformLimit = { platform: "YouTube (accounts not yet verified)", maxSeconds: 15 * 60 }
const YOUTUBE: PlatformLimit = { platform: "YouTube", maxBytes: 256 * GB }
// X Help Center, "How to share and watch videos on X": https://help.x.com/en/using-x/x-videos and
// "About longer videos": https://help.x.com/en/using-x/premium-longer-videos
// Without Premium: up to 2 min 20 s (140 s) and 512 MB; 1280×720 is X's recommended landscape size.
const X_STANDARD: PlatformLimit = { platform: "X (without Premium)", maxSeconds: 140, maxBytes: 512 * MB }

export const SOCIAL_PRESETS: Record<SocialPresetId, { label: string; detail: string; width: number; height: number; limits: PlatformLimit[] }> = {
  reel: { label: "Reel / Story", detail: "Instagram, 9:16", width: 1080, height: 1920, limits: [INSTAGRAM_REELS, INSTAGRAM_STORIES] },
  square: { label: "Square", detail: "1:1 post", width: 1080, height: 1080, limits: [INSTAGRAM_REELS] },
  portrait: { label: "Portrait", detail: "4:5 post", width: 1080, height: 1350, limits: [INSTAGRAM_REELS] },
  youtube: { label: "YouTube", detail: "16:9", width: 1920, height: 1080, limits: [YOUTUBE_UNVERIFIED, YOUTUBE] },
  x: { label: "X / Twitter", detail: "16:9", width: 1280, height: 720, limits: [X_STANDARD] },
}

export type SocialFit = "crop" | "blur" | "color"

export type SocialOptions = { preset: SocialPresetId; fit: SocialFit; color: string; format: EditFormat }

export const SOCIAL_DEFAULTS: SocialOptions = { preset: "reel", fit: "crop", color: "#000000", format: "mp4" }

export function socialLayout(options: SocialOptions, focus: { x: number; y: number } | undefined): FrameLayout {
  const preset = SOCIAL_PRESETS[options.preset]
  if (options.fit === "crop") return { width: preset.width, height: preset.height, fit: "cover", focus: focus ?? { x: 0.5, y: 0.5 } }
  return { width: preset.width, height: preset.height, fit: "contain", pad: options.fit === "blur" ? { kind: "blur" } : { kind: "color", color: options.color } }
}

/** Limits this video goes over on the chosen platform, as sentences of fact. */
export function socialWarnings(preset: SocialPresetId, seconds: number, bytes: number) {
  const warnings: string[] = []
  for (const limit of SOCIAL_PRESETS[preset].limits) {
    if (limit.maxSeconds && seconds > limit.maxSeconds) warnings.push(`${limit.platform} takes videos up to ${formatTime(limit.maxSeconds)}; this one is ${formatTime(seconds)}.`)
    if (limit.maxBytes && bytes > limit.maxBytes) warnings.push(`${limit.platform} takes files up to ${limit.maxBytes >= GB ? `${limit.maxBytes / GB} GB` : `${limit.maxBytes / MB} MB`}; this one will be about ${Math.round(bytes / MB)} MB.`)
  }
  return warnings
}

export function socialJob(options: SocialOptions, probe: MediaProbe, focus: { x: number; y: number } | undefined, fileName: string): Planned {
  if (!probe.video) return { error: "This file has no video track." }
  const layout = socialLayout(options, focus)
  const fps = outputFps(probe.video.fps)
  const settings = encodeSettings(options.format, layout, fps)
  return {
    job: { kind: "edit", container: options.format, video: settings.video, audio: probe.audio ? settings.audio : null, layout, cut: "exact" },
    name: outputName(fileName, options.preset, CONTAINER[options.format].extension),
  }
}

/* ------------------------------------------------------------ merge */

export type MergeSize = "first" | "1080p" | "720p" | "vertical" | "square"

export const MERGE_SIZES: Record<MergeSize, { label: string; width?: number; height?: number }> = {
  first: { label: "First clip" },
  "1080p": { label: "1080p", width: 1920, height: 1080 },
  "720p": { label: "720p", width: 1280, height: 720 },
  vertical: { label: "9:16", width: 1080, height: 1920 },
  square: { label: "1:1", width: 1080, height: 1080 },
}

export type MergeOptions = { size: MergeSize; fit: "contain" | "cover"; fps: number; format: EditFormat }

export const MERGE_DEFAULTS: MergeOptions = { size: "first", fit: "contain", fps: 30, format: "mp4" }

export const MERGE_FPS = [24, 25, 30, 60] as const

export function mergeSize(options: MergeOptions, first: MediaProbe | undefined): Size {
  const preset = MERGE_SIZES[options.size]
  if (preset.width && preset.height) return { width: preset.width, height: preset.height }
  return { width: evenDown(first?.video?.width ?? 1280), height: evenDown(first?.video?.height ?? 720) }
}

export type MergeClip = { file: File; probe: MediaProbe }

export function mergeJob(options: MergeOptions, clips: MergeClip[]): { job: ConcatJob; seconds: number } | { error: string } {
  if (clips.length < 2) return { error: "Add at least two videos to merge." }
  const missing = clips.findIndex((clip) => !clip.probe.video)
  if (missing >= 0) return { error: `${clips[missing].file.name} has no video track.` }
  const size = mergeSize(options, clips[0].probe)
  const settings = encodeSettings(options.format, size, options.fps)
  const anyAudio = clips.some((clip) => clip.probe.audio)
  return {
    job: { kind: "concat", clips: clips.map((clip) => ({ file: clip.file })), container: options.format, video: settings.video, audio: anyAudio ? settings.audio : null, width: size.width, height: size.height, fit: options.fit, fps: options.fps },
    seconds: clips.reduce((sum, clip) => sum + clip.probe.duration, 0),
  }
}

export const mergeName = (clips: { file: File }[], format: EditFormat) => outputName(clips[0]?.file.name ?? "video", "merged", CONTAINER[format].extension)

export { retimedDuration }
