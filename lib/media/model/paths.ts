/**
 * Which engine runs a job. WebCodecs (through Mediabunny) is preferred: it streams the file and uses the
 * browser's own, often hardware, codecs. ffmpeg (WebAssembly) takes over for containers Mediabunny can't
 * read (AVI, FLV…), codecs this browser can’t decode or encode, and MP3, which no browser encodes.
 */

import { CONTAINER, codecLabel } from "./formats.ts"
import type { AudioCodecId, AudioSettings, MediaCapabilities, MediaJob, MediaPath, MediaProbe } from "./types.ts"
import { chooseEditPath } from "./video-edit.ts"

export type PathChoice = { path: MediaPath; reason: string } | { path: null; reason: string }

const MiB = 1024 * 1024
const GiB = 1024 * MiB

/**
 * The largest file each engine takes. WebCodecs reads the file in pieces, so the limit is what the result
 * needs in memory; ffmpeg reads it in pieces too, but its WebAssembly memory tops out at a few GB and it keeps
 * the whole result in memory, so it gets a lower cap.
 */
export const SIZE_LIMIT: Record<MediaPath, number> = { webcodecs: 2 * GiB, ffmpeg: 1 * GiB }

/** Encoding these needs the audio encoder; copying the original packets doesn't. */
export function canCopyAudio(probe: MediaProbe, codec: AudioCodecId) {
  return Boolean(probe.audio) && probe.audio!.codec === codec
}

/** A new rate, channel count or level means decoding and re-encoding, even into the same codec. */
export function reshapesAudio(settings: Pick<AudioSettings, "sampleRate" | "channels" | "gain">) {
  return Boolean(settings.sampleRate || settings.channels || settings.gain)
}

/** Whether this browser can make this audio codec on the WebCodecs path. */
export function canEncodeAudio(codec: AudioCodecId, caps: MediaCapabilities) {
  if (codec === "pcm-s16") return true
  if (codec === "mp3") return false
  if (codec === "aac") return caps.audioEncode.includes("aac") || caps.aacFallback
  return caps.audioEncode.includes(codec)
}

const ffmpeg = (reason: string, caps: MediaCapabilities): PathChoice =>
  caps.webassembly ? { path: "ffmpeg", reason } : { path: null, reason: `${reason}, and this browser can’t run the WebAssembly fallback.` }

/** Picks the engine for one job on one file, with the reason in words. */
export function choosePath(job: MediaJob, probe: MediaProbe, caps: MediaCapabilities): PathChoice {
  if (job.kind === "probe") return { path: probe.reader, reason: "" }
  // Editing jobs have their own rules (video-edit.ts); a concat job asked about one clip answers for that clip.
  if (job.kind === "edit" || job.kind === "concat") return chooseEditPath(job, [probe], caps)

  const wantsVideo = job.kind === "gif" || job.kind === "frames" || (job.kind === "transcode" && job.video !== null)
  const wantsAudio = job.kind === "decode-audio" || (job.kind === "transcode" && job.audio !== null)
  if ((job.kind === "gif" || job.kind === "frames") && !probe.video) return { path: null, reason: "This file has no video track." }
  if (job.kind === "transcode" && job.video && !probe.video) return { path: null, reason: "This file has no video track." }
  if (job.kind === "transcode" && !job.video && !probe.audio) return { path: null, reason: "This file has no audio track." }
  if (job.kind === "decode-audio" && !probe.audio) return { path: null, reason: "This file has no audio track." }

  if (job.kind === "encode-audio") {
    if (job.container === "mp3") return ffmpeg("MP3 is encoded with ffmpeg", caps)
    const codec = CONTAINER[job.container].audio[0]
    if (!caps.webcodecs && codec !== "pcm-s16") return ffmpeg("This browser has no WebCodecs", caps)
    return canEncodeAudio(codec, caps) ? { path: "webcodecs", reason: "" } : ffmpeg(`This browser can’t encode ${codecLabel(codec)}`, caps)
  }

  if (job.kind === "transcode" && (job.container === "mp3" || job.audio?.codec === "mp3")) return ffmpeg("MP3 is encoded with ffmpeg", caps)
  if (!caps.webcodecs) return ffmpeg("This browser has no WebCodecs", caps)
  if (probe.reader === "ffmpeg") return ffmpeg(`${probe.container.toUpperCase()} files are read with ffmpeg`, caps)

  const video = probe.video
  const audio = probe.audio
  if (wantsVideo && video && !video.decodable) return ffmpeg(`This browser can’t decode ${codecLabel(video.codec)} video`, caps)

  if (job.kind === "transcode") {
    if (job.video && video && !caps.videoEncode.includes(job.video.codec)) return ffmpeg(`This browser can’t encode ${codecLabel(job.video.codec)} video`, caps)
    if (job.audio && audio) {
      const copy = job.audio.copy && canCopyAudio(probe, job.audio.codec) && !reshapesAudio(job.audio)
      if (!copy && !audio.decodable) return ffmpeg(`This browser can’t decode ${codecLabel(audio.codec)} audio`, caps)
      if (!copy && !canEncodeAudio(job.audio.codec, caps)) return ffmpeg(`This browser can’t encode ${codecLabel(job.audio.codec)} audio`, caps)
    }
    return { path: "webcodecs", reason: "" }
  }

  if (wantsAudio && audio && !audio.decodable) return ffmpeg(`This browser can’t decode ${codecLabel(audio.codec)} audio`, caps)
  return { path: "webcodecs", reason: "" }
}

/** A message when a file is too big for the engine that would run it, or null when it fits. */
export function sizeLimitError(size: number, path: MediaPath) {
  const limit = SIZE_LIMIT[path]
  if (size <= limit) return null
  const gb = (limit / GiB).toFixed(0)
  return path === "ffmpeg"
    ? `This file is too big for the compatibility engine (up to ${gb} GB in a browser tab). Try a shorter clip, or an MP4 or WebM file, which use the faster engine.`
    : `This file is too big to process in a browser tab (up to ${gb} GB). Try a shorter clip.`
}
