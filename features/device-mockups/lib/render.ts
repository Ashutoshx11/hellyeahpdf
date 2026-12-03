/**
 * Draws a mockup with Canvas 2D: the background, then each device drawn flat into its own sprite, then the sprite
 * warped onto the canvas through a fine triangle mesh so tilts get real perspective. Runs on the page (the preview)
 * and for exports, on the same code path, so what you see is what you save.
 */

import {
  affineFromTriangles, boundsOf, CANVAS_SHAPES, coverSource, growTriangle, isFlat, layoutRow, makeProjection, meshTriangles, projectedCorners, tiltsFor,
  type Point, type Rect, type Size,
} from "../model/geometry.ts"
import { frameGeometry, isBrowser, screenSize, type FrameGeometry, type RoundRect } from "../model/frames.ts"
import { DEFAULT_ADDRESS, gradientById, grainTile, MIME, type MockupOptions } from "../model/settings.ts"

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
type AnyCanvas = HTMLCanvasElement | OffscreenCanvas

export type ShotSource = { image: CanvasImageSource; size: Size; address?: string }
export type RenderInput = {
  options: MockupOptions
  shots: ShotSource[]
  background?: { image: CanvasImageSource; size: Size } | null
  /** Fills behind a transparent background, for formats without transparency (JPG). */
  matte?: string
}

function makeCanvas(width: number, height: number): AnyCanvas {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(width, height)
  const canvas = document.createElement("canvas")
  canvas.width = width
  canvas.height = height
  return canvas
}

function context(canvas: AnyCanvas) {
  const ctx = canvas.getContext("2d") as Ctx | null
  if (!ctx) throw new Error("This browser couldn’t make a drawing canvas. Try a smaller export size.")
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = "high"
  return ctx
}

function roundRect(ctx: Ctx | Path2D, { x, y, width, height }: Rect, radius: number) {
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
function outline(rect: RoundRect, steps = 6): Point[] {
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

/* ------------------------------------------------------------- background */

let grain: AnyCanvas | null = null
function grainCanvas() {
  if (grain) return grain
  const size = 160
  const values = grainTile(size)
  grain = makeCanvas(size, size)
  const ctx = context(grain)
  const data = ctx.createImageData(size, size)
  for (let index = 0; index < values.length; index++) {
    data.data.set([values[index], values[index], values[index], 255], index * 4)
  }
  ctx.putImageData(data, 0, 0)
  return grain
}

function drawBackground(ctx: Ctx, size: Size, input: RenderInput) {
  const { options } = input
  const { width, height } = size
  if (options.background === "transparent" || (options.background === "image" && !input.background)) {
    ctx.clearRect(0, 0, width, height)
    if (input.matte) { ctx.fillStyle = input.matte; ctx.fillRect(0, 0, width, height) }
    return
  }
  if (options.background === "solid") {
    ctx.fillStyle = options.solid
    ctx.fillRect(0, 0, width, height)
    return
  }
  if (options.background === "image" && input.background) {
    const { image, size: natural } = input.background
    const blur = (Math.min(width, height) * options.imageBlur) / 100
    // Blurred edges would fade to transparent, so a blurred image is drawn a little larger than the canvas.
    const grow = blur * 2
    const box = { width: width + grow * 2, height: height + grow * 2 }
    const source = coverSource(natural, box)
    ctx.save()
    if (blur > 0) ctx.filter = `blur(${blur}px)`
    ctx.drawImage(image, source.x, source.y, source.width, source.height, -grow, -grow, box.width, box.height)
    ctx.restore()
    return
  }
  const gradient = gradientById(options.gradient)
  // A CSS-style gradient line: long enough that the first and last colours reach the corners.
  const angle = (gradient.angle * Math.PI) / 180
  const half = (Math.abs(width * Math.sin(angle)) + Math.abs(height * Math.cos(angle))) / 2
  const [dx, dy] = [Math.sin(angle) * half, -Math.cos(angle) * half]
  const linear = ctx.createLinearGradient(width / 2 - dx, height / 2 - dy, width / 2 + dx, height / 2 + dy)
  gradient.stops.forEach((stop, index) => linear.addColorStop(index / (gradient.stops.length - 1), stop))
  ctx.fillStyle = linear
  ctx.fillRect(0, 0, width, height)
  // Soft light from the top left and a little depth in the far corner.
  const long = Math.max(width, height)
  const light = ctx.createRadialGradient(width * 0.18, height * 0.08, 0, width * 0.18, height * 0.08, long * 0.85)
  light.addColorStop(0, "rgba(255,255,255,0.22)")
  light.addColorStop(1, "rgba(255,255,255,0)")
  ctx.fillStyle = light
  ctx.fillRect(0, 0, width, height)
  const shade = ctx.createRadialGradient(width * 0.95, height * 1.05, 0, width * 0.95, height * 1.05, long * 0.75)
  shade.addColorStop(0, "rgba(0,0,0,0.16)")
  shade.addColorStop(1, "rgba(0,0,0,0)")
  ctx.fillStyle = shade
  ctx.fillRect(0, 0, width, height)
  // Fine grain keeps the gradient from banding in 8-bit exports.
  ctx.save()
  ctx.globalAlpha = 0.045
  ctx.globalCompositeOperation = "overlay"
  ctx.fillStyle = ctx.createPattern(grainCanvas(), "repeat")!
  ctx.fillRect(0, 0, width, height)
  ctx.restore()
}

/* ----------------------------------------------------------------- frames */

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

function drawShot(ctx: Ctx, shot: ShotSource, screen: RoundRect) {
  const tall = shot.size.height / shot.size.width > screen.height / screen.width
  const source = coverSource(shot.size, screen, tall ? "top" : "center")
  ctx.save()
  ctx.beginPath()
  roundRect(ctx, screen, screen.radius)
  ctx.clip()
  ctx.fillStyle = "#000"
  ctx.fillRect(screen.x, screen.y, screen.width, screen.height)
  ctx.drawImage(shot.image, source.x, source.y, source.width, source.height, screen.x, screen.y, screen.width, screen.height)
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

function drawHandheld(ctx: Ctx, g: FrameGeometry, shot: ShotSource, options: MockupOptions, hair: number) {
  const finish = FINISH[options.finish]
  for (const button of g.buttons ?? []) fillRound(ctx, { ...button, radius: Math.min(button.width, button.height) / 2 }, metal(ctx, g.body, finish.body))
  fillRound(ctx, g.body, metal(ctx, g.body, finish.body))
  // A bright edge on the rim, then the black glass bezel.
  ctx.beginPath()
  roundRect(ctx, inset(g.body, hair), g.body.radius - hair)
  ctx.strokeStyle = finish.rim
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

function drawLaptop(ctx: Ctx, g: FrameGeometry, shot: ShotSource, options: MockupOptions, hair: number) {
  const finish = FINISH[options.finish]
  const lid = { ...g.body, radius: g.body.radius }
  fillRound(ctx, lid, metal(ctx, lid, finish.body))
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
  ctx.fillStyle = metal(ctx, base, finish.base, true)
  ctx.fill()
  ctx.fillStyle = finish.lip
  ctx.fillRect(base.x + base.radius, base.y, base.width - base.radius * 2, hair * 1.5)
  const scoop = { width: base.width * 0.13, height: base.height * 0.32 }
  ctx.beginPath()
  ctx.moveTo(base.x + (base.width - scoop.width) / 2, base.y)
  ctx.quadraticCurveTo(base.x + base.width / 2, base.y + scoop.height * 2, base.x + (base.width + scoop.width) / 2, base.y)
  ctx.closePath()
  ctx.fillStyle = "rgba(0,0,0,0.18)"
  ctx.fill()
}

function drawMonitor(ctx: Ctx, g: FrameGeometry, shot: ShotSource, options: MockupOptions, hair: number) {
  const finish = FINISH[options.finish]
  const neck = g.neck!
  const foot = g.foot!
  ctx.fillStyle = metal(ctx, neck, finish.stand)
  ctx.fillRect(neck.x, neck.y, neck.width, neck.height)
  // A soft shadow where the neck meets the back of the screen.
  const contact = ctx.createLinearGradient(0, neck.y, 0, neck.y + neck.height * 0.3)
  contact.addColorStop(0, "rgba(0,0,0,0.35)")
  contact.addColorStop(1, "rgba(0,0,0,0)")
  ctx.fillStyle = contact
  ctx.fillRect(neck.x, neck.y, neck.width, neck.height * 0.3)
  fillRound(ctx, foot, metal(ctx, foot, finish.base, true))
  ctx.fillStyle = finish.lip
  ctx.fillRect(foot.x + foot.radius, foot.y, foot.width - foot.radius * 2, hair)
  fillRound(ctx, g.body, metal(ctx, g.body, finish.body))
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

function drawBrowser(ctx: Ctx, g: FrameGeometry, shot: ShotSource, hair: number) {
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
  const text = shot.address?.trim() || DEFAULT_ADDRESS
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

function drawCard(ctx: Ctx, g: FrameGeometry, shot: ShotSource, hair: number) {
  drawShot(ctx, shot, g.screen)
  ctx.beginPath()
  roundRect(ctx, inset(g.body, hair / 2), g.body.radius)
  ctx.strokeStyle = "rgba(15,23,42,0.08)"
  ctx.lineWidth = hair
  ctx.stroke()
}

function drawFrame(ctx: Ctx, g: FrameGeometry, shot: ShotSource, options: MockupOptions, hair: number) {
  if (g.frame === "phone" || g.frame === "tablet") drawHandheld(ctx, g, shot, options, hair)
  else if (g.frame === "laptop") drawLaptop(ctx, g, shot, options, hair)
  else if (g.frame === "monitor") drawMonitor(ctx, g, shot, options, hair)
  else if (isBrowser(g.frame)) drawBrowser(ctx, g, shot, hair)
  else drawCard(ctx, g, shot, hair)
}

/* ------------------------------------------------------------- compose */

export type Placed = { geometry: FrameGeometry; rect: Rect; scale: number }

/** Where every device lands on a canvas of this size; shared by the renderer and the tests. */
export function placeDevices(options: MockupOptions, shots: { size: Size }[], canvas: Size) {
  const geometries = shots.map((shot) => frameGeometry(options.frame, screenSize(options.frame, shot.size), options.radius))
  const tilts = tiltsFor(shots.length, options.tilt, options.arrangement)
  const projected = geometries.map((geometry, index) => projectedCorners(geometry.size, tilts[index]))
  const rects = layoutRow({ canvas, padding: options.padding, gap: options.gap, footprints: projected.map((item) => item.bounds) })
  return geometries.map((geometry, index) => ({ geometry, tilt: tilts[index], bounds: projected[index].bounds, rect: rects[index], scale: rects[index].width / projected[index].bounds.width }))
}

function drawShadow(ctx: Ctx, points: Point[][], strength: number, size: number) {
  if (strength <= 0) return
  const s = strength / 100
  const layers = [
    { blur: size * 0.012, y: size * 0.004, alpha: 0.18 * s + 0.04 },
    { blur: size * 0.09 * s + size * 0.02, y: size * 0.05 * s, alpha: 0.32 * s },
  ]
  const away = 100_000
  for (const layer of layers) {
    ctx.save()
    ctx.shadowColor = `rgba(8,10,20,${layer.alpha.toFixed(3)})`
    ctx.shadowBlur = layer.blur
    ctx.shadowOffsetX = away
    ctx.shadowOffsetY = layer.y
    ctx.beginPath()
    // The shape itself is drawn far off the canvas; only its shadow, offset back, lands.
    for (const polygon of points) {
      polygon.forEach((point, index) => (index ? ctx.lineTo(point.x - away, point.y) : ctx.moveTo(point.x - away, point.y)))
      ctx.closePath()
    }
    ctx.fillStyle = "#000"
    ctx.fill("nonzero")
    ctx.restore()
  }
}

/** Draws the mockup onto `canvas`, which already has its final pixel size. */
export function renderMockup(canvas: AnyCanvas, input: RenderInput) {
  const ctx = context(canvas)
  const size = { width: canvas.width, height: canvas.height }
  const { options, shots } = input
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  drawBackground(ctx, size, input)
  if (!shots.length) return
  // One "pixel" at 1x, so hairlines stay hairlines at every export scale and in the preview.
  const pixel = canvas.width / CANVAS_SHAPES[options.shape].width
  const placed = placeDevices(options, shots, size)

  placed.forEach(({ geometry, tilt, bounds, rect, scale }, index) => {
    const project = makeProjection(geometry.size, tilt)
    const center = { x: geometry.size.width / 2, y: geometry.size.height / 2 }
    const toCanvas = (point: Point) => {
      const p = project({ x: point.x - center.x, y: point.y - center.y })
      return { x: rect.x + (p.x - bounds.x) * scale, y: rect.y + (p.y - bounds.y) * scale }
    }
    const shortSide = Math.min(rect.width, rect.height)
    drawShadow(ctx, geometry.silhouette.map((part) => outline(part).map(toCanvas)), options.shadow, Math.max(shortSide, Math.min(size.width, size.height) * 0.5))

    // The device, flat, at the resolution it will be shown (a bit more when tilted, for the near edge).
    const flat = isFlat(tilt)
    const resolution = scale * (flat ? 1 : 1.2)
    const pad = 2
    const sprite = makeCanvas(Math.ceil(geometry.size.width * resolution + pad * 2), Math.ceil(geometry.size.height * resolution + pad * 2))
    const sctx = context(sprite)
    sctx.setTransform(resolution, 0, 0, resolution, pad, pad)
    drawFrame(sctx, geometry, shots[index], options, pixel / resolution)

    if (flat) {
      ctx.drawImage(sprite, rect.x - pad, rect.y - pad)
      return
    }
    const fromSprite = (point: Point) => toCanvas({ x: (point.x - pad) / resolution, y: (point.y - pad) / resolution })
    const divisions = Math.min(28, Math.max(10, Math.round(Math.max(rect.width, rect.height) / 60)))
    for (const triangle of meshTriangles({ width: sprite.width, height: sprite.height }, divisions, fromSprite)) {
      const [a, b, c, d, e, f] = affineFromTriangles(triangle.source, triangle.target)
      const grown = growTriangle(triangle.target, 0.6)
      const box = boundsOf(triangle.source)
      const sx = Math.max(0, Math.floor(box.x) - 2)
      const sy = Math.max(0, Math.floor(box.y) - 2)
      const sw = Math.min(sprite.width - sx, Math.ceil(box.width) + 4)
      const sh = Math.min(sprite.height - sy, Math.ceil(box.height) + 4)
      ctx.save()
      ctx.beginPath()
      ctx.moveTo(grown[0].x, grown[0].y)
      ctx.lineTo(grown[1].x, grown[1].y)
      ctx.lineTo(grown[2].x, grown[2].y)
      ctx.closePath()
      ctx.clip()
      ctx.setTransform(a, b, c, d, e, f)
      ctx.drawImage(sprite, sx, sy, sw, sh, sx, sy, sw, sh)
      ctx.restore()
    }
  })
}

/** Renders at the export size and encodes it. */
export async function exportMockup(input: RenderInput, size: Size): Promise<Blob> {
  const { format, quality } = input.options
  const canvas = makeCanvas(size.width, size.height)
  renderMockup(canvas, { ...input, matte: format === "jpeg" ? "#ffffff" : undefined })
  const type = MIME[format]
  const blob = "convertToBlob" in canvas
    ? await canvas.convertToBlob({ type, quality: quality / 100 })
    : await new Promise<Blob | null>((resolve) => (canvas as HTMLCanvasElement).toBlob(resolve, type, quality / 100))
  if (!blob) throw new Error("The image couldn’t be saved. Try a smaller size.")
  if (blob.type !== type) throw new Error(`This browser can’t save ${format === "webp" ? "WebP" : format.toUpperCase()} images. Try PNG.`)
  return blob
}
