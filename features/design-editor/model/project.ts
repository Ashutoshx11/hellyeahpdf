/**
 * Design projects: `.hydesign` files are a ZIP with `project.json` (the document below) and `assets/<id>` for each
 * picture. The same parser reads the autosaved copy. Anything damaged, from a newer version or edited by hand is
 * refused with a reason, or (for a value out of range) brought back into range, never trusted as it is.
 */

import { FRAME_IDS } from "./frames.ts"
import { isCodeThemeId, isLanguage } from "./code.ts"
import {
  arrowBox, clamp, clampSide, DEFAULT_CODE, DEFAULT_EFFECTS, DEFAULT_LOOK, DESIGN_VERSION, MAX_SHOTS,
  type AssetInfo, type Background, type CodeCard, type DesignDocument, type Effects, type HeroLook, type Layer, type Rect, type Shot,
} from "./document.ts"
import { isMotionId, MOTION_LIMITS } from "./motion.ts"
import { isGradientId, isHex } from "./palette.ts"
import { isFontId } from "./text.ts"
import { isWallpaperId } from "../../../lib/graphics/wallpapers.ts"

export const PROJECT_FORMAT = "hellyeah-design"
export const PROJECT_EXTENSION = ".hydesign"
export const assetPath = (id: string) => `assets/${id}`

export class ProjectError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "ProjectError"
  }
}

export function serializeProject(doc: DesignDocument): string {
  return JSON.stringify({ format: PROJECT_FORMAT, version: DESIGN_VERSION, document: doc })
}

export function parseProject(json: string): DesignDocument {
  let raw: unknown
  try {
    raw = JSON.parse(json)
  } catch {
    throw new ProjectError("This project file is damaged: its project.json isn’t valid JSON.")
  }
  const value = raw as { format?: unknown; version?: unknown; document?: unknown }
  if (!value || typeof value !== "object" || value.format !== PROJECT_FORMAT) throw new ProjectError("This file isn’t a Screenshot Editor project.")
  if (typeof value.version !== "number" || value.version > DESIGN_VERSION) throw new ProjectError("This project was made by a newer version of HellYeah. Reload the page to update, then open it again.")
  return parseDocument(value.document)
}

type Obj = Record<string, unknown>
const isObj = (value: unknown): value is Obj => Boolean(value) && typeof value === "object" && !Array.isArray(value)
const num = (value: unknown, min: number, max: number, fallback: number) => (typeof value === "number" && Number.isFinite(value) ? clamp(value, min, max) : fallback)
const str = (value: unknown, fallback: string, max = 2000) => (typeof value === "string" ? value.slice(0, max) : fallback)
const pick = <T>(value: unknown, allowed: readonly T[], fallback: T) => (allowed.includes(value as T) ? (value as T) : fallback)
const bool = (value: unknown, fallback: boolean) => (typeof value === "boolean" ? value : fallback)
const color = (value: unknown, fallback: string) => (isHex(value) ? value : fallback)
const optionalColor = (value: unknown) => (isHex(value) ? value : null)
const ID = /^[a-z0-9-]{1,64}$/i
const id = (value: unknown) => (typeof value === "string" && ID.test(value) ? value : null)
const COORD = 20_000

function rect(value: unknown): Rect | null {
  if (!isObj(value)) return null
  const r = { x: num(value.x, 0, 100_000, 0), y: num(value.y, 0, 100_000, 0), width: num(value.width, 1, 100_000, 1), height: num(value.height, 1, 100_000, 1) }
  return r
}

function parseAssets(value: unknown): Record<string, AssetInfo> {
  if (!isObj(value)) return {}
  const assets: Record<string, AssetInfo> = {}
  for (const [key, info] of Object.entries(value)) {
    if (!id(key) || !isObj(info)) continue
    const type = str(info.type, "", 100)
    if (!/^image\/[a-z0-9.+-]+$/i.test(type)) throw new ProjectError("A picture in this project has a type that isn’t an image.")
    assets[key] = { name: str(info.name, "Image", 200), type, width: num(info.width, 1, 50_000, 1), height: num(info.height, 1, 50_000, 1) }
  }
  return assets
}

function parseBackground(value: unknown, assets: Record<string, AssetInfo>): Background {
  if (!isObj(value)) return { kind: "wallpaper", id: "horizon" }
  switch (value.kind) {
    case "wallpaper": return { kind: "wallpaper", id: typeof value.id === "string" && isWallpaperId(value.id) ? value.id : "horizon" }
    case "gradient": return { kind: "gradient", id: isGradientId(value.id) ? (value.id as string) : "dusk" }
    case "solid": return { kind: "solid", color: color(value.color, "#f5f4f1") }
    case "transparent": return { kind: "transparent" }
    case "image": {
      const assetId = id(value.assetId)
      if (assetId && assets[assetId]) return { kind: "image", assetId, blur: num(value.blur, 0, 20, 0) }
      return { kind: "gradient", id: "dusk" }
    }
    default: return { kind: "wallpaper", id: "horizon" }
  }
}

function parseEffects(value: unknown): Effects {
  const v = isObj(value) ? value : {}
  return { grain: num(v.grain, 0, 100, DEFAULT_EFFECTS.grain), pattern: pick(v.pattern, ["none", "dots", "grid", "lines"] as const, "none"), patternOpacity: num(v.patternOpacity, 0, 100, DEFAULT_EFFECTS.patternOpacity) }
}

function parseLook(value: unknown): HeroLook {
  const v = isObj(value) ? value : {}
  const tilt = isObj(v.tilt) ? v.tilt : {}
  return {
    frame: pick(v.frame, FRAME_IDS, DEFAULT_LOOK.frame),
    finish: pick(v.finish, ["graphite", "silver"] as const, DEFAULT_LOOK.finish),
    padding: num(v.padding, 0, 40, DEFAULT_LOOK.padding),
    radius: num(v.radius, 0, 12, DEFAULT_LOOK.radius),
    shadow: num(v.shadow, 0, 100, DEFAULT_LOOK.shadow),
    tilt: { x: num(tilt.x, -60, 60, 0), y: num(tilt.y, -60, 60, 0), z: num(tilt.z, -45, 45, 0) },
    arrangement: pick(v.arrangement, ["row", "fan", "stack"] as const, DEFAULT_LOOK.arrangement),
    gap: num(v.gap, 0, 15, DEFAULT_LOOK.gap),
    scale: num(v.scale, 20, 300, DEFAULT_LOOK.scale),
    offsetX: num(v.offsetX, -100, 100, 0),
    offsetY: num(v.offsetY, -100, 100, 0),
    edge: num(v.edge, 0, 100, 0),
    edgeTone: pick(v.edgeTone, ["light", "dark"] as const, DEFAULT_LOOK.edgeTone),
    border: num(v.border, 0, 20, DEFAULT_LOOK.border),
  }
}

function parseCode(value: unknown): CodeCard {
  const v = isObj(value) ? value : {}
  return {
    code: str(v.code, DEFAULT_CODE.code, 20_000),
    language: isLanguage(v.language) ? v.language : DEFAULT_CODE.language,
    theme: isCodeThemeId(v.theme) ? (v.theme as string) : DEFAULT_CODE.theme,
    title: str(v.title, "", 120),
    fontSize: num(v.fontSize, 10, 64, DEFAULT_CODE.fontSize),
    lineNumbers: bool(v.lineNumbers, false),
    chrome: pick(v.chrome, ["dots", "none"] as const, "dots"),
  }
}

function parseShots(value: unknown, assets: Record<string, AssetInfo>): Shot[] {
  if (!Array.isArray(value)) return []
  const shots: Shot[] = []
  for (const item of value.slice(0, MAX_SHOTS)) {
    if (!isObj(item)) continue
    const shotId = id(item.id)
    const assetId = id(item.assetId)
    if (!shotId || !assetId || !assets[assetId]) continue
    const info = assets[assetId]
    let crop = rect(item.crop)
    if (crop) {
      // A crop must stay inside the picture.
      const x = clamp(Math.round(crop.x), 0, info.width - 1)
      const y = clamp(Math.round(crop.y), 0, info.height - 1)
      crop = { x, y, width: clamp(Math.round(crop.width), 1, info.width - x), height: clamp(Math.round(crop.height), 1, info.height - y) }
    }
    shots.push({ id: shotId, assetId, address: str(item.address, "", 120), crop })
  }
  return shots
}

function parseLayer(value: unknown, assets: Record<string, AssetInfo>): Layer | null {
  if (!isObj(value)) return null
  const layerId = id(value.id)
  if (!layerId) return null
  const base = {
    id: layerId,
    name: str(value.name, "Layer", 80),
    x: num(value.x, -COORD, COORD, 0),
    y: num(value.y, -COORD, COORD, 0),
    width: num(value.width, 1, COORD, 100),
    height: num(value.height, 1, COORD, 100),
    rotation: num(value.rotation, -360, 360, 0),
    opacity: num(value.opacity, 0, 1, 1),
    hidden: bool(value.hidden, false),
    locked: bool(value.locked, false),
  }
  switch (value.type) {
    case "text":
      return {
        ...base, type: "text", text: str(value.text, "", 5000), font: isFontId(value.font) ? value.font : "inter", size: num(value.size, 4, 1000, 48),
        weight: num(value.weight, 100, 900, 700), color: color(value.color, "#ffffff"), align: pick(value.align, ["left", "center", "right"] as const, "center"),
        lineHeight: num(value.lineHeight, 0.7, 3, 1.15), tracking: num(value.tracking, -100, 400, 0), shadow: bool(value.shadow, false), fill: optionalColor(value.fill),
      }
    case "image": {
      const assetId = id(value.assetId)
      if (!assetId || !assets[assetId]) return null
      return { ...base, type: "image", assetId, radius: num(value.radius, 0, 2000, 0), shadow: num(value.shadow, 0, 100, 0) }
    }
    case "shape":
      return {
        ...base, type: "shape", shape: pick(value.shape, ["rect", "ellipse"] as const, "rect"), fill: optionalColor(value.fill), stroke: optionalColor(value.stroke),
        strokeWidth: num(value.strokeWidth, 0, 200, 4), radius: num(value.radius, 0, 2000, 0),
      }
    case "highlight":
      return { ...base, type: "highlight", color: color(value.color, "#facc15") }
    case "redact":
      return { ...base, type: "redact", mode: pick(value.mode, ["blur", "pixelate"] as const, "blur"), amount: num(value.amount, 1, 100, 50) }
    case "arrow": {
      const from = isObj(value.from) ? { x: num(value.from.x, -COORD, COORD, 0), y: num(value.from.y, -COORD, COORD, 0) } : { x: 0, y: 0 }
      const to = isObj(value.to) ? { x: num(value.to.x, -COORD, COORD, 100), y: num(value.to.y, -COORD, COORD, 100) } : { x: 100, y: 100 }
      return arrowBox({
        ...base, type: "arrow", from, to, bend: num(value.bend, -1, 1, 0), color: color(value.color, "#ef4444"), strokeWidth: num(value.strokeWidth, 1, 100, 6),
        heads: pick(value.heads, ["end", "both", "none"] as const, "end"),
      })
    }
    default:
      return null
  }
}

/** Reads a document (from a project file or the autosave), or throws ProjectError. */
export function parseDocument(raw: unknown): DesignDocument {
  if (!isObj(raw)) throw new ProjectError("This project file is damaged: it has no design in it.")
  if (typeof raw.version === "number" && raw.version > DESIGN_VERSION) throw new ProjectError("This project was made by a newer version of HellYeah. Reload the page to update, then open it again.")
  const assets = parseAssets(raw.assets)
  const layers = Array.isArray(raw.layers) ? raw.layers.slice(0, 500).map((layer) => parseLayer(layer, assets)).filter((layer): layer is Layer => layer !== null) : []
  const seen = new Set<string>()
  const unique = layers.filter((layer) => (seen.has(layer.id) ? false : (seen.add(layer.id), true)))
  const motion = isObj(raw.motion) ? raw.motion : {}
  return {
    version: DESIGN_VERSION,
    name: str(raw.name, "Untitled design", 120).trim() || "Untitled design",
    width: clampSide(num(raw.width, 1, 100_000, 1600)),
    height: clampSide(num(raw.height, 1, 100_000, 900)),
    preset: str(raw.preset, "custom", 40),
    background: parseBackground(raw.background, assets),
    effects: parseEffects(raw.effects),
    hero: pick(raw.hero, ["shots", "code", "none"] as const, "shots"),
    shots: parseShots(raw.shots, assets),
    look: parseLook(raw.look),
    code: parseCode(raw.code),
    layers: unique,
    motion: { preset: isMotionId(motion.preset) ? (motion.preset as string) : "none", duration: num(motion.duration, MOTION_LIMITS.min, MOTION_LIMITS.max, 3) },
    assets,
  }
}

/** A file name stem from a design name. */
export function fileStem(name: string) {
  return name.trim().replace(/[\\/:*?"<>|]+/g, "").replace(/\s+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "design"
}
