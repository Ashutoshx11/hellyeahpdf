/**
 * The Video Editor's document: a project (frame size, background, frame rate), the media it uses, and tracks of
 * clips on a timeline. Plain, serialisable data and pure operations, so undo keeps whole snapshots cheaply (every
 * operation shares the tracks and clips it doesn't change) and the same document drives the preview, the export
 * worker, autosave and the project file.
 *
 * Times are seconds on the timeline. A clip shows its media from `offset` (seconds into the source) at `speed`, for
 * `duration` timeline seconds, so it uses `duration × speed` seconds of the source. Clips on one track never
 * overlap; tracks are listed top first, and the top video track is drawn last (in front).
 */

import {
  EASINGS, kenBurnsKeys, levelsAt, MAX_ZOOM_DEPTH, MAX_ZOOM_EASE, MIN_ZOOM_DEPTH, motionAt,
  type Easing, type FocusPoint, type KenBurns, type MotionKey, type ZoomRegion,
} from "../../../lib/media/model/motion.ts"
import { MAX_SPEED, MIN_SPEED } from "../../../lib/media/model/video-edit.ts"
import { isWallpaperId } from "../../../lib/graphics/wallpapers.ts"

export type { Easing, FocusPoint, KenBurns, MotionKey, ZoomRegion }

/** 2 added zoom regions, clip keyframes and the zoom-through transition; version 1 files still open. */
export const DOCUMENT_VERSION = 2

/** Shortest clip, in seconds: a little over one frame at 60 fps, and easy to grab. */
export const MIN_CLIP = 0.1
/** Images and titles start at this length. */
export const DEFAULT_STILL = 5
export const MAX_STILL = 3600
export const MAX_TRANSITION = 5
export const MAX_FADE = 10
export const MAX_VOLUME = 2
export const MAX_TRACKS = 12
export const MAX_SIDE = 4096
/** Times are kept to the millisecond, so adjacency is exact after snapping. */
export const EPSILON = 1e-3

export const round = (value: number) => Math.round(value * 1000) / 1000
export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
export const isHexColor = (value: unknown): value is string => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value)

export type AssetKind = "video" | "image" | "audio"

/** A file in the media bin. Its bytes are stored separately, by id. */
export type Asset = {
  id: string
  name: string
  /** MIME type of the stored bytes. */
  type: string
  kind: AssetKind
  size: number
  /** Seconds; 0 for images. */
  duration: number
  /** Display size; 0 for audio. */
  width: number
  height: number
  hasAudio: boolean
}

/** Where a picture sits: its centre's offset from the frame's centre (project pixels), its size, turn and opacity. */
export type Transform = {
  x: number
  y: number
  /** 1 fits the picture inside the frame (letterboxed); 2 is twice that. */
  scale: number
  /** Degrees clockwise. */
  rotation: number
  /** 0–1. */
  opacity: number
}

/** Fractions of the picture cut from each side. */
export type Crop = { left: number; top: number; right: number; bottom: number }

export type TransitionKind = "crossfade" | "dip" | "zoom"
export const TRANSITION_KINDS: readonly TransitionKind[] = ["crossfade", "dip", "zoom"]

/**
 * A transition into a clip from the clip that ends exactly where it starts, on the same track, centred on the cut.
 * Crossfade dissolves one picture (and sound) into the other; dip fades to black and back; zoom rushes into the
 * outgoing picture while the incoming one dissolves in and settles from slightly zoomed.
 */
export type Transition = { kind: TransitionKind; duration: number }

type ClipBase = {
  id: string
  start: number
  duration: number
  /** Seconds the clip takes to fade in from transparent (silent), and out. */
  fadeIn: number
  fadeOut: number
  transition: Transition | null
}

export type MediaClip = ClipBase & {
  kind: AssetKind
  assetId: string
  /** Source seconds at the clip's start. */
  offset: number
  speed: number
  /** 0–2; 1 is as recorded. */
  volume: number
  transform: Transform
  crop: Crop
  /** Keyframed moves on top of the transform (Ken Burns), sorted by time; seconds are from the clip's start. */
  motion: MotionKey[]
}

export type TextFont = "sans" | "serif" | "mono"

export type TextClip = ClipBase & {
  kind: "text"
  text: string
  font: TextFont
  bold: boolean
  /** Project pixels at scale 1. */
  size: number
  color: string
  /** A box behind the text, or none. */
  box: string | null
  boxOpacity: number
  transform: Transform
}

export type Clip = MediaClip | TextClip

export type TrackKind = "video" | "audio"

export type Track = {
  id: string
  kind: TrackKind
  name: string
  /** Sound off (video tracks' clips keep their pictures). */
  muted: boolean
  /** Pictures off; video tracks only. */
  hidden: boolean
  /** Locked tracks can't be edited. */
  locked: boolean
  /** Sorted by start, never overlapping. */
  clips: Clip[]
}

export type VideoProject = {
  version: typeof DOCUMENT_VERSION
  name: string
  width: number
  height: number
  /** The preview's frame rate and the export's default. */
  fps: number
  background: string
  /** A desktop wallpaper (lib/graphics/wallpapers.ts) drawn behind everything instead of the colour, or null. */
  wallpaper: string | null
  assets: Record<string, Asset>
  tracks: Track[]
  /** The camera's zoom regions over the whole picture, sorted by start, never overlapping. */
  zooms: ZoomRegion[]
}

export const FPS_CHOICES = [24, 25, 30, 60] as const

export const SIZE_PRESETS = [
  { id: "1080p", label: "1080p", detail: "1920 × 1080", width: 1920, height: 1080 },
  { id: "720p", label: "720p", detail: "1280 × 720", width: 1280, height: 720 },
  { id: "vertical", label: "9:16", detail: "1080 × 1920", width: 1080, height: 1920 },
  { id: "square", label: "Square", detail: "1080 × 1080", width: 1080, height: 1080 },
] as const

export const IDENTITY: Transform = { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }
export const NO_CROP: Crop = { left: 0, top: 0, right: 0, bottom: 0 }

let counter = 0
/** Short ids that are unique in a session and safe in file names and IndexedDB keys. */
export function newId(prefix: string) {
  counter = (counter + 1) % 1_000_000
  const random = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10)
  return `${prefix}-${Date.now().toString(36)}${counter.toString(36)}${random}`
}

export function createTrack(kind: TrackKind, name: string): Track {
  return { id: newId("trk"), kind, name, muted: false, hidden: false, locked: false, clips: [] }
}

export function createProject(options: { name?: string; width?: number; height?: number; fps?: number; background?: string; wallpaper?: string | null } = {}): VideoProject {
  return {
    version: DOCUMENT_VERSION,
    name: options.name ?? "Untitled video",
    width: evenSide(options.width ?? 1920),
    height: evenSide(options.height ?? 1080),
    fps: FPS_CHOICES.includes(options.fps as never) ? (options.fps as number) : 30,
    background: isHexColor(options.background) ? options.background.toLowerCase() : "#000000",
    wallpaper: options.wallpaper && isWallpaperId(options.wallpaper) ? options.wallpaper : null,
    assets: {},
    tracks: [createTrack("video", "Video 2"), createTrack("video", "Video 1"), createTrack("audio", "Audio 1")],
    zooms: [],
  }
}

/** Even (H.264 and VP9 need it) and within 16–MAX_SIDE. */
export const evenSide = (value: number) => clamp(Math.round((Number.isFinite(value) ? value : 2) / 2) * 2, 16, MAX_SIDE)

/* ------------------------------------------------------------ reading */

export const clipEnd = (clip: Clip) => round(clip.start + clip.duration)

export function findClip(doc: VideoProject, clipId: string): { clip: Clip; track: Track; index: number } | null {
  for (const track of doc.tracks) {
    const index = track.clips.findIndex((clip) => clip.id === clipId)
    if (index >= 0) return { clip: track.clips[index], track, index }
  }
  return null
}

/** Timeline seconds the project runs for: the end of the last clip. Zoom regions past it aren't drawn. */
export function projectDuration(doc: VideoProject) {
  let end = 0
  for (const track of doc.tracks) for (const clip of track.clips) end = Math.max(end, clipEnd(clip))
  return round(end)
}

/** Which tracks take which clips: pictures and titles on video tracks, sound files on audio tracks. */
export const trackTakes = (track: Track, kind: Clip["kind"]) => (track.kind === "audio" ? kind === "audio" : kind !== "audio")

/** How long the source lets a clip run at its speed from its offset; Infinity for stills and titles. */
export function sourceRoom(doc: VideoProject, clip: Clip) {
  if (clip.kind === "text" || clip.kind === "image") return Infinity
  const asset = doc.assets[clip.assetId]
  if (!asset) return clip.duration
  return Math.max(0, (asset.duration - clip.offset) / clip.speed)
}

/** The clip just before this one on its track, if it ends exactly where this one starts. */
export function adjacentBefore(track: Track, index: number): Clip | null {
  const previous = track.clips[index - 1]
  const clip = track.clips[index]
  return previous && clip && Math.abs(clipEnd(previous) - clip.start) < EPSILON ? previous : null
}

/** The longest transition two adjacent clips allow: each gives up to half of itself. */
export const maxTransition = (before: Clip, after: Clip) => round(Math.min(MAX_TRANSITION, before.duration, after.duration))

/* ------------------------------------------------------------ making clips */

export function createMediaClip(asset: Asset, start: number): MediaClip {
  const still = asset.kind === "image"
  return {
    id: newId("clip"),
    kind: asset.kind,
    assetId: asset.id,
    start: round(Math.max(0, start)),
    duration: round(still ? DEFAULT_STILL : Math.max(MIN_CLIP, asset.duration)),
    offset: 0,
    speed: 1,
    volume: 1,
    fadeIn: 0,
    fadeOut: 0,
    transition: null,
    transform: { ...IDENTITY },
    crop: { ...NO_CROP },
    motion: [],
  }
}

export function createTextClip(start: number, text = "Title"): TextClip {
  return {
    id: newId("clip"),
    kind: "text",
    start: round(Math.max(0, start)),
    duration: DEFAULT_STILL,
    fadeIn: 0,
    fadeOut: 0,
    transition: null,
    text,
    font: "sans",
    bold: true,
    size: 96,
    color: "#ffffff",
    box: "#000000",
    boxOpacity: 0.5,
    transform: { ...IDENTITY },
  }
}

/* ------------------------------------------------------------ placing */

function sortClips(clips: Clip[]) {
  return [...clips].sort((a, b) => a.start - b.start)
}

/**
 * The start nearest `desired` where a clip this long fits on the track without overlapping (ignoring `ignoreId`).
 * Gaps before, between and after the other clips are tried; the space after the last clip always fits.
 */
export function freeStart(track: Pick<Track, "clips">, duration: number, desired: number, ignoreId?: string) {
  return freeSpot(track.clips, duration, desired, ignoreId)
}

/** freeStart over any list of spans (clips, zoom regions). */
function freeSpot(items: readonly { id: string; start: number; duration: number }[], duration: number, desired: number, ignoreId?: string) {
  const end = (item: { start: number; duration: number }) => round(item.start + item.duration)
  const others = items.filter((item) => item.id !== ignoreId)
  const want = round(Math.max(0, desired))
  const fits = (start: number) => start >= -EPSILON && others.every((item) => start + duration <= item.start + EPSILON || start >= end(item) - EPSILON)
  if (fits(want)) return want
  const candidates = [0, ...others.flatMap((item) => [end(item), round(item.start - duration)])].filter((start) => start >= 0 && fits(start))
  candidates.sort((a, b) => Math.abs(a - want) - Math.abs(b - want) || a - b)
  return round(candidates[0] ?? others.reduce((last, item) => Math.max(last, end(item)), 0))
}

function replaceTrack(doc: VideoProject, track: Track): VideoProject {
  return { ...doc, tracks: doc.tracks.map((other) => (other.id === track.id ? normalizeTrack(track) : other)) }
}

/**
 * Keeps a track valid after any change: clips in order, and each transition only where the clip before ends exactly
 * at its start, no longer than either clip allows.
 */
export function normalizeTrack(track: Track): Track {
  const clips = sortClips(track.clips)
  let changed = clips.some((clip, index) => clip !== track.clips[index])
  const fixed = clips.map((clip, index) => {
    if (!clip.transition) return clip
    const before = index > 0 && Math.abs(clipEnd(clips[index - 1]) - clip.start) < EPSILON ? clips[index - 1] : null
    if (!before) { changed = true; return { ...clip, transition: null } as Clip }
    const longest = maxTransition(before, clip)
    if (clip.transition.duration <= longest + EPSILON) return clip
    changed = true
    return { ...clip, transition: { ...clip.transition, duration: longest } } as Clip
  })
  return changed || fixed.some((clip, index) => clip !== clips[index]) ? { ...track, clips: fixed } : track
}

/** Adds a clip to a track at its start, or the nearest free place. Null when the track is locked or the wrong kind. */
export function addClip(doc: VideoProject, trackId: string, clip: Clip): VideoProject | null {
  const track = doc.tracks.find((item) => item.id === trackId)
  if (!track || track.locked || !trackTakes(track, clip.kind)) return null
  const start = freeStart(track, clip.duration, clip.start)
  return replaceTrack(doc, { ...track, clips: [...track.clips, { ...clip, start }] })
}

/** The first unlocked track that takes this kind of clip (top first for pictures). */
export function trackFor(doc: VideoProject, kind: Clip["kind"], preferId?: string | null): Track | null {
  const preferred = doc.tracks.find((track) => track.id === preferId)
  if (preferred && !preferred.locked && trackTakes(preferred, kind)) return preferred
  // Pictures go on the lowest video track by default (so later ones can sit on top); sound on the first audio track.
  const candidates = doc.tracks.filter((track) => !track.locked && trackTakes(track, kind))
  return (kind === "audio" ? candidates[0] : candidates[candidates.length - 1]) ?? null
}

export function addTrack(doc: VideoProject, kind: TrackKind): VideoProject {
  if (doc.tracks.length >= MAX_TRACKS) return doc
  const count = doc.tracks.filter((track) => track.kind === kind).length
  const track = createTrack(kind, `${kind === "video" ? "Video" : "Audio"} ${count + 1}`)
  // New video tracks go on top of the pictures; new audio tracks at the bottom.
  return { ...doc, tracks: kind === "video" ? [track, ...doc.tracks] : [...doc.tracks, track] }
}

export function removeTrack(doc: VideoProject, trackId: string): VideoProject {
  const track = doc.tracks.find((item) => item.id === trackId)
  if (!track || track.locked) return doc
  // Every project keeps at least one track of each kind.
  if (doc.tracks.filter((item) => item.kind === track.kind).length <= 1) return doc
  return { ...doc, tracks: doc.tracks.filter((item) => item.id !== trackId) }
}

export function updateTrack(doc: VideoProject, trackId: string, change: Partial<Pick<Track, "muted" | "hidden" | "locked" | "name">>): VideoProject {
  return { ...doc, tracks: doc.tracks.map((track) => (track.id === trackId ? { ...track, ...change, hidden: track.kind === "audio" ? false : (change.hidden ?? track.hidden) } : track)) }
}

/* ------------------------------------------------------------ editing clips */

function editable(doc: VideoProject, clipId: string) {
  const found = findClip(doc, clipId)
  return found && !found.track.locked ? found : null
}

/**
 * Moves a clip to `start` on `trackId` (its own track when absent). It lands at the nearest free place; nothing
 * changes when either track is locked or doesn't take this kind of clip.
 */
export function moveClip(doc: VideoProject, clipId: string, start: number, trackId?: string): VideoProject {
  const found = editable(doc, clipId)
  if (!found) return doc
  const target = doc.tracks.find((track) => track.id === (trackId ?? found.track.id))
  if (!target || target.locked || !trackTakes(target, found.clip.kind)) return doc
  const placed = freeStart(target, found.clip.duration, start, clipId)
  const moved = { ...found.clip, start: placed } as Clip
  if (target.id === found.track.id) {
    if (placed === found.clip.start) return doc
    return replaceTrack(doc, { ...found.track, clips: found.track.clips.map((clip) => (clip.id === clipId ? moved : clip)) })
  }
  const from = replaceTrack(doc, { ...found.track, clips: found.track.clips.filter((clip) => clip.id !== clipId) })
  const to = from.tracks.find((track) => track.id === target.id)!
  return replaceTrack(from, { ...to, clips: [...to.clips, moved] })
}

/** Limits on a clip's edges: the neighbours on its track and how much source there is. */
export function trimLimits(doc: VideoProject, clipId: string) {
  const found = findClip(doc, clipId)
  if (!found) return null
  const { clip, track, index } = found
  const before = track.clips[index - 1]
  const after = track.clips[index + 1]
  const end = clipEnd(clip)
  const media = clip.kind === "video" || clip.kind === "audio"
  // The start can go back as far as the source has material before the offset, and not past the previous clip.
  const earliestStart = Math.max(before ? clipEnd(before) : 0, media ? clip.start - (clip as MediaClip).offset / (clip as MediaClip).speed : 0)
  const latestEnd = Math.min(after ? after.start : Infinity, media ? clip.start + sourceRoom(doc, clip) : clip.start + MAX_STILL)
  return { earliestStart: round(earliestStart), latestStart: round(end - MIN_CLIP), earliestEnd: round(clip.start + MIN_CLIP), latestEnd: round(latestEnd) }
}

/** Moves the clip's start edge, keeping its end: the source offset moves with it. */
export function trimStart(doc: VideoProject, clipId: string, start: number): VideoProject {
  const found = editable(doc, clipId)
  const limits = trimLimits(doc, clipId)
  if (!found || !limits) return doc
  const { clip, track } = found
  const next = round(clamp(start, limits.earliestStart, limits.latestStart))
  if (next === clip.start) return doc
  const delta = next - clip.start
  const end = clipEnd(clip)
  const changed = { ...clip, start: next, duration: round(end - next) } as Clip
  if (changed.kind === "video" || changed.kind === "audio") changed.offset = round(Math.max(0, (clip as MediaClip).offset + delta * (clip as MediaClip).speed))
  // Keyframes stay with the picture, not the clip's edge.
  if (changed.kind !== "text") changed.motion = shiftKeys(changed.motion, -delta)
  return replaceTrack(doc, { ...track, clips: track.clips.map((item) => (item.id === clipId ? fitFades(changed) : item)) })
}

/** Moves the clip's end edge. */
export function trimEnd(doc: VideoProject, clipId: string, end: number): VideoProject {
  const found = editable(doc, clipId)
  const limits = trimLimits(doc, clipId)
  if (!found || !limits) return doc
  const { clip, track } = found
  const next = round(clamp(end, limits.earliestEnd, limits.latestEnd))
  if (next === clipEnd(clip)) return doc
  const changed = fitFades({ ...clip, duration: round(next - clip.start) } as Clip)
  return replaceTrack(doc, { ...track, clips: track.clips.map((item) => (item.id === clipId ? changed : item)) })
}

/** Fades never add up to more than the clip. */
function fitFades<T extends Clip>(clip: T): T {
  const fadeIn = Math.min(clip.fadeIn, clip.duration)
  const fadeOut = Math.min(clip.fadeOut, clip.duration - fadeIn)
  return fadeIn === clip.fadeIn && fadeOut === clip.fadeOut ? clip : { ...clip, fadeIn: round(fadeIn), fadeOut: round(Math.max(0, fadeOut)) }
}

/** Splits a clip in two at timeline time `at`. Null when `at` isn't inside it (by more than MIN_CLIP each side). */
export function splitClip(doc: VideoProject, clipId: string, at: number): { doc: VideoProject; rightId: string } | null {
  const found = editable(doc, clipId)
  if (!found) return null
  const { clip, track } = found
  const cut = round(at)
  if (cut < clip.start + MIN_CLIP - EPSILON || cut > clipEnd(clip) - MIN_CLIP + EPSILON) return null
  const left = fitFades({ ...clip, duration: round(cut - clip.start), fadeOut: 0 } as Clip)
  const right = fitFades({ ...clip, id: newId("clip"), start: cut, duration: round(clipEnd(clip) - cut), fadeIn: 0, transition: null } as Clip)
  if (right.kind === "video" || right.kind === "audio") right.offset = round((clip as MediaClip).offset + (cut - clip.start) * (clip as MediaClip).speed)
  if (right.kind !== "text") right.motion = shiftKeys(right.motion, -(cut - clip.start))
  if (left.fadeIn > left.duration) left.fadeIn = left.duration
  return { doc: replaceTrack(doc, { ...track, clips: [...track.clips.filter((item) => item.id !== clipId), left, right] }), rightId: right.id }
}

/**
 * Splits at the playhead: the given clips if they're under it, otherwise every clip under it on unlocked tracks.
 * Returns the ids of the new right-hand halves.
 */
export function splitAt(doc: VideoProject, at: number, clipIds: string[] = []): { doc: VideoProject; created: string[] } {
  const under = (clip: Clip) => clip.start < at && clipEnd(clip) > at
  let targets = clipIds.filter((id) => { const found = findClip(doc, id); return found && under(found.clip) })
  if (!targets.length) targets = doc.tracks.filter((track) => !track.locked).flatMap((track) => track.clips.filter(under).map((clip) => clip.id))
  const created: string[] = []
  for (const id of targets) {
    const split = splitClip(doc, id, at)
    if (split) { doc = split.doc; created.push(split.rightId) }
  }
  return { doc, created }
}

export function removeClip(doc: VideoProject, clipId: string): VideoProject {
  const found = editable(doc, clipId)
  if (!found) return doc
  return replaceTrack(doc, { ...found.track, clips: found.track.clips.filter((clip) => clip.id !== clipId) })
}

/** Removes a clip and closes the gap: everything after it on its track moves left by its length. */
export function rippleDelete(doc: VideoProject, clipId: string): VideoProject {
  const found = editable(doc, clipId)
  if (!found) return doc
  const { clip, track } = found
  const end = clipEnd(clip)
  // Only as far as the gap really is: a clip that started before the removed one ended can't move into it.
  const shift = clip.duration
  const clips = track.clips.filter((item) => item.id !== clipId).map((item) => (item.start >= end - EPSILON ? ({ ...item, start: round(item.start - shift) } as Clip) : item))
  return replaceTrack(doc, { ...track, clips })
}

/** A copy of the clip on its track, right after it (or at the next free place). */
export function duplicateClip(doc: VideoProject, clipId: string): { doc: VideoProject; id: string } | null {
  const found = editable(doc, clipId)
  if (!found) return null
  const copy = { ...structuredCloneClip(found.clip), id: newId("clip"), start: clipEnd(found.clip), transition: null } as Clip
  const start = freeStart(found.track, copy.duration, copy.start)
  return { doc: replaceTrack(doc, { ...found.track, clips: [...found.track.clips, { ...copy, start }] }), id: copy.id }
}

/**
 * Moves a video clip's sound onto its own audio clip, at the same time and with the same source, speed, volume and
 * fades, and silences the video. Null when the clip has no sound, its track is locked, or there is no room for a track.
 */
export function detachAudio(doc: VideoProject, clipId: string): { doc: VideoProject; id: string } | null {
  const found = editable(doc, clipId)
  if (!found || found.clip.kind !== "video" || !doc.assets[found.clip.assetId]?.hasAudio || found.clip.volume <= 0) return null
  const video = found.clip as MediaClip
  let next = doc
  let target = next.tracks.find((track) => track.kind === "audio" && !track.locked && freeStart(track, video.duration, video.start) === video.start)
  if (!target) {
    if (next.tracks.length >= MAX_TRACKS) return null
    next = addTrack(next, "audio")
    target = next.tracks[next.tracks.length - 1]
  }
  const sound: MediaClip = {
    ...structuredCloneClip(video) as MediaClip, id: newId("clip"), kind: "audio", transition: null, transform: { ...IDENTITY }, crop: { ...NO_CROP },
    // Volume keys go with the sound; the move and opacity stay with the picture.
    motion: video.motion.filter((key) => key.volume !== undefined).map((key) => ({ time: key.time, x: 0, y: 0, scale: 1, volume: key.volume, easing: key.easing })),
  }
  const silenced: MediaClip = { ...video, volume: 0 }
  next = replaceTrack(next, { ...found.track, clips: found.track.clips.map((item) => (item.id === clipId ? silenced : item)) })
  return { doc: replaceTrack(next, { ...target, clips: [...target.clips, sound] }), id: sound.id }
}

function structuredCloneClip(clip: Clip): Clip {
  return clip.kind === "text" ? { ...clip, transform: { ...clip.transform } } : { ...clip, transform: { ...clip.transform }, crop: { ...clip.crop }, motion: clip.motion.map((key) => ({ ...key })) }
}

export type ClipChange = Partial<{
  duration: number
  fadeIn: number
  fadeOut: number
  transition: Transition | null
  speed: number
  volume: number
  transform: Partial<Transform>
  crop: Partial<Crop>
  text: string
  font: TextFont
  bold: boolean
  size: number
  color: string
  box: string | null
  boxOpacity: number
}>

/**
 * Changes a clip's settings, each clamped to what's valid. A new speed keeps the same stretch of source, so the clip
 * gets shorter or longer (never past the next clip: the source used is cut instead). A new length for a still or
 * title keeps its start.
 */
export function updateClip(doc: VideoProject, clipId: string, change: ClipChange): VideoProject {
  const found = editable(doc, clipId)
  if (!found) return doc
  const { clip, track, index } = found
  const after = track.clips[index + 1]
  const room = after ? after.start - clip.start : Infinity
  let next = { ...clip } as Clip
  if (change.transform) next.transform = clampTransform({ ...clip.transform, ...change.transform })
  if (change.fadeIn !== undefined) next.fadeIn = round(clamp(change.fadeIn, 0, Math.min(MAX_FADE, next.duration)))
  if (change.fadeOut !== undefined) next.fadeOut = round(clamp(change.fadeOut, 0, Math.min(MAX_FADE, next.duration)))
  if (change.transition !== undefined) {
    const before = adjacentBefore(track, index)
    next.transition = change.transition && before ? { kind: TRANSITION_KINDS.includes(change.transition.kind) ? change.transition.kind : "crossfade", duration: round(clamp(change.transition.duration, 0.1, maxTransition(before, clip))) } : null
  }
  if (next.kind === "text") {
    if (change.text !== undefined) next.text = change.text.slice(0, 500)
    if (change.font !== undefined) next.font = (["sans", "serif", "mono"] as const).includes(change.font) ? change.font : "sans"
    if (change.bold !== undefined) next.bold = change.bold
    if (change.size !== undefined) next.size = Math.round(clamp(change.size, 8, 600))
    if (change.color !== undefined && isHexColor(change.color)) next.color = change.color.toLowerCase()
    if (change.box !== undefined) next.box = change.box === null ? null : isHexColor(change.box) ? change.box.toLowerCase() : next.box
    if (change.boxOpacity !== undefined) next.boxOpacity = clamp(change.boxOpacity, 0, 1)
  } else {
    if (change.crop) next.crop = clampCrop({ ...next.crop, ...change.crop })
    if (change.volume !== undefined) next.volume = round(clamp(change.volume, 0, MAX_VOLUME))
    if (change.speed !== undefined && (next.kind === "video" || next.kind === "audio")) {
      const speed = clampSpeedValue(change.speed)
      const used = clip.duration * (clip as MediaClip).speed
      next.speed = speed
      next.duration = round(Math.max(MIN_CLIP, Math.min(used / speed, room, sourceRoom(doc, next))))
    }
  }
  if (change.duration !== undefined) {
    const longest = Math.min(room, next.kind === "text" || next.kind === "image" ? MAX_STILL : sourceRoom(doc, next))
    next.duration = round(clamp(change.duration, MIN_CLIP, Math.max(MIN_CLIP, longest)))
  }
  next = fitFades(next)
  return replaceTrack(doc, { ...track, clips: track.clips.map((item) => (item.id === clipId ? next : item)) })
}

/** Speeds as the engine allows them (0.25–4, two decimals). */
export const clampSpeedValue = (speed: number) => Math.round(clamp(Number.isFinite(speed) ? speed : 1, MIN_SPEED, MAX_SPEED) * 100) / 100

export function clampTransform(transform: Transform): Transform {
  const limit = MAX_SIDE * 2
  const finite = (value: number, fallback: number) => (Number.isFinite(value) ? value : fallback)
  return {
    x: round(clamp(finite(transform.x, 0), -limit, limit)),
    y: round(clamp(finite(transform.y, 0), -limit, limit)),
    scale: round(clamp(finite(transform.scale, 1), 0.05, 10)),
    rotation: round(clamp(finite(transform.rotation, 0), -360, 360)),
    opacity: round(clamp(finite(transform.opacity, 1), 0, 1)),
  }
}

/** Each side 0–0.9, and at least 5% of the picture left each way. */
export function clampCrop(crop: Crop): Crop {
  const side = (value: number) => clamp(Number.isFinite(value) ? value : 0, 0, 0.9)
  const left = side(crop.left)
  const top = side(crop.top)
  let right = side(crop.right)
  let bottom = side(crop.bottom)
  if (left + right > 0.95) right = Math.max(0, 0.95 - left)
  if (top + bottom > 0.95) bottom = Math.max(0, 0.95 - top)
  return { left: round(left), top: round(top), right: round(right), bottom: round(bottom) }
}

/* ------------------------------------------------------------ media */

export function addAsset(doc: VideoProject, asset: Asset): VideoProject {
  return { ...doc, assets: { ...doc.assets, [asset.id]: asset } }
}

/** Removes media from the bin, and every clip that used it. */
export function removeAsset(doc: VideoProject, assetId: string): VideoProject {
  if (!doc.assets[assetId]) return doc
  const assets = { ...doc.assets }
  delete assets[assetId]
  const tracks = doc.tracks.map((track) => track.clips.some((clip) => clip.kind !== "text" && clip.assetId === assetId)
    ? normalizeTrack({ ...track, clips: track.clips.filter((clip) => clip.kind === "text" || clip.assetId !== assetId) })
    : track)
  return { ...doc, assets, tracks }
}

/** Media ids the project uses (in the bin), for packing and garbage-collecting stored files. */
export const usedAssets = (doc: VideoProject) => Object.keys(doc.assets)

export function updateProject(doc: VideoProject, change: Partial<Pick<VideoProject, "name" | "width" | "height" | "fps" | "background" | "wallpaper">>): VideoProject {
  return {
    ...doc,
    name: change.name !== undefined ? change.name.slice(0, 120) || "Untitled video" : doc.name,
    width: change.width !== undefined ? evenSide(change.width) : doc.width,
    height: change.height !== undefined ? evenSide(change.height) : doc.height,
    fps: change.fps !== undefined && FPS_CHOICES.includes(change.fps as never) ? change.fps : doc.fps,
    background: change.background !== undefined && isHexColor(change.background) ? change.background.toLowerCase() : doc.background,
    wallpaper: change.wallpaper === null ? null : change.wallpaper !== undefined && isWallpaperId(change.wallpaper) ? change.wallpaper : doc.wallpaper,
  }
}

/* ------------------------------------------------------------ zoom regions */

export const MIN_ZOOM_REGION = 0.2
export const DEFAULT_ZOOM_REGION = { duration: 3, depth: 2, easeIn: 0.6, easeOut: 0.6, easing: "smooth" as Easing }

export const findZoom = (doc: VideoProject, zoomId: string | null | undefined) => (zoomId ? doc.zooms.find((zoom) => zoom.id === zoomId) ?? null : null)
export const zoomEnd = (zoom: ZoomRegion) => round(zoom.start + zoom.duration)

const sortZooms = (zooms: ZoomRegion[]) => [...zooms].sort((a, b) => a.start - b.start)

/** The eases never add up to more than the region. */
function fitEases(zoom: ZoomRegion): ZoomRegion {
  const easeIn = round(clamp(zoom.easeIn, 0, Math.min(MAX_ZOOM_EASE, zoom.duration)))
  const easeOut = round(clamp(zoom.easeOut, 0, Math.min(MAX_ZOOM_EASE, zoom.duration - easeIn)))
  return easeIn === zoom.easeIn && easeOut === zoom.easeOut ? zoom : { ...zoom, easeIn, easeOut }
}

export const clampFocus = (focus: FocusPoint): FocusPoint => ({
  x: round(clamp(Number.isFinite(focus.x) ? focus.x : 0.5, 0, 1)),
  y: round(clamp(Number.isFinite(focus.y) ? focus.y : 0.5, 0, 1)),
})

export const clampDepth = (depth: number) => Math.round(clamp(Number.isFinite(depth) ? depth : 2, MIN_ZOOM_DEPTH, MAX_ZOOM_DEPTH) * 100) / 100

/** A zoom region on the Zoom lane at `start` (or the nearest free place), aimed at the middle of the frame. */
export function addZoom(doc: VideoProject, start: number, change: Partial<Omit<ZoomRegion, "id" | "start">> = {}): { doc: VideoProject; id: string } {
  const duration = round(clamp(change.duration ?? DEFAULT_ZOOM_REGION.duration, MIN_ZOOM_REGION, MAX_STILL))
  const zoom = fitEases({
    id: newId("zoom"),
    start: freeSpot(doc.zooms, duration, start),
    duration,
    depth: clampDepth(change.depth ?? DEFAULT_ZOOM_REGION.depth),
    focus: clampFocus(change.focus ?? { x: 0.5, y: 0.5 }),
    easeIn: change.easeIn ?? DEFAULT_ZOOM_REGION.easeIn,
    easeOut: change.easeOut ?? DEFAULT_ZOOM_REGION.easeOut,
    easing: change.easing && EASINGS.includes(change.easing) ? change.easing : DEFAULT_ZOOM_REGION.easing,
  })
  return { doc: { ...doc, zooms: sortZooms([...doc.zooms, zoom]) }, id: zoom.id }
}

function replaceZoom(doc: VideoProject, zoom: ZoomRegion) {
  return { ...doc, zooms: sortZooms(doc.zooms.map((item) => (item.id === zoom.id ? fitEases(zoom) : item))) }
}

export function removeZoom(doc: VideoProject, zoomId: string): VideoProject {
  return findZoom(doc, zoomId) ? { ...doc, zooms: doc.zooms.filter((zoom) => zoom.id !== zoomId) } : doc
}

/** Moves a region to the nearest free place on the Zoom lane. */
export function moveZoom(doc: VideoProject, zoomId: string, start: number): VideoProject {
  const zoom = findZoom(doc, zoomId)
  if (!zoom) return doc
  const placed = freeSpot(doc.zooms, zoom.duration, start, zoomId)
  return placed === zoom.start ? doc : replaceZoom(doc, { ...zoom, start: placed })
}

/** How far a region's edges can go: its neighbours on the Zoom lane. */
export function zoomLimits(doc: VideoProject, zoomId: string) {
  const index = doc.zooms.findIndex((zoom) => zoom.id === zoomId)
  if (index < 0) return null
  const zoom = doc.zooms[index]
  const before = doc.zooms[index - 1]
  const after = doc.zooms[index + 1]
  return {
    earliestStart: before ? zoomEnd(before) : 0,
    latestStart: round(zoomEnd(zoom) - MIN_ZOOM_REGION),
    earliestEnd: round(zoom.start + MIN_ZOOM_REGION),
    latestEnd: after ? after.start : round(zoom.start + MAX_STILL),
  }
}

export function trimZoomStart(doc: VideoProject, zoomId: string, start: number): VideoProject {
  const zoom = findZoom(doc, zoomId)
  const limits = zoomLimits(doc, zoomId)
  if (!zoom || !limits) return doc
  const next = round(clamp(start, limits.earliestStart, limits.latestStart))
  return next === zoom.start ? doc : replaceZoom(doc, { ...zoom, start: next, duration: round(zoomEnd(zoom) - next) })
}

export function trimZoomEnd(doc: VideoProject, zoomId: string, end: number): VideoProject {
  const zoom = findZoom(doc, zoomId)
  const limits = zoomLimits(doc, zoomId)
  if (!zoom || !limits) return doc
  const next = round(clamp(end, limits.earliestEnd, limits.latestEnd))
  return next === zoomEnd(zoom) ? doc : replaceZoom(doc, { ...zoom, duration: round(next - zoom.start) })
}

export type ZoomChange = Partial<{ depth: number; focus: Partial<FocusPoint>; easeIn: number; easeOut: number; easing: Easing; duration: number }>

/** Changes a region's settings, each clamped; a new length keeps its start and stops at the next region. */
export function updateZoom(doc: VideoProject, zoomId: string, change: ZoomChange): VideoProject {
  const zoom = findZoom(doc, zoomId)
  const limits = zoomLimits(doc, zoomId)
  if (!zoom || !limits) return doc
  const next = { ...zoom }
  if (change.depth !== undefined) next.depth = clampDepth(change.depth)
  if (change.focus) next.focus = clampFocus({ ...zoom.focus, ...change.focus })
  if (change.easing !== undefined && EASINGS.includes(change.easing)) next.easing = change.easing
  if (change.duration !== undefined) next.duration = round(clamp(change.duration, MIN_ZOOM_REGION, limits.latestEnd - zoom.start))
  if (change.easeIn !== undefined) next.easeIn = round(clamp(change.easeIn, 0, Math.min(MAX_ZOOM_EASE, next.duration)))
  if (change.easeOut !== undefined) next.easeOut = round(clamp(change.easeOut, 0, Math.min(MAX_ZOOM_EASE, next.duration)))
  // The setting being changed wins: the other ease gives way.
  if (change.easeOut !== undefined && next.easeIn + next.easeOut > next.duration) next.easeIn = round(next.duration - next.easeOut)
  return replaceZoom(doc, next)
}

/* ------------------------------------------------------------ keyframes */

const KEY_TIME_LIMIT = 48 * 3600

function shiftKeys(keys: MotionKey[], by: number): MotionKey[] {
  return by === 0 || !keys.length ? keys : keys.map((key) => ({ ...key, time: round(key.time + by) }))
}

export function clampKey(key: MotionKey): MotionKey {
  const limit = MAX_SIDE * 2
  const finite = (value: number, fallback: number) => (Number.isFinite(value) ? value : fallback)
  const level = (value: number) => round(clamp(finite(value, 1), 0, 1))
  return {
    time: round(clamp(finite(key.time, 0), -KEY_TIME_LIMIT, KEY_TIME_LIMIT)),
    x: round(clamp(finite(key.x, 0), -limit, limit)),
    y: round(clamp(finite(key.y, 0), -limit, limit)),
    scale: round(clamp(finite(key.scale, 1), 0.05, 10)),
    ...(key.opacity === undefined ? {} : { opacity: level(key.opacity) }),
    ...(key.volume === undefined ? {} : { volume: level(key.volume) }),
    easing: EASINGS.includes(key.easing) ? key.easing : "linear",
  }
}

/** Sorted by time, one key per time (the later one wins). */
function tidyKeys(keys: MotionKey[]): MotionKey[] {
  const byTime = new Map<number, MotionKey>()
  for (const key of keys.map(clampKey)) byTime.set(key.time, key)
  return [...byTime.values()].sort((a, b) => a.time - b.time).slice(0, 64)
}

function editMotion(doc: VideoProject, clipId: string, edit: (clip: MediaClip, track: Track) => MotionKey[] | null): VideoProject {
  const found = editable(doc, clipId)
  if (!found || found.clip.kind === "text") return doc
  const keys = edit(found.clip as MediaClip, found.track)
  if (!keys) return doc
  const next = { ...found.clip, motion: tidyKeys(keys) } as MediaClip
  return replaceTrack(doc, { ...found.track, clips: found.track.clips.map((item) => (item.id === clipId ? next : item)) })
}

export const setMotion = (doc: VideoProject, clipId: string, keys: MotionKey[]) => editMotion(doc, clipId, () => keys)

/** Room a pan has: how far a 1.2× picture reaches past the frame on each side (or a tenth of a narrower picture). */
export function panTravel(doc: VideoProject, clip: MediaClip) {
  const asset = doc.assets[clip.assetId]
  if (!asset || asset.width <= 0 || asset.height <= 0) return round(doc.width * 0.09)
  const width = asset.width * (1 - clip.crop.left - clip.crop.right)
  const height = asset.height * (1 - clip.crop.top - clip.crop.bottom)
  const fitted = width * Math.min(doc.width / width, doc.height / height) * clip.transform.scale
  return round(0.95 * Math.max(0.1 * fitted, (fitted * 1.2 - doc.width) / 2))
}

/** Replaces a clip's keyframes with a Ken Burns move over the whole clip. */
export const applyKenBurns = (doc: VideoProject, clipId: string, preset: KenBurns) =>
  editMotion(doc, clipId, (clip) => {
    const keyed = clip.motion.some((key) => key.opacity !== undefined || key.volume !== undefined)
    return kenBurnsKeys(preset, clip.duration, panTravel(doc, clip)).map((key) => (keyed ? { ...key, ...levelsAt(clip.motion, key.time) } : key))
  })

/** A key at `time` seconds into the clip holding the move as it is there; nothing when one is already that close. */
export const addMotionKey = (doc: VideoProject, clipId: string, time: number) =>
  editMotion(doc, clipId, (clip) => {
    const at = round(clamp(time, 0, clip.duration))
    if (clip.motion.some((key) => Math.abs(key.time - at) < 0.02)) return null
    return [...clip.motion, { ...motionAt(clip.motion, at), ...levelsAt(clip.motion, at), time: at, easing: clip.motion.length ? "ease" : "linear" }]
  })

export const updateMotionKey = (doc: VideoProject, clipId: string, index: number, change: Partial<MotionKey>) =>
  editMotion(doc, clipId, (clip) => (clip.motion[index] ? clip.motion.map((key, at) => (at === index ? { ...key, ...change } : key)) : null))

export const removeMotionKey = (doc: VideoProject, clipId: string, index: number) =>
  editMotion(doc, clipId, (clip) => (clip.motion[index] ? clip.motion.filter((_, at) => at !== index) : null))
