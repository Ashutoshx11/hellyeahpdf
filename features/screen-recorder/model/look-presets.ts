/**
 * One-click Looks: each restyles the whole video at once (background, padding, roundness, shadow, frame, 3D camera
 * and the camera bubble's shape and border), like OpenScreen's demo. What belongs to the recording rather than the
 * look is kept: the crop, inset, output size, captions, volumes, the browser's address, the green-screen key and
 * where the camera bubble sits.
 */

import { DEFAULT_LOOK, lookOf, type Camera3D, type FrameFinish, type Look, type LookFrame } from "./look.ts"
import { pruneImages, type Background, type CameraStyle, type ScreenProject, type Shadow, type Style } from "./project.ts"

export type LookPreset = {
  id: string
  name: string
  background: Background
  padding: number
  radius: number
  shadow: Shadow
  frame: LookFrame
  finish: FrameFinish
  camera3d: Camera3D
  camera: Pick<CameraStyle, "shape" | "roundness" | "border" | "borderColor">
}

const flat: Camera3D = { preset: "off", scope: "video", strength: 100 }
const circle = (border: number, borderColor: string) => ({ shape: "circle" as const, roundness: 24, border, borderColor })
const rounded = (roundness: number, border: number, borderColor: string) => ({ shape: "rounded" as const, roundness, border, borderColor })

export const LOOK_PRESETS: LookPreset[] = [
  { id: "studio", name: "Studio", background: { kind: "wallpaper", id: "dusk" }, padding: 8, radius: 18, shadow: "medium", frame: "none", finish: "graphite", camera3d: flat, camera: circle(4, "#ffffff") },
  { id: "clean", name: "Clean", background: { kind: "wallpaper", id: "glacier" }, padding: 7, radius: 12, shadow: "light", frame: "browser-light", finish: "silver", camera3d: flat, camera: circle(4, "#ffffff") },
  { id: "midnight", name: "Midnight", background: { kind: "wallpaper", id: "slate" }, padding: 8, radius: 12, shadow: "strong", frame: "browser-dark", finish: "graphite", camera3d: flat, camera: rounded(28, 3, "#1f2937") },
  { id: "keynote", name: "Keynote", background: { kind: "wallpaper", id: "aurora" }, padding: 9, radius: 18, shadow: "strong", frame: "laptop", finish: "graphite", camera3d: { preset: "left", scope: "video", strength: 100 }, camera: circle(0, "#ffffff") },
  { id: "orbit", name: "Orbit", background: { kind: "wallpaper", id: "ocean" }, padding: 9, radius: 22, shadow: "strong", frame: "none", finish: "graphite", camera3d: { preset: "orbit", scope: "video", strength: 100 }, camera: circle(3, "#ffffff") },
  { id: "desk", name: "Desk", background: { kind: "wallpaper", id: "sand" }, padding: 8, radius: 18, shadow: "medium", frame: "monitor", finish: "silver", camera3d: flat, camera: rounded(24, 4, "#ffffff") },
  { id: "sunset", name: "Sunset", background: { kind: "gradient", from: "#f97316", to: "#db2777", angle: 135 }, padding: 8, radius: 14, shadow: "strong", frame: "browser-light", finish: "silver", camera3d: { preset: "right", scope: "zooms", strength: 100 }, camera: circle(4, "#ffffff") },
  { id: "mono", name: "Mono", background: { kind: "solid", color: "#0b0d12" }, padding: 5, radius: 10, shadow: "none", frame: "none", finish: "graphite", camera3d: { preset: "orbit", scope: "zooms", strength: 70 }, camera: rounded(20, 2, "#3f3f46") },
]

export const lookPreset = (id: string | null) => LOOK_PRESETS.find((preset) => preset.id === id) ?? null

/** The style with a Look applied (one commit, so one undo step). */
export function applyLookPreset(style: Style, preset: LookPreset): Style {
  const look: Look = { ...lookOf(style), frame: preset.frame, finish: preset.finish, camera3d: preset.camera3d }
  return {
    ...style,
    background: preset.background,
    padding: preset.padding,
    radius: preset.radius,
    shadow: preset.shadow,
    camera: { ...style.camera, ...preset.camera },
    look,
  }
}

/** The project with a Look applied; images the old background used and nothing else does are dropped. */
export function withLookPreset(doc: ScreenProject, preset: LookPreset): ScreenProject {
  return pruneImages({ ...doc, style: applyLookPreset(doc.style, preset) })
}

/** Whether the style still matches the Look it was given (so the gallery can show it as chosen). */
export function matchesPreset(style: Style, preset: LookPreset): boolean {
  const look = lookOf(style)
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
  return same(style.background, preset.background) && style.padding === preset.padding && style.radius === preset.radius && style.shadow === preset.shadow
    && look.frame === preset.frame && look.finish === preset.finish && same(look.camera3d, preset.camera3d)
    && same({ shape: style.camera.shape, roundness: style.camera.roundness, border: style.camera.border, borderColor: style.camera.borderColor }, preset.camera)
}

/** The style with some of its look changed. */
export function withLook(style: Style, patch: Partial<Look>): Style {
  return { ...style, look: { ...(style.look ?? DEFAULT_LOOK), ...patch } }
}
