/**
 * Reading a project back from autosave or a `.hyscreen` file. Every field is checked; a damaged project is refused
 * with the reason, never opened half-way. Format (docs/screen-recorder.md): a ZIP with
 *   project.json   { "format": "hellyeah-screen-recorder", "version": 2, "project": ScreenProject }
 *   media/<id>     each recording, image and music file, typed by its entry in project.sources, project.clips,
 *                  project.images or project.music
 * Version 1 files (one take, no music or split screen) open as they are.
 */

import {
  ASPECTS, CAMERA_POSITIONS, defaultStick, DOCUMENT_VERSION, isHexColor, MAX_RAMP, MAX_SPEED, MAX_ZOOM, MIN_SPEED, MIN_ZOOM, PROJECT_FORMAT, RESOLUTIONS,
  type Annotation, type Background, type ClickMark, type ImageAsset, type Range, type ScreenProject, type Source, type SourceKind, type SpeedRegion, type Style, type Word, type ZoomRegion,
} from "./project.ts"
import { cleanCursor, DEFAULT_CURSOR } from "./cursor.ts"
import { parseLook } from "./look.ts"
import { MAX_SPEED_RAMP } from "./ramps.ts"
import { cleanCaptionLook, type CaptionLook, type CaptionTranslation } from "./captions-style.ts"
import { DEFAULT_DUCKING, MAX_DUCK, MAX_FADE as MAX_MUSIC_FADE, type Music } from "./music.ts"
import type { LayoutRegion } from "./split.ts"
import { MAX_FADE, MAX_TITLE, MIN_TITLE, totalSpan, type Clip, type Transition } from "./takes.ts"
import type { TitleCard } from "./titles.ts"

export class ProjectError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "ProjectError"
  }
}

type Json = Record<string, unknown>
const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value)
const ID = /^[a-z0-9-]{1,64}$/i
const LONG = 24 * 3600
const MEDIA_TYPE: Record<SourceKind | "image", RegExp> = {
  screen: /^video\/(mp4|webm|quicktime|x-matroska)(;.*)?$/,
  camera: /^video\/(mp4|webm|quicktime|x-matroska)(;.*)?$/,
  mic: /^(audio|video)\/(mp4|webm|ogg|mpeg|wav|x-wav|aac)(;.*)?$/,
  image: /^image\/(png|jpeg|webp|gif|avif|svg\+xml)$/,
}
const MUSIC_TYPE = /^(audio|video)\/(mpeg|mp3|mp4|x-m4a|aac|wav|x-wav|wave|ogg|webm|flac|x-flac)(;.*)?$/
const VERSIONS = [1, DOCUMENT_VERSION]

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
function oneOf<T extends string | number>(value: unknown, options: readonly T[], what: string): T {
  if (!options.includes(value as T)) throw new ProjectError(`${what} isn’t one the editor knows.`)
  return value as T
}
function id(value: unknown, what: string, ids: Set<string>) {
  if (typeof value !== "string" || !ID.test(value) || ids.has(value)) throw new ProjectError(`${what} has a missing or repeated id.`)
  ids.add(value)
  return value
}
function list(value: unknown, what: string, max = 2000) {
  if (!Array.isArray(value) || value.length > max) throw new ProjectError(`${what} is missing.`)
  return value
}

export function serializeProject(doc: ScreenProject): string {
  return JSON.stringify({ format: PROJECT_FORMAT, version: DOCUMENT_VERSION, project: doc })
}

/** Reads project.json text; throws ProjectError with the reason when it can't be opened. */
export function parseProject(json: string): ScreenProject {
  let value: unknown
  try { value = JSON.parse(json) } catch { throw new ProjectError("This isn’t a Demo Recorder project: project.json isn’t valid JSON.") }
  if (!isObject(value) || value.format !== PROJECT_FORMAT) throw new ProjectError("This isn’t a Demo Recorder project.")
  if (!VERSIONS.includes(value.version as number)) throw new ProjectError(`This project was saved by another version of the Demo Recorder (format ${String(value.version)}).`)
  return parseDocument(value.project)
}

export function parseDocument(value: unknown): ScreenProject {
  if (!isObject(value) || !isObject(value.sources) || !isObject(value.images)) throw new ProjectError("The project is empty or damaged.")
  const ids = new Set<string>()
  const source = (kind: SourceKind) => (value.sources as Json)[kind] === null ? null : parseSource((value.sources as Json)[kind], kind, ids)
  const sources = { screen: source("screen"), camera: source("camera"), mic: source("mic") }
  const images: Record<string, ImageAsset> = {}
  for (const [key, raw] of Object.entries(value.images)) images[key] = parseImage(key, raw, ids)
  // Takes after the first bring their own files; the first take's are `sources` again.
  const clips = value.clips === undefined ? undefined : parseClips(value.clips, sources, ids)
  const length = clips?.length ? totalSpan(clips) : sources.screen?.duration ?? 0
  if (!isObject(value.trim)) throw new ProjectError("The trim is missing.")
  const trim = { start: number(value.trim.start, 0, length, "The trim start"), end: number(value.trim.end, 0, length + 0.01, "The trim end") }
  if (trim.end < trim.start) throw new ProjectError("The trim ends before it starts.")
  const range = (raw: unknown, what: string): Range => {
    if (!isObject(raw)) throw new ProjectError(`${what} is damaged.`)
    const start = number(raw.start, 0, LONG, `${what}’s start`)
    const end = number(raw.end, start, LONG, `${what}’s end`)
    return { id: id(raw.id, what, ids), start, end }
  }
  const cuts = list(value.cuts, "The cut list").map((raw, index) => range(raw, `Cut ${index + 1}`))
  const speeds: SpeedRegion[] = list(value.speeds, "The speed list").map((raw, index) => {
    const ramp = (raw as Json).ramp
    return {
      ...range(raw, `Speed change ${index + 1}`),
      speed: number((raw as Json).speed, MIN_SPEED, MAX_SPEED, `Speed change ${index + 1}’s speed`),
      ...(ramp === undefined || ramp === 0 ? {} : { ramp: number(ramp, 0, MAX_SPEED_RAMP, `Speed change ${index + 1}’s ramp`) }),
    }
  })
  const zooms: ZoomRegion[] = list(value.zooms, "The zoom list").map((raw, index) => {
    const what = `Zoom ${index + 1}`
    const item = raw as Json
    return {
      ...range(raw, what),
      scale: number(item.scale, MIN_ZOOM, MAX_ZOOM, `${what}’s depth`),
      x: number(item.x, 0, 1, `${what}’s position`), y: number(item.y, 0, 1, `${what}’s position`),
      easing: oneOf(item.easing, ["smooth", "snappy", "linear"] as const, `${what}’s easing`),
      ramp: number(item.ramp, 0.05, MAX_RAMP, `${what}’s transition`),
    }
  })
  const annotations = list(value.annotations, "The annotation list").map((raw, index) => parseAnnotation(raw, `Annotation ${index + 1}`, range, images))
  const cameraHidden = list(value.cameraHidden, "The camera list").map((raw, index) => range(raw, `Hidden camera ${index + 1}`))
  const clicks: ClickMark[] = value.clicks === undefined ? [] : list(value.clicks, "The click list", 5000).map((raw, index) => {
    const what = `Click ${index + 1}`
    const item = raw as Json
    return { ...range(raw, what), x: number(item.x, 0, 1, `${what}’s position`), y: number(item.y, 0, 1, `${what}’s position`) }
  })
  const cameraLayouts: LayoutRegion[] = value.cameraLayouts === undefined ? [] : list(value.cameraLayouts, "The layout list").map((raw, index) => ({ ...range(raw, `Split screen ${index + 1}`), layout: oneOf((raw as Json).layout, ["side", "stack"] as const, `Split screen ${index + 1}’s layout`) }))
  return {
    version: DOCUMENT_VERSION,
    name: string(value.name, 120, "The project name") || "My demo",
    sources, images, trim, cuts, speeds, zooms, annotations, cameraHidden,
    style: parseStyle(value.style, images),
    transcript: value.transcript === null || value.transcript === undefined ? null : parseTranscript(value.transcript),
    // Fields added in version 2 are only there when the project has them, so version 1 projects read back unchanged.
    ...(clips?.length ? { clips } : {}),
    ...(value.music === undefined ? {} : { music: value.music === null ? null : parseMusic(value.music, ids) }),
    ...(value.cameraLayouts === undefined ? {} : { cameraLayouts }),
    ...(value.clicks === undefined ? {} : { clicks }),
    ...(typeof value.libraryId === "string" && ID.test(value.libraryId) ? { libraryId: value.libraryId } : {}),
  }
}

function parseTransition(raw: unknown, what: string): Transition {
  if (!isObject(raw)) throw new ProjectError(`${what}’s transition is damaged.`)
  const kind = oneOf(raw.kind, ["cut", "fade"] as const, `${what}’s transition`)
  return { kind, duration: kind === "cut" ? 0 : number(raw.duration, 0.1, MAX_FADE, `${what}’s crossfade`) }
}

function parseTitle(raw: unknown, what: string): TitleCard {
  if (!isObject(raw) || !isObject(raw.background)) throw new ProjectError(`${what} is damaged.`)
  const background = raw.background.kind === "solid" ? { kind: "solid" as const, color: color(raw.background.color, `${what}’s background`) } : raw.background.kind === "look" ? { kind: "look" as const } : null
  if (!background) throw new ProjectError(`${what}’s background is damaged.`)
  return {
    role: oneOf(raw.role, ["intro", "section", "outro"] as const, `${what}’s kind`),
    title: string(raw.title, 200, `${what}’s title`),
    subtitle: string(raw.subtitle, 300, `${what}’s subtitle`),
    background,
    color: color(raw.color, `${what}’s text colour`),
    align: oneOf(raw.align, ["center", "left"] as const, `${what}’s alignment`),
    animation: oneOf(raw.animation, ["fade", "rise", "zoom", "type", "wipe"] as const, `${what}’s animation`),
  }
}

function parseClips(raw: unknown, first: ScreenProject["sources"], ids: Set<string>): Clip[] {
  const clips = list(raw, "The clip list", 500).map((item, index): Clip => {
    const what = `Clip ${index + 1}`
    if (!isObject(item)) throw new ProjectError(`${what} is damaged.`)
    const clipId = id(item.id, what, ids)
    const transition = parseTransition(item.transition, what)
    if (item.kind === "title") return { id: clipId, kind: "title", duration: number(item.duration, MIN_TITLE, MAX_TITLE, `${what}’s length`), card: parseTitle(item.card, what), transition }
    if (item.kind !== "take" || !isObject(item.sources)) throw new ProjectError(`${what} is of an unknown kind.`)
    const raws = item.sources
    // The first take's files are already read (as `sources`); every other take's are new.
    const source = (kind: SourceKind) => {
      const value = raws[kind]
      if (value === null || value === undefined) return null
      const known = isObject(value) && [first.screen, first.camera, first.mic].find((entry) => entry?.id === value.id && entry?.kind === kind)
      return known || parseSource(value, kind, ids)
    }
    const screen = source("screen")
    if (!screen) throw new ProjectError(`${what} has no screen recording.`)
    const start = number(item.in, 0, screen.duration, `${what}’s trim`)
    return {
      id: clipId, kind: "take", name: string(item.name, 260, `${what}’s name`), transition,
      sources: { screen, camera: source("camera"), mic: source("mic") },
      in: start, out: number(item.out, start, screen.duration + 0.01, `${what}’s trim`),
    }
  })
  if (clips.length && !clips.some((clip) => clip.kind === "take" && clip.sources.screen.id === first.screen?.id)) throw new ProjectError("The project’s first take is missing from its clips.")
  return clips
}

function parseMusic(raw: unknown, ids: Set<string>): Music {
  if (!isObject(raw) || !isObject(raw.file) || !isObject(raw.duck)) throw new ProjectError("The music is damaged.")
  const file = raw.file
  const name = string(file.name, 260, "The music’s name")
  const type = string(file.type, 100, `The type of “${name}”`)
  if (!MUSIC_TYPE.test(type)) throw new ProjectError(`“${name}” isn’t a sound file the Demo Recorder takes.`)
  const duck = raw.duck
  return {
    file: { id: id(file.id, `“${name}”`, ids), name, type, size: number(file.size, 0, 4 * 1024 ** 3, `The size of “${name}”`), duration: number(file.duration, 0.05, LONG, `The length of “${name}”`) },
    volume: number(raw.volume, 0, 2, "The music’s volume"),
    fadeIn: number(raw.fadeIn, 0, MAX_MUSIC_FADE, "The music’s fade in"),
    fadeOut: number(raw.fadeOut, 0, MAX_MUSIC_FADE, "The music’s fade out"),
    loop: boolean(raw.loop, "Whether the music loops"),
    duck: {
      on: boolean(duck.on, "Whether the music ducks"),
      amount: number(duck.amount ?? DEFAULT_DUCKING.amount, 0, MAX_DUCK, "How much the music ducks"),
      attack: number(duck.attack ?? DEFAULT_DUCKING.attack, 0.02, 3, "The ducking’s attack"),
      release: number(duck.release ?? DEFAULT_DUCKING.release, 0.02, 5, "The ducking’s release"),
    },
  }
}

function parseSource(raw: unknown, kind: SourceKind, ids: Set<string>): Source {
  if (!isObject(raw) || raw.kind !== kind) throw new ProjectError(`The ${kind} recording is damaged.`)
  const name = string(raw.name, 260, `The ${kind} recording’s name`)
  const type = string(raw.type, 100, `The type of “${name}”`)
  if (!MEDIA_TYPE[kind].test(type)) throw new ProjectError(`“${name}” has a type (${type}) the Demo Recorder doesn’t take.`)
  const audioOnly = kind === "mic"
  return {
    id: id(raw.id, `“${name}”`, ids), kind, name, type,
    size: number(raw.size, 0, 64 * 1024 ** 3, `The size of “${name}”`),
    duration: number(raw.duration, 0.01, LONG, `The length of “${name}”`),
    width: number(raw.width, audioOnly ? 0 : 1, 16384, `The width of “${name}”`),
    height: number(raw.height, audioOnly ? 0 : 1, 16384, `The height of “${name}”`),
    hasAudio: boolean(raw.hasAudio, `Whether “${name}” has sound`),
    offset: number(raw.offset, -60, 60, `When “${name}” started`),
  }
}

function parseImage(key: string, raw: unknown, ids: Set<string>): ImageAsset {
  if (!isObject(raw) || raw.id !== key) throw new ProjectError("An image in the project has a damaged id.")
  const name = string(raw.name, 260, "An image’s name")
  const type = string(raw.type, 100, `The type of “${name}”`)
  if (!MEDIA_TYPE.image.test(type)) throw new ProjectError(`“${name}” isn’t an image the editor takes.`)
  return { id: id(raw.id, `“${name}”`, ids), name, type, size: number(raw.size, 0, 256 * 1024 ** 2, `The size of “${name}”`), width: number(raw.width, 1, 16384, `The width of “${name}”`), height: number(raw.height, 1, 16384, `The height of “${name}”`) }
}

function parseAnnotation(raw: unknown, what: string, range: (raw: unknown, what: string) => Range, images: Record<string, ImageAsset>): Annotation {
  if (!isObject(raw)) throw new ProjectError(`${what} is damaged.`)
  const base = range(raw, what)
  const x = number(raw.x, -1, 2, `${what}’s position`)
  const y = number(raw.y, -1, 2, `${what}’s position`)
  // Projects saved before notes could stick to the screen get each kind's default.
  const stick = (kind: Annotation["kind"]) => (raw.stick === undefined ? defaultStick(kind) : boolean(raw.stick, `Whether ${what.toLowerCase()} sticks to the screen`))
  if (raw.kind === "text") {
    return {
      ...base, kind: "text", x, y, stick: stick("text"),
      text: string(raw.text, 500, `${what}’s text`), size: number(raw.size, 0.01, 0.4, `${what}’s size`), color: color(raw.color, `${what}’s colour`),
      bold: boolean(raw.bold, `${what}’s weight`), box: boolean(raw.box, `${what}’s backdrop`),
      animation: oneOf(raw.animation, ["none", "fade", "pop", "slide", "type"] as const, `${what}’s animation`),
    }
  }
  if (raw.kind === "arrow") {
    return { ...base, kind: "arrow", x, y, stick: stick("arrow"), x2: number(raw.x2, -1, 2, `${what}’s end`), y2: number(raw.y2, -1, 2, `${what}’s end`), color: color(raw.color, `${what}’s colour`), width: number(raw.width, 1, 40, `${what}’s width`) }
  }
  if (raw.kind === "image") {
    if (typeof raw.assetId !== "string" || !images[raw.assetId]) throw new ProjectError(`${what} uses an image that isn’t in the project.`)
    return { ...base, kind: "image", assetId: raw.assetId, x, y, stick: stick("image"), width: number(raw.width, 0.02, 1, `${what}’s width`) }
  }
  throw new ProjectError(`${what} is of an unknown kind.`)
}

function parseBackground(raw: unknown, images: Record<string, ImageAsset>): Background {
  if (!isObject(raw)) throw new ProjectError("The background is missing.")
  if (raw.kind === "wallpaper") return { kind: "wallpaper", id: string(raw.id, 40, "The wallpaper") }
  if (raw.kind === "solid") return { kind: "solid", color: color(raw.color, "The background") }
  if (raw.kind === "gradient") return { kind: "gradient", from: color(raw.from, "The gradient"), to: color(raw.to, "The gradient"), angle: number(raw.angle, 0, 360, "The gradient’s angle") }
  if (raw.kind === "image" && typeof raw.assetId === "string" && images[raw.assetId]) return { kind: "image", assetId: raw.assetId }
  throw new ProjectError("The background is damaged.")
}

function parseStyle(raw: unknown, images: Record<string, ImageAsset>): Style {
  if (!isObject(raw) || !isObject(raw.camera) || !isObject(raw.captions) || !isObject(raw.captions.style)) throw new ProjectError("The project’s look is missing.")
  const camera = raw.camera
  const caption = raw.captions.style
  return {
    background: parseBackground(raw.background, images),
    padding: number(raw.padding, 0, 30, "The padding"),
    radius: number(raw.radius, 0, 120, "The corner radius"),
    shadow: oneOf(raw.shadow, ["none", "light", "medium", "strong"] as const, "The shadow"),
    inset: number(raw.inset, 0, 20, "The inset"),
    aspect: oneOf(raw.aspect, Object.keys(ASPECTS) as (keyof typeof ASPECTS)[], "The aspect ratio"),
    resolution: oneOf(raw.resolution, RESOLUTIONS, "The resolution"),
    camera: {
      visible: boolean(camera.visible, "Whether the camera shows"),
      position: oneOf(camera.position, CAMERA_POSITIONS, "The camera position"),
      size: number(camera.size, 8, 50, "The camera size"),
      shape: oneOf(camera.shape, ["circle", "rounded"] as const, "The camera shape"),
      roundness: number(camera.roundness, 0, 50, "The camera roundness"),
      mirror: boolean(camera.mirror, "The camera mirror"),
      border: number(camera.border, 0, 24, "The camera border"),
      borderColor: color(camera.borderColor, "The camera border"),
    },
    captions: {
      burn: boolean(raw.captions.burn, "Whether captions are burned in"),
      style: {
        fontSize: number(caption.fontSize, 0.02, 0.15, "The caption size"),
        color: color(caption.color, "The caption colour"),
        background: boolean(caption.background, "The caption backdrop"),
        position: oneOf(caption.position, ["bottom", "top"] as const, "The caption position"),
      },
      ...(raw.captions.look === undefined ? {} : { look: parseCaptionLook(raw.captions.look) }),
    },
    motionBlur: boolean(raw.motionBlur, "Motion blur"),
    screenVolume: number(raw.screenVolume, 0, 2, "The recording’s volume"),
    micVolume: number(raw.micVolume, 0, 2, "The microphone’s volume"),
    ...lookField(raw.look),
    ...(raw.cursor === undefined ? {} : { cursor: cleanCursor(raw.cursor) ?? DEFAULT_CURSOR }),
  }
}

/** The look (frame, 3D camera, crop, key) is optional: projects saved before it open without one. */
function lookField(raw: unknown) {
  try {
    const look = parseLook(raw)
    return look ? { look } : {}
  } catch (error) {
    throw new ProjectError(error instanceof Error ? error.message : "The look is damaged.")
  }
}

function parseTranscript(raw: unknown) {
  if (!isObject(raw)) throw new ProjectError("The transcript is damaged.")
  const words: Word[] = list(raw.words, "The transcript’s words", 200_000).map((item, index) => {
    if (!isObject(item)) throw new ProjectError(`Word ${index + 1} is damaged.`)
    const start = number(item.start, -60, LONG, `Word ${index + 1}’s time`)
    return { start, end: number(item.end, start, LONG, `Word ${index + 1}’s time`), text: string(item.text, 200, `Word ${index + 1}`), phrase: number(item.phrase, 0, 1e6, `Word ${index + 1}’s phrase`) }
  })
  return {
    words, language: string(raw.language, 20, "The transcript’s language"), model: string(raw.model, 80, "The transcript’s model"), source: oneOf(raw.source, ["mic", "screen"] as const, "The transcript’s audio"),
    ...(raw.translation === undefined ? {} : { translation: parseTranslation(raw.translation) }),
  }
}

function parseCaptionLook(raw: unknown): CaptionLook {
  if (!isObject(raw)) throw new ProjectError("The caption look is damaged.")
  return cleanCaptionLook(raw as Partial<CaptionLook>)
}

function parseTranslation(raw: unknown): CaptionTranslation {
  if (!isObject(raw)) throw new ProjectError("The caption translation is damaged.")
  const cues = list(raw.cues, "The translated captions", 50_000).map((item, index) => {
    if (!isObject(item)) throw new ProjectError(`Translated caption ${index + 1} is damaged.`)
    const start = number(item.start, 0, LONG, `Translated caption ${index + 1}’s start`)
    return { start, end: number(item.end, start, LONG, `Translated caption ${index + 1}’s end`), text: string(item.text, 2000, `Translated caption ${index + 1}`) }
  })
  return { language: string(raw.language, 20, "The translation’s language"), model: string(raw.model, 80, "The translation’s model"), cues, show: boolean(raw.show, "Whether the translation shows") }
}
