/**
 * The Podcast Editor's document: tracks, clips on them, the recordings they play, chapters, ducking, the master
 * level and an optional transcript. Plain, serialisable data and pure operations, so it runs in Node tests and is
 * stored in IndexedDB and project files as it is.
 *
 * Times are seconds on the episode's timeline, always on whole samples at PROJECT_RATE (48 kHz): every operation
 * rounds to the sample grid, so a split joins without a sample lost or doubled. A clip plays `duration` seconds of
 * its recording from `offset`, starting at `start` on the timeline.
 */

import type { Cue } from "../../../lib/speech/model/cues.ts"

export const DOCUMENT_VERSION = 1
/** Every recording is decoded to this rate; the mix, playback and exports run at it. */
export const PROJECT_RATE = 48_000
/** The shortest clip a trim or split leaves, seconds. */
export const MIN_CLIP = 0.05
export const MAX_TRACKS = 16
export const MAX_CLIPS = 5000
export const MAX_CHAPTERS = 255
export const GAIN_LIMITS = { min: -60, max: 12 } as const
export const TRACK_LIMITS = { min: -60, max: 12 } as const

export type TrackKind = "voice" | "music" | "sfx"

export const TRACK_KINDS: { value: TrackKind; label: string }[] = [
  { value: "voice", label: "Voice" },
  { value: "music", label: "Music" },
  { value: "sfx", label: "Sound effects" },
]

export type Track = {
  id: string
  name: string
  kind: TrackKind
  /** dB. */
  volume: number
  muted: boolean
  solo: boolean
}

export type Clip = {
  id: string
  trackId: string
  assetId: string
  /** Timeline seconds. */
  start: number
  /** Seconds into the recording. */
  offset: number
  /** Seconds played. */
  duration: number
  /** dB. */
  gain: number
  /** Seconds. */
  fadeIn: number
  fadeOut: number
}

/** A recording in the project. Its Blob lives in the asset store, not here. */
export type AssetInfo = {
  name: string
  /** MIME type of the stored Blob. */
  type: string
  /** Seconds, as decoded at PROJECT_RATE. */
  duration: number
  channels: number
  bytes: number
  /** "denoised" recordings were made by noise reduction from part of another. */
  origin: "import" | "denoised"
}

export type Chapter = { id: string; time: number; title: string }

/** Music under voice: sidechained from the voice tracks. */
export type Ducking = {
  enabled: boolean
  /** How far music goes down while someone speaks, dB. */
  amount: number
  /** Seconds to go all the way down; it starts this early, so the music is down when the voice begins. */
  attack: number
  /** Seconds to come back up after the voice stops. */
  release: number
  /** Voice louder than this (dBFS, RMS over 10 ms) counts as speaking. */
  threshold: number
  /** Pauses shorter than this (seconds) don't let the music back up between words. */
  hold: number
}

export const DUCKING_DEFAULTS: Ducking = { enabled: false, amount: 12, attack: 0.3, release: 0.8, threshold: -40, hold: 0.4 }
export const DUCKING_LIMITS = { amount: [0, 40], attack: [0, 5], release: [0, 10], threshold: [-70, -10], hold: [0, 5] } as const

/** The episode's own level: `gain` dB on the whole mix, set by loudness normalising (or by hand). */
export type Master = {
  gain: number
  /** LUFS the gain was worked out for, and what the mix measured before it; null when set by hand. */
  target: number | null
  measured: number | null
  /** Channels it was measured in (loudness depends on the layout). */
  channels: 1 | 2
  /** The mix it was measured on (mixKey); a different key means the mix changed since. */
  mixKey: string | null
}

export type Transcript = {
  cues: Cue[]
  language: string
  model: string
  /** The mix it was made from (mixKey). */
  mixKey: string
}

export type PodcastDocument = {
  version: typeof DOCUMENT_VERSION
  name: string
  tracks: Track[]
  clips: Clip[]
  assets: Record<string, AssetInfo>
  chapters: Chapter[]
  ducking: Ducking
  master: Master
  transcript: Transcript | null
}

/* ------------------------------------------------------------ small helpers */

export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
/** Seconds on the sample grid. */
export const onGrid = (seconds: number, rate = PROJECT_RATE) => Math.round(seconds * rate) / rate
export const dbToGain = (db: number) => 10 ** (db / 20)
export const clipEnd = (clip: Pick<Clip, "start" | "duration">) => onGrid(clip.start + clip.duration)

let counter = 0
/** Short ids that are unique within a document (and almost surely across them). */
export function newId(prefix: string) {
  counter = (counter + 1) % 1_000_000
  return `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}${counter.toString(36)}`
}

export function createDocument(name = "Untitled episode"): PodcastDocument {
  return {
    version: DOCUMENT_VERSION,
    name,
    tracks: [
      { id: newId("track"), name: "Host", kind: "voice", volume: 0, muted: false, solo: false },
      { id: newId("track"), name: "Guest", kind: "voice", volume: 0, muted: false, solo: false },
      { id: newId("track"), name: "Music", kind: "music", volume: 0, muted: false, solo: false },
    ],
    clips: [],
    assets: {},
    chapters: [],
    ducking: { ...DUCKING_DEFAULTS },
    master: { gain: 0, target: null, measured: null, channels: 2, mixKey: null },
    transcript: null,
  }
}

export const findClip = (doc: PodcastDocument, id: string) => doc.clips.find((clip) => clip.id === id)
export const findTrack = (doc: PodcastDocument, id: string) => doc.tracks.find((track) => track.id === id)
export const clipsOn = (doc: PodcastDocument, trackId: string) => doc.clips.filter((clip) => clip.trackId === trackId).sort((a, b) => a.start - b.start || a.id.localeCompare(b.id))

/** Where the episode ends: the end of its last clip. */
export const timelineEnd = (doc: PodcastDocument) => doc.clips.reduce((end, clip) => Math.max(end, clipEnd(clip)), 0)

/** Tracks heard in the mix: not muted, and soloed when anything is. */
export function audibleTrackIds(doc: PodcastDocument) {
  const soloing = doc.tracks.some((track) => track.solo)
  return new Set(doc.tracks.filter((track) => !track.muted && (!soloing || track.solo)).map((track) => track.id))
}

/** Asset ids the clips use, for packing and garbage-collecting stored media. */
export function usedAssets(doc: PodcastDocument) {
  return [...new Set(doc.clips.map((clip) => clip.assetId))].filter((id) => doc.assets[id])
}

/** Drops recordings no clip uses any more (after deleting the last clip of one). */
export function pruneAssets(doc: PodcastDocument): PodcastDocument {
  const used = new Set(doc.clips.map((clip) => clip.assetId))
  const unused = Object.keys(doc.assets).filter((id) => !used.has(id))
  if (!unused.length) return doc
  return { ...doc, assets: Object.fromEntries(Object.entries(doc.assets).filter(([id]) => used.has(id))) }
}

function replaceClips(doc: PodcastDocument, clips: Clip[]): PodcastDocument {
  return { ...doc, clips }
}

/** Fades fit inside the clip, together. */
function fitFades(clip: Clip): Clip {
  const fadeIn = clamp(onGrid(clip.fadeIn), 0, clip.duration)
  const fadeOut = clamp(onGrid(clip.fadeOut), 0, Math.max(0, clip.duration - fadeIn))
  return fadeIn === clip.fadeIn && fadeOut === clip.fadeOut ? clip : { ...clip, fadeIn, fadeOut }
}

/* ------------------------------------------------------------ tracks */

export function addTrack(doc: PodcastDocument, kind: TrackKind, name?: string): { doc: PodcastDocument; id: string } {
  if (doc.tracks.length >= MAX_TRACKS) return { doc, id: "" }
  const base = name ?? { voice: "Voice", music: "Music", sfx: "Sound effects" }[kind]
  const taken = new Set(doc.tracks.map((track) => track.name))
  let label = base
  for (let index = 2; taken.has(label); index++) label = `${base} ${index}`
  const id = newId("track")
  return { doc: { ...doc, tracks: [...doc.tracks, { id, name: label, kind, volume: 0, muted: false, solo: false }] }, id }
}

export function setTrack(doc: PodcastDocument, id: string, patch: Partial<Omit<Track, "id">>): PodcastDocument {
  return {
    ...doc,
    tracks: doc.tracks.map((track) => {
      if (track.id !== id) return track
      const next = { ...track, ...patch }
      next.volume = clamp(Number.isFinite(next.volume) ? next.volume : 0, TRACK_LIMITS.min, TRACK_LIMITS.max)
      next.name = next.name.slice(0, 60) || track.name
      return next
    }),
  }
}

/** Removes a track and its clips. The last track stays. */
export function removeTrack(doc: PodcastDocument, id: string): PodcastDocument {
  if (doc.tracks.length <= 1 || !findTrack(doc, id)) return doc
  return pruneAssets({ ...doc, tracks: doc.tracks.filter((track) => track.id !== id), clips: doc.clips.filter((clip) => clip.trackId !== id) })
}

/* ------------------------------------------------------------ clips */

export function addAsset(doc: PodcastDocument, id: string, info: AssetInfo): PodcastDocument {
  return { ...doc, assets: { ...doc.assets, [id]: info } }
}

/** A clip of a whole recording on a track, at `at` seconds or after the track's last clip. */
export function addClip(doc: PodcastDocument, trackId: string, assetId: string, at?: number): { doc: PodcastDocument; id: string } {
  const asset = doc.assets[assetId]
  if (!asset || !findTrack(doc, trackId) || doc.clips.length >= MAX_CLIPS) return { doc, id: "" }
  const start = onGrid(Math.max(0, at ?? clipsOn(doc, trackId).reduce((end, clip) => Math.max(end, clipEnd(clip)), 0)))
  const id = newId("clip")
  const clip: Clip = { id, trackId, assetId, start, offset: 0, duration: onGrid(asset.duration), gain: 0, fadeIn: 0, fadeOut: 0 }
  return { doc: replaceClips(doc, [...doc.clips, clip]), id }
}

export function setClip(doc: PodcastDocument, id: string, patch: Partial<Pick<Clip, "gain" | "fadeIn" | "fadeOut">>): PodcastDocument {
  return replaceClips(doc, doc.clips.map((clip) => {
    if (clip.id !== id) return clip
    const next = { ...clip, ...patch }
    next.gain = clamp(Number.isFinite(next.gain) ? Math.round(next.gain * 10) / 10 : 0, GAIN_LIMITS.min, GAIN_LIMITS.max)
    next.fadeIn = clamp(onGrid(Math.max(0, next.fadeIn || 0)), 0, next.duration)
    next.fadeOut = clamp(onGrid(Math.max(0, next.fadeOut || 0)), 0, next.duration)
    // Fades that would overlap give way to the one being changed.
    if (next.fadeIn + next.fadeOut > next.duration) {
      if (patch.fadeOut !== undefined && patch.fadeIn === undefined) next.fadeIn = onGrid(next.duration - next.fadeOut)
      else next.fadeOut = onGrid(next.duration - next.fadeIn)
    }
    return next
  }))
}

/** Moves a clip to `start` (not before 0), optionally onto another track. */
export function moveClip(doc: PodcastDocument, id: string, start: number, trackId?: string): PodcastDocument {
  const target = trackId && findTrack(doc, trackId) ? trackId : undefined
  return replaceClips(doc, doc.clips.map((clip) => (clip.id === id ? { ...clip, start: onGrid(Math.max(0, start)), trackId: target ?? clip.trackId } : clip)))
}

/**
 * Moves one edge of a clip to `time` on the timeline. The start can't go before the recording's beginning or the
 * timeline's, the end not past the recording's end; at least MIN_CLIP stays.
 */
export function trimClip(doc: PodcastDocument, id: string, edge: "start" | "end", time: number): PodcastDocument {
  return replaceClips(doc, doc.clips.map((clip) => {
    if (clip.id !== id) return clip
    const asset = doc.assets[clip.assetId]
    const sourceLength = asset ? asset.duration : clip.offset + clip.duration
    const end = clipEnd(clip)
    if (edge === "start") {
      const earliest = Math.max(clip.start - clip.offset, 0)
      const start = onGrid(clamp(time, earliest, end - MIN_CLIP))
      return fitFades({ ...clip, start, offset: onGrid(clip.offset + (start - clip.start)), duration: onGrid(end - start) })
    }
    const latest = clip.start + (sourceLength - clip.offset)
    const newEnd = onGrid(clamp(time, clip.start + MIN_CLIP, latest))
    return fitFades({ ...clip, duration: onGrid(newEnd - clip.start) })
  }))
}

/** Splits one clip at `time`; the right part gets a new id. Returns the ids made (none when `time` isn't inside). */
export function splitClip(doc: PodcastDocument, id: string, time: number): { doc: PodcastDocument; right: string | null } {
  const clip = findClip(doc, id)
  const at = onGrid(time)
  if (!clip || at - clip.start < MIN_CLIP || clipEnd(clip) - at < MIN_CLIP) return { doc, right: null }
  const left: Clip = fitFades({ ...clip, duration: onGrid(at - clip.start), fadeOut: 0 })
  const right: Clip = fitFades({ ...clip, id: newId("clip"), start: at, offset: onGrid(clip.offset + (at - clip.start)), duration: onGrid(clipEnd(clip) - at), fadeIn: 0 })
  const clips = doc.clips.flatMap((item) => (item.id === id ? [left, right] : [item]))
  return { doc: replaceClips(doc, clips), right: right.id }
}

/** Splits every clip under `time`, on the given tracks (all when none are given). */
export function splitAt(doc: PodcastDocument, time: number, trackIds?: string[]): PodcastDocument {
  const under = doc.clips.filter((clip) => (!trackIds || trackIds.includes(clip.trackId)) && clip.start < time && clipEnd(clip) > time)
  return under.reduce((next, clip) => splitClip(next, clip.id, time).doc, doc)
}

export function deleteClip(doc: PodcastDocument, id: string): PodcastDocument {
  if (!findClip(doc, id)) return doc
  return pruneAssets(replaceClips(doc, doc.clips.filter((clip) => clip.id !== id)))
}

/** Deletes a clip and closes the gap: everything later on its track moves left by the clip's length. */
export function rippleDelete(doc: PodcastDocument, id: string): PodcastDocument {
  const clip = findClip(doc, id)
  if (!clip) return doc
  const end = clipEnd(clip)
  const clips = doc.clips
    .filter((item) => item.id !== id)
    .map((item) => (item.trackId === clip.trackId && item.start >= end - 1e-9 ? { ...item, start: onGrid(Math.max(0, item.start - clip.duration)) } : item))
  return pruneAssets(replaceClips(doc, clips))
}

/** The next clip on the same track (starting at or after this one's start). */
export function nextClip(doc: PodcastDocument, id: string) {
  const clip = findClip(doc, id)
  if (!clip) return undefined
  const after = clipsOn(doc, clip.trackId).filter((item) => item.id !== id && item.start >= clip.start)
  return after[0]
}

/**
 * Overlaps a clip with the next one on its track by `seconds` (an equal-power crossfade, which the mix makes from
 * any overlap): the next clip and everything after it on the track move left. Capped at half the shorter clip.
 */
export function crossfadeWithNext(doc: PodcastDocument, id: string, seconds: number): PodcastDocument {
  const clip = findClip(doc, id)
  const next = nextClip(doc, id)
  if (!clip || !next) return doc
  const overlap = onGrid(clamp(seconds, 0, Math.min(clip.duration, next.duration) / 2))
  const shift = onGrid(clipEnd(clip) - overlap - next.start)
  const clips = doc.clips.map((item) => (item.trackId === clip.trackId && item.id !== clip.id && item.start >= next.start ? { ...item, start: onGrid(Math.max(0, item.start + shift)) } : item))
  return replaceClips(doc, clips)
}

/**
 * Cuts stretches of a clip (seconds of its recording, as silence detection finds them): the parts kept become
 * clips laid end to end, each with `joinFade` seconds of fade where they meet, and everything later on the track
 * moves left by what was cut. Returns the ids of the parts.
 */
export function cutFromClip(doc: PodcastDocument, id: string, cuts: { start: number; end: number }[], joinFade = 0.01): { doc: PodcastDocument; parts: string[] } {
  const clip = findClip(doc, id)
  if (!clip) return { doc, parts: [] }
  const from = clip.offset
  const to = clip.offset + clip.duration
  // Kept stretches of the recording, inside the clip.
  const sorted = cuts.map((cut) => ({ start: clamp(cut.start, from, to), end: clamp(cut.end, from, to) })).filter((cut) => cut.end > cut.start).sort((a, b) => a.start - b.start)
  const kept: { start: number; end: number }[] = []
  let cursor = from
  for (const cut of sorted) {
    if (cut.start > cursor) kept.push({ start: cursor, end: cut.start })
    cursor = Math.max(cursor, cut.end)
  }
  if (cursor < to) kept.push({ start: cursor, end: to })
  const pieces = kept.map((span) => ({ start: onGrid(span.start), end: onGrid(span.end) })).filter((span) => span.end - span.start >= MIN_CLIP / 2)
  if (!pieces.length || (pieces.length === 1 && pieces[0].start === onGrid(from) && pieces[0].end === onGrid(to))) return { doc, parts: [] }
  let at = clip.start
  const parts: Clip[] = pieces.map((span, index) => {
    const duration = onGrid(span.end - span.start)
    const part: Clip = fitFades({
      ...clip,
      id: index === 0 ? clip.id : newId("clip"),
      start: onGrid(at),
      offset: span.start,
      duration,
      fadeIn: index === 0 ? clip.fadeIn : Math.min(joinFade, duration / 2),
      fadeOut: index === pieces.length - 1 ? clip.fadeOut : Math.min(joinFade, duration / 2),
    })
    at += duration
    return part
  })
  const removed = onGrid(clip.duration - parts.reduce((sum, part) => sum + part.duration, 0))
  const end = clipEnd(clip)
  const clips = doc.clips.flatMap((item) => {
    if (item.id === id) return parts
    if (item.trackId === clip.trackId && item.start >= end - 1e-9) return [{ ...item, start: onGrid(Math.max(0, item.start - removed)) }]
    return [item]
  })
  return { doc: replaceClips(doc, clips), parts: parts.map((part) => part.id) }
}

/** Points a clip at another recording that holds exactly its part (noise reduction makes one). */
export function replaceClipAsset(doc: PodcastDocument, id: string, assetId: string, info: AssetInfo): PodcastDocument {
  const withAsset = addAsset(doc, assetId, info)
  const clips = withAsset.clips.map((clip) => (clip.id === id ? fitFades({ ...clip, assetId, offset: 0, duration: onGrid(Math.min(clip.duration, info.duration)) }) : clip))
  return pruneAssets(replaceClips(withAsset, clips))
}

/* ------------------------------------------------------------ episode settings */

export function setDucking(doc: PodcastDocument, patch: Partial<Ducking>): PodcastDocument {
  const next = { ...doc.ducking, ...patch }
  for (const key of Object.keys(DUCKING_LIMITS) as (keyof typeof DUCKING_LIMITS)[]) {
    const [min, max] = DUCKING_LIMITS[key]
    next[key] = clamp(Number.isFinite(next[key]) ? next[key] : DUCKING_DEFAULTS[key], min, max)
  }
  return { ...doc, ducking: next }
}

export function setMaster(doc: PodcastDocument, master: Master): PodcastDocument {
  return { ...doc, master: { ...master, gain: clamp(Math.round(master.gain * 100) / 100, -40, 40) } }
}

export function rename(doc: PodcastDocument, name: string): PodcastDocument {
  const clean = name.replace(/\s+/g, " ").trim().slice(0, 120)
  return clean && clean !== doc.name ? { ...doc, name: clean } : doc
}

/* ------------------------------------------------------------ the mix's identity */

/**
 * A short fingerprint of everything that changes what the mix sounds like (clips, tracks, ducking, recordings),
 * not the master level. A measurement or transcript made on one mix says so when the mix has changed since.
 */
export function mixKey(doc: PodcastDocument): string {
  const audible = audibleTrackIds(doc)
  const source = JSON.stringify([
    doc.clips.filter((clip) => audible.has(clip.trackId)).map((clip) => [clip.trackId, clip.assetId, clip.start, clip.offset, clip.duration, clip.gain, clip.fadeIn, clip.fadeOut]).sort(),
    doc.tracks.filter((track) => audible.has(track.id)).map((track) => [track.id, track.kind, track.volume]),
    doc.ducking,
  ])
  // FNV-1a, 32 bits twice with different seeds: plenty to tell two mixes apart.
  let a = 0x811c9dc5
  let b = 0x01000193 ^ source.length
  for (let index = 0; index < source.length; index++) {
    const code = source.charCodeAt(index)
    a = Math.imul(a ^ code, 0x01000193) >>> 0
    b = Math.imul(b ^ code, 0x5bd1e995) >>> 0
  }
  return `${a.toString(36)}${b.toString(36)}`
}

/** "My episode!" → "my-episode", for file names. */
export function fileStem(name: string) {
  return name.trim().toLowerCase().replace(/[^\p{L}\p{N}_-]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "episode"
}

/* ------------------------------------------------------------ snapping */

/** Times a dragged edge snaps to: 0, the playhead, chapters and every clip edge except the dragged clip's. */
export function snapTargets(doc: PodcastDocument, exclude: string | null, playhead: number) {
  const targets = [0, playhead, ...doc.chapters.map((chapter) => chapter.time)]
  for (const clip of doc.clips) if (clip.id !== exclude) targets.push(clip.start, clipEnd(clip))
  return targets
}

/** The nearest target within `tolerance` seconds, or the time itself. */
export function snap(time: number, targets: number[], tolerance: number) {
  let best = time
  let distance = tolerance
  for (const target of targets) {
    const gap = Math.abs(target - time)
    if (gap <= distance) {
      best = target
      distance = gap
    }
  }
  return best
}

/**
 * Snaps a moved clip by whichever of its edges is nearer a target, keeping its length. Returns the new start.
 */
export function snapMove(start: number, duration: number, targets: number[], tolerance: number) {
  const startSnap = snap(start, targets, tolerance)
  const endSnap = snap(start + duration, targets, tolerance)
  const startMoved = startSnap !== start
  const endMoved = endSnap !== start + duration
  if (startMoved && (!endMoved || Math.abs(startSnap - start) <= Math.abs(endSnap - (start + duration)))) return startSnap
  if (endMoved) return endSnap - duration
  return start
}

/** The same document with its recordings under new ids (`ids` maps old to new), so an opened project can't clash. */
export function remapAssets(doc: PodcastDocument, ids: Map<string, string>): PodcastDocument {
  const rename = (id: string) => ids.get(id) ?? id
  return {
    ...doc,
    assets: Object.fromEntries(Object.entries(doc.assets).map(([id, info]) => [rename(id), info])),
    clips: doc.clips.map((clip) => ({ ...clip, assetId: rename(clip.assetId) })),
  }
}
