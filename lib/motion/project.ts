/**
 * The documents Launch Video and Animated Typography edit, as plain data: what the renderer draws, what autosave
 * keeps and what a project file holds. Media (screenshots, clips, logos, background pictures, music) is referenced by
 * id; the Blobs live beside the document.
 */

import type { FrameId } from "../graphics/device-frames.ts"
import type { EasingId } from "./easing.ts"
import type { TextAnimation } from "./text-animations.ts"

export type Aspect = "16:9" | "9:16" | "1:1" | "4:5"

/** Export sizes at "1080p": the shorter side is 1080. */
export const ASPECTS: Record<Aspect, { width: number; height: number; label: string }> = {
  "16:9": { width: 1920, height: 1080, label: "Landscape" },
  "9:16": { width: 1080, height: 1920, label: "Story" },
  "1:1": { width: 1080, height: 1080, label: "Square" },
  "4:5": { width: 1080, height: 1350, label: "Portrait" },
}

export const ASPECT_IDS = Object.keys(ASPECTS) as Aspect[]

/** Even pixel sizes for an aspect with its shorter side at `short`. */
export function frameSize(aspect: Aspect, short = 1080) {
  const base = ASPECTS[aspect]
  const scale = short / Math.min(base.width, base.height)
  const even = (value: number) => Math.max(2, Math.round((value * scale) / 2) * 2)
  return { width: even(base.width), height: even(base.height) }
}

/* ------------------------------------------------------------- brand */

export type FontId = "system" | "geometric" | "humanist" | "serif" | "rounded" | "mono"

/** System font stacks only: nothing is downloaded, and the preview and export use the same fonts. */
export const FONTS: Record<FontId, { label: string; family: string; weight: number; tracking: number }> = {
  system: { label: "System", family: `system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`, weight: 700, tracking: -0.02 },
  geometric: { label: "Geometric", family: `Avenir, "Avenir Next", Montserrat, Futura, "Century Gothic", "URW Gothic", system-ui, sans-serif`, weight: 800, tracking: -0.025 },
  humanist: { label: "Humanist", family: `Seravek, "Gill Sans Nova", Ubuntu, Calibri, "DejaVu Sans", source-sans-pro, sans-serif`, weight: 700, tracking: -0.015 },
  serif: { label: "Serif", family: `"Iowan Old Style", "Palatino Linotype", Palatino, "URW Palladio L", P052, Georgia, serif`, weight: 600, tracking: -0.01 },
  rounded: { label: "Rounded", family: `ui-rounded, "SF Pro Rounded", "Hiragino Maru Gothic ProN", Quicksand, Comfortaa, Manjari, Calibri, system-ui, sans-serif`, weight: 700, tracking: -0.01 },
  mono: { label: "Mono", family: `ui-monospace, "SF Mono", "Cascadia Code", "JetBrains Mono", Menlo, Consolas, "DejaVu Sans Mono", monospace`, weight: 700, tracking: -0.03 },
}

export const FONT_IDS = Object.keys(FONTS) as FontId[]

export type Theme = "light" | "dark"

export type Brand = {
  /** #rrggbb */
  accent: string
  font: FontId
  /** A logo picture, shown on the outro and in the corner if `logoCorner`. */
  logoId: string | null
  logoCorner: boolean
  theme: Theme
}

/* ------------------------------------------------------------- background */

export type GradientId = "aurora" | "graphite" | "dusk" | "ocean" | "paper" | "mint" | "peach" | "sky"

/** Angle in degrees (CSS), stops from start to end. */
export const GRADIENTS: Record<GradientId, { label: string; angle: number; stops: string[]; theme: Theme }> = {
  aurora: { label: "Aurora", angle: 140, stops: ["#0b0a1f", "#1d1458", "#0d2a4f"], theme: "dark" },
  graphite: { label: "Graphite", angle: 160, stops: ["#0a0b0e", "#16181f", "#0b0c10"], theme: "dark" },
  dusk: { label: "Dusk", angle: 135, stops: ["#170b1d", "#3b1230", "#14102a"], theme: "dark" },
  ocean: { label: "Ocean", angle: 150, stops: ["#03141c", "#06303d", "#0a1b2e"], theme: "dark" },
  paper: { label: "Paper", angle: 160, stops: ["#fbfaf7", "#f1eee6", "#e8e4da"], theme: "light" },
  mint: { label: "Mint", angle: 140, stops: ["#f4fbf8", "#dff4ec", "#e9f1fb"], theme: "light" },
  peach: { label: "Peach", angle: 135, stops: ["#fff7f1", "#ffe6d6", "#fbe9f1"], theme: "light" },
  sky: { label: "Sky", angle: 150, stops: ["#f5f8ff", "#e3ebff", "#f3efff"], theme: "light" },
}

export const GRADIENT_IDS = Object.keys(GRADIENTS) as GradientId[]

export type Background = {
  kind: "gradient" | "solid" | "image" | "transparent"
  gradient: GradientId
  /** #rrggbb */
  color: string
  imageId: string | null
  /** Darkens (dark theme) or lightens (light theme) a picture, 0–0.8, so text stays readable. */
  shade: number
  /** A soft glow in the accent colour that drifts slowly. */
  glow: boolean
}

/* ------------------------------------------------------------- scenes */

export type Transition = "cut" | "fade" | "slide" | "zoom" | "blur"
export const TRANSITIONS: { id: Transition; label: string }[] = [
  { id: "fade", label: "Fade" }, { id: "slide", label: "Slide" }, { id: "zoom", label: "Zoom" }, { id: "blur", label: "Blur" }, { id: "cut", label: "Cut" },
]

export type CameraMove = "none" | "push-in" | "pull-out" | "pan" | "tilt" | "float"
export const CAMERA_MOVES: { id: CameraMove; label: string }[] = [
  { id: "tilt", label: "Tilt" }, { id: "push-in", label: "Push in" }, { id: "pull-out", label: "Pull out" }, { id: "pan", label: "Pan" }, { id: "float", label: "Float" }, { id: "none", label: "Still" },
]

export type SceneKind = "title" | "feature" | "grid" | "quote" | "stat" | "outro"

export const SCENE_KINDS: { id: SceneKind; label: string; hint: string }[] = [
  { id: "title", label: "Title", hint: "A big opening line." },
  { id: "feature", label: "Feature", hint: "A screenshot or clip in a device, with a headline." },
  { id: "grid", label: "Feature grid", hint: "Two to four features side by side." },
  { id: "quote", label: "Quote", hint: "A testimonial." },
  { id: "stat", label: "Stat", hint: "A number that counts up." },
  { id: "outro", label: "Outro", hint: "Logo, call to action and address." },
]

type SceneBase = {
  id: string
  /** Seconds on screen, including the transition into it. */
  duration: number
  /** How this scene arrives from the one before it (ignored for the first). */
  transition: Transition
  /** The headline's animation; supporting text follows it. */
  text: TextAnimation
}

export type TitleScene = SceneBase & { kind: "title"; eyebrow: string; title: string; subtitle: string }
export type FeatureScene = SceneBase & {
  kind: "feature"
  headline: string
  subtitle: string
  mediaId: string | null
  frame: FrameId
  camera: CameraMove
  /** Where the device sits; text takes the other side (or goes above it in tall frames). */
  layout: "left" | "right" | "center"
  /** A browser frame's address. */
  address: string
}
export type GridItem = { title: string; text: string }
export type GridScene = SceneBase & { kind: "grid"; headline: string; items: GridItem[] }
export type QuoteScene = SceneBase & { kind: "quote"; quote: string; author: string; role: string }
export type StatScene = SceneBase & { kind: "stat"; value: string; label: string; caption: string }
export type OutroScene = SceneBase & { kind: "outro"; title: string; cta: string; url: string }

export type Scene = TitleScene | FeatureScene | GridScene | QuoteScene | StatScene | OutroScene

/* ------------------------------------------------------------- music */

export type Music = {
  assetId: string
  name: string
  /** Seconds into the song to start from (skip a slow intro). */
  offset: number
  /** 0–1. */
  volume: number
  fadeIn: number
  fadeOut: number
}

/* ------------------------------------------------------------- media */

export type MediaKind = "image" | "video" | "audio"
export type MediaAsset = { id: string; name: string; type: string; size: number; kind: MediaKind; width: number; height: number; duration: number }

/* ------------------------------------------------------------- documents */

export const LAUNCH_VERSION = 1

export type LaunchProject = {
  version: typeof LAUNCH_VERSION
  kind: "launch"
  name: string
  template: string
  aspect: Aspect
  brand: Brand
  background: Background
  /** Seconds each transition takes. */
  transitionLength: number
  scenes: Scene[]
  music: Music | null
  media: Record<string, MediaAsset>
}

export type TypeSize = "xl" | "l" | "m" | "s"
export const TYPE_SIZES: Record<TypeSize, { label: string; scale: number }> = { xl: { label: "XL", scale: 1.5 }, l: { label: "L", scale: 1 }, m: { label: "M", scale: 0.62 }, s: { label: "S", scale: 0.4 } }

export type TypeTone = "text" | "accent" | "muted"

export type TypeLine = {
  id: string
  text: string
  /** Seconds from the start of the video when this line starts animating in. */
  start: number
  /** Seconds when it has left; null stays to the end. */
  end: number | null
  animation: Omit<TextAnimation, "delay">
  size: TypeSize
  tone: TypeTone
  weight: number
}

export const TYPE_VERSION = 1

export type TypographyProject = {
  version: typeof TYPE_VERSION
  kind: "typography"
  name: string
  aspect: Aspect
  duration: number
  align: "left" | "center"
  brand: Omit<Brand, "logoId" | "logoCorner">
  /** Overrides the theme's text colour; empty uses the theme. */
  textColor: string
  background: Background
  lines: TypeLine[]
  media: Record<string, MediaAsset>
}

export type MotionDocument = LaunchProject | TypographyProject

/** Media a document uses (for autosave and project files). */
export function usedMedia(doc: MotionDocument): string[] {
  const ids = new Set<string>()
  if (doc.background.kind === "image" && doc.background.imageId) ids.add(doc.background.imageId)
  if (doc.kind === "launch") {
    if (doc.brand.logoId) ids.add(doc.brand.logoId)
    if (doc.music) ids.add(doc.music.assetId)
    for (const scene of doc.scenes) if (scene.kind === "feature" && scene.mediaId) ids.add(scene.mediaId)
  }
  return [...ids].filter((id) => doc.media[id])
}

export type { EasingId, FrameId, TextAnimation }
