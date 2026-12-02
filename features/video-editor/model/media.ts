/**
 * Which files the media bin takes and how they're described: the kind a file is from its name and type, the MIME
 * type stored for it from what the engine found inside, and why a file can't be used.
 */

import type { MediaProbe } from "../../../lib/media/model/types.ts"
import type { AssetKind } from "./document.ts"

export const MEDIA_ACCEPT = "video/*,audio/*,image/png,image/jpeg,image/webp,image/gif,image/bmp,image/avif,.mp4,.m4v,.mov,.webm,.mkv,.mp3,.m4a,.aac,.wav,.ogg,.oga,.opus,.flac,.png,.jpg,.jpeg,.webp,.gif,.bmp,.avif"

const IMAGE_EXT: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", bmp: "image/bmp", avif: "image/avif" }
const AUDIO_EXT = new Set(["mp3", "m4a", "aac", "wav", "ogg", "oga", "opus", "flac"])

/** What a file looks like before it's read: a still image, or something for the engine to probe (video or sound). */
export function guessKind(file: { name: string; type: string }): "image" | "media" | null {
  const extension = file.name.toLowerCase().split(".").pop() ?? ""
  if (file.type.startsWith("image/") || IMAGE_EXT[extension]) return IMAGE_EXT[extension] || /^image\/(png|jpeg|webp|gif|bmp|avif)$/.test(file.type) ? "image" : null
  if (file.type.startsWith("video/") || file.type.startsWith("audio/") || AUDIO_EXT.has(extension) || ["mp4", "m4v", "mov", "webm", "mkv"].includes(extension)) return "media"
  return null
}

/** The image's MIME type, from its type or its name. */
export function imageType(file: { name: string; type: string }) {
  if (/^image\/(png|jpeg|webp|gif|bmp|avif)$/.test(file.type)) return file.type
  return IMAGE_EXT[file.name.toLowerCase().split(".").pop() ?? ""] ?? null
}

const VIDEO_MIME: Record<string, string> = { mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm", mkv: "video/x-matroska" }
const AUDIO_MIME: Record<string, string> = { mp3: "audio/mpeg", mp4: "audio/mp4", mov: "audio/mp4", wav: "audio/wav", ogg: "audio/ogg", aac: "audio/aac", flac: "audio/flac", webm: "audio/webm", mkv: "audio/webm" }

/**
 * How a probed file goes into the bin, or why it can't. The editor plays files in the page and exports with
 * WebCodecs, so it takes only what the browser itself can decode; others are pointed at Convert Video.
 */
export function describeProbe(name: string, probe: MediaProbe): { kind: Exclude<AssetKind, "image">; type: string; hasAudio: boolean; width: number; height: number; duration: number } | { error: string } {
  if (probe.reader !== "webcodecs") return { error: `${name}: ${probe.container.toUpperCase()} files can’t be edited here. Convert it to MP4 first with Convert Video.` }
  if (probe.video) {
    if (!probe.video.decodable) return { error: `${name}: this browser can’t decode its video. Convert it to MP4 (H.264) first with Convert Video.` }
    const type = VIDEO_MIME[probe.container]
    if (!type) return { error: `${name}: ${probe.container.toUpperCase()} video can’t be edited here. Convert it to MP4 first.` }
    return { kind: "video", type, hasAudio: Boolean(probe.audio?.decodable), width: probe.video.width, height: probe.video.height, duration: probe.duration }
  }
  if (probe.audio) {
    if (!probe.audio.decodable) return { error: `${name}: this browser can’t decode its sound.` }
    const type = AUDIO_MIME[probe.container]
    if (!type) return { error: `${name}: ${probe.container.toUpperCase()} sound can’t be edited here.` }
    return { kind: "audio", type, hasAudio: true, width: 0, height: 0, duration: probe.duration }
  }
  return { error: `${name}: there’s no video or sound in it.` }
}
