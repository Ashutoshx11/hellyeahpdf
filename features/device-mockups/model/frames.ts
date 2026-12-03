/**
 * The frames a screenshot can sit in. Each is our own generic drawing (no brand shapes, logos or names), described
 * here as plain geometry so the renderer and the tests agree on where the screen is and how big the frame gets.
 * Units: the screen (or page) is 1000 units on its longer side.
 */

import { clamp, type Rect, type Size } from "./geometry.ts"

export type FrameId = "phone" | "tablet" | "laptop" | "monitor" | "browser-light" | "browser-dark" | "card"

export const FRAMES: { id: FrameId; label: string; hint: string }[] = [
  { id: "browser-light", label: "Browser (light)", hint: "A window with an address bar you can edit." },
  { id: "browser-dark", label: "Browser (dark)", hint: "The same window, in dark." },
  { id: "laptop", label: "Laptop", hint: "A 16:10 screen on a thin base." },
  { id: "monitor", label: "Desktop monitor", hint: "A 16:9 display on a stand." },
  { id: "tablet", label: "Tablet", hint: "A 3:4 screen; turns sideways for wide shots." },
  { id: "phone", label: "Phone", hint: "A tall screen; turns sideways for wide shots." },
  { id: "card", label: "Plain card", hint: "Just the screenshot with rounded corners." },
]

export const isBrowser = (frame: FrameId) => frame === "browser-light" || frame === "browser-dark"
/** Frames whose shape follows the screenshot; devices have a fixed screen shape and crop to it. */
export const followsShot = (frame: FrameId) => isBrowser(frame) || frame === "card"

export type RoundRect = Rect & { radius: number }

export type FrameGeometry = {
  frame: FrameId
  /** The whole drawing, including buttons, a laptop's base or a monitor's stand. */
  size: Size
  /** Where the screenshot goes. */
  screen: RoundRect
  /** The main body around the screen. */
  body: RoundRect
  /** Shapes that cast the shadow. */
  silhouette: RoundRect[]
  /** Browser windows: the bar above the page. */
  toolbar?: Rect
  /** A laptop's base or a monitor's neck and foot. */
  base?: RoundRect
  neck?: Rect
  foot?: RoundRect
  /** Phone side buttons, drawn just outside the body. */
  buttons?: Rect[]
  /** Camera: a pill on phones, a dot on tablets, laptops. */
  camera?: RoundRect
  landscape: boolean
}

/** Screenshot shapes we'll frame as-is; anything more extreme is cropped to fit. */
const MIN_RATIO = 0.3
const MAX_RATIO = 3.2

/** The screen size, 1000 units on the longer side, for a frame and a screenshot of this shape. */
export function screenSize(frame: FrameId, shot: Size): Size {
  const ratio = clamp(shot.width / Math.max(1, shot.height), MIN_RATIO, MAX_RATIO)
  const landscape = ratio > 1
  const fixed: Partial<Record<FrameId, number>> = {
    phone: landscape ? 19.5 / 9 : 9 / 19.5,
    tablet: landscape ? 4 / 3 : 3 / 4,
    laptop: 16 / 10,
    monitor: 16 / 9,
  }
  const shape = fixed[frame] ?? ratio
  return shape >= 1 ? { width: 1000, height: 1000 / shape } : { width: 1000 * shape, height: 1000 }
}

/**
 * Lays out a frame around a screen of this size. `radius` is the card and browser corner radius as a % of the
 * shorter side; devices keep their own rounding.
 */
export function frameGeometry(frame: FrameId, screen: Size, radius = 2): FrameGeometry {
  const landscape = screen.width > screen.height
  const short = Math.min(screen.width, screen.height)
  const r = (short * clamp(radius, 0, 12)) / 100

  if (frame === "card") {
    const body = { x: 0, y: 0, ...screen, radius: r }
    return { frame, size: { ...screen }, screen: body, body, silhouette: [body], landscape }
  }

  if (isBrowser(frame)) {
    // The bar scales with the page's width, like a real window shown smaller, but never gets silly on tall pages.
    const bar = clamp(screen.width * 0.056, 34, 62)
    const size = { width: screen.width, height: screen.height + bar }
    const body = { x: 0, y: 0, ...size, radius: Math.max(r, 2) }
    return {
      frame, size, body, silhouette: [body], landscape,
      toolbar: { x: 0, y: 0, width: size.width, height: bar },
      screen: { x: 0, y: bar, ...screen, radius: Math.max(r, 2) },
    }
  }

  if (frame === "phone" || frame === "tablet") {
    const phone = frame === "phone"
    const bezel = short * (phone ? 0.045 : 0.05)
    const screenRadius = short * (phone ? 0.12 : 0.035)
    const edge = phone ? short * 0.012 : 0 // room for the side buttons
    const body = { x: edge, y: edge, width: screen.width + bezel * 2, height: screen.height + bezel * 2, radius: screenRadius + bezel }
    const size = { width: body.width + edge * 2, height: body.height + edge * 2 }
    const inner = { x: body.x + bezel, y: body.y + bezel, ...screen, radius: screenRadius }
    const geometry: FrameGeometry = { frame, size, body, screen: inner, silhouette: [body], landscape }
    if (phone) {
      // A pill-shaped camera near the top (or the left, sideways) and three buttons on the long sides.
      const pill = { long: short * 0.27, thick: short * 0.075, gap: short * 0.03 }
      geometry.camera = landscape
        ? { x: inner.x + pill.gap, y: inner.y + (inner.height - pill.long) / 2, width: pill.thick, height: pill.long, radius: pill.thick / 2 }
        : { x: inner.x + (inner.width - pill.long) / 2, y: inner.y + pill.gap, width: pill.long, height: pill.thick, radius: pill.thick / 2 }
      const along = landscape ? body.width : body.height
      const spots = [[0.2, 0.06], [0.3, 0.1], [0.42, 0.1]] as const
      const right = [0.28, 0.16] as const
      const button = (start: number, length: number, side: "a" | "b"): Rect => landscape
        ? { x: body.x + body.width - (start + length) * along, y: side === "a" ? 0 : body.y + body.height, width: length * along, height: edge }
        : { x: side === "a" ? 0 : body.x + body.width, y: body.y + start * along, width: edge, height: length * along }
      geometry.buttons = [...spots.map(([start, length]) => button(start, length, "a")), button(right[0], right[1], "b")]
    } else {
      const dot = bezel * 0.32
      geometry.camera = landscape
        ? { x: body.x + bezel / 2 - dot / 2, y: body.y + body.height / 2 - dot / 2, width: dot, height: dot, radius: dot / 2 }
        : { x: body.x + body.width / 2 - dot / 2, y: body.y + bezel / 2 - dot / 2, width: dot, height: dot, radius: dot / 2 }
    }
    return geometry
  }

  if (frame === "laptop") {
    const side = screen.width * 0.028
    const top = screen.width * 0.034
    const chin = screen.width * 0.042
    const lid = { width: screen.width + side * 2, height: screen.height + top + chin }
    const baseWidth = lid.width * 1.16
    const baseHeight = screen.width * 0.034
    const size = { width: baseWidth, height: lid.height + baseHeight }
    const body = { x: (baseWidth - lid.width) / 2, y: 0, ...lid, radius: screen.width * 0.03 }
    const base = { x: 0, y: lid.height - baseHeight * 0.15, width: baseWidth, height: baseHeight * 1.15, radius: baseHeight * 0.55 }
    const dot = top * 0.22
    return {
      frame, size, body, base, landscape,
      silhouette: [body, base],
      screen: { x: body.x + side, y: top, ...screen, radius: screen.width * 0.006 },
      camera: { x: size.width / 2 - dot / 2, y: top / 2 - dot / 2, width: dot, height: dot, radius: dot / 2 },
    }
  }

  // Desktop monitor: thin even bezel, then a neck and a foot.
  const bezel = screen.width * 0.016
  const body = { x: 0, y: 0, width: screen.width + bezel * 2, height: screen.height + bezel * 2, radius: screen.width * 0.012 }
  const neck = { x: body.width * 0.43, y: body.height - 1, width: body.width * 0.14, height: screen.width * 0.13 }
  const foot = { x: body.width * 0.33, y: neck.y + neck.height - 1, width: body.width * 0.34, height: screen.width * 0.024, radius: screen.width * 0.008 }
  return {
    frame, body, neck, foot, landscape,
    size: { width: body.width, height: foot.y + foot.height },
    silhouette: [body, foot],
    screen: { x: bezel, y: bezel, ...screen, radius: screen.width * 0.004 },
  }
}
