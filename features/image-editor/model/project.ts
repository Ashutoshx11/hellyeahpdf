/**
 * Reading a document back from storage or a project file. Everything is checked and clamped, unknown fields
 * are dropped, and a broken file is refused with a reason instead of opening half a design.
 *
 * Project file format (`.hyimage`, see docs/image-editor.md): a ZIP with
 *   project.json      { "format": "hellyeah-image-editor", "version": 2, "document": EditorDocument }
 * Version 1 files (before crops) open as they are.
 *   assets/<assetId>  the original bytes of each image, typed by document.assets[assetId].type
 */

import {
  ADJUSTMENT_LIMITS,
  BLEND_MODES,
  DOCUMENT_VERSION,
  MAX_SIDE,
  NO_ADJUSTMENTS,
  clamp,
  clampSide,
  isHexColor,
  type Adjustments,
  type AssetInfo,
  type Background,
  type EditorDocument,
  type FontId,
  type Layer,
} from "./document.ts"
import { cleanCrop, isFullCrop } from "./crop.ts"
import { FONTS } from "./text.ts"

export const PROJECT_FORMAT = "hellyeah-image-editor"
export const PROJECT_EXTENSION = ".hyimage"
export const PROJECT_FILE = "project.json"
export const assetPath = (id: string) => `assets/${id}`

export class ProjectError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "ProjectError"
  }
}

type Json = Record<string, unknown>
const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value)
const finite = (value: unknown, fallback: number) => (typeof value === "number" && Number.isFinite(value) ? value : fallback)
const text = (value: unknown, fallback: string, max = 200) => (typeof value === "string" ? value.slice(0, max) : fallback)
const bool = (value: unknown, fallback: boolean) => (typeof value === "boolean" ? value : fallback)
const color = (value: unknown, fallback: string) => (isHexColor(value) ? value.toLowerCase() : fallback)
const ID = /^[a-z0-9-]{1,64}$/i
const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif", "image/bmp", "image/avif"])

/** Formats this editor opens: 1 (no crops) and 2. Both read the same way; a crop is simply absent in 1. */
export const PROJECT_VERSIONS = [1, DOCUMENT_VERSION]

export function serializeProject(doc: EditorDocument): string {
  return JSON.stringify({ format: PROJECT_FORMAT, version: DOCUMENT_VERSION, document: doc })
}

/** Reads project.json text; throws ProjectError when it isn't a project this version can open. */
export function parseProject(json: string): EditorDocument {
  let value: unknown
  try { value = JSON.parse(json) } catch { throw new ProjectError("This isn’t an Image Editor project: project.json isn’t valid JSON.") }
  if (!isObject(value) || value.format !== PROJECT_FORMAT) throw new ProjectError("This isn’t an Image Editor project.")
  if (!PROJECT_VERSIONS.includes(value.version as number)) {
    throw new ProjectError(typeof value.version === "number" && value.version > DOCUMENT_VERSION
      ? `This project was saved by a newer version of the editor (format ${value.version}).`
      : `This project’s format (${String(value.version)}) isn’t one this editor knows.`)
  }
  return parseDocument(value.document)
}

export function parseDocument(value: unknown): EditorDocument {
  if (!isObject(value)) throw new ProjectError("The project has no document.")
  const width = finite(value.width, NaN)
  const height = finite(value.height, NaN)
  if (!(width >= 1 && height >= 1 && width <= MAX_SIDE && height <= MAX_SIDE)) throw new ProjectError("The document size is missing or out of range.")

  const assets: Record<string, AssetInfo> = {}
  if (isObject(value.assets)) {
    for (const [id, info] of Object.entries(value.assets)) {
      if (!ID.test(id) || !isObject(info)) continue
      const type = text(info.type, "")
      if (!IMAGE_TYPES.has(type)) continue
      assets[id] = { name: text(info.name, "image"), type, width: clampSide(finite(info.width, 1)), height: clampSide(finite(info.height, 1)) }
    }
  }

  const background: Background = isObject(value.background) && value.background.kind === "color"
    ? { kind: "color", color: color(value.background.color, "#ffffff") }
    : { kind: "transparent" }

  const layers: Layer[] = []
  const seen = new Set<string>()
  for (const raw of Array.isArray(value.layers) ? value.layers : []) {
    const layer = parseLayer(raw, assets)
    if (!layer || seen.has(layer.id)) continue
    seen.add(layer.id)
    layers.push(layer)
  }
  if (Array.isArray(value.layers) && layers.length !== value.layers.length) throw new ProjectError("Some layers in this project are damaged or refer to images that are missing.")

  return { version: DOCUMENT_VERSION, name: text(value.name, "Untitled design", 120) || "Untitled design", width: clampSide(width), height: clampSide(height), background, layers, assets }
}

const BLENDS = new Set(BLEND_MODES.map((mode) => mode.value))
const FONT_IDS = new Set(FONTS.map((font) => font.id))
const LIMIT = MAX_SIDE * 4

function parseLayer(raw: unknown, assets: Record<string, AssetInfo>): Layer | null {
  if (!isObject(raw) || typeof raw.id !== "string" || !ID.test(raw.id)) return null
  const base = {
    id: raw.id,
    name: text(raw.name, "Layer", 120) || "Layer",
    visible: bool(raw.visible, true),
    locked: bool(raw.locked, false),
    opacity: clamp(finite(raw.opacity, 1), 0, 1),
    blend: BLENDS.has(raw.blend as never) ? (raw.blend as Layer["blend"]) : "normal",
    x: clamp(finite(raw.x, 0), -LIMIT, LIMIT),
    y: clamp(finite(raw.y, 0), -LIMIT, LIMIT),
    width: clamp(finite(raw.width, 1), 1, LIMIT),
    height: clamp(finite(raw.height, 1), 1, LIMIT),
    rotation: clamp(finite(raw.rotation, 0), -360, 360),
    flipX: bool(raw.flipX, false),
    flipY: bool(raw.flipY, false),
  }
  if (raw.type === "image") {
    if (typeof raw.assetId !== "string" || !assets[raw.assetId]) return null
    const source = isObject(raw.adjustments) ? raw.adjustments : {}
    const adjustments = Object.fromEntries((Object.keys(NO_ADJUSTMENTS) as (keyof Adjustments)[]).map((key) => [key, clamp(finite(source[key], NO_ADJUSTMENTS[key]), ADJUSTMENT_LIMITS[key].min, ADJUSTMENT_LIMITS[key].max)])) as Adjustments
    const asset = assets[raw.assetId]
    const crop = isObject(raw.crop) ? cleanCrop(raw.crop, asset) : null
    return { ...base, type: "image", assetId: raw.assetId, adjustments, ...(crop && !isFullCrop(crop, asset) ? { crop } : {}) }
  }
  if (raw.type === "text") {
    return {
      ...base,
      type: "text",
      text: text(raw.text, "", 20_000),
      font: FONT_IDS.has(raw.font as FontId) ? (raw.font as FontId) : "sans",
      fontSize: clamp(finite(raw.fontSize, 48), 1, 2000),
      fontWeight: raw.fontWeight === 400 ? 400 : 700,
      color: color(raw.color, "#111111"),
      align: raw.align === "left" || raw.align === "right" ? raw.align : "center",
      lineHeight: clamp(finite(raw.lineHeight, 1.2), 0.5, 4),
    }
  }
  if (raw.type === "shape") {
    const shape = raw.shape === "ellipse" || raw.shape === "line" ? raw.shape : raw.shape === "rect" ? "rect" : null
    if (!shape) return null
    return {
      ...base,
      type: "shape",
      shape,
      fill: raw.fill === null ? null : color(raw.fill, "#3b82f6"),
      stroke: raw.stroke === null ? null : color(raw.stroke, "#111111"),
      strokeWidth: clamp(finite(raw.strokeWidth, 4), 0, 1000),
      radius: clamp(finite(raw.radius, 0), 0, LIMIT),
    }
  }
  return null
}

/** Image ids the document uses, for packing and garbage-collecting stored images. */
export function usedAssets(doc: EditorDocument) {
  return [...new Set(doc.layers.flatMap((layer) => (layer.type === "image" ? [layer.assetId] : [])))]
}

/** "My design" → "my-design", for file names. */
export function fileStem(name: string) {
  return name.trim().replace(/[^\p{L}\p{N}_-]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "design"
}
