/**
 * The look of the finished video beyond the basic style: a frame around the recording (a browser window, a laptop,
 * a monitor), the 3D camera, a precise crop of the captured area and a green-screen key on the camera. Stored as
 * `style.look`, optional: projects saved before it existed open with DEFAULT_LOOK, which draws exactly as before.
 * Plain data and maths, no DOM, and no imports from the rest of the model (project.ts imports this file's types).
 */

export type LookFrame = "none" | "browser-light" | "browser-dark" | "laptop" | "monitor"
export type FrameFinish = "graphite" | "silver"
/** Off; two fixed angles; or an eye that circles the screen (see model/camera3d.ts). */
export type Camera3DPreset = "off" | "left" | "right" | "orbit"
/** The whole video, or only while zoomed in (the tilt eases in and out with each zoom). */
export type Camera3DScope = "video" | "zooms"
export type Camera3D = { preset: Camera3DPreset; scope: Camera3DScope; strength: number }
/** Fractions of the recording, before the inset. */
export type Crop = { x: number; y: number; width: number; height: number }
/** Green-screen key on the camera. Tolerance and softness are 0–100. */
export type Chroma = { enabled: boolean; color: string; tolerance: number; softness: number }

export type Look = {
  frame: LookFrame
  finish: FrameFinish
  /** What a browser frame's address bar shows. */
  address: string
  camera3d: Camera3D
  crop: Crop
  chroma: Chroma
}

export const LOOK_FRAMES: { id: LookFrame; label: string }[] = [
  { id: "none", label: "None" },
  { id: "browser-light", label: "Browser" },
  { id: "browser-dark", label: "Dark browser" },
  { id: "laptop", label: "Laptop" },
  { id: "monitor", label: "Monitor" },
]

export const FULL_CROP: Crop = { x: 0, y: 0, width: 1, height: 1 }
/** The smallest crop, as a fraction of each side. */
export const MIN_CROP = 0.05
export const DEFAULT_ADDRESS = "yourproduct.com"

export const DEFAULT_LOOK: Look = {
  frame: "none",
  finish: "graphite",
  address: DEFAULT_ADDRESS,
  camera3d: { preset: "off", scope: "video", strength: 100 },
  crop: FULL_CROP,
  chroma: { enabled: false, color: "#00b140", tolerance: 30, softness: 20 },
}

export const lookOf = (style: { look?: Look }): Look => style.look ?? DEFAULT_LOOK

const within = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
const round = (value: number) => Math.round(value * 10000) / 10000

/** Whether the screen goes through the frame/3D renderer (render/frame.ts) instead of the plain rounded one. */
export const framed = (look: Look) => look.frame !== "none" || (look.camera3d.preset !== "off" && look.camera3d.strength > 0)

/* -------------------------------------------------------------------- crop */

export const isFullCrop = (crop: Crop) => crop.x <= 0 && crop.y <= 0 && crop.width >= 1 && crop.height >= 1

/** A crop kept inside the recording and at least MIN_CROP on each side. */
export function normalizeCrop(crop: Crop): Crop {
  const width = within(Number.isFinite(crop.width) ? crop.width : 1, MIN_CROP, 1)
  const height = within(Number.isFinite(crop.height) ? crop.height : 1, MIN_CROP, 1)
  const x = within(Number.isFinite(crop.x) ? crop.x : 0, 0, 1 - width)
  const y = within(Number.isFinite(crop.y) ? crop.y : 0, 0, 1 - height)
  return { x: round(x), y: round(y), width: round(width), height: round(height) }
}

export type Rect = { x: number; y: number; width: number; height: number }

/** The crop in the recording's pixels, rounded to whole pixels. */
export function cropToPixels(crop: Crop, width: number, height: number): Rect {
  const x = Math.round(crop.x * width)
  const y = Math.round(crop.y * height)
  return { x, y, width: Math.round((crop.x + crop.width) * width) - x, height: Math.round((crop.y + crop.height) * height) - y }
}

/** Pixel fields back to a crop (clamped to the recording). */
export function cropFromPixels(rect: Rect, width: number, height: number): Crop {
  const w = Math.max(1, width)
  const h = Math.max(1, height)
  return normalizeCrop({ x: rect.x / w, y: rect.y / h, width: rect.width / w, height: rect.height / h })
}

/** The part of the recording shown: the crop, then the style's inset (percent cut off every edge of the crop). */
export function sourceRect(crop: Crop, inset: number, width: number, height: number): Rect {
  const box = normalizeCrop(crop)
  const cut = within(inset, 0, 20) / 100
  const x = box.x * width
  const y = box.y * height
  const w = box.width * width
  const h = box.height * height
  return { x: x + w * cut, y: y + h * cut, width: w * (1 - 2 * cut), height: h * (1 - 2 * cut) }
}

export type CropHandle = "move" | "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw"
export const CROP_HANDLES: Exclude<CropHandle, "move">[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"]

/**
 * A crop after dragging `handle` by (dx, dy), fractions of the recording, from where it was when the drag started.
 * Edges stop at the recording's edges and MIN_CROP from the opposite edge; moving keeps the size.
 */
export function dragCrop(start: Crop, handle: CropHandle, dx: number, dy: number): Crop {
  const from = normalizeCrop(start)
  if (handle === "move") {
    return normalizeCrop({ ...from, x: within(from.x + dx, 0, 1 - from.width), y: within(from.y + dy, 0, 1 - from.height) })
  }
  let left = from.x
  let top = from.y
  let right = from.x + from.width
  let bottom = from.y + from.height
  if (handle.includes("w")) left = within(left + dx, 0, right - MIN_CROP)
  if (handle.includes("e")) right = within(right + dx, left + MIN_CROP, 1)
  if (handle.includes("n")) top = within(top + dy, 0, bottom - MIN_CROP)
  if (handle.includes("s")) bottom = within(bottom + dy, top + MIN_CROP, 1)
  return normalizeCrop({ x: left, y: top, width: right - left, height: bottom - top })
}

/* -------------------------------------------------------------- validation */

type Json = Record<string, unknown>
const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value)
const HEX = /^#[0-9a-f]{6}$/i

function num(value: unknown, min: number, max: number, what: string) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) throw new Error(`${what} is missing or out of range.`)
  return value
}
function pick<T extends string>(value: unknown, options: readonly T[], what: string): T {
  if (!options.includes(value as T)) throw new Error(`${what} isn’t one the editor knows.`)
  return value as T
}

/** Reads a saved look; undefined for projects saved before looks existed. Throws an Error with the reason. */
export function parseLook(raw: unknown): Look | undefined {
  if (raw === undefined) return undefined
  if (!isObject(raw) || !isObject(raw.camera3d) || !isObject(raw.crop) || !isObject(raw.chroma)) throw new Error("The look is damaged.")
  const crop = raw.crop
  const chroma = raw.chroma
  if (typeof raw.address !== "string" || raw.address.length > 200) throw new Error("The browser address is too long.")
  if (typeof chroma.enabled !== "boolean" || typeof chroma.color !== "string" || !HEX.test(chroma.color)) throw new Error("The green-screen key is damaged.")
  return {
    frame: pick(raw.frame, LOOK_FRAMES.map((item) => item.id), "The frame"),
    finish: pick(raw.finish, ["graphite", "silver"] as const, "The frame’s finish"),
    address: raw.address,
    camera3d: {
      preset: pick(raw.camera3d.preset, ["off", "left", "right", "orbit"] as const, "The 3D camera"),
      scope: pick(raw.camera3d.scope, ["video", "zooms"] as const, "When the 3D camera applies"),
      strength: num(raw.camera3d.strength, 0, 100, "The 3D camera’s strength"),
    },
    crop: normalizeCrop({ x: num(crop.x, 0, 1, "The crop"), y: num(crop.y, 0, 1, "The crop"), width: num(crop.width, MIN_CROP, 1, "The crop"), height: num(crop.height, MIN_CROP, 1, "The crop") }),
    chroma: {
      enabled: chroma.enabled,
      color: chroma.color.toLowerCase(),
      tolerance: num(chroma.tolerance, 0, 100, "The key’s tolerance"),
      softness: num(chroma.softness, 0, 100, "The key’s softness"),
    },
  }
}
