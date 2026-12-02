/** Containers, codecs and names: the tables both engines and the tools read. */

import type { AudioCodecId, OutputContainer, VideoCodecId } from "./types.ts"

export const CONTAINER: Record<OutputContainer, { extension: string; mime: string; label: string; video: VideoCodecId[]; audio: AudioCodecId[] }> = {
  mp4: { extension: "mp4", mime: "video/mp4", label: "MP4", video: ["avc"], audio: ["aac"] },
  webm: { extension: "webm", mime: "video/webm", label: "WebM", video: ["vp9"], audio: ["opus"] },
  m4a: { extension: "m4a", mime: "audio/mp4", label: "M4A", video: [], audio: ["aac"] },
  weba: { extension: "webm", mime: "audio/webm", label: "WebM", video: [], audio: ["opus"] },
  wav: { extension: "wav", mime: "audio/wav", label: "WAV", video: [], audio: ["pcm-s16"] },
  mp3: { extension: "mp3", mime: "audio/mpeg", label: "MP3", video: [], audio: ["mp3"] },
  ogg: { extension: "ogg", mime: "audio/ogg", label: "OGG", video: [], audio: ["opus"] },
  flac: { extension: "flac", mime: "audio/flac", label: "FLAC", video: [], audio: ["flac"] },
}

export const VIDEO_CODEC_LABEL: Record<VideoCodecId, string> = { avc: "H.264", vp9: "VP9" }
export const AUDIO_CODEC_LABEL: Record<AudioCodecId, string> = { aac: "AAC", opus: "Opus", mp3: "MP3", "pcm-s16": "PCM", flac: "FLAC" }

/** Video files the tools accept. Anything ffmpeg can read works; these are the ones a picker should offer. */
export const VIDEO_ACCEPT = "video/*,.mp4,.m4v,.mov,.webm,.mkv,.avi,.ogv,.3gp,.flv,.wmv,.mpg,.mpeg,.ts,.mts"
/** Audio files the audio tools offer in the picker; videos are accepted too, for their soundtrack. */
export const AUDIO_ACCEPT = `audio/*,.mp3,.m4a,.aac,.wav,.ogg,.oga,.opus,.flac,.weba,.aiff,.aif,.wma,${VIDEO_ACCEPT}`

const KNOWN_CODECS: Record<string, string> = {
  avc: "H.264", h264: "H.264", hevc: "HEVC", h265: "HEVC", vp8: "VP8", vp9: "VP9", av1: "AV1", prores: "ProRes",
  mpeg4: "MPEG-4", mpeg2video: "MPEG-2", mpeg1video: "MPEG-1", msmpeg4v3: "DivX", wmv2: "WMV", wmv3: "WMV", theora: "Theora", mjpeg: "Motion JPEG",
  aac: "AAC", opus: "Opus", mp3: "MP3", vorbis: "Vorbis", flac: "FLAC", ac3: "AC-3", eac3: "E-AC-3", "pcm-s16": "PCM", pcm_s16le: "PCM", alac: "ALAC",
}

/** A codec name people recognise. */
export const codecLabel = (codec: string) => KNOWN_CODECS[codec] ?? (codec.startsWith("pcm") ? "PCM" : codec.toUpperCase())

/** "clip.mov" → "clip-compressed.mp4". An empty suffix just changes the extension. */
export function outputName(name: string, suffix: string, extension: string) {
  const base = name.replace(/\.[^./\\]+$/, "") || "video"
  return `${base}${suffix ? `-${suffix}` : ""}.${extension}`
}

/** Makes names in a ZIP unique: a.mp4, a (2).mp4. */
export function uniqueNames(names: string[]) {
  const seen = new Map<string, number>()
  return names.map((name) => {
    const key = name.toLowerCase()
    const count = (seen.get(key) ?? 0) + 1
    seen.set(key, count)
    if (count === 1) return name
    const dot = name.lastIndexOf(".")
    return dot > 0 ? `${name.slice(0, dot)} (${count})${name.slice(dot)}` : `${name} (${count})`
  })
}

export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`
  if (bytes < 1024 ** 3) return `${(bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`
}

/** "−42%" or "+3%". */
export function sizeChange(before: number, after: number) {
  if (!before) return "0%"
  const percent = Math.round(((after - before) / before) * 100)
  return percent <= 0 ? `−${Math.abs(percent)}%` : `+${percent}%`
}

/** 75.5 → "1:15.5"; 3725 → "1:02:05". Tenths only when there are some. */
export function formatTime(seconds: number, { tenths = false } = {}) {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0)
  const whole = tenths ? Math.floor(safe * 10) / 10 : Math.floor(safe)
  const hours = Math.floor(whole / 3600)
  const minutes = Math.floor((whole % 3600) / 60)
  const rest = whole % 60
  const secondsText = tenths ? rest.toFixed(1).padStart(4, "0") : String(Math.floor(rest)).padStart(2, "0")
  return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${secondsText}` : `${minutes}:${secondsText}`
}
