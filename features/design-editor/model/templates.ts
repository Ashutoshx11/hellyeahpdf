/**
 * Templates: a canvas size from the presets, a background, a hero layout and starting text, in one click. A template
 * keeps the screenshots already in the design and replaces everything else; it can be undone like any change.
 */

import {
  createDesign, dropUnusedAssets, makeText, DEFAULT_LOOK,
  type Background, type DesignDocument, type HeroKind, type HeroLook, type TextLayer,
} from "./document.ts"
import { presetById } from "./presets.ts"

type TextSpec = { text: string; at: [number, number, number]; size: number; overrides?: Partial<TextLayer> }

export type Template = {
  id: string
  label: string
  /** What it's for, in a few words. */
  hint: string
  preset: string
  background: Background
  hero: HeroKind
  look?: Partial<HeroLook>
  texts?: TextSpec[]
  /** How many screenshots the layout is made for (placeholders show where they go). */
  shots?: number
}

/** `at` is [x, y, width] as fractions of the canvas; `size` a fraction of its shorter side. */
export const TEMPLATES: Template[] = [
  { id: "clean", label: "Clean screenshot", hint: "X post · 1600 × 900", preset: "x-post", background: { kind: "wallpaper", id: "horizon" }, hero: "shots", look: { frame: "browser-light", padding: 10 } },
  {
    id: "launch", label: "Product launch", hint: "Product Hunt · 1270 × 760", preset: "product-hunt", background: { kind: "gradient", id: "glacier" }, hero: "shots",
    look: { frame: "browser-light", padding: 8, scale: 88, offsetY: 15, tilt: { x: 14, y: 0, z: 0 } },
    texts: [{ text: "Meet your new favourite tool", at: [0.1, 0.07, 0.8], size: 0.075, overrides: { color: "#1e1b4b" } }],
  },
  {
    id: "og", label: "Open Graph card", hint: "Link preview · 1200 × 630", preset: "og-image", background: { kind: "gradient", id: "ink" }, hero: "none",
    texts: [
      { text: "How we made exports 4× faster", at: [0.08, 0.3, 0.84], size: 0.11, overrides: { align: "left" } },
      { text: "yourdomain.com/blog", at: [0.08, 0.78, 0.6], size: 0.045, overrides: { align: "left", weight: 500, color: "#94a3b8", tracking: 0 } },
    ],
  },
  {
    id: "thumbnail", label: "YouTube thumbnail", hint: "1280 × 720", preset: "youtube-thumbnail", background: { kind: "gradient", id: "ember" }, hero: "shots",
    look: { frame: "browser-dark", padding: 6, scale: 78, offsetX: 20, offsetY: 6, tilt: { x: 6, y: -24, z: 0 } },
    texts: [{ text: "Build it in 10 minutes", at: [0.05, 0.3, 0.42], size: 0.12, overrides: { align: "left", weight: 800, shadow: true } }],
  },
  {
    id: "app-store", label: "App Store screen", hint: "iPhone 6.9″ · 1320 × 2868", preset: "app-store-69", background: { kind: "gradient", id: "dusk" }, hero: "shots",
    look: { frame: "phone", padding: 10, scale: 82, offsetY: 9 },
    texts: [{ text: "Plan your day in seconds", at: [0.08, 0.06, 0.84], size: 0.085 }],
  },
  { id: "chrome", label: "Chrome Web Store", hint: "1280 × 800", preset: "chrome-screenshot", background: { kind: "solid", color: "#f5f4f1" }, hero: "shots", look: { frame: "browser-light", padding: 7, shadow: 45 } },
  {
    id: "feature-trio", label: "Three screenshots", hint: "Feature trio · 1920 × 1080", preset: "16-9", background: { kind: "gradient", id: "mist" }, hero: "shots", shots: 3,
    look: { frame: "phone", padding: 12, arrangement: "fan", gap: 3, tilt: { x: 8, y: 0, z: 0 } },
  },
  {
    id: "instagram", label: "Instagram post", hint: "Portrait · 1080 × 1350", preset: "instagram-portrait", background: { kind: "wallpaper", id: "bloom" }, hero: "shots",
    look: { frame: "card", padding: 10, radius: 3, offsetY: 9, scale: 92 },
    texts: [{ text: "Small update, big difference", at: [0.08, 0.07, 0.84], size: 0.075, overrides: { color: "#3b0764" } }],
  },
  {
    id: "story", label: "Story", hint: "1080 × 1920", preset: "story", background: { kind: "wallpaper", id: "tide" }, hero: "shots",
    look: { frame: "phone", padding: 12, scale: 80, offsetY: 8 },
    texts: [{ text: "New in the app", at: [0.1, 0.07, 0.8], size: 0.09 }],
  },
  { id: "code", label: "Code snippet", hint: "1600 × 900", preset: "x-post", background: { kind: "gradient", id: "night" }, hero: "code", look: { padding: 12, radius: 2.4, shadow: 60 } },
  {
    id: "quote", label: "Quote card", hint: "Square · 1080 × 1080", preset: "instagram-square", background: { kind: "solid", color: "#f5f4f1" }, hero: "none",
    texts: [
      { text: "“The best tools get out of the way.”", at: [0.1, 0.32, 0.8], size: 0.09, overrides: { font: "serif", weight: 400, color: "#18181b", tracking: 0, lineHeight: 1.1 } },
      { text: "— Your name", at: [0.1, 0.72, 0.8], size: 0.04, overrides: { weight: 500, color: "#71717a", tracking: 0 } },
    ],
  },
  {
    id: "changelog", label: "Changelog", hint: "1200 × 630", preset: "og-image", background: { kind: "gradient", id: "linen" }, hero: "shots",
    look: { frame: "browser-light", padding: 8, scale: 100, offsetY: 34 },
    texts: [
      { text: "WHAT’S NEW", at: [0.1, 0.08, 0.8], size: 0.035, overrides: { weight: 600, color: "#9b5d4b", tracking: 120 } },
      { text: "Dark mode is here", at: [0.1, 0.15, 0.8], size: 0.09, overrides: { color: "#18181b" } },
    ],
  },
]

export const templateById = (id: string) => TEMPLATES.find((template) => template.id === id)

/** The design a template makes, keeping `from`'s screenshots, code and name. */
export function applyTemplate(from: DesignDocument, template: Template): DesignDocument {
  const preset = presetById(template.preset)
  const width = preset?.width ?? 1600
  const height = preset?.height ?? 900
  const fresh = createDesign({ width, height, preset: template.preset, name: from.name })
  const short = Math.min(width, height)
  const layers = (template.texts ?? []).map((spec) => {
    const size = Math.round(short * spec.size)
    return makeText({ width, height }, spec.text, { x: Math.round(width * spec.at[0]), y: Math.round(height * spec.at[1]), width: Math.round(width * spec.at[2]), height: Math.round(size * 1.2), size, ...spec.overrides })
  })
  const look = { ...DEFAULT_LOOK, ...template.look, tilt: { ...DEFAULT_LOOK.tilt, ...template.look?.tilt } }
  return dropUnusedAssets({
    ...fresh,
    background: template.background,
    hero: template.hero,
    shots: from.shots,
    code: from.code,
    look,
    layers,
    motion: from.motion,
    assets: from.assets,
  })
}
