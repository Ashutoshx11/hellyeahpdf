/**
 * The one renderer for Launch Video and Animated Typography. It draws the frame at time `t` with Canvas 2D on any
 * canvas: the preview on the page and the export in the media worker call the same functions with the same
 * document, so what you see is what you get. Media comes through `MediaSource`: on the page that's images and
 * <video> elements, in the worker images and decoded video frames.
 *
 * Sizes are designed at 1080 px on the shorter side and scaled by `u`, so every aspect ratio and export size
 * looks the same.
 */

import { drawFrame, frameGeometry, outline, screenSize, type FrameGeometry, type FrameId } from "../graphics/device-frames.ts"
import { affineFromTriangles, boundsOf, growTriangle, isFlat, makeProjection, meshTriangles, type Point, type Size } from "../graphics/perspective.ts"
import { clamp01, easeBy, windowProgress } from "./easing.ts"
import {
  FONTS, GRADIENTS, TYPE_SIZES,
  type Background, type FeatureScene, type GridScene, type LaunchProject, type OutroScene, type QuoteScene, type Scene, type StatScene, type Theme, type TitleScene, type TypographyProject,
} from "./project.ts"
import { animationEnd, drawAnimatedText, layoutText, type Ctx, type TextAnimation, type TextStyle } from "./text-animations.ts"
import { momentAt, totalDuration } from "./timing.ts"
import { cameraAt, transitionLayers, type LayerState } from "./transitions.ts"

export type MediaFrame = { source: CanvasImageSource; width: number; height: number; still: boolean }
export type MediaSource = { frame: (id: string, time: number) => MediaFrame | null }

export const NO_MEDIA: MediaSource = { frame: () => null }

type AnyCanvas = OffscreenCanvas | HTMLCanvasElement

function makeCanvas(width: number, height: number): AnyCanvas {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(Math.max(1, width), Math.max(1, height))
  return Object.assign(document.createElement("canvas"), { width: Math.max(1, width), height: Math.max(1, height) })
}

function context2d(canvas: AnyCanvas) {
  const ctx = canvas.getContext("2d") as Ctx | null
  if (!ctx) throw new Error("This browser couldn’t make a drawing canvas.")
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = "high"
  return ctx
}

/* ------------------------------------------------------------- colour */

export type Palette = { text: string; muted: string; surface: string; border: string; accent: string; onAccent: string; shadow: string }

function rgb(hex: string): [number, number, number] {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  const value = match ? parseInt(match[1], 16) : 0x6c55ff
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255]
}

export function luminance(hex: string) {
  const [r, g, b] = rgb(hex).map((v) => {
    const c = v / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export const withAlpha = (hex: string, alpha: number) => `rgba(${rgb(hex).join(",")},${clamp01(alpha).toFixed(3)})`

/** Dark or white text, whichever reads better on the accent. */
export const inkOn = (hex: string) => (luminance(hex) > 0.36 ? "#0b0c10" : "#ffffff")

export function palette(theme: Theme, accent: string, text?: string): Palette {
  const dark = theme === "dark"
  return {
    text: text || (dark ? "#f5f5f7" : "#0d0f14"),
    muted: dark ? "rgba(235,235,245,0.66)" : "rgba(17,20,28,0.62)",
    surface: dark ? "rgba(255,255,255,0.055)" : "rgba(255,255,255,0.72)",
    border: dark ? "rgba(255,255,255,0.1)" : "rgba(15,23,42,0.08)",
    accent,
    onAccent: inkOn(accent),
    shadow: dark ? "rgba(0,0,0,0.5)" : "rgba(15,23,42,0.16)",
  }
}

/* ------------------------------------------------------------- background */

let grain: AnyCanvas | null = null
function grainTile() {
  if (grain) return grain
  const size = 128
  grain = makeCanvas(size, size)
  const ctx = context2d(grain)
  const data = ctx.createImageData(size, size)
  let seed = 7
  for (let i = 0; i < size * size; i++) {
    seed = (seed * 16807) % 2147483647
    const v = 96 + (seed % 64)
    data.data.set([v, v, v, 255], i * 4)
  }
  ctx.putImageData(data, 0, 0)
  return grain
}

export function drawBackground(ctx: Ctx, size: Size, background: Background, theme: Theme, accent: string, media: MediaSource, t: number) {
  const { width, height } = size
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  if (background.kind === "transparent") {
    ctx.clearRect(0, 0, width, height)
    ctx.restore()
    return
  }
  const picture = background.kind === "image" && background.imageId ? media.frame(background.imageId, t) : null
  if (background.kind === "solid") {
    ctx.fillStyle = background.color
    ctx.fillRect(0, 0, width, height)
  } else if (picture) {
    const scale = Math.max(width / picture.width, height / picture.height) * 1.04
    const w = picture.width * scale
    const h = picture.height * scale
    // A slow drift, so a still picture doesn't look frozen.
    const drift = Math.sin(t * 0.12) * (w - width) * 0.4
    ctx.drawImage(picture.source, (width - w) / 2 + drift, (height - h) / 2, w, h)
    ctx.fillStyle = theme === "dark" ? `rgba(6,7,10,${background.shade})` : `rgba(255,255,255,${background.shade})`
    ctx.fillRect(0, 0, width, height)
  } else {
    const gradient = GRADIENTS[background.gradient] ?? GRADIENTS.graphite
    const angle = (gradient.angle * Math.PI) / 180
    const half = (Math.abs(width * Math.sin(angle)) + Math.abs(height * Math.cos(angle))) / 2
    const [dx, dy] = [Math.sin(angle) * half, -Math.cos(angle) * half]
    const linear = ctx.createLinearGradient(width / 2 - dx, height / 2 - dy, width / 2 + dx, height / 2 + dy)
    gradient.stops.forEach((stop, index) => linear.addColorStop(index / (gradient.stops.length - 1), stop))
    ctx.fillStyle = linear
    ctx.fillRect(0, 0, width, height)
  }
  if (background.glow) {
    const long = Math.max(width, height)
    const strength = theme === "dark" ? 0.3 : 0.2
    const glows = [
      { x: 0.5 + 0.28 * Math.sin(t * 0.17), y: 0.18 + 0.1 * Math.cos(t * 0.13), r: 0.75, a: strength },
      { x: 0.85 - 0.2 * Math.cos(t * 0.11), y: 0.95 - 0.08 * Math.sin(t * 0.19), r: 0.6, a: strength * 0.6 },
    ]
    for (const glow of glows) {
      const radial = ctx.createRadialGradient(glow.x * width, glow.y * height, 0, glow.x * width, glow.y * height, glow.r * long)
      radial.addColorStop(0, withAlpha(accent, glow.a))
      radial.addColorStop(1, withAlpha(accent, 0))
      ctx.fillStyle = radial
      ctx.fillRect(0, 0, width, height)
    }
  }
  // Fine grain keeps gradients from banding once encoded.
  ctx.globalAlpha = theme === "dark" ? 0.05 : 0.035
  ctx.globalCompositeOperation = "overlay"
  ctx.fillStyle = ctx.createPattern(grainTile(), "repeat")!
  ctx.fillRect(0, 0, width, height)
  ctx.restore()
}

/* ------------------------------------------------------------- helpers */

type Frame = { ctx: Ctx; width: number; height: number; u: number; pal: Palette; family: string; weight: number; tracking: number; media: MediaSource; doc: LaunchProject }

/** Supporting text after the headline: a soft rise once the headline is mostly in. */
const follow = (headline: TextAnimation, extra = 0): TextAnimation => ({ preset: "rise", delay: headline.delay + animationEnd(headline) * 0.45 + 0.15 + extra, duration: 0.7, easing: "out" })
const fadeIn = (delay: number, duration = 0.6): TextAnimation => ({ preset: "fade", delay, duration, easing: "out" })

function style(f: Frame, size: number, maxWidth: number, extra: Partial<TextStyle> = {}): TextStyle {
  return { family: f.family, size: size * f.u, weight: f.weight, color: f.pal.text, lineHeight: 1.08, align: "center", maxWidth, tracking: f.tracking, accent: f.pal.accent, ...extra }
}

/** The largest size (down to 45%) at which `text` fits in `maxLines` lines and `maxHeight`. */
function fitStyle(ctx: Ctx, text: string, base: TextStyle, maxLines: number, maxHeight = Infinity): TextStyle {
  let current = base
  for (let step = 0; step < 12; step++) {
    const layout = layoutText(ctx, text, current)
    const longest = Math.max(0, ...text.split(/\s+/).map((word) => layoutText(ctx, word, { ...current, maxWidth: 1e6 }).width))
    if (layout.lines.length <= maxLines && layout.height <= maxHeight && longest <= current.maxWidth) return current
    current = { ...current, size: current.size * 0.92 }
    if (current.size < base.size * 0.45) break
  }
  return current
}

/** Stacks blocks vertically around `centerY`; returns each block's top. */
function stack(heights: number[], gaps: number[], centerY: number) {
  const total = heights.reduce((sum, h) => sum + h, 0) + gaps.reduce((sum, g) => sum + g, 0)
  let y = centerY - total / 2
  return heights.map((height, index) => {
    const top = y
    y += height + (gaps[index] ?? 0)
    return top
  })
}

function appear(local: number, delay: number, duration: number, easing: "out" | "back" | "expo" = "out") {
  return easeBy(easing, windowProgress(local, delay, duration))
}

/* ------------------------------------------------------------- devices */

let sprite: AnyCanvas | null = null
const stills = new Map<string, AnyCanvas>()

/** A placeholder app screen in the brand colours, for feature scenes without a screenshot yet. */
const placeholders = new Map<string, AnyCanvas>()
function placeholderScreen(theme: Theme, accent: string, tall: boolean): MediaFrame {
  const key = `${theme}|${accent}|${tall}`
  let canvas = placeholders.get(key)
  const [width, height] = tall ? [780, 1690] : [1600, 1000]
  if (!canvas) {
    canvas = makeCanvas(width, height)
    const ctx = context2d(canvas)
    const dark = theme === "dark"
    const bg = dark ? "#111318" : "#f7f8fa"
    const panel = dark ? "#181b22" : "#ffffff"
    const line = dark ? "rgba(255,255,255,0.08)" : "rgba(15,23,42,0.07)"
    const soft = dark ? "rgba(255,255,255,0.12)" : "rgba(15,23,42,0.09)"
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, width, height)
    const bar = (x: number, y: number, w: number, h: number, color: string, r = h / 2) => { ctx.fillStyle = color; ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fill() }
    if (tall) {
      bar(48, 120, 300, 34, soft, 10)
      bar(48, 180, 480, 22, line, 8)
      bar(40, 250, width - 80, 520, panel, 36)
      ctx.strokeStyle = line; ctx.lineWidth = 2; ctx.beginPath(); ctx.roundRect(40, 250, width - 80, 520, 36); ctx.stroke()
      bar(80, 300, 200, 26, soft, 8)
      bar(80, 346, 340, 64, accent, 14)
      const points = [0.75, 0.6, 0.66, 0.42, 0.5, 0.3, 0.36, 0.2]
      ctx.strokeStyle = accent; ctx.lineWidth = 8; ctx.lineJoin = "round"; ctx.beginPath()
      points.forEach((p, i) => { const x = 80 + (i * (width - 160)) / (points.length - 1); const y = 470 + p * 260; if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y) })
      ctx.stroke()
      for (let i = 0; i < 4; i++) {
        const y = 820 + i * 200
        bar(40, y, width - 80, 170, panel, 28)
        bar(80, y + 40, 90, 90, withAlpha(accent, 0.22), 24)
        bar(200, y + 48, 300, 26, soft, 8)
        bar(200, y + 96, 420, 20, line, 8)
      }
    } else {
      bar(0, 0, 300, height, panel, 0)
      ctx.fillStyle = line; ctx.fillRect(300, 0, 2, height)
      bar(40, 48, 44, 44, accent, 12)
      bar(100, 58, 140, 24, soft, 8)
      for (let i = 0; i < 6; i++) bar(40, 150 + i * 64, i === 1 ? 220 : 180 - (i % 3) * 30, 22, i === 1 ? withAlpha(accent, 0.3) : line, 8)
      bar(360, 56, 360, 36, soft, 10)
      bar(width - 220, 52, 160, 44, accent, 12)
      const cards = [0, 1, 2]
      cards.forEach((i) => {
        const x = 360 + i * 400
        bar(x, 140, 370, 170, panel, 20)
        ctx.strokeStyle = line; ctx.lineWidth = 2; ctx.beginPath(); ctx.roundRect(x, 140, 370, 170, 20); ctx.stroke()
        bar(x + 30, 172, 120, 20, soft, 6)
        bar(x + 30, 214, 180, 48, i === 0 ? accent : soft, 10)
      })
      bar(360, 340, 1180, 600, panel, 22)
      ctx.strokeStyle = line; ctx.lineWidth = 2; ctx.beginPath(); ctx.roundRect(360, 340, 1180, 600, 22); ctx.stroke()
      const points = [0.7, 0.62, 0.68, 0.5, 0.56, 0.38, 0.44, 0.3, 0.24, 0.16]
      const area = new Path2D()
      points.forEach((p, i) => { const x = 400 + (i * 1100) / (points.length - 1); const y = 420 + p * 460; if (i) area.lineTo(x, y); else area.moveTo(x, y) })
      ctx.strokeStyle = accent; ctx.lineWidth = 6; ctx.lineJoin = "round"; ctx.stroke(area)
      const fill = new Path2D(area)
      fill.lineTo(1500, 900); fill.lineTo(400, 900); fill.closePath()
      const shade = ctx.createLinearGradient(0, 420, 0, 900)
      shade.addColorStop(0, withAlpha(accent, 0.28)); shade.addColorStop(1, withAlpha(accent, 0))
      ctx.fillStyle = shade; ctx.fill(fill)
      for (let i = 0; i < 4; i++) { ctx.fillStyle = line; ctx.fillRect(400, 480 + i * 110, 1100, 2) }
    }
    placeholders.set(key, canvas)
  }
  return { source: canvas, width, height, still: true }
}

function drawShadow(ctx: Ctx, polygons: Point[][], size: number, dark: boolean) {
  const layers = [
    { blur: size * 0.02, y: size * 0.01, alpha: dark ? 0.45 : 0.14 },
    { blur: size * 0.12, y: size * 0.07, alpha: dark ? 0.55 : 0.2 },
  ]
  const away = 100_000
  for (const layer of layers) {
    ctx.save()
    ctx.shadowColor = `rgba(6,8,16,${layer.alpha})`
    ctx.shadowBlur = layer.blur
    ctx.shadowOffsetX = away
    ctx.shadowOffsetY = layer.y
    ctx.beginPath()
    for (const polygon of polygons) {
      polygon.forEach((point, index) => (index ? ctx.lineTo(point.x - away, point.y) : ctx.moveTo(point.x - away, point.y)))
      ctx.closePath()
    }
    ctx.fillStyle = "#000"
    ctx.fill("nonzero")
    ctx.restore()
  }
}

/**
 * A screenshot or clip in a device frame, fitted into `box` (its centre and size), moved by the scene's camera at
 * progress `p`. Tilted devices are warped through a triangle mesh, as in Device Mockups.
 */
function drawDevice(f: Frame, scene: FeatureScene, shot: MediaFrame, box: { cx: number; cy: number; width: number; height: number }, p: number, side: -1 | 1, key: string) {
  const { ctx } = f
  const frame: FrameId = scene.frame
  const geometry: FrameGeometry = frameGeometry(frame, screenSize(frame, { width: shot.width, height: shot.height }), 1.6)
  const camera = cameraAt(scene.camera, p, side)
  const tilt = { x: camera.tiltX, y: camera.tiltY, z: camera.tiltZ }
  const flat = isFlat(tilt)
  // Fitted untilted, so a tilt animating doesn't make the device change size.
  const scale = Math.min(box.width / geometry.size.width, box.height / geometry.size.height) * camera.scale
  const center = { x: box.cx + camera.dx * geometry.size.width * scale, y: box.cy + camera.dy * geometry.size.height * scale }
  const project = makeProjection(geometry.size, tilt)
  const half = { x: geometry.size.width / 2, y: geometry.size.height / 2 }
  const toCanvas = (point: Point) => {
    const q = project({ x: point.x - half.x, y: point.y - half.y })
    return { x: center.x + q.x * scale, y: center.y + q.y * scale }
  }
  drawShadow(ctx, geometry.silhouette.map((part) => outline(part).map(toCanvas)), Math.min(box.width, box.height), f.doc.brand.theme === "dark")

  const resolution = scale * (flat ? 1 : 1.15)
  const pad = 2
  const width = Math.ceil(geometry.size.width * resolution + pad * 2)
  const height = Math.ceil(geometry.size.height * resolution + pad * 2)
  const cacheKey = shot.still ? `${key}|${frame}|${width}x${height}|${scene.address}` : ""
  let image = cacheKey ? stills.get(cacheKey) : undefined
  if (!image) {
    image = cacheKey ? makeCanvas(width, height) : (sprite ??= makeCanvas(width, height))
    if (image.width !== width || image.height !== height) { image.width = width; image.height = height }
    const sctx = context2d(image)
    sctx.setTransform(1, 0, 0, 1, 0, 0)
    sctx.clearRect(0, 0, width, height)
    sctx.setTransform(resolution, 0, 0, resolution, pad, pad)
    drawFrame(sctx, geometry, {
      size: { width: shot.width, height: shot.height },
      address: scene.address || "yourproduct.com",
      paint: (c, source, target) => c.drawImage(shot.source, source.x, source.y, source.width, source.height, target.x, target.y, target.width, target.height),
    }, "graphite", 1 / resolution)
    if (cacheKey) {
      if (stills.size > 12) stills.clear()
      stills.set(cacheKey, image)
    }
  }
  if (flat) {
    const topLeft = toCanvas({ x: 0, y: 0 })
    ctx.drawImage(image, topLeft.x - (pad * scale) / resolution, topLeft.y - (pad * scale) / resolution, (width * scale) / resolution, (height * scale) / resolution)
    return
  }
  const source = image
  const fromSprite = (point: Point) => toCanvas({ x: (point.x - pad) / resolution, y: (point.y - pad) / resolution })
  const divisions = Math.min(20, Math.max(8, Math.round(Math.max(box.width, box.height) / 90)))
  for (const triangle of meshTriangles({ width, height }, divisions, fromSprite)) {
    const [a, b, c, d, e, g] = affineFromTriangles(triangle.source, triangle.target)
    const grown = growTriangle(triangle.target, 0.6)
    const bounds = boundsOf(triangle.source)
    const sx = Math.max(0, Math.floor(bounds.x) - 2)
    const sy = Math.max(0, Math.floor(bounds.y) - 2)
    const sw = Math.min(width - sx, Math.ceil(bounds.width) + 4)
    const sh = Math.min(height - sy, Math.ceil(bounds.height) + 4)
    if (sw <= 0 || sh <= 0) continue
    ctx.save()
    ctx.beginPath()
    ctx.moveTo(grown[0].x, grown[0].y)
    ctx.lineTo(grown[1].x, grown[1].y)
    ctx.lineTo(grown[2].x, grown[2].y)
    ctx.closePath()
    ctx.clip()
    ctx.transform(a, b, c, d, e, g)
    ctx.drawImage(source, sx, sy, sw, sh, sx, sy, sw, sh)
    ctx.restore()
  }
}

/* ------------------------------------------------------------- scenes */

function drawEyebrow(f: Frame, text: string, centerX: number, top: number, local: number, align: "center" | "left" = "center") {
  if (!text.trim()) return 0
  const { ctx, u, pal } = f
  const s: TextStyle = style(f, 24, f.width, { weight: 650, tracking: 0.08, color: pal.text, align: "left", lineHeight: 1 })
  const label = text.toUpperCase()
  const layout = layoutText(ctx, label, s)
  const padX = 22 * u
  const dot = 10 * u
  const width = layout.width + padX * 2 + dot + 14 * u
  const height = 54 * u
  const x = align === "center" ? centerX - width / 2 : centerX
  const p = appear(local, 0.05, 0.7)
  ctx.save()
  ctx.globalAlpha *= p
  ctx.translate(0, (1 - p) * 12 * u)
  ctx.fillStyle = withAlpha(pal.accent, 0.14)
  ctx.strokeStyle = withAlpha(pal.accent, 0.38)
  ctx.lineWidth = Math.max(1, 1.5 * u)
  ctx.beginPath()
  ctx.roundRect(x, top, width, height, height / 2)
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = pal.accent
  ctx.beginPath()
  ctx.arc(x + padX + dot / 2, top + height / 2, dot / 2, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
  ctx.save()
  ctx.globalAlpha *= p
  drawAnimatedText(ctx, label, s, x + padX + dot + 14 * u, top + (height - 24 * u) / 2 + (1 - p) * 12 * u, { time: local, animation: { preset: "none", delay: 0, duration: 0, easing: "out" } })
  ctx.restore()
  return height
}

function drawTitle(f: Frame, scene: TitleScene, local: number) {
  const { ctx, width, height, u } = f
  const maxWidth = width * (width > height ? 0.76 : 0.84)
  const left = (width - maxWidth) / 2
  const title = fitStyle(ctx, scene.title, style(f, width > height ? 132 : 118, maxWidth, { lineHeight: 1.04 }), 3, height * 0.5)
  const subtitle = style(f, 40, Math.min(maxWidth, 1200 * u), { weight: 450, color: f.pal.muted, tracking: 0, lineHeight: 1.35 })
  const hasEyebrow = Boolean(scene.eyebrow.trim())
  const titleHeight = layoutText(ctx, scene.title, title).height
  const subHeight = scene.subtitle.trim() ? layoutText(ctx, scene.subtitle, subtitle).height : 0
  const [eyebrowTop, titleTop, subTop] = stack([hasEyebrow ? 54 * u : 0, titleHeight, subHeight], [hasEyebrow ? 40 * u : 0, subHeight ? 34 * u : 0], height / 2)
  if (hasEyebrow) drawEyebrow(f, scene.eyebrow, width / 2, eyebrowTop, local)
  drawAnimatedText(ctx, scene.title, title, left, titleTop, { time: local, animation: scene.text })
  if (subHeight) drawAnimatedText(ctx, scene.subtitle, subtitle, (width - subtitle.maxWidth) / 2, subTop, { time: local, animation: follow(scene.text) })
}

function drawFeature(f: Frame, scene: FeatureScene, local: number) {
  const { ctx, width, height, u, pal, doc } = f
  const wide = width / height > 1.2
  const p = clamp01(local / Math.max(0.1, scene.duration))
  const picture = scene.mediaId ? f.media.frame(scene.mediaId, local) : null
  const tallFrame = scene.frame === "phone" || (picture ? picture.height > picture.width * 1.15 : false)
  const shot = picture ?? placeholderScreen(doc.brand.theme, pal.accent, scene.frame === "phone")
  const side: -1 | 1 = scene.layout === "right" ? -1 : 1
  // The device rises in as the scene starts.
  const enter = appear(local, 0.1, 1.1, "expo")
  ctx.save()
  ctx.globalAlpha *= clamp01(enter * 1.4)
  const lift = (1 - enter) * 60 * u

  if (wide && scene.layout !== "center") {
    const deviceShare = tallFrame ? 0.4 : 0.58
    const textWidth = width * (tallFrame ? 0.42 : 0.3)
    const deviceBox = { width: width * deviceShare, height: height * 0.78 }
    const gap = width * 0.05
    const total = deviceBox.width + gap + textWidth
    const startX = (width - total) / 2
    const deviceCx = scene.layout === "left" ? startX + deviceBox.width / 2 : startX + textWidth + gap + deviceBox.width / 2
    const textX = scene.layout === "left" ? startX + deviceBox.width + gap : startX
    drawDevice(f, scene, shot, { cx: deviceCx, cy: height / 2 + lift, ...deviceBox }, p, scene.layout === "left" ? 1 : -1, scene.mediaId ?? "placeholder")
    ctx.restore()
    const head = fitStyle(ctx, scene.headline, style(f, 76, textWidth, { align: "left", lineHeight: 1.06 }), 4, height * 0.5)
    const sub = style(f, 32, textWidth, { align: "left", weight: 450, color: pal.muted, tracking: 0, lineHeight: 1.4 })
    const headHeight = layoutText(ctx, scene.headline, head).height
    const subHeight = scene.subtitle.trim() ? layoutText(ctx, scene.subtitle, sub).height : 0
    const [headTop, subTop] = stack([headHeight, subHeight], [subHeight ? 28 * u : 0], height / 2)
    drawAnimatedText(ctx, scene.headline, head, textX, headTop, { time: local, animation: scene.text })
    if (subHeight) drawAnimatedText(ctx, scene.subtitle, sub, textX, subTop, { time: local, animation: follow(scene.text) })
    return
  }

  // Text on top, device below.
  const maxWidth = width * 0.84
  const head = fitStyle(ctx, scene.headline, style(f, wide ? 76 : 84, maxWidth, { lineHeight: 1.06 }), 3, height * 0.22)
  const sub = style(f, wide ? 32 : 36, maxWidth * 0.92, { weight: 450, color: pal.muted, tracking: 0, lineHeight: 1.4 })
  const headHeight = layoutText(ctx, scene.headline, head).height
  const subHeight = scene.subtitle.trim() ? layoutText(ctx, scene.subtitle, sub).height : 0
  const top = height * (wide ? 0.09 : 0.1)
  const textBottom = top + headHeight + (subHeight ? 24 * u + subHeight : 0)
  const deviceTop = textBottom + height * 0.04
  const deviceBox = { width: width * (wide ? 0.66 : 0.86), height: height - deviceTop - height * 0.05 }
  drawDevice(f, scene, shot, { cx: width / 2, cy: deviceTop + deviceBox.height / 2 + lift, ...deviceBox }, p, side, scene.mediaId ?? "placeholder")
  ctx.restore()
  drawAnimatedText(ctx, scene.headline, head, (width - maxWidth) / 2, top, { time: local, animation: scene.text })
  if (subHeight) drawAnimatedText(ctx, scene.subtitle, sub, (width - sub.maxWidth) / 2, top + headHeight + 24 * u, { time: local, animation: follow(scene.text) })
}

function drawGrid(f: Frame, scene: GridScene, local: number) {
  const { ctx, width, height, u, pal } = f
  const items = scene.items.slice(0, 4)
  const wide = width / height > 1.2
  const columns = wide ? Math.max(1, items.length) : items.length === 3 ? 1 : Math.min(2, Math.max(1, items.length))
  const rows = Math.ceil(items.length / columns)
  const maxWidth = width * 0.84
  const head = fitStyle(ctx, scene.headline, style(f, wide ? 72 : 76, maxWidth, { lineHeight: 1.06 }), 2, height * 0.2)
  const headHeight = scene.headline.trim() ? layoutText(ctx, scene.headline, head).height : 0
  const gap = 26 * u
  const cardWidth = (maxWidth - gap * (columns - 1)) / columns
  const titleStyle = style(f, wide && columns > 3 ? 32 : 36, cardWidth - 64 * u, { align: "left", lineHeight: 1.15, tracking: -0.01 })
  const textStyle = style(f, wide && columns > 3 ? 23 : 26, cardWidth - 64 * u, { align: "left", weight: 450, color: pal.muted, tracking: 0, lineHeight: 1.42 })
  const contentHeights = items.map((item) => 64 * u + 44 * u + layoutText(ctx, item.title, titleStyle).height + 14 * u + (item.text.trim() ? layoutText(ctx, item.text, textStyle).height : 0) + 40 * u)
  const cardHeight = Math.max(...contentHeights, wide ? 300 * u : 220 * u)
  const gridHeight = rows * cardHeight + (rows - 1) * gap
  const [headTop, gridTop] = stack([headHeight, gridHeight], [headHeight ? 64 * u : 0], height / 2)
  if (headHeight) drawAnimatedText(ctx, scene.headline, head, (width - maxWidth) / 2, headTop, { time: local, animation: scene.text })
  const begin = scene.text.delay + animationEnd(scene.text) * 0.35
  items.forEach((item, index) => {
    const col = index % columns
    const row = Math.floor(index / columns)
    const x = (width - maxWidth) / 2 + col * (cardWidth + gap)
    const y = gridTop + row * (cardHeight + gap)
    const p = appear(local, begin + index * 0.14, 0.8, "expo")
    if (p <= 0) return
    ctx.save()
    ctx.globalAlpha *= clamp01(p * 1.5)
    ctx.translate(0, (1 - p) * 48 * u)
    ctx.shadowColor = pal.shadow
    ctx.shadowBlur = 40 * u
    ctx.shadowOffsetY = 14 * u
    ctx.fillStyle = pal.surface
    ctx.beginPath()
    ctx.roundRect(x, y, cardWidth, cardHeight, 28 * u)
    ctx.fill()
    ctx.shadowColor = "transparent"
    ctx.strokeStyle = pal.border
    ctx.lineWidth = Math.max(1, 1.5 * u)
    ctx.stroke()
    // A numbered badge in the accent colour.
    const badge = 64 * u
    ctx.fillStyle = withAlpha(pal.accent, 0.16)
    ctx.beginPath()
    ctx.roundRect(x + 32 * u, y + 36 * u, badge, badge, 18 * u)
    ctx.fill()
    const number = style(f, 26, badge, { weight: 700, color: pal.accent, tracking: 0, lineHeight: 1 })
    drawAnimatedText(ctx, String(index + 1).padStart(2, "0"), number, x + 32 * u, y + 36 * u + (badge - 26 * u) / 2, { time: local, animation: { preset: "none", delay: 0, duration: 0, easing: "out" } })
    const titleTop = y + 36 * u + badge + 30 * u
    drawAnimatedText(ctx, item.title, titleStyle, x + 32 * u, titleTop, { time: local, animation: { preset: "none", delay: 0, duration: 0, easing: "out" } })
    if (item.text.trim()) drawAnimatedText(ctx, item.text, textStyle, x + 32 * u, titleTop + layoutText(ctx, item.title, titleStyle).height + 14 * u, { time: local, animation: { preset: "none", delay: 0, duration: 0, easing: "out" } })
    ctx.restore()
  })
}

function drawQuote(f: Frame, scene: QuoteScene, local: number) {
  const { ctx, width, height, u, pal } = f
  const wide = width / height > 1.2
  const maxWidth = width * (wide ? 0.72 : 0.84)
  const quote = fitStyle(ctx, `“${scene.quote}”`, style(f, wide ? 64 : 62, maxWidth, { weight: Math.max(500, f.weight - 150), lineHeight: 1.22, tracking: -0.01 }), 6, height * 0.5)
  const quoteHeight = layoutText(ctx, `“${scene.quote}”`, quote).height
  const avatar = 76 * u
  const nameStyle = style(f, 30, maxWidth, { align: "left", weight: 650, tracking: 0, lineHeight: 1.2 })
  const roleStyle = style(f, 26, maxWidth, { align: "left", weight: 450, color: pal.muted, tracking: 0, lineHeight: 1.2 })
  const [quoteTop, personTop] = stack([quoteHeight, avatar], [56 * u], height / 2)
  drawAnimatedText(ctx, `“${scene.quote}”`, quote, (width - maxWidth) / 2, quoteTop, { time: local, animation: scene.text })
  const p = appear(local, scene.text.delay + animationEnd(scene.text) * 0.6, 0.8)
  if (p <= 0) return
  const nameWidth = Math.max(layoutText(ctx, scene.author, nameStyle).width, layoutText(ctx, scene.role, roleStyle).width)
  const rowWidth = avatar + 22 * u + nameWidth
  const x = (width - rowWidth) / 2
  ctx.save()
  ctx.globalAlpha *= p
  ctx.translate(0, (1 - p) * 20 * u)
  const gradient = ctx.createLinearGradient(x, personTop, x + avatar, personTop + avatar)
  gradient.addColorStop(0, pal.accent)
  gradient.addColorStop(1, withAlpha(pal.accent, 0.55))
  ctx.fillStyle = gradient
  ctx.beginPath()
  ctx.arc(x + avatar / 2, personTop + avatar / 2, avatar / 2, 0, Math.PI * 2)
  ctx.fill()
  const initials = scene.author.split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]?.toUpperCase() ?? "").join("") || "★"
  const initialStyle = style(f, 28, avatar, { weight: 700, color: pal.onAccent, tracking: 0, lineHeight: 1 })
  const none: TextAnimation = { preset: "none", delay: 0, duration: 0, easing: "out" }
  drawAnimatedText(ctx, initials, initialStyle, x, personTop + (avatar - 28 * u) / 2, { time: local, animation: none })
  drawAnimatedText(ctx, scene.author, nameStyle, x + avatar + 22 * u, personTop + 4 * u, { time: local, animation: none })
  if (scene.role.trim()) drawAnimatedText(ctx, scene.role, roleStyle, x + avatar + 22 * u, personTop + 42 * u, { time: local, animation: none })
  ctx.restore()
}

function drawStat(f: Frame, scene: StatScene, local: number) {
  const { ctx, width, height, u, pal } = f
  const maxWidth = width * 0.84
  const value = fitStyle(ctx, scene.value, style(f, width > height ? 260 : 220, maxWidth, { weight: Math.max(700, f.weight), color: pal.text, lineHeight: 1, tracking: -0.04 }), 1)
  const label = fitStyle(ctx, scene.label, style(f, 54, maxWidth, { lineHeight: 1.1 }), 2)
  const caption = style(f, 32, Math.min(maxWidth, 1100 * u), { weight: 450, color: pal.muted, tracking: 0, lineHeight: 1.4 })
  const valueHeight = layoutText(ctx, scene.value, value).height
  const labelHeight = scene.label.trim() ? layoutText(ctx, scene.label, label).height : 0
  const captionHeight = scene.caption.trim() ? layoutText(ctx, scene.caption, caption).height : 0
  const [valueTop, lineTop, labelTop, captionTop] = stack([valueHeight, 8 * u, labelHeight, captionHeight], [36 * u, 36 * u, captionHeight ? 22 * u : 0], height / 2)
  // The number in a soft accent gradient.
  const valueLayout = layoutText(ctx, scene.value, value)
  const gradient = ctx.createLinearGradient(0, valueTop, 0, valueTop + valueLayout.height)
  gradient.addColorStop(0, pal.text)
  gradient.addColorStop(1, pal.accent)
  drawAnimatedText(ctx, scene.value, { ...value, color: gradient }, (width - maxWidth) / 2, valueTop, { time: local, animation: scene.text })
  const grow = appear(local, scene.text.delay + 0.2, Math.max(0.6, scene.text.duration), "out")
  const barWidth = 180 * u * grow
  ctx.fillStyle = pal.accent
  ctx.beginPath()
  ctx.roundRect(width / 2 - barWidth / 2, lineTop, barWidth, 8 * u, 4 * u)
  ctx.fill()
  if (labelHeight) drawAnimatedText(ctx, scene.label, label, (width - maxWidth) / 2, labelTop, { time: local, animation: follow(scene.text) })
  if (captionHeight) drawAnimatedText(ctx, scene.caption, caption, (width - caption.maxWidth) / 2, captionTop, { time: local, animation: follow(scene.text, 0.2) })
}

function drawLogo(f: Frame, centerX: number, top: number, size: number, fallbackText: string) {
  const { ctx, doc, pal } = f
  const logo = doc.brand.logoId ? f.media.frame(doc.brand.logoId, 0) : null
  if (logo) {
    const scale = Math.min(size * 2.4 / logo.width, size / logo.height)
    ctx.drawImage(logo.source, centerX - (logo.width * scale) / 2, top + (size - logo.height * scale) / 2, logo.width * scale, logo.height * scale)
    return
  }
  const gradient = ctx.createLinearGradient(centerX - size / 2, top, centerX + size / 2, top + size)
  gradient.addColorStop(0, pal.accent)
  gradient.addColorStop(1, withAlpha(pal.accent, 0.6))
  ctx.save()
  ctx.shadowColor = withAlpha(pal.accent, 0.45)
  ctx.shadowBlur = size * 0.4
  ctx.shadowOffsetY = size * 0.1
  ctx.fillStyle = gradient
  ctx.beginPath()
  ctx.roundRect(centerX - size / 2, top, size, size, size * 0.26)
  ctx.fill()
  ctx.restore()
  const letter = fallbackText.trim()[0]?.toUpperCase() ?? "★"
  const s = style(f, (size * 0.52) / f.u, size, { color: pal.onAccent, weight: 800, lineHeight: 1 })
  drawAnimatedText(ctx, letter, s, centerX - size / 2, top + (size - s.size) / 2, { time: 0, animation: { preset: "none", delay: 0, duration: 0, easing: "out" } })
}

function drawOutro(f: Frame, scene: OutroScene, local: number) {
  const { ctx, width, height, u, pal } = f
  const maxWidth = width * 0.8
  const logoSize = 132 * u
  const title = fitStyle(ctx, scene.title, style(f, width > height ? 96 : 88, maxWidth, { lineHeight: 1.06 }), 3, height * 0.3)
  const titleHeight = layoutText(ctx, scene.title, title).height
  const ctaStyle = style(f, 32, maxWidth, { weight: 650, color: pal.onAccent, tracking: 0, lineHeight: 1 })
  const urlStyle = style(f, 28, maxWidth, { weight: 500, color: pal.muted, tracking: 0.01, lineHeight: 1 })
  const button = 88 * u
  const hasCta = Boolean(scene.cta.trim())
  const hasUrl = Boolean(scene.url.trim())
  const [logoTop, titleTop, ctaTop, urlTop] = stack([logoSize, titleHeight, hasCta ? button : 0, hasUrl ? 28 * u : 0], [48 * u, hasCta ? 52 * u : 0, hasUrl ? 30 * u : 0], height / 2)
  const pop = appear(local, 0.05, 0.9, "back")
  ctx.save()
  ctx.globalAlpha *= clamp01(pop * 2)
  ctx.translate(width / 2, logoTop + logoSize / 2)
  ctx.scale(0.6 + 0.4 * pop, 0.6 + 0.4 * pop)
  ctx.translate(-width / 2, -(logoTop + logoSize / 2))
  drawLogo(f, width / 2, logoTop, logoSize, scene.url.replace(/^https?:\/\/(www\.)?/, "") || scene.title)
  ctx.restore()
  drawAnimatedText(ctx, scene.title, title, (width - maxWidth) / 2, titleTop, { time: local, animation: { ...scene.text, delay: scene.text.delay + 0.25 } })
  const after = 0.25 + scene.text.delay + animationEnd(scene.text) * 0.5 + 0.2
  if (hasCta) {
    const p = appear(local, after, 0.7, "back")
    const textWidth = layoutText(ctx, scene.cta, ctaStyle).width
    const buttonWidth = textWidth + 84 * u
    ctx.save()
    ctx.globalAlpha *= clamp01(p * 2)
    ctx.translate(width / 2, ctaTop + button / 2)
    ctx.scale(0.85 + 0.15 * p, 0.85 + 0.15 * p)
    ctx.translate(-width / 2, -(ctaTop + button / 2))
    ctx.shadowColor = withAlpha(pal.accent, 0.4)
    ctx.shadowBlur = 36 * u
    ctx.shadowOffsetY = 12 * u
    ctx.fillStyle = pal.accent
    ctx.beginPath()
    ctx.roundRect(width / 2 - buttonWidth / 2, ctaTop, buttonWidth, button, button / 2)
    ctx.fill()
    ctx.shadowColor = "transparent"
    drawAnimatedText(ctx, scene.cta, ctaStyle, (width - maxWidth) / 2, ctaTop + (button - 32 * u) / 2, { time: local, animation: { preset: "none", delay: 0, duration: 0, easing: "out" } })
    ctx.restore()
  }
  if (hasUrl) drawAnimatedText(ctx, scene.url, urlStyle, (width - maxWidth) / 2, urlTop, { time: local, animation: fadeIn(after + 0.3) })
}

function drawScene(f: Frame, scene: Scene, local: number) {
  switch (scene.kind) {
    case "title": return drawTitle(f, scene, local)
    case "feature": return drawFeature(f, scene, local)
    case "grid": return drawGrid(f, scene, local)
    case "quote": return drawQuote(f, scene, local)
    case "stat": return drawStat(f, scene, local)
    case "outro": return drawOutro(f, scene, local)
  }
}

/* ------------------------------------------------------------- compose */

let layer: AnyCanvas | null = null

function isStill(state: LayerState) {
  return state.opacity >= 0.999 && Math.abs(state.dx) < 1e-4 && Math.abs(state.dy) < 1e-4 && Math.abs(state.scale - 1) < 1e-4 && state.blur < 1e-4
}

function composite(target: Ctx, size: Size, state: LayerState, draw: (ctx: Ctx) => void) {
  if (state.opacity <= 0.001) return
  if (isStill(state)) { draw(target); return }
  layer ??= makeCanvas(size.width, size.height)
  if (layer.width !== size.width || layer.height !== size.height) { layer.width = size.width; layer.height = size.height }
  const lctx = context2d(layer)
  lctx.setTransform(1, 0, 0, 1, 0, 0)
  lctx.clearRect(0, 0, size.width, size.height)
  lctx.globalAlpha = 1
  lctx.filter = "none"
  draw(lctx)
  target.save()
  target.globalAlpha = state.opacity
  if (state.blur > 1e-4) target.filter = `blur(${(state.blur * Math.min(size.width, size.height)).toFixed(2)}px)`
  target.translate(size.width / 2 + state.dx * size.width, size.height / 2 + state.dy * size.height)
  target.scale(state.scale, state.scale)
  target.drawImage(layer, -size.width / 2, -size.height / 2)
  target.restore()
}

/** Draws Launch Video frame `t` (seconds) onto a context whose canvas is `size`. */
export function renderLaunchFrame(ctx: Ctx, size: Size, doc: LaunchProject, media: MediaSource, t: number) {
  const font = FONTS[doc.brand.font] ?? FONTS.system
  const pal = palette(doc.brand.theme, doc.brand.accent)
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.globalAlpha = 1
  ctx.filter = "none"
  drawBackground(ctx, size, doc.background, doc.brand.theme, doc.brand.accent, media, t)
  const moment = momentAt(doc.scenes, doc.transitionLength, t)
  const u = Math.min(size.width, size.height) / 1080
  const frame = (c: Ctx): Frame => ({ ctx: c, width: size.width, height: size.height, u, pal, family: font.family, weight: font.weight, tracking: font.tracking, media, doc })
  if (moment) {
    const scene = doc.scenes[moment.scene.index]
    if (moment.from) {
      const layers = transitionLayers(scene.transition, moment.progress)
      const previous = doc.scenes[moment.from.index]
      const fromLocal = moment.from.local
      composite(ctx, size, layers.from, (c) => drawScene(frame(c), previous, fromLocal))
      composite(ctx, size, layers.to, (c) => drawScene(frame(c), scene, moment.scene.local))
    } else {
      drawScene(frame(ctx), scene, moment.scene.local)
    }
    // The logo in the corner, except on the outro, which shows it big.
    if (doc.brand.logoCorner && doc.brand.logoId && scene.kind !== "outro") {
      const logo = media.frame(doc.brand.logoId, 0)
      if (logo) {
        const h = 56 * u
        const scale = Math.min((h * 3) / logo.width, h / logo.height)
        ctx.globalAlpha = 0.9
        ctx.drawImage(logo.source, 56 * u, 52 * u, logo.width * scale, logo.height * scale)
        ctx.globalAlpha = 1
      }
    }
  }
  ctx.restore()
}

/* ------------------------------------------------------------- typography */

/** Draws Animated Typography frame `t` (seconds). */
export function renderTypographyFrame(ctx: Ctx, size: Size, doc: TypographyProject, media: MediaSource, t: number) {
  const font = FONTS[doc.brand.font] ?? FONTS.system
  const pal = palette(doc.brand.theme, doc.brand.accent, doc.textColor || undefined)
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.globalAlpha = 1
  ctx.filter = "none"
  drawBackground(ctx, size, doc.background, doc.brand.theme, doc.brand.accent, media, t)
  const u = Math.min(size.width, size.height) / 1080
  const wide = size.width / size.height > 1.2
  const maxWidth = size.width * (wide ? 0.8 : 0.84)
  const left = (size.width - maxWidth) / 2
  const base = (wide ? 112 : 104) * u
  const styles = doc.lines.map((line) => {
    const color = line.tone === "accent" ? pal.accent : line.tone === "muted" ? pal.muted : pal.text
    const s: TextStyle = { family: font.family, size: base * TYPE_SIZES[line.size].scale, weight: line.weight, color, lineHeight: 1.08, align: doc.align, maxWidth, tracking: font.tracking, accent: pal.accent }
    return fitStyle(ctx, line.text, s, 3, size.height * 0.4)
  })
  const heights = doc.lines.map((line, index) => layoutText(ctx, line.text, styles[index]).height)
  const gaps = styles.slice(1).map((s) => s.size * 0.3)
  const tops = stack(heights, gaps, size.height / 2)
  doc.lines.forEach((line, index) => {
    const local = t - line.start
    if (local < 0 && line.animation.preset !== "none") return
    const exitAt = line.end === null ? undefined : line.end - line.start
    drawAnimatedText(ctx, line.text, styles[index], left, tops[index], { time: local, animation: { ...line.animation, delay: 0 }, exitAt })
  })
  ctx.restore()
}

/**
 * The media a frame at `t` asks for, and at what time: for the export, which decodes video frames ahead of drawing.
 * Mirrors what the scene drawers pass to `MediaSource.frame`.
 */
export function mediaRequests(doc: LaunchProject | TypographyProject, t: number): { id: string; time: number }[] {
  const requests: { id: string; time: number }[] = []
  if (doc.background.kind === "image" && doc.background.imageId) requests.push({ id: doc.background.imageId, time: t })
  if (doc.kind !== "launch") return requests
  const moment = momentAt(doc.scenes, doc.transitionLength, t)
  if (!moment) return requests
  for (const active of [moment.from, moment.scene]) {
    const scene = active ? doc.scenes[active.index] : null
    if (scene?.kind === "feature" && scene.mediaId) requests.push({ id: scene.mediaId, time: active!.local })
  }
  return requests
}

/** A clip's own time for a scene's local time: it plays once and holds its last frame. */
export const clipTime = (local: number, duration: number, fps = 30) => Math.max(0, Math.min(local, Math.max(0, duration - 1 / fps)))

/** The video's length in seconds. */
export function documentDuration(doc: LaunchProject | TypographyProject) {
  return doc.kind === "launch" ? totalDuration(doc.scenes, doc.transitionLength) : Math.max(0.5, doc.duration)
}
