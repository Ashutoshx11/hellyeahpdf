/**
 * Reading a podcast back from autosave or a project file. Structure is checked strictly: a clip on a track or a
 * recording that isn't there, a clip that plays past the end of its recording, duplicate ids or a value that isn't
 * a number refuse the file with a reason, instead of opening half an episode. Settings out of range are clamped.
 *
 * Project file format (`.hypodcast`, see docs/podcast-editor.md): a ZIP with
 *   project.json      { "format": "hellyeah-podcast-editor", "version": 1, "document": PodcastDocument }
 *   media/<assetId>   the bytes of each recording, typed by document.assets[assetId].type, document.assets[assetId].bytes long
 */

import type { Cue } from "../../../lib/speech/model/cues.ts"

import {
  clamp,
  DOCUMENT_VERSION,
  DUCKING_DEFAULTS,
  DUCKING_LIMITS,
  GAIN_LIMITS,
  MAX_CHAPTERS,
  MAX_CLIPS,
  MAX_TRACKS,
  MIN_CLIP,
  onGrid,
  TRACK_LIMITS,
  usedAssets,
  type AssetInfo,
  type Chapter,
  type Clip,
  type Ducking,
  type Master,
  type PodcastDocument,
  type Track,
  type TrackKind,
  type Transcript,
} from "./document.ts"

export const PROJECT_FORMAT = "hellyeah-podcast-editor"
export const PROJECT_EXTENSION = ".hypodcast"
export const mediaPath = (id: string) => `media/${id}`

export class ProjectError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "ProjectError"
  }
}

type Json = Record<string, unknown>
const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value)
const ID = /^[a-z0-9-]{1,64}$/i
/** Seconds a recording's stated length may differ from what its clips need (rounding). */
const SLACK = 0.002
/** An episode up to 24 hours. */
const MAX_TIME = 24 * 3600

const text = (value: unknown, fallback: string, max = 200) => (typeof value === "string" ? value.replace(/[\u0000-\u001f]/g, " ").slice(0, max) : fallback)
const bool = (value: unknown, fallback: boolean) => (typeof value === "boolean" ? value : fallback)

function number(value: unknown, what: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new ProjectError(`This project is damaged: ${what} isn’t a number.`)
  return value
}

const optionalNumber = (value: unknown, fallback: number) => (typeof value === "number" && Number.isFinite(value) ? value : fallback)

export function serializeProject(doc: PodcastDocument): string {
  return JSON.stringify({ format: PROJECT_FORMAT, version: DOCUMENT_VERSION, document: doc })
}

/** Reads project.json text; throws ProjectError when it isn't a podcast project this version can open. */
export function parseProject(json: string): PodcastDocument {
  let value: unknown
  try { value = JSON.parse(json) } catch { throw new ProjectError("This isn’t a Podcast Editor project: project.json isn’t valid JSON.") }
  if (!isObject(value) || value.format !== PROJECT_FORMAT) throw new ProjectError("This isn’t a Podcast Editor project.")
  if (value.version !== DOCUMENT_VERSION) throw new ProjectError(`This project was saved by a newer version of the editor (format ${String(value.version)}).`)
  return parseDocument(value.document)
}

const KINDS = new Set<TrackKind>(["voice", "music", "sfx"])

export function parseDocument(value: unknown): PodcastDocument {
  if (!isObject(value)) throw new ProjectError("This project is damaged: it has no document.")
  if (!Array.isArray(value.tracks) || !value.tracks.length) throw new ProjectError("This project is damaged: it has no tracks.")
  if (value.tracks.length > MAX_TRACKS) throw new ProjectError(`This project has more than ${MAX_TRACKS} tracks.`)
  if (!Array.isArray(value.clips)) throw new ProjectError("This project is damaged: its clip list is missing.")
  if (value.clips.length > MAX_CLIPS) throw new ProjectError(`This project has more than ${MAX_CLIPS} clips.`)
  if (!isObject(value.assets)) throw new ProjectError("This project is damaged: its list of recordings is missing.")

  const ids = new Set<string>()
  const claim = (id: unknown, what: string) => {
    if (typeof id !== "string" || !ID.test(id)) throw new ProjectError(`This project is damaged: a ${what} has no valid id.`)
    if (ids.has(id)) throw new ProjectError(`This project is damaged: two items share the id “${id}”.`)
    ids.add(id)
    return id
  }

  const tracks: Track[] = value.tracks.map((raw) => {
    if (!isObject(raw)) throw new ProjectError("This project is damaged: a track isn’t readable.")
    const id = claim(raw.id, "track")
    if (!KINDS.has(raw.kind as TrackKind)) throw new ProjectError(`This project is damaged: track “${text(raw.name, id)}” has an unknown kind.`)
    return {
      id,
      name: text(raw.name, "Track", 60) || "Track",
      kind: raw.kind as TrackKind,
      volume: clamp(optionalNumber(raw.volume, 0), TRACK_LIMITS.min, TRACK_LIMITS.max),
      muted: bool(raw.muted, false),
      solo: bool(raw.solo, false),
    }
  })

  const assets: Record<string, AssetInfo> = {}
  for (const [id, raw] of Object.entries(value.assets)) {
    claim(id, "recording")
    if (!isObject(raw)) throw new ProjectError("This project is damaged: a recording’s details aren’t readable.")
    const duration = number(raw.duration, "a recording’s length")
    const bytes = number(raw.bytes, "a recording’s size")
    if (duration <= 0 || duration > MAX_TIME) throw new ProjectError(`This project is damaged: recording “${text(raw.name, id)}” has an impossible length.`)
    if (bytes <= 0 || !Number.isInteger(bytes)) throw new ProjectError(`This project is damaged: recording “${text(raw.name, id)}” has an impossible size.`)
    assets[id] = {
      name: text(raw.name, "recording", 200) || "recording",
      type: text(raw.type, "application/octet-stream", 100) || "application/octet-stream",
      duration,
      channels: clamp(Math.round(optionalNumber(raw.channels, 2)), 1, 2),
      bytes,
      origin: raw.origin === "denoised" ? "denoised" : "import",
    }
  }

  const trackIds = new Set(tracks.map((track) => track.id))
  const clips: Clip[] = value.clips.map((raw) => {
    if (!isObject(raw)) throw new ProjectError("This project is damaged: a clip isn’t readable.")
    const id = claim(raw.id, "clip")
    if (typeof raw.trackId !== "string" || !trackIds.has(raw.trackId)) throw new ProjectError("This project is damaged: a clip is on a track that isn’t there.")
    if (typeof raw.assetId !== "string" || !assets[raw.assetId]) throw new ProjectError("This project is damaged: a clip plays a recording that isn’t in the project.")
    const start = number(raw.start, "a clip’s start")
    const offset = number(raw.offset, "a clip’s offset")
    const duration = number(raw.duration, "a clip’s length")
    const asset = assets[raw.assetId]
    if (start < 0 || start > MAX_TIME || offset < 0 || duration < MIN_CLIP / 2) throw new ProjectError(`This project is damaged: a clip of “${asset.name}” has impossible times.`)
    if (offset + duration > asset.duration + SLACK) throw new ProjectError(`This project is damaged: a clip plays past the end of “${asset.name}”.`)
    const fadeIn = clamp(optionalNumber(raw.fadeIn, 0), 0, duration)
    return {
      id,
      trackId: raw.trackId,
      assetId: raw.assetId,
      start: onGrid(start),
      offset: onGrid(offset),
      duration: onGrid(duration),
      gain: clamp(optionalNumber(raw.gain, 0), GAIN_LIMITS.min, GAIN_LIMITS.max),
      fadeIn,
      fadeOut: clamp(optionalNumber(raw.fadeOut, 0), 0, duration - fadeIn),
    }
  })

  const chapters: Chapter[] = (Array.isArray(value.chapters) ? value.chapters : []).slice(0, MAX_CHAPTERS).flatMap((raw) => {
    if (!isObject(raw) || typeof raw.id !== "string" || !ID.test(raw.id) || ids.has(raw.id)) return []
    const time = optionalNumber(raw.time, NaN)
    if (!(time >= 0 && time <= MAX_TIME)) return []
    ids.add(raw.id)
    return [{ id: raw.id, time: onGrid(time), title: text(raw.title, "Chapter", 200).trim() || "Chapter" }]
  }).sort((a, b) => a.time - b.time)

  const rawDucking = isObject(value.ducking) ? value.ducking : {}
  const ducking = { enabled: bool(rawDucking.enabled, false) } as Ducking
  for (const key of Object.keys(DUCKING_LIMITS) as (keyof typeof DUCKING_LIMITS)[]) {
    const [min, max] = DUCKING_LIMITS[key]
    ducking[key] = clamp(optionalNumber(rawDucking[key], DUCKING_DEFAULTS[key]), min, max)
  }

  const rawMaster = isObject(value.master) ? value.master : {}
  const master: Master = {
    gain: clamp(optionalNumber(rawMaster.gain, 0), -40, 40),
    target: typeof rawMaster.target === "number" && Number.isFinite(rawMaster.target) ? clamp(rawMaster.target, -40, 0) : null,
    measured: typeof rawMaster.measured === "number" && Number.isFinite(rawMaster.measured) ? rawMaster.measured : null,
    channels: rawMaster.channels === 1 ? 1 : 2,
    mixKey: typeof rawMaster.mixKey === "string" ? rawMaster.mixKey.slice(0, 64) : null,
  }

  const doc: PodcastDocument = {
    version: DOCUMENT_VERSION,
    name: text(value.name, "Untitled episode", 120).trim() || "Untitled episode",
    tracks,
    clips,
    assets,
    chapters,
    ducking,
    master,
    transcript: parseTranscript(value.transcript),
  }
  // Recordings no clip plays are dropped, as the editor does.
  const used = new Set(usedAssets(doc))
  doc.assets = Object.fromEntries(Object.entries(assets).filter(([id]) => used.has(id)))
  return doc
}

function parseTranscript(value: unknown): Transcript | null {
  if (!isObject(value) || !Array.isArray(value.cues)) return null
  const cues: Cue[] = value.cues.flatMap((raw) => {
    if (!isObject(raw)) return []
    const start = optionalNumber(raw.start, NaN)
    const end = optionalNumber(raw.end, NaN)
    if (!(start >= 0 && end > start && end <= MAX_TIME)) return []
    return [{ start, end, text: text(raw.text, "", 2000) }]
  }).slice(0, 20_000)
  return { cues, language: text(value.language, "", 20), model: text(value.model, "", 60), mixKey: text(value.mixKey, "", 64) }
}
