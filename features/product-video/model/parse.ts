/**
 * Reading Launch Video and Animated Typography documents back from autosave or a project file. Everything is
 * checked and clamped, so a damaged or hand-edited file opens as far as it can rather than breaking the editor; a
 * file that isn't a project at all is refused with a reason.
 */

import { EASING_OPTIONS, type EasingId } from "../../../lib/motion/easing.ts"
import {
  ASPECT_IDS, CAMERA_MOVES, FONT_IDS, GRADIENT_IDS, LAUNCH_VERSION, SCENE_KINDS, TRANSITIONS, TYPE_SIZES, TYPE_VERSION,
  type Background, type Brand, type LaunchProject, type MediaAsset, type Music, type Scene, type TextAnimation, type TypeLine, type TypographyProject,
} from "../../../lib/motion/project.ts"
import { TEXT_PRESETS } from "../../../lib/motion/text-animations.ts"
import type { FrameId } from "../../../lib/graphics/device-frames.ts"
import { MAX_SCENE, MIN_SCENE } from "../../../lib/motion/timing.ts"
import { makeId } from "./templates.ts"

export class ProjectError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "ProjectError"
  }
}

type Raw = Record<string, unknown>
const isObject = (value: unknown): value is Raw => typeof value === "object" && value !== null && !Array.isArray(value)
const text = (value: unknown, fallback = "", max = 400) => (typeof value === "string" ? value.slice(0, max) : fallback)
const number = (value: unknown, fallback: number, min: number, max: number) => (typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback)
const oneOf = <T extends string>(value: unknown, options: readonly T[], fallback: T): T => (options.includes(value as T) ? (value as T) : fallback)
const color = (value: unknown, fallback: string) => (typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : fallback)

const FRAMES: FrameId[] = ["phone", "tablet", "laptop", "monitor", "browser-light", "browser-dark", "card"]
const EASINGS = EASING_OPTIONS.map((option) => option.id) as EasingId[]
const PRESETS = TEXT_PRESETS.map((preset) => preset.id)

function parseMedia(raw: unknown): Record<string, MediaAsset> {
  const media: Record<string, MediaAsset> = {}
  if (!isObject(raw)) return media
  for (const value of Object.values(raw)) {
    if (!isObject(value) || typeof value.id !== "string" || !value.id) continue
    media[value.id] = {
      id: value.id, name: text(value.name, "media", 200), type: text(value.type, "application/octet-stream", 100), size: number(value.size, 0, 0, 1e11),
      kind: oneOf(value.kind, ["image", "video", "audio"] as const, "image"), width: number(value.width, 1, 1, 20000), height: number(value.height, 1, 1, 20000), duration: number(value.duration, 0, 0, 36000),
    }
  }
  return media
}

const mediaRef = (value: unknown, media: Record<string, MediaAsset>) => (typeof value === "string" && media[value] ? value : null)

function parseAnimation(raw: unknown, fallback: TextAnimation): TextAnimation {
  if (!isObject(raw)) return fallback
  return { preset: oneOf(raw.preset, PRESETS, fallback.preset), delay: number(raw.delay, fallback.delay, 0, 10), duration: number(raw.duration, fallback.duration, 0, 10), easing: oneOf(raw.easing, EASINGS, fallback.easing) }
}

function parseBackground(raw: unknown, media: Record<string, MediaAsset>): Background {
  const value = isObject(raw) ? raw : {}
  return {
    kind: oneOf(value.kind, ["gradient", "solid", "image", "transparent"] as const, "gradient"),
    gradient: oneOf(value.gradient, GRADIENT_IDS, "graphite"),
    color: color(value.color, "#0b0c10"),
    imageId: mediaRef(value.imageId, media),
    shade: number(value.shade, 0.45, 0, 0.8),
    glow: typeof value.glow === "boolean" ? value.glow : true,
  }
}

function parseBrand(raw: unknown, media: Record<string, MediaAsset>): Brand {
  const value = isObject(raw) ? raw : {}
  return {
    accent: color(value.accent, "#7c6cff"), font: oneOf(value.font, FONT_IDS, "system"), logoId: mediaRef(value.logoId, media),
    logoCorner: value.logoCorner === true, theme: oneOf(value.theme, ["light", "dark"] as const, "dark"),
  }
}

function parseScene(raw: unknown, media: Record<string, MediaAsset>): Scene | null {
  if (!isObject(raw)) return null
  const kind = oneOf(raw.kind, SCENE_KINDS.map((item) => item.id), "title")
  if (raw.kind !== kind) return null
  const base = {
    id: typeof raw.id === "string" && raw.id ? raw.id.slice(0, 64) : makeId(),
    duration: number(raw.duration, 4, MIN_SCENE, MAX_SCENE),
    transition: oneOf(raw.transition, TRANSITIONS.map((item) => item.id), "fade"),
    text: parseAnimation(raw.text, { preset: kind === "stat" ? "counter" : "rise", delay: 0.15, duration: 1, easing: "out" }),
  }
  switch (kind) {
    case "title": return { ...base, kind, eyebrow: text(raw.eyebrow, "", 60), title: text(raw.title, "", 140), subtitle: text(raw.subtitle, "", 240) }
    case "feature": return {
      ...base, kind, headline: text(raw.headline, "", 140), subtitle: text(raw.subtitle, "", 240), mediaId: mediaRef(raw.mediaId, media),
      frame: oneOf(raw.frame, FRAMES, "browser-dark"), camera: oneOf(raw.camera, CAMERA_MOVES.map((item) => item.id), "tilt"),
      layout: oneOf(raw.layout, ["left", "right", "center"] as const, "left"), address: text(raw.address, "", 120),
    }
    case "grid": return {
      ...base, kind, headline: text(raw.headline, "", 140),
      items: (Array.isArray(raw.items) ? raw.items : []).filter(isObject).slice(0, 4).map((item) => ({ title: text(item.title, "", 60), text: text(item.text, "", 140) })),
    }
    case "quote": return { ...base, kind, quote: text(raw.quote, "", 280), author: text(raw.author, "", 80), role: text(raw.role, "", 100) }
    case "stat": return { ...base, kind, value: text(raw.value, "", 24), label: text(raw.label, "", 100), caption: text(raw.caption, "", 200) }
    case "outro": return { ...base, kind, title: text(raw.title, "", 140), cta: text(raw.cta, "", 40), url: text(raw.url, "", 80) }
  }
}

function parseMusic(raw: unknown, media: Record<string, MediaAsset>): Music | null {
  if (!isObject(raw)) return null
  const assetId = mediaRef(raw.assetId, media)
  if (!assetId) return null
  return { assetId, name: text(raw.name, "Music", 200), offset: number(raw.offset, 0, 0, 3600), volume: number(raw.volume, 0.8, 0, 1), fadeIn: number(raw.fadeIn, 0.5, 0, 10), fadeOut: number(raw.fadeOut, 2, 0, 10) }
}

export function parseLaunch(raw: unknown): LaunchProject {
  if (!isObject(raw) || raw.kind !== "launch") throw new ProjectError("This isn’t a Launch Video project.")
  if (typeof raw.version === "number" && raw.version > LAUNCH_VERSION) throw new ProjectError("This project was made by a newer version of HellYeah. Reload the page to update, then open it again.")
  const media = parseMedia(raw.media)
  const scenes = (Array.isArray(raw.scenes) ? raw.scenes : []).slice(0, 40).map((scene) => parseScene(scene, media)).filter((scene): scene is Scene => scene !== null)
  return {
    version: LAUNCH_VERSION, kind: "launch", name: text(raw.name, "Launch video", 120) || "Launch video", template: text(raw.template, "keynote", 40),
    aspect: oneOf(raw.aspect, ASPECT_IDS, "16:9"), brand: parseBrand(raw.brand, media), background: parseBackground(raw.background, media),
    transitionLength: number(raw.transitionLength, 0.7, 0.2, 2), scenes, music: parseMusic(raw.music, media), media,
  }
}

function parseLine(raw: unknown): TypeLine | null {
  if (!isObject(raw)) return null
  const animation = parseAnimation(raw.animation, { preset: "rise", delay: 0, duration: 1, easing: "out" })
  const start = number(raw.start, 0, 0, 120)
  const end = raw.end === null || raw.end === undefined ? null : number(raw.end, start + 1, start + 0.2, 180)
  return {
    id: typeof raw.id === "string" && raw.id ? raw.id.slice(0, 64) : makeId(), text: text(raw.text, "", 160), start, end,
    animation: { preset: animation.preset, duration: animation.duration, easing: animation.easing },
    size: oneOf(raw.size, Object.keys(TYPE_SIZES) as (keyof typeof TYPE_SIZES)[], "l"), tone: oneOf(raw.tone, ["text", "accent", "muted"] as const, "text"), weight: number(raw.weight, 700, 300, 900),
  }
}

export function parseTypography(raw: unknown): TypographyProject {
  if (!isObject(raw) || raw.kind !== "typography") throw new ProjectError("This isn’t an Animated Typography project.")
  if (typeof raw.version === "number" && raw.version > TYPE_VERSION) throw new ProjectError("This project was made by a newer version of HellYeah. Reload the page to update, then open it again.")
  const media = parseMedia(raw.media)
  const brand = parseBrand(raw.brand, media)
  return {
    version: TYPE_VERSION, kind: "typography", name: text(raw.name, "Animated type", 120) || "Animated type", aspect: oneOf(raw.aspect, ASPECT_IDS, "16:9"),
    duration: number(raw.duration, 5, 1, 60), align: oneOf(raw.align, ["left", "center"] as const, "center"),
    brand: { accent: brand.accent, font: brand.font, theme: brand.theme }, textColor: raw.textColor === "" ? "" : color(raw.textColor, ""),
    background: parseBackground(raw.background, media), media,
    lines: (Array.isArray(raw.lines) ? raw.lines : []).slice(0, 8).map(parseLine).filter((line): line is TypeLine => line !== null),
  }
}

export const serialize = (doc: LaunchProject | TypographyProject) => JSON.stringify(doc)

export const PROJECT_EXTENSION = ".hylaunch"
