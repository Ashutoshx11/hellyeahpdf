/**
 * Starting points: five Launch Video templates (a full sequence of scenes with a matching look) and a few Animated
 * Typography starts. Picking a template replaces the scenes and the style but keeps the aspect ratio, the media
 * already added and the music.
 */

import type { EasingId } from "../../../lib/motion/easing.ts"
import type { TextPreset } from "../../../lib/motion/text-animations.ts"
import {
  LAUNCH_VERSION, TYPE_VERSION,
  type Aspect, type Background, type Brand, type CameraMove, type FeatureScene, type FrameId, type GridItem, type LaunchProject, type Scene, type SceneKind, type TextAnimation,
  type Transition, type TypeLine, type TypographyProject,
} from "../../../lib/motion/project.ts"

let counter = 0
export const makeId = () => `${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`

export const textAnimation = (preset: TextPreset, duration = 1, easing: EasingId = "out", delay = 0.15): TextAnimation => ({ preset, delay, duration, easing })

type Look = { transition: Transition; text: TextPreset; easing: EasingId; frame: FrameId; camera: CameraMove }

/** A new scene of a kind, in a template's look. */
export function newScene(kind: SceneKind, look: Look = { transition: "fade", text: "rise", easing: "out", frame: "browser-dark", camera: "tilt" }): Scene {
  const base = { id: makeId(), transition: look.transition, text: textAnimation(look.text, look.text === "type-on" ? 1.4 : 1, look.easing) }
  switch (kind) {
    case "title": return { ...base, kind, duration: 3.5, eyebrow: "Introducing", title: "Your product", subtitle: "One line on why it matters." }
    case "feature": return { ...base, kind, duration: 4.5, headline: "A feature worth showing", subtitle: "Say what it does for people in a sentence.", mediaId: null, frame: look.frame, camera: look.camera, layout: "left", address: "yourproduct.com" }
    case "grid": return { ...base, kind, duration: 4.5, headline: "Everything you need", items: [{ title: "Fast", text: "Opens in a blink." }, { title: "Private", text: "Your files stay with you." }, { title: "Free", text: "No account needed." }] }
    case "quote": return { ...base, kind, duration: 4, quote: "This is the tool we didn’t know we needed.", author: "Alex Morgan", role: "Founder, Studio" }
    case "stat": return { ...base, kind, duration: 3.5, text: textAnimation("counter", 1.6, "out"), value: "10,000+", label: "people use it every day", caption: "" }
    case "outro": return { ...base, kind, duration: 4, title: "Try it today", cta: "Get started free", url: "yourproduct.com" }
  }
}

export type Template = {
  id: string
  name: string
  description: string
  brand: Brand
  background: Background
  transitionLength: number
  scenes: () => Scene[]
}

const background = (change: Partial<Background>): Background => ({ kind: "gradient", gradient: "graphite", color: "#0b0c10", imageId: null, shade: 0.45, glow: true, ...change })
const grid = (...items: [string, string][]): GridItem[] => items.map(([title, text]) => ({ title, text }))

function sequence(look: Look, build: (scene: <K extends SceneKind>(kind: K, change: Partial<Extract<Scene, { kind: K }>>) => Scene) => Scene[]) {
  return build((kind, change) => ({ ...newScene(kind, look), ...change }) as Scene)
}

export const TEMPLATES: Template[] = [
  {
    id: "keynote",
    name: "Keynote",
    description: "Dark and cinematic, with a tilting laptop and zooms.",
    brand: { accent: "#7c6cff", font: "system", logoId: null, logoCorner: false, theme: "dark" },
    background: background({ gradient: "graphite" }),
    transitionLength: 0.7,
    scenes: () => sequence({ transition: "fade", text: "rise", easing: "out", frame: "laptop", camera: "tilt" }, (scene) => [
      scene("title", { eyebrow: "Introducing", title: "Meet Nova", subtitle: "The calm way to plan, build and launch.", duration: 3.6 }),
      scene("feature", { headline: "Everything in one place", subtitle: "Plans, docs and launches in a single, focused workspace.", transition: "zoom", layout: "left", duration: 4.6 } as Partial<FeatureScene>),
      scene("grid", { headline: "Built for speed", items: grid(["Instant search", "Find anything in milliseconds."], ["Live sync", "Every device, always current."], ["Private by design", "Your data stays yours."]), duration: 4.6 }),
      scene("stat", { value: "10,000+", label: "teams launched with Nova", caption: "From two-person studios to global companies.", transition: "blur", duration: 3.6 }),
      scene("quote", { quote: "Nova replaced four tools for us. Our launches have never been this calm.", author: "Maya Chen", role: "Head of Product, Lumen", duration: 4.2 }),
      scene("outro", { title: "Start building today", cta: "Try Nova free", url: "nova.app", transition: "zoom", duration: 4 }),
    ]),
  },
  {
    id: "fresh",
    name: "Fresh",
    description: "Light and friendly: a browser and a phone, sliding along.",
    brand: { accent: "#0f9f6e", font: "humanist", logoId: null, logoCorner: false, theme: "light" },
    background: background({ gradient: "mint", glow: true }),
    transitionLength: 0.6,
    scenes: () => sequence({ transition: "slide", text: "word-pop", easing: "back", frame: "browser-light", camera: "push-in" }, (scene) => [
      scene("title", { eyebrow: "New release", title: "Your week, sorted.", subtitle: "Tasks, notes and calendar that finally work together.", transition: "fade", duration: 3.4 }),
      scene("feature", { headline: "Plan in seconds", subtitle: "Drag tasks onto your day and watch it fill itself in.", layout: "right", address: "tidy.app/today", duration: 4.4 } as Partial<FeatureScene>),
      scene("feature", { headline: "Take it anywhere", subtitle: "The same calm list in your pocket, synced instantly.", frame: "phone", camera: "tilt", layout: "left", duration: 4.4 } as Partial<FeatureScene>),
      scene("grid", { headline: "Small things, done well", items: grid(["Smart lists", "Sorted by what matters now."], ["Shared spaces", "Plan together, calmly."], ["Focus mode", "One thing at a time."], ["Offline", "Works on a plane."]), duration: 4.8 }),
      scene("outro", { title: "Get Tidy for free", cta: "Download now", url: "tidy.app", duration: 3.8 }),
    ]),
  },
  {
    id: "midnight",
    name: "Midnight",
    description: "Moody aurora, a floating phone and soft blurs. Great as a story.",
    brand: { accent: "#a78bfa", font: "geometric", logoId: null, logoCorner: false, theme: "dark" },
    background: background({ gradient: "aurora" }),
    transitionLength: 0.8,
    scenes: () => sequence({ transition: "blur", text: "scale-blur", easing: "expo", frame: "phone", camera: "float" }, (scene) => [
      scene("title", { eyebrow: "Coming soon", title: "After dark.", subtitle: "A night mode for your whole life.", duration: 3.4 }),
      scene("feature", { headline: "Wind down, beautifully", subtitle: "Gentle routines that fade your evening into sleep.", layout: "left", duration: 4.4 } as Partial<FeatureScene>),
      scene("stat", { value: "4.9★", label: "average rating", caption: "From more than 20,000 reviews.", duration: 3.4 }),
      scene("quote", { quote: "The only app I open after 10pm. I sleep better, honestly.", author: "Jordan Lee", role: "Early user", text: textAnimation("rise", 1.2), duration: 4 }),
      scene("outro", { title: "Sleep on it.", cta: "Join the waitlist", url: "afterdark.app", duration: 3.8 }),
    ]),
  },
  {
    id: "editorial",
    name: "Editorial",
    description: "Warm paper, a serif and gentle wipes, like a magazine.",
    brand: { accent: "#c2410c", font: "serif", logoId: null, logoCorner: false, theme: "light" },
    background: background({ gradient: "paper", glow: false }),
    transitionLength: 0.8,
    scenes: () => sequence({ transition: "fade", text: "mask-wipe", easing: "in-out", frame: "card", camera: "pan" }, (scene) => [
      scene("title", { eyebrow: "Issue 01", title: "A better way to read the web", subtitle: "Save anything. Read it later, beautifully.", duration: 3.8 }),
      scene("feature", { headline: "Clean, quiet pages", subtitle: "No ads, no pop-ups. Just the words, set in type you’ll love.", layout: "right", frame: "browser-light", duration: 4.6 } as Partial<FeatureScene>),
      scene("quote", { quote: "It made reading feel like a ritual again.", author: "Sam Rivera", role: "Editor, The Weekly", text: textAnimation("highlight", 1.6, "in-out"), duration: 4.2 }),
      scene("grid", { headline: "Made for readers", items: grid(["Highlights", "Keep the lines that matter."], ["Reader mode", "Every page, tidied up."]), duration: 4.2 }),
      scene("outro", { title: "Start your reading list", cta: "Get Margins", url: "margins.app", duration: 4 }),
    ]),
  },
  {
    id: "bold",
    name: "Bold",
    description: "Black, loud orange and letters that fly in.",
    brand: { accent: "#ff6a1f", font: "geometric", logoId: null, logoCorner: false, theme: "dark" },
    background: background({ kind: "solid", color: "#09090b", glow: true }),
    transitionLength: 0.5,
    scenes: () => sequence({ transition: "zoom", text: "split-letters", easing: "expo", frame: "monitor", camera: "push-in" }, (scene) => [
      scene("title", { eyebrow: "", title: "Launch day.", subtitle: "Ship faster than ever with Rocket.", duration: 3.2 }),
      scene("feature", { headline: "Deploys in one click", subtitle: "From commit to customers in under a minute.", layout: "center", text: textAnimation("highlight", 1.2, "out"), duration: 4.6 } as Partial<FeatureScene>),
      scene("stat", { value: "3×", label: "faster releases", caption: "Measured across 1,200 teams.", text: textAnimation("word-pop", 0.8, "back"), duration: 3.2 }),
      scene("grid", { headline: "No more waiting", text: textAnimation("rise", 0.9), items: grid(["Preview links", "For every branch."], ["Rollbacks", "Undo in a second."], ["Edge cache", "Fast everywhere."]), duration: 4.4 }),
      scene("outro", { title: "Ready for liftoff?", cta: "Start for free", url: "rocket.dev", duration: 3.6 }),
    ]),
  },
]

export const templateById = (id: string) => TEMPLATES.find((template) => template.id === id) ?? TEMPLATES[0]

export function createLaunchProject(templateId = "keynote", aspect: Aspect = "16:9"): LaunchProject {
  const template = templateById(templateId)
  return {
    version: LAUNCH_VERSION, kind: "launch", name: "Launch video", template: template.id, aspect,
    brand: { ...template.brand }, background: { ...template.background }, transitionLength: template.transitionLength,
    scenes: template.scenes(), music: null, media: {},
  }
}

/** Applies a template's scenes and look; keeps the aspect, the media, the logo, the music and the name. */
export function applyTemplate(doc: LaunchProject, templateId: string): LaunchProject {
  const template = templateById(templateId)
  const scenes = template.scenes()
  // Keep screenshots already placed: feature scenes take them in order.
  const shots = doc.scenes.flatMap((scene) => (scene.kind === "feature" && scene.mediaId ? [scene.mediaId] : []))
  let next = 0
  const filled = scenes.map((scene) => (scene.kind === "feature" && next < shots.length ? { ...scene, mediaId: shots[next++] } : scene))
  const background = doc.background.kind === "image" ? doc.background : { ...template.background }
  return { ...doc, template: template.id, brand: { ...template.brand, logoId: doc.brand.logoId, logoCorner: doc.brand.logoCorner }, background, transitionLength: template.transitionLength, scenes: filled }
}

/* ------------------------------------------------------------- typography */

const line = (text: string, start: number, preset: TextPreset, change: Partial<TypeLine> = {}): TypeLine => ({
  id: makeId(), text, start, end: null, animation: { preset, duration: preset === "type-on" ? 1.4 : 1, easing: preset === "word-pop" ? "back" : "out" }, size: "l", tone: "text", weight: 700, ...change,
})

export type TypeStart = { id: string; name: string; build: () => Pick<TypographyProject, "lines" | "duration" | "brand" | "background" | "align"> }

export const TYPE_STARTS: TypeStart[] = [
  {
    id: "announcement", name: "Announcement",
    build: () => ({
      duration: 5, align: "center",
      brand: { accent: "#7c6cff", font: "system", theme: "dark" },
      background: background({ gradient: "aurora" }),
      lines: [
        line("Introducing", 0.2, "rise", { size: "m", tone: "muted", weight: 600 }),
        line("Auto Layout 2.0", 0.6, "split-letters", { size: "xl", weight: 800 }),
        line("Now in every plan", 1.9, "highlight", { size: "m", tone: "text", weight: 600 }),
      ],
    }),
  },
  {
    id: "big-number", name: "Big number",
    build: () => ({
      duration: 4.5, align: "center",
      brand: { accent: "#ff6a1f", font: "geometric", theme: "dark" },
      background: background({ kind: "solid", color: "#09090b" }),
      lines: [
        line("1,000,000", 0.2, "counter", { size: "xl", weight: 800, animation: { preset: "counter", duration: 2, easing: "out" } }),
        line("downloads. Thank you.", 1.4, "word-pop", { size: "m", tone: "muted", weight: 600 }),
      ],
    }),
  },
  {
    id: "typewriter", name: "Typewriter",
    build: () => ({
      duration: 5, align: "left",
      brand: { accent: "#0f9f6e", font: "mono", theme: "light" },
      background: background({ gradient: "mint", glow: false }),
      lines: [
        line("$ npm install speed", 0.2, "type-on", { size: "m", tone: "accent", weight: 600 }),
        line("Ships today.", 1.9, "mask-wipe", { size: "xl", weight: 800 }),
      ],
    }),
  },
  {
    id: "headline", name: "Headline",
    build: () => ({
      duration: 4.5, align: "center",
      brand: { accent: "#c2410c", font: "serif", theme: "light" },
      background: background({ gradient: "paper", glow: false }),
      lines: [
        line("The quiet revolution", 0.2, "scale-blur", { size: "xl", weight: 600 }),
        line("in how teams write", 1, "rise", { size: "m", tone: "muted", weight: 500 }),
      ],
    }),
  },
]

export function createTypographyProject(startId = "announcement", aspect: Aspect = "16:9"): TypographyProject {
  const start = TYPE_STARTS.find((item) => item.id === startId) ?? TYPE_STARTS[0]
  return { version: TYPE_VERSION, kind: "typography", name: "Animated type", aspect, textColor: "", media: {}, ...start.build() }
}

export const newTypeLine = (start: number) => line("New line", start, "rise", { size: "m" })
