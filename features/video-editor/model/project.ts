/**
 * Reading a project back from storage or a `.hyvideo` file. Every field is checked; a damaged project is refused
 * with the reason, never opened half-way. Format (docs/video-editor.md): a ZIP with
 *   project.json      { "format": "hellyeah-video-editor", "version": 2, "project": VideoProject }
 * Version 1 files (before zoom regions, keyframes and the zoom transition) open with none of those.
 *   media/<assetId>   the original bytes of each file in the media bin, typed by project.assets[id].type
 */

import {
  DOCUMENT_VERSION, EPSILON, FPS_CHOICES, MAX_FADE, MAX_SIDE, MAX_STILL, MAX_TRACKS, MAX_TRANSITION, MAX_VOLUME, MIN_CLIP,
  MIN_ZOOM_REGION, TRANSITION_KINDS, adjacentBefore, clipEnd, isHexColor, maxTransition, zoomEnd,
  type Asset, type AssetKind, type Clip, type Crop, type MotionKey, type Track, type Transform, type Transition, type VideoProject, type ZoomRegion,
} from "./document.ts"
import { EASINGS, MAX_ZOOM_DEPTH, MAX_ZOOM_EASE, MIN_ZOOM_DEPTH, type Easing } from "../../../lib/media/model/motion.ts"
import { MAX_SPEED, MIN_SPEED } from "../../../lib/media/model/video-edit.ts"
import { isWallpaperId } from "../../../lib/graphics/wallpapers.ts"

export const PROJECT_FORMAT = "hellyeah-video-editor"
export const PROJECT_EXTENSION = ".hyvideo"
export const PROJECT_FILE = "project.json"
export const mediaPath = (id: string) => `media/${id}`
/** Project file versions this editor opens. */
export const PROJECT_VERSIONS: readonly number[] = [1, DOCUMENT_VERSION]

/** Files the media bin takes, by kind. */
export const MEDIA_TYPES: Record<AssetKind, RegExp> = {
  video: /^video\/(mp4|webm|quicktime|x-matroska)$/,
  image: /^image\/(png|jpeg|webp|gif|bmp|avif)$/,
  audio: /^audio\/(mpeg|mp4|aac|wav|x-wav|wave|ogg|webm|flac|x-flac)$/,
}

export class ProjectError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "ProjectError"
  }
}

type Json = Record<string, unknown>
const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value)
const ID = /^[a-z0-9-]{1,64}$/i

/** A number in [min, max], or the project is refused with `what` named. */
function number(value: unknown, min: number, max: number, what: string) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) throw new ProjectError(`${what} is missing or out of range.`)
  return value
}
function string(value: unknown, max: number, what: string) {
  if (typeof value !== "string" || value.length > max) throw new ProjectError(`${what} is missing or too long.`)
  return value
}
function boolean(value: unknown, what: string) {
  if (typeof value !== "boolean") throw new ProjectError(`${what} is missing.`)
  return value
}
function color(value: unknown, what: string) {
  if (!isHexColor(value)) throw new ProjectError(`${what} isn’t a colour like #1a2b3c.`)
  return value.toLowerCase()
}

export function serializeProject(doc: VideoProject): string {
  return JSON.stringify({ format: PROJECT_FORMAT, version: DOCUMENT_VERSION, project: doc })
}

/** Reads project.json text; throws ProjectError with the reason when it can't be opened. */
export function parseProject(json: string): VideoProject {
  let value: unknown
  try { value = JSON.parse(json) } catch { throw new ProjectError("This isn’t a Video Editor project: project.json isn’t valid JSON.") }
  if (!isObject(value) || value.format !== PROJECT_FORMAT) throw new ProjectError("This isn’t a Video Editor project.")
  if (typeof value.version !== "number" || !PROJECT_VERSIONS.includes(value.version)) throw new ProjectError(`This project was saved by another version of the editor (format ${String(value.version)}).`)
  return parseDocument(value.project)
}

export function parseDocument(value: unknown): VideoProject {
  if (!isObject(value)) throw new ProjectError("The project has no timeline in it.")
  const width = number(value.width, 16, MAX_SIDE, "The frame width")
  const height = number(value.height, 16, MAX_SIDE, "The frame height")
  if (width % 2 || height % 2) throw new ProjectError("The frame size must be even.")
  const fps = number(value.fps, 1, 60, "The frame rate")
  if (!FPS_CHOICES.includes(fps as never)) throw new ProjectError("The frame rate must be 24, 25, 30 or 60.")

  if (!isObject(value.assets)) throw new ProjectError("The project’s media list is missing.")
  const assets: Record<string, Asset> = {}
  for (const [id, raw] of Object.entries(value.assets)) assets[id] = parseAsset(id, raw)

  if (!Array.isArray(value.tracks) || value.tracks.length === 0 || value.tracks.length > MAX_TRACKS) throw new ProjectError("The project’s tracks are missing.")
  const ids = new Set<string>()
  const tracks = value.tracks.map((raw, index) => parseTrack(raw, index, assets, ids))
  if (!tracks.some((track) => track.kind === "video") || !tracks.some((track) => track.kind === "audio")) throw new ProjectError("A project needs at least one video track and one audio track.")

  // Version 1 had no zoom regions.
  if (value.zooms !== undefined && !Array.isArray(value.zooms)) throw new ProjectError("The project’s zoom regions are damaged.")
  const zooms = ((value.zooms ?? []) as unknown[]).map((raw, index) => parseZoom(raw, `Zoom ${index + 1}`, ids))
  for (let at = 1; at < zooms.length; at++) {
    if (zooms[at].start < zoomEnd(zooms[at - 1]) - EPSILON) throw new ProjectError("Zoom regions overlap or are out of order.")
  }

  return {
    version: DOCUMENT_VERSION,
    name: string(value.name, 120, "The project name") || "Untitled video",
    width, height, fps,
    background: color(value.background, "The background"),
    // Older projects have no wallpaper; an id this version doesn't know falls back to the colour.
    wallpaper: typeof value.wallpaper === "string" && isWallpaperId(value.wallpaper) ? value.wallpaper : null,
    assets,
    tracks,
    zooms,
  }
}

function easing(value: unknown, what: string): Easing {
  if (!EASINGS.includes(value as Easing)) throw new ProjectError(`${what} has an unknown easing.`)
  return value as Easing
}

function parseZoom(raw: unknown, what: string, ids: Set<string>): ZoomRegion {
  if (!isObject(raw) || typeof raw.id !== "string" || !ID.test(raw.id) || ids.has(raw.id)) throw new ProjectError(`${what} has a missing or repeated id.`)
  ids.add(raw.id)
  if (!isObject(raw.focus)) throw new ProjectError(`${what} has no target.`)
  const zoom: ZoomRegion = {
    id: raw.id,
    start: number(raw.start, 0, 48 * 3600, `${what}’s start`),
    duration: number(raw.duration, MIN_ZOOM_REGION - EPSILON, MAX_STILL, `${what}’s length`),
    depth: number(raw.depth, MIN_ZOOM_DEPTH, MAX_ZOOM_DEPTH, `${what}’s depth`),
    focus: { x: number(raw.focus.x, 0, 1, `${what}’s target`), y: number(raw.focus.y, 0, 1, `${what}’s target`) },
    easeIn: number(raw.easeIn, 0, MAX_ZOOM_EASE, `${what}’s ease-in`),
    easeOut: number(raw.easeOut, 0, MAX_ZOOM_EASE, `${what}’s ease-out`),
    easing: easing(raw.easing, what),
  }
  if (zoom.easeIn + zoom.easeOut > zoom.duration + EPSILON) throw new ProjectError(`${what}’s eases are longer than the region.`)
  return zoom
}

function parseMotion(raw: unknown, what: string): MotionKey[] {
  // Version 1 had no keyframes.
  if (raw === undefined) return []
  if (!Array.isArray(raw) || raw.length > 64) throw new ProjectError(`${what}’s keyframes are damaged.`)
  const keys = raw.map((key): MotionKey => {
    if (!isObject(key)) throw new ProjectError(`${what} has a damaged keyframe.`)
    return {
      time: number(key.time, -48 * 3600, 48 * 3600, `${what}’s keyframe time`),
      x: number(key.x, -MAX_SIDE * 2, MAX_SIDE * 2, `${what}’s keyframe x`),
      y: number(key.y, -MAX_SIDE * 2, MAX_SIDE * 2, `${what}’s keyframe y`),
      scale: number(key.scale, 0.05, 10, `${what}’s keyframe scale`),
      ...(key.opacity === undefined ? {} : { opacity: number(key.opacity, 0, 1, `${what}’s keyframe opacity`) }),
      ...(key.volume === undefined ? {} : { volume: number(key.volume, 0, 1, `${what}’s keyframe volume`) }),
      easing: easing(key.easing, `${what}’s keyframe`),
    }
  })
  for (let at = 1; at < keys.length; at++) if (keys[at].time <= keys[at - 1].time) throw new ProjectError(`${what}’s keyframes are out of order.`)
  return keys
}

function parseAsset(id: string, raw: unknown): Asset {
  if (!ID.test(id) || !isObject(raw) || raw.id !== id) throw new ProjectError("A file in the media list has a damaged id.")
  const name = string(raw.name, 260, "A media file’s name")
  const kind = raw.kind
  if (kind !== "video" && kind !== "image" && kind !== "audio") throw new ProjectError(`“${name}” has an unknown kind.`)
  const type = string(raw.type, 100, `The type of “${name}”`)
  if (!MEDIA_TYPES[kind].test(type)) throw new ProjectError(`“${name}” has a type (${type}) the editor doesn’t take.`)
  const still = kind === "image"
  return {
    id, name, kind, type,
    size: number(raw.size, 0, 64 * 1024 ** 3, `The size of “${name}”`),
    duration: still ? number(raw.duration, 0, 0, `The length of “${name}”`) : number(raw.duration, 0.001, 48 * 3600, `The length of “${name}”`),
    width: kind === "audio" ? number(raw.width, 0, 0, `The width of “${name}”`) : number(raw.width, 1, 16384, `The width of “${name}”`),
    height: kind === "audio" ? number(raw.height, 0, 0, `The height of “${name}”`) : number(raw.height, 1, 16384, `The height of “${name}”`),
    hasAudio: boolean(raw.hasAudio, `Whether “${name}” has sound`) && kind !== "image",
  }
}

function parseTrack(raw: unknown, index: number, assets: Record<string, Asset>, ids: Set<string>): Track {
  const label = `Track ${index + 1}`
  if (!isObject(raw) || typeof raw.id !== "string" || !ID.test(raw.id) || ids.has(raw.id)) throw new ProjectError(`${label} has a missing or repeated id.`)
  ids.add(raw.id)
  if (raw.kind !== "video" && raw.kind !== "audio") throw new ProjectError(`${label} isn’t a video or audio track.`)
  if (!Array.isArray(raw.clips)) throw new ProjectError(`${label} has no clip list.`)
  const kind = raw.kind
  const name = string(raw.name, 60, `${label}’s name`)
  const clips = raw.clips.map((clip, at) => parseClip(clip, `Clip ${at + 1} on “${name}”`, kind, assets, ids))
  for (let at = 1; at < clips.length; at++) {
    if (clips[at].start < clipEnd(clips[at - 1]) - EPSILON) throw new ProjectError(`Clips on “${name}” overlap or are out of order.`)
  }
  const track: Track = { id: raw.id, kind, name, muted: boolean(raw.muted, `${label}’s mute`), hidden: boolean(raw.hidden, `${label}’s visibility`), locked: boolean(raw.locked, `${label}’s lock`), clips }
  if (kind === "audio" && track.hidden) throw new ProjectError(`${label} is an audio track and can’t be hidden.`)
  clips.forEach((clip, at) => {
    if (!clip.transition) return
    const before = adjacentBefore(track, at)
    if (!before) throw new ProjectError(`A transition on “${name}” isn’t between two touching clips.`)
    if (clip.transition.duration > maxTransition(before, clip) + EPSILON) throw new ProjectError(`A transition on “${name}” is longer than its clips.`)
  })
  return track
}

function parseTransform(raw: unknown, what: string): Transform {
  if (!isObject(raw)) throw new ProjectError(`${what} has no position.`)
  return {
    x: number(raw.x, -MAX_SIDE * 2, MAX_SIDE * 2, `${what}’s x`),
    y: number(raw.y, -MAX_SIDE * 2, MAX_SIDE * 2, `${what}’s y`),
    scale: number(raw.scale, 0.05, 10, `${what}’s scale`),
    rotation: number(raw.rotation, -360, 360, `${what}’s rotation`),
    opacity: number(raw.opacity, 0, 1, `${what}’s opacity`),
  }
}

function parseCrop(raw: unknown, what: string): Crop {
  if (!isObject(raw)) throw new ProjectError(`${what} has no crop.`)
  const crop = {
    left: number(raw.left, 0, 0.9, `${what}’s crop`), top: number(raw.top, 0, 0.9, `${what}’s crop`),
    right: number(raw.right, 0, 0.9, `${what}’s crop`), bottom: number(raw.bottom, 0, 0.9, `${what}’s crop`),
  }
  if (crop.left + crop.right > 0.95 + EPSILON || crop.top + crop.bottom > 0.95 + EPSILON) throw new ProjectError(`${what} is cropped away entirely.`)
  return crop
}

function parseClip(raw: unknown, what: string, trackKind: Track["kind"], assets: Record<string, Asset>, ids: Set<string>): Clip {
  if (!isObject(raw) || typeof raw.id !== "string" || !ID.test(raw.id) || ids.has(raw.id)) throw new ProjectError(`${what} has a missing or repeated id.`)
  ids.add(raw.id)
  const base = {
    id: raw.id,
    start: number(raw.start, 0, 48 * 3600, `${what}’s start`),
    duration: number(raw.duration, MIN_CLIP - EPSILON, 48 * 3600, `${what}’s length`),
    fadeIn: number(raw.fadeIn, 0, MAX_FADE, `${what}’s fade-in`),
    fadeOut: number(raw.fadeOut, 0, MAX_FADE, `${what}’s fade-out`),
    transition: raw.transition === null ? null : parseTransition(raw.transition, what),
  }
  if (base.fadeIn + base.fadeOut > base.duration + EPSILON) throw new ProjectError(`${what}’s fades are longer than the clip.`)
  if (raw.kind === "text") {
    if (trackKind !== "video") throw new ProjectError(`${what} is a title on an audio track.`)
    if (base.duration > MAX_STILL) throw new ProjectError(`${what} is too long.`)
    const font = raw.font
    if (font !== "sans" && font !== "serif" && font !== "mono") throw new ProjectError(`${what} has an unknown font.`)
    return {
      ...base, kind: "text",
      text: string(raw.text, 500, `${what}’s text`), font, bold: boolean(raw.bold, `${what}’s weight`),
      size: number(raw.size, 8, 600, `${what}’s text size`), color: color(raw.color, `${what}’s text colour`),
      box: raw.box === null ? null : color(raw.box, `${what}’s box colour`), boxOpacity: number(raw.boxOpacity, 0, 1, `${what}’s box opacity`),
      transform: parseTransform(raw.transform, what),
    }
  }
  const kind = raw.kind
  if (kind !== "video" && kind !== "image" && kind !== "audio") throw new ProjectError(`${what} is of an unknown kind.`)
  if ((kind === "audio") !== (trackKind === "audio")) throw new ProjectError(`${what} is on the wrong kind of track.`)
  if (typeof raw.assetId !== "string" || !assets[raw.assetId]) throw new ProjectError(`${what} uses media that isn’t in the project.`)
  const asset = assets[raw.assetId]
  // An audio clip may play the sound of a video (a video's sound separated onto its own track).
  if (asset.kind !== kind && !(kind === "audio" && asset.kind === "video" && asset.hasAudio)) throw new ProjectError(`${what} doesn’t match its media’s kind.`)
  const speed = number(raw.speed, MIN_SPEED, MAX_SPEED, `${what}’s speed`)
  const offset = number(raw.offset, 0, 48 * 3600, `${what}’s source start`)
  if (kind === "image") {
    if (offset !== 0 || base.duration > MAX_STILL) throw new ProjectError(`${what} is too long or has a source start.`)
  } else if (offset + base.duration * speed > asset.duration + 0.01) throw new ProjectError(`${what} runs past the end of “${asset.name}”.`)
  return {
    ...base, kind, assetId: raw.assetId, offset, speed,
    volume: number(raw.volume, 0, MAX_VOLUME, `${what}’s volume`),
    transform: parseTransform(raw.transform, what),
    crop: parseCrop(raw.crop, what),
    motion: parseMotion(raw.motion, what),
  }
}

function parseTransition(raw: unknown, what: string): Transition {
  if (!isObject(raw) || !TRANSITION_KINDS.includes(raw.kind as Transition["kind"])) throw new ProjectError(`${what} has an unknown transition.`)
  return { kind: raw.kind as Transition["kind"], duration: number(raw.duration, 0.1 - EPSILON, MAX_TRANSITION, `${what}’s transition length`) }
}

/** "My video" → "My-video", for file names. */
export function fileStem(name: string) {
  return name.trim().replace(/[^\p{L}\p{N}_-]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "video"
}
