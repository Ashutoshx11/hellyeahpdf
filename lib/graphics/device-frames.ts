/**
 * The frames a picture can sit in: browser windows (light and dark, with an address bar), a laptop, a desktop
 * monitor, a phone, a tablet and a plain card. Each is our own generic drawing (no brand shapes, logos or names),
 * described as plain geometry so renderers and tests agree on where the screen is, then drawn with Canvas 2D in
 * those units. Units: the screen (or page) is 1000 units on its longer side.
 *
 * Shared by Device Mockups (screenshots) and the Screen Recorder (a video frame per call).
 */

import { clamp, coverSource, type Point, type Rect, type Size } from "./perspective.ts"

export type FrameId = "phone" | "tablet" | "laptop" | "monitor" | "browser-light" | "browser-dark" | "card"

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
  /** A border around a card or browser window (its outer edge); the window's body is its inner edge. */
  ring?: RoundRect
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
 * shorter side; devices keep their own rounding. `border`, also a % of the shorter side, wraps a card or browser
 * window in a border of that width (the `ring`), which then casts the shadow.
 */
export function frameGeometry(frame: FrameId, screen: Size, radius = 2, border = 0): FrameGeometry {
  const geometry = bareGeometry(frame, screen, radius)
  const width = (Math.min(screen.width, screen.height) * clamp(border, 0, 20)) / 100
  return width > 0 && followsShot(frame) ? bordered(geometry, width) : geometry
}

/** Moves a card or browser window `width` units in and puts a border of that width around it. */
function bordered(g: FrameGeometry, width: number): FrameGeometry {
  const move = <T extends Rect>(rect: T): T => ({ ...rect, x: rect.x + width, y: rect.y + width })
  const ring = { x: 0, y: 0, width: g.size.width + width * 2, height: g.size.height + width * 2, radius: g.body.radius + width }
  return {
    ...g,
    size: { width: ring.width, height: ring.height },
    screen: move(g.screen),
    body: move(g.body),
    toolbar: g.toolbar && move(g.toolbar),
    silhouette: [ring],
    ring,
  }
}

function bareGeometry(frame: FrameId, screen: Size, radius: number): FrameGeometry {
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

/* ---------------------------------------------------------------- drawing */

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
export type Finish = "graphite" | "silver"

/**
 * What goes on the screen: its size, the address a browser shows, and how to paint the part `source` (in the
 * picture's pixels) into `target` (frame units, already clipped to the screen).
 */
export type FrameShot = { size: Size; address?: string; paint: (ctx: Ctx, source: Rect, target: Rect) => void }

export function roundRect(ctx: Ctx | Path2D, { x, y, width, height }: Rect, radius: number) {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2))
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + width, y, x + width, y + height, r)
  ctx.arcTo(x + width, y + height, x, y + height, r)
  ctx.arcTo(x, y + height, x, y, r)
  ctx.arcTo(x, y, x + width, y, r)
  ctx.closePath()
}

const fillRound = (ctx: Ctx, rect: RoundRect, fill: string | CanvasGradient) => {
  ctx.beginPath()
  roundRect(ctx, rect, rect.radius)
  ctx.fillStyle = fill
  ctx.fill()
}

const inset = (rect: RoundRect, by: number): RoundRect => ({ x: rect.x + by, y: rect.y + by, width: rect.width - by * 2, height: rect.height - by * 2, radius: Math.max(0, rect.radius - by) })

/** Points around a rounded rectangle, for projecting its outline (shadows). */
export function outline(rect: RoundRect, steps = 6): Point[] {
  const r = Math.min(rect.radius, rect.width / 2, rect.height / 2)
  const corners = [
    { cx: rect.x + rect.width - r, cy: rect.y + r, start: -90 },
    { cx: rect.x + rect.width - r, cy: rect.y + rect.height - r, start: 0 },
    { cx: rect.x + r, cy: rect.y + rect.height - r, start: 90 },
    { cx: rect.x + r, cy: rect.y + r, start: 180 },
  ]
  return corners.flatMap(({ cx, cy, start }) => Array.from({ length: steps + 1 }, (_, step) => {
    const angle = ((start + (90 * step) / steps) * Math.PI) / 180
    return { x: cx + Math.cos(angle) * r, y: cy + Math.sin(angle) * r }
  }))
}

const FINISH = {
  graphite: { body: ["#3b3d42", "#1d1e21", "#2f3135"], rim: "rgba(255,255,255,0.16)", base: ["#45474c", "#2a2b2f", "#18191b"], lip: "rgba(255,255,255,0.22)", stand: ["#3a3c41", "#202124"] },
  silver: { body: ["#f1f2f4", "#c9ccd2", "#e4e6ea"], rim: "rgba(255,255,255,0.8)", base: ["#eef0f2", "#cfd2d7", "#a9adb4"], lip: "rgba(255,255,255,0.9)", stand: ["#e2e4e8", "#b3b7be"] },
} as const

const BROWSER = {
  "browser-light": { window: "#ffffff", bar: "#f3f4f6", line: "rgba(15,23,42,0.08)", field: "#ffffff", fieldLine: "rgba(15,23,42,0.1)", text: "#4b5563", icon: "#9ca3af", outline: "rgba(15,23,42,0.1)" },
  "browser-dark": { window: "#17181b", bar: "#232428", line: "rgba(255,255,255,0.06)", field: "#18191c", fieldLine: "rgba(255,255,255,0.08)", text: "#c7c9cf", icon: "#7c8089", outline: "rgba(255,255,255,0.1)" },
} as const

const DOTS = ["#ee6b60", "#f3be50", "#62c454"]

function metal(ctx: Ctx, rect: Rect, stops: readonly string[], vertical = false) {
  const gradient = vertical ? ctx.createLinearGradient(0, rect.y, 0, rect.y + rect.height) : ctx.createLinearGradient(rect.x, 0, rect.x + rect.width, 0)
  stops.forEach((stop, index) => gradient.addColorStop(index / (stops.length - 1), stop))
  return gradient
}

function drawShot(ctx: Ctx, shot: FrameShot, screen: RoundRect) {
  const tall = shot.size.height / shot.size.width > screen.height / screen.width
  const source = coverSource(shot.size, screen, tall ? "top" : "center")
  ctx.save()
  ctx.beginPath()
  roundRect(ctx, screen, screen.radius)
  ctx.clip()
  ctx.fillStyle = "#000"
  ctx.fillRect(screen.x, screen.y, screen.width, screen.height)
  shot.paint(ctx, source, screen)
  ctx.restore()
}

/** A faint diagonal sheen across glass screens. */
function glass(ctx: Ctx, screen: RoundRect) {
  ctx.save()
  ctx.beginPath()
  roundRect(ctx, screen, screen.radius)
  ctx.clip()
  const sheen = ctx.createLinearGradient(screen.x, screen.y, screen.x + screen.width * 0.7, screen.y + screen.height * 0.7)
  sheen.addColorStop(0, "rgba(255,255,255,0.07)")
  sheen.addColorStop(0.5, "rgba(255,255,255,0.015)")
  sheen.addColorStop(0.5001, "rgba(255,255,255,0)")
  ctx.fillStyle = sheen
  ctx.fillRect(screen.x, screen.y, screen.width, screen.height)
  ctx.restore()
}

function drawHandheld(ctx: Ctx, g: FrameGeometry, shot: FrameShot, finish: Finish, hair: number) {
  const tone = FINISH[finish]
  for (const button of g.buttons ?? []) fillRound(ctx, { ...button, radius: Math.min(button.width, button.height) / 2 }, metal(ctx, g.body, tone.body))
  fillRound(ctx, g.body, metal(ctx, g.body, tone.body))
  // A bright edge on the rim, then the black glass bezel.
  ctx.beginPath()
  roundRect(ctx, inset(g.body, hair), g.body.radius - hair)
  ctx.strokeStyle = tone.rim
  ctx.lineWidth = hair * 1.4
  ctx.stroke()
  const rim = Math.min(g.body.width, g.body.height) * (g.frame === "phone" ? 0.012 : 0.01)
  fillRound(ctx, inset(g.body, rim), "#050506")
  drawShot(ctx, shot, g.screen)
  glass(ctx, g.screen)
  if (g.camera) {
    fillRound(ctx, g.camera, "#000")
    const lens = Math.min(g.camera.width, g.camera.height) * 0.42
    const at = g.frame === "phone"
      ? (g.landscape ? { x: g.camera.x + g.camera.width / 2, y: g.camera.y + g.camera.height - g.camera.width * 0.7 } : { x: g.camera.x + g.camera.width - g.camera.height * 0.7, y: g.camera.y + g.camera.height / 2 })
      : { x: g.camera.x + g.camera.width / 2, y: g.camera.y + g.camera.height / 2 }
    ctx.beginPath()
    ctx.arc(at.x, at.y, lens / 2, 0, Math.PI * 2)
    ctx.fillStyle = "#1b2233"
    ctx.fill()
  }
}

function drawLaptop(ctx: Ctx, g: FrameGeometry, shot: FrameShot, finish: Finish, hair: number) {
  const tone = FINISH[finish]
  const lid = { ...g.body, radius: g.body.radius }
  fillRound(ctx, lid, metal(ctx, lid, tone.body))
  const edge = g.screen.width * 0.0035
  // The bezel: black glass with only the bottom corners tighter, like a hinge.
  ctx.beginPath()
  roundRect(ctx, inset(lid, edge), lid.radius - edge)
  ctx.fillStyle = "#08090a"
  ctx.fill()
  drawShot(ctx, shot, g.screen)
  glass(ctx, g.screen)
  if (g.camera) fillRound(ctx, g.camera, "#1d2230")
  const base = g.base!
  // The base: a wide slab, lit from above, with a shallow scoop in the middle of the front edge.
  ctx.beginPath()
  ctx.moveTo(base.x, base.y)
  ctx.lineTo(base.x + base.width, base.y)
  ctx.lineTo(base.x + base.width, base.y + base.height * 0.35)
  ctx.quadraticCurveTo(base.x + base.width, base.y + base.height, base.x + base.width - base.radius * 3, base.y + base.height)
  ctx.lineTo(base.x + base.radius * 3, base.y + base.height)
  ctx.quadraticCurveTo(base.x, base.y + base.height, base.x, base.y + base.height * 0.35)
  ctx.closePath()
  ctx.fillStyle = metal(ctx, base, tone.base, true)
  ctx.fill()
  ctx.fillStyle = tone.lip
  ctx.fillRect(base.x + base.radius, base.y, base.width - base.radius * 2, hair * 1.5)
  const scoop = { width: base.width * 0.13, height: base.height * 0.32 }
  ctx.beginPath()
  ctx.moveTo(base.x + (base.width - scoop.width) / 2, base.y)
  ctx.quadraticCurveTo(base.x + base.width / 2, base.y + scoop.height * 2, base.x + (base.width + scoop.width) / 2, base.y)
  ctx.closePath()
  ctx.fillStyle = "rgba(0,0,0,0.18)"
  ctx.fill()
}

function drawMonitor(ctx: Ctx, g: FrameGeometry, shot: FrameShot, finish: Finish, hair: number) {
  const tone = FINISH[finish]
  const neck = g.neck!
  const foot = g.foot!
  ctx.fillStyle = metal(ctx, neck, tone.stand)
  ctx.fillRect(neck.x, neck.y, neck.width, neck.height)
  // A soft shadow where the neck meets the back of the screen.
  const contact = ctx.createLinearGradient(0, neck.y, 0, neck.y + neck.height * 0.3)
  contact.addColorStop(0, "rgba(0,0,0,0.35)")
  contact.addColorStop(1, "rgba(0,0,0,0)")
  ctx.fillStyle = contact
  ctx.fillRect(neck.x, neck.y, neck.width, neck.height * 0.3)
  fillRound(ctx, foot, metal(ctx, foot, tone.base, true))
  ctx.fillStyle = tone.lip
  ctx.fillRect(foot.x + foot.radius, foot.y, foot.width - foot.radius * 2, hair)
  fillRound(ctx, g.body, metal(ctx, g.body, tone.body))
  const edge = g.screen.width * 0.003
  fillRound(ctx, inset(g.body, edge), "#060607")
  drawShot(ctx, shot, g.screen)
  glass(ctx, g.screen)
}

function chevron(ctx: Ctx, x: number, y: number, size: number, left: boolean) {
  ctx.beginPath()
  ctx.moveTo(x + (left ? size * 0.5 : -size * 0.5) * 0.6, y - size * 0.5)
  ctx.lineTo(x + (left ? -size * 0.5 : size * 0.5) * 0.6, y)
  ctx.lineTo(x + (left ? size * 0.5 : -size * 0.5) * 0.6, y + size * 0.5)
  ctx.stroke()
}

function drawBrowser(ctx: Ctx, g: FrameGeometry, shot: FrameShot, hair: number) {
  const theme = BROWSER[g.frame as keyof typeof BROWSER]
  const bar = g.toolbar!
  ctx.save()
  ctx.beginPath()
  roundRect(ctx, g.body, g.body.radius)
  ctx.clip()
  ctx.fillStyle = theme.window
  ctx.fillRect(0, 0, g.size.width, g.size.height)
  ctx.fillStyle = theme.bar
  ctx.fillRect(bar.x, bar.y, bar.width, bar.height)
  ctx.fillStyle = theme.line
  ctx.fillRect(bar.x, bar.y + bar.height - hair, bar.width, hair)
  // The page: square top corners under the bar, rounded bottom corners from the window's clip.
  drawShot(ctx, shot, { ...g.screen, radius: 0 })
  ctx.restore()

  const h = bar.height
  const mid = bar.y + h / 2
  // Window buttons.
  const dot = h * 0.2
  DOTS.forEach((color, index) => {
    ctx.beginPath()
    ctx.arc(h * 0.52 + index * dot * 1.75, mid, dot / 2, 0, Math.PI * 2)
    ctx.fillStyle = color
    ctx.fill()
  })
  // Back, forward.
  ctx.strokeStyle = theme.icon
  ctx.lineWidth = Math.max(hair * 1.4, h * 0.035)
  ctx.lineCap = "round"
  ctx.lineJoin = "round"
  const navX = h * 0.52 + dot * 3.5 + h * 0.62
  if (bar.width > h * 9) {
    chevron(ctx, navX, mid, h * 0.24, true)
    chevron(ctx, navX + h * 0.5, mid, h * 0.24, false)
  }
  // The address field, centred, with a padlock and the address.
  const fieldWidth = Math.min(bar.width * 0.5, Math.max(bar.width - h * 6, h * 3))
  const field: RoundRect = { x: (bar.width - fieldWidth) / 2, y: mid - h * 0.29, width: fieldWidth, height: h * 0.58, radius: h * 0.16 }
  fillRound(ctx, field, theme.field)
  ctx.beginPath()
  roundRect(ctx, inset(field, hair / 2), field.radius)
  ctx.strokeStyle = theme.fieldLine
  ctx.lineWidth = hair
  ctx.stroke()
  const fontSize = h * 0.27
  ctx.font = `500 ${fontSize}px ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`
  const text = shot.address?.trim() || "example.com"
  const lock = fontSize * 0.62
  const room = field.width - lock * 2 - fontSize * 1.6
  let shown = text
  if (ctx.measureText(shown).width > room) {
    while (shown.length > 1 && ctx.measureText(`${shown}…`).width > room) shown = shown.slice(0, -1)
    shown = `${shown}…`
  }
  const textWidth = ctx.measureText(shown).width
  const startX = field.x + (field.width - textWidth - lock * 1.6) / 2
  // Padlock: a body and a shackle.
  ctx.fillStyle = theme.icon
  ctx.fillRect(startX, mid - lock * 0.1, lock * 0.8, lock * 0.62)
  ctx.beginPath()
  ctx.lineWidth = lock * 0.14
  ctx.arc(startX + lock * 0.4, mid - lock * 0.1, lock * 0.26, Math.PI, 0)
  ctx.stroke()
  ctx.fillStyle = theme.text
  ctx.textBaseline = "middle"
  ctx.fillText(shown, startX + lock * 1.6, mid + fontSize * 0.04)

  ctx.beginPath()
  roundRect(ctx, inset(g.body, hair / 2), g.body.radius)
  ctx.strokeStyle = theme.outline
  ctx.lineWidth = hair
  ctx.stroke()
}

function drawCard(ctx: Ctx, g: FrameGeometry, shot: FrameShot, hair: number) {
  drawShot(ctx, shot, g.screen)
  ctx.beginPath()
  roundRect(ctx, inset(g.body, hair / 2), g.body.radius)
  ctx.strokeStyle = "rgba(15,23,42,0.08)"
  ctx.lineWidth = hair
  ctx.stroke()
}

export function drawFrame(ctx: Ctx, g: FrameGeometry, shot: FrameShot, finish: Finish, hair: number) {
  if (g.frame === "phone" || g.frame === "tablet") drawHandheld(ctx, g, shot, finish, hair)
  else if (g.frame === "laptop") drawLaptop(ctx, g, shot, finish, hair)
  else if (g.frame === "monitor") drawMonitor(ctx, g, shot, finish, hair)
  else if (isBrowser(g.frame)) drawBrowser(ctx, g, shot, hair)
  else drawCard(ctx, g, shot, hair)
}
