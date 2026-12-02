/** Size and bitrate maths for compressing and converting video. All rates are bits per second. */

export type CompressPreset = "smaller" | "balanced" | "high"

/**
 * Bits per pixel per frame for H.264-class codecs, and the audio rate that goes with each preset. 0.075 bpp is
 * roughly what streaming sites use for 1080p; "smaller" is visibly softer, "high" close to the original.
 */
export const PRESETS: Record<CompressPreset, { bpp: number; audio: number; label: string }> = {
  smaller: { bpp: 0.04, audio: 64_000, label: "Smaller" },
  balanced: { bpp: 0.07, audio: 96_000, label: "Balanced" },
  high: { bpp: 0.11, audio: 128_000, label: "High quality" },
}

/** Below this the picture falls apart, whatever the codec. */
export const MIN_VIDEO_BITRATE = 100_000
/** Muxing overhead kept back from a size target, so the file lands under it. */
export const CONTAINER_OVERHEAD = 0.03

export type Size = { width: number; height: number }

const even = (value: number) => Math.max(2, Math.round(value / 2) * 2)

/**
 * Scales so the shorter side is at most `maxShortSide` (so "720p" means 1280×720 landscape and 720×1280
 * portrait). Never scales up. Sides are even, which H.264 and VP9 need.
 */
export function scaledSize(source: Size, maxShortSide?: number | null): Size {
  const shortSide = Math.min(source.width, source.height)
  const scale = maxShortSide && shortSide > maxShortSide ? maxShortSide / shortSide : 1
  return { width: even(source.width * scale), height: even(source.height * scale) }
}

/**
 * The video bitrate for a preset at this size and frame rate. When the source's own rate is known, the result
 * stays below it: compressing should never ask for more bits than the file already has.
 */
export function presetVideoBitrate(preset: CompressPreset, size: Size, fps: number | null, sourceVideoBitrate?: number) {
  const rate = size.width * size.height * Math.min(60, Math.max(10, fps ?? 30)) * PRESETS[preset].bpp
  const capped = sourceVideoBitrate && sourceVideoBitrate > 0 ? Math.min(rate, sourceVideoBitrate * 0.85) : rate
  return Math.round(Math.max(MIN_VIDEO_BITRATE, capped))
}

/** The video's share of a file's bitrate, guessing the audio at 128 kb/s when there's audio. */
export function sourceVideoBitrate(totalBitrate: number, hasAudio: boolean) {
  return Math.max(0, totalBitrate - (hasAudio ? 128_000 : 0))
}

export type TargetPlan = { video: number; audio: number } | { error: string; minimumBytes: number }

/**
 * Bitrates that make a file of `targetBytes` for this duration. Audio keeps its rate unless it would take more
 * than a fifth of the budget; what's left goes to video. Too small a target for the length is an error that
 * says the smallest size that works.
 */
export function targetSizeBitrates(targetBytes: number, duration: number, audioBitrate: number | null): TargetPlan {
  const seconds = Math.max(0.1, duration)
  const total = (targetBytes * 8 * (1 - CONTAINER_OVERHEAD)) / seconds
  const audio = audioBitrate ? Math.max(32_000, Math.min(audioBitrate, total / 5)) : 0
  const video = Math.floor(total - audio)
  if (video < MIN_VIDEO_BITRATE) {
    const minimumBytes = Math.ceil(((MIN_VIDEO_BITRATE + (audioBitrate ? 32_000 : 0)) * seconds) / 8 / (1 - CONTAINER_OVERHEAD))
    return { error: `Too small for a video this long. The smallest that works is about ${formatMb(minimumBytes)}.`, minimumBytes }
  }
  return { video, audio: Math.round(audio) }
}

/** Roughly how big a file these rates make. */
export function estimateBytes(videoBitrate: number, audioBitrate: number, duration: number) {
  return Math.round(((videoBitrate + audioBitrate) * duration) / 8 / (1 - CONTAINER_OVERHEAD))
}

const formatMb = (bytes: number) => `${Math.max(0.1, Math.ceil((bytes / 1024 / 1024) * 10) / 10)} MB`

/** Quality 0–1 → x264 CRF (18 is near transparent, 35 very soft). */
export const x264Crf = (quality: number) => Math.round(35 - 17 * Math.min(1, Math.max(0, quality)))
/** Quality 0–1 → libvpx-vp9 CRF. */
export const vp9Crf = (quality: number) => Math.round(45 - 21 * Math.min(1, Math.max(0, quality)))
