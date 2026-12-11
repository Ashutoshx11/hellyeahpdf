/**
 * The Screen Recorder's document: the takes it was recorded from (screen, camera and microphone, each its own
 * file so they stay editable), the edits made on the timeline (trim, cuts, speed, zooms, annotations, camera
 * on/off) and the look of the finished frame. Plain data, no DOM: the preview, the export worker and the unit
 * tests all read it.
 *
 * Every time on the timeline is in seconds of the screen recording ("source time"). Cuts and speed only change
 * how source time maps to the finished video ("program time"); see model/timeline.ts.
 */

import type { CaptionStyle } from "../../../lib/media/model/captions.ts"
import { DEFAULT_WALLPAPER } from "../../../lib/graphics/wallpapers.ts"
import type { Look } from "./look.ts"
import type { CaptionLook, CaptionTranslation } from "./captions-types.ts"
import type { Clip, LayoutRegion, Music, Range, Source } from "./pieces.ts"

/** 2: several takes and title cards (`clips`), background music, split-screen stretches. Version 1 files still open. */
export const DOCUMENT_VERSION = 2
export const PROJECT_FORMAT = "hellyeah-screen-recorder"
export const PROJECT_EXTENSION = ".hyscreen"

export type { Source, SourceKind } from "./pieces.ts"

export type ImageAsset = { id: string; name: string; type: string; size: number; width: number; height: number }

export type { Range } from "./pieces.ts"
/** `ramp`: seconds over which the rate eases into and out of this speed (model/ramps.ts); absent or 0 jumps. */
export type SpeedRegion = Range & { speed: number; ramp?: number }

export type ZoomEasing = "smooth" | "snappy" | "linear"
/** A zoom: `scale` (1.25–5×) on the point `x`, `y` (0–1 of the recording), easing in over `ramp` seconds before `start` and out after `end`. */
export type ZoomRegion = Range & { scale: number; x: number; y: number; easing: ZoomEasing; ramp: number }

export type TextAnimation = "none" | "fade" | "pop" | "slide" | "type"
/**
 * Positions are fractions of the finished frame as it looks unzoomed. `stick`: the note sticks to the screen
 * recording, so during a zoom it moves with what it points at (its size stays the same); otherwise it stays put
 * on the finished frame.
 */
type Note = Range & { stick: boolean }
export type TextAnnotation = Note & { kind: "text"; text: string; x: number; y: number; size: number; color: string; bold: boolean; box: boolean; animation: TextAnimation }
export type ArrowAnnotation = Note & { kind: "arrow"; x: number; y: number; x2: number; y2: number; color: string; width: number }
export type ImageAnnotation = Note & { kind: "image"; assetId: string; x: number; y: number; width: number }
export type Annotation = TextAnnotation | ArrowAnnotation | ImageAnnotation

/**
 * A click: when (`start`; the effect lasts until `end`) and where, 0–1 of the recording as it shows (after any
 * crop), like a zoom's target. See model/cursor.ts.
 */
export type ClickMark = Range & { x: number; y: number }
export type CursorKind = "none" | "arrow" | "light" | "dot" | "touch"
export type ClickEffect = "none" | "ripple" | "ring" | "pulse" | "spotlight"
export type ClickSound = "none" | "mouse" | "soft"
/**
 * `size`: 0.5–3 × the usual; `color`: the dot, touch, highlight and click effects; `highlight`: a soft glow under the
 * cursor; `sound`: what each click sounds like, at `volume` (0–1.5).
 */
export type CursorStyle = { kind: CursorKind; size: number; color: string; effect: ClickEffect; highlight: boolean; sound: ClickSound; volume: number }

export type Background =
  | { kind: "wallpaper"; id: string }
  | { kind: "solid"; color: string }
  | { kind: "gradient"; from: string; to: string; angle: number }
  | { kind: "image"; assetId: string }

export type Shadow = "none" | "light" | "medium" | "strong"
export type Aspect = "16:9" | "9:16" | "1:1" | "4:3"
export type Resolution = 720 | 1080 | 1440 | 2160
export type CameraPosition = "top-left" | "top" | "top-right" | "left" | "right" | "bottom-left" | "bottom" | "bottom-right"
export type CameraShape = "circle" | "rounded"

export type CameraStyle = {
  visible: boolean
  position: CameraPosition
  /** Percent of the frame's short side. */
  size: number
  shape: CameraShape
  /** Corner radius of a rounded camera, percent of its size. */
  roundness: number
  mirror: boolean
  /** Pixels at 1080p. */
  border: number
  borderColor: string
}

export type Style = {
  background: Background
  /** Percent of the frame's short side around the recording. */
  padding: number
  /** Corner radius, pixels at 1080p. */
  radius: number
  shadow: Shadow
  /** Percent cropped off every edge of the recording (browser chrome, a dock). */
  inset: number
  aspect: Aspect
  /** The short side of the finished video, pixels. */
  resolution: Resolution
  camera: CameraStyle
  /** `look`: the full caption look (model/captions-style.ts); `style` is kept in step with it. */
  captions: { burn: boolean; style: CaptionStyle; look?: CaptionLook }
  motionBlur: boolean
  screenVolume: number
  micVolume: number
  /** Frame, 3D camera, crop and green-screen key (model/look.ts). Absent in older projects: no frame, flat, uncropped. */
  look?: Look
  /** The drawn cursor and click effects (model/cursor.ts). Absent in older projects: the defaults. */
  cursor?: CursorStyle
}

/** One word of the transcript. Times are source seconds; `phrase` is which of Whisper's phrases it came from. */
export type Word = { start: number; end: number; text: string; phrase: number }
/** `translation`: the captions in another language (model/captions-style.ts). */
export type Transcript = { words: Word[]; language: string; model: string; source: "mic" | "screen"; translation?: CaptionTranslation }

export type ScreenProject = {
  version: typeof DOCUMENT_VERSION
  name: string
  sources: { screen: Source | null; camera: Source | null; mic: Source | null }
  images: Record<string, ImageAsset>
  /** The part of the recording kept, source seconds. */
  trim: { start: number; end: number }
  cuts: Range[]
  speeds: SpeedRegion[]
  zooms: ZoomRegion[]
  annotations: Annotation[]
  /** Stretches where the camera overlay is hidden. */
  cameraHidden: Range[]
  style: Style
  transcript: Transcript | null
  /** Takes and title cards in order (model/takes.ts); unset for a project of one take. */
  clips?: Clip[]
  /** Background music (model/music.ts). */
  music?: Music | null
  /** Stretches where the screen and camera are split (model/split.ts). */
  cameraLayouts?: LayoutRegion[]
  /** Clicks, for click effects and the drawn cursor (model/cursor.ts). */
  clicks?: ClickMark[]
  /** The entry this project is saved as in Recordings (lib/library.ts), once it has been saved there. */
  libraryId?: string
}

export const MIN_SPEED = 0.25
export const MAX_SPEED = 4
export const MIN_ZOOM = 1.25
export const MAX_ZOOM = 5
export const MIN_REGION = 0.1
export const MAX_RAMP = 2

export const ASPECTS: Record<Aspect, [number, number]> = { "16:9": [16, 9], "9:16": [9, 16], "1:1": [1, 1], "4:3": [4, 3] }
export const RESOLUTIONS: Resolution[] = [720, 1080, 1440, 2160]
export const CAMERA_POSITIONS: CameraPosition[] = ["top-left", "top", "top-right", "left", "right", "bottom-left", "bottom", "bottom-right"]

export const DEFAULT_CAPTION_STYLE: CaptionStyle = { fontSize: 0.05, color: "#ffffff", background: true, position: "bottom" }

export const DEFAULT_STYLE: Style = {
  background: { kind: "wallpaper", id: DEFAULT_WALLPAPER },
  padding: 8,
  radius: 18,
  shadow: "medium",
  inset: 0,
  aspect: "16:9",
  resolution: 1080,
  camera: { visible: true, position: "bottom-right", size: 22, shape: "circle", roundness: 24, mirror: true, border: 4, borderColor: "#ffffff" },
  captions: { burn: false, style: DEFAULT_CAPTION_STYLE },
  motionBlur: true,
  screenVolume: 1,
  micVolume: 1,
}

/** Arrows and images point at things on the screen, so they stick to it unless told otherwise; text stays put. */
export const defaultStick = (kind: Annotation["kind"]) => kind !== "text"

export function makeId() {
  const bytes = new Uint8Array(8)
  globalThis.crypto.getRandomValues(bytes)
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("")
}

export function createProject(name = "My demo"): ScreenProject {
  return {
    version: DOCUMENT_VERSION,
    name,
    sources: { screen: null, camera: null, mic: null },
    images: {},
    trim: { start: 0, end: 0 },
    cuts: [],
    speeds: [],
    zooms: [],
    annotations: [],
    cameraHidden: [],
    style: DEFAULT_STYLE,
    transcript: null,
  }
}

/** Starts the edit over on a new take: the look and the music are kept, everything timed to the old recording goes. */
export function withTake(doc: ScreenProject, sources: ScreenProject["sources"], name?: string): ScreenProject {
  const duration = sources.screen?.duration ?? 0
  const { clips: _clips, ...rest } = doc
  return pruneImages({ ...rest, name: name ?? doc.name, sources, trim: { start: 0, end: duration }, cuts: [], speeds: [], zooms: [], annotations: [], cameraHidden: [], transcript: null, cameraLayouts: [], clicks: [] })
}

/** The ids of every file the project needs (sources and images). */
export function assetIds(doc: ScreenProject): string[] {
  const sources = [doc.sources.screen, doc.sources.camera, doc.sources.mic, ...(doc.clips ?? []).flatMap((clip) => (clip.kind === "take" ? [clip.sources.screen, clip.sources.camera, clip.sources.mic] : []))]
  const ids = sources.filter((source): source is Source => source !== null && source !== undefined).map((source) => source.id)
  return [...new Set([...ids, ...(doc.music ? [doc.music.file.id] : []), ...Object.keys(doc.images)])]
}

/** Images no longer used by the background or an annotation are dropped. */
export function pruneImages(doc: ScreenProject): ScreenProject {
  const used = new Set(doc.annotations.flatMap((item) => (item.kind === "image" ? [item.assetId] : [])))
  if (doc.style.background.kind === "image") used.add(doc.style.background.assetId)
  const ids = Object.keys(doc.images)
  if (ids.every((id) => used.has(id))) return doc
  return { ...doc, images: Object.fromEntries(ids.filter((id) => used.has(id)).map((id) => [id, doc.images[id]])) }
}

export const isHexColor = (value: unknown): value is string => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value)

/** "My demo" → "My-demo", for file names. */
export function fileStem(name: string) {
  return name.trim().replace(/[^\p{L}\p{N}_-]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "demo"
}

export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
