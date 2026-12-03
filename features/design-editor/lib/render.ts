/**
 * Draws a design with Canvas 2D: the background and its effects, the hero (each screenshot drawn flat into its frame
 * as a sprite, then warped through a fine triangle mesh when tilted), then the layers bottom to top. The preview and
 * every export run this same code at different pixel scales, so what you see is what you save.
 */

import { drawFrame, outline, roundRect, type FrameShot } from "../../../lib/graphics/device-frames.ts"
import { affineFromTriangles, boundsOf, coverSource, growTriangle, isFlat, makeProjection, meshTriangles, type Point, type Rect, type Size } from "../../../lib/graphics/perspective.ts"
import { drawWallpaper, wallpaper as wallpaperById } from "../../../lib/graphics/wallpapers.ts"

import { codeLayout, codeLines, MAX_CODE_LINES } from "../model/code.ts"
import { arrowControl, shotSize, type ArrowLayer, type DesignDocument, type ImageLayer, type Layer, type RedactLayer, type ShapeLayer, type TextLayer } from "../model/document.ts"
import { placeHero, REST, type HeroItem, type Pose } from "../model/layout.ts"
import { poseAt } from "../model/motion.ts"
import { gradientById, luminance } from "../model/palette.ts"
import { canvasFont, fillPadding, lineAdvance, wrapText } from "../model/text.ts"

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
type AnyCanvas = HTMLCanvasElement | OffscreenCanvas
export type Picture = CanvasImageSource & { width: number; height: number }

export type CodeToken = { content: string; color: string; italic: boolean; bold: boolean }
/** A code card ready to draw: its highlighted lines and window colours. */
export type CodeRender = { lines: CodeToken[][]; foreground: string; background: string; charWidth: number; family: string }

export type Resources = {
  /** Decoded pictures by asset id. */
  images: Map<string, Picture>
  /** The chosen wallpaper's picture (its average colour shows until it loads). */
  wallpaper: Picture | null
  code: CodeRender | null
}

export type RenderOptions = {
  /** Output pixels per document unit. */
  scale: number
  /** Seconds into the motion; undefined draws the design at rest. */
  time?: number
  /** Fills behind a transparent background (JPEG has none). */
  matte?: string
  /** A layer the stage is editing in place (text being typed), left out. */
  skip?: string | null
}

export function makeCanvas(width: number, height: number): AnyCanvas {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(Math.max(1, width), Math.max(1, height))
  const canvas = document.createElement("canvas")
  canvas.width = Math.max(1, width)
  canvas.height = Math.max(1, height)
  return canvas
}

function context(canvas: AnyCanvas) {
  const ctx = canvas.getContext("2d") as Ctx | null
  if (!ctx) throw new Error("This browser couldn’t make a drawing canvas. Try a smaller size.")
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = "high"
  return ctx
}

/* ------------------------------------------------------------- background */

let grain: AnyCanvas | null = null
function grainCanvas() {
  if (grain) return grain
  const size = 160
  grain = makeCanvas(size, size)
  const ctx = context(grain)
  const data = ctx.createImageData(size, size)
  let state = 7
  for (let index = 0; index < size * size; index++) {
    state ^= state << 13; state >>>= 0
    state ^= state >>> 17
    state ^= state << 5; state >>>= 0
    const value = state & 255
    data.data.set([value, value, value, 255], index * 4)
  }
  ctx.putImageData(data, 0, 0)
  return grain
}

/** The background's average tone, for patterns and text defaults: dark backgrounds get light marks. */
export function backgroundIsDark(doc: DesignDocument) {
  const bg = doc.background
  if (bg.kind === "solid") return luminance(bg.color) < 0.4
  if (bg.kind === "gradient") return luminance(gradientById(bg.id).stops[1]) < 0.4
  if (bg.kind === "wallpaper") return wallpaperById(bg.id).tone === "dark"
  return true
}

function drawBackground(ctx: Ctx, doc: DesignDocument, resources: Resources, size: Size, options: RenderOptions) {
  const { width, height } = size
  const bg = doc.background
  ctx.clearRect(0, 0, width, height)
  if (bg.kind === "transparent" || (bg.kind === "image" && !resources.images.get(bg.assetId))) {
    if (options.matte) { ctx.fillStyle = options.matte; ctx.fillRect(0, 0, width, height) }
  } else if (bg.kind === "wallpaper") {
    drawWallpaper(ctx, wallpaperById(bg.id), width, height, resources.wallpaper)
  } else if (bg.kind === "solid") {
    ctx.fillStyle = bg.color
    ctx.fillRect(0, 0, width, height)
  } else if (bg.kind === "image") {
    const picture = resources.images.get(bg.assetId)!
    const blur = (Math.min(width, height) * bg.blur) / 100
    const grow = blur * 2
    const box = { width: width + grow * 2, height: height + grow * 2 }
    const source = coverSource({ width: picture.width, height: picture.height }, box)
    ctx.save()
    if (blur > 0) ctx.filter = `blur(${blur}px)`
    ctx.drawImage(picture, source.x, source.y, source.width, source.height, -grow, -grow, box.width, box.height)
    ctx.restore()
  } else {
    const gradient = gradientById(bg.id)
    const angle = (gradient.angle * Math.PI) / 180
    const half = (Math.abs(width * Math.sin(angle)) + Math.abs(height * Math.cos(angle))) / 2
    const [dx, dy] = [Math.sin(angle) * half, -Math.cos(angle) * half]
    const linear = ctx.createLinearGradient(width / 2 - dx, height / 2 - dy, width / 2 + dx, height / 2 + dy)
    gradient.stops.forEach((stop, index) => linear.addColorStop(index / (gradient.stops.length - 1), stop))
    ctx.fillStyle = linear
    ctx.fillRect(0, 0, width, height)
    // Soft light from the top left keeps a flat gradient from looking like a fill.
    const long = Math.max(width, height)
    const light = ctx.createRadialGradient(width * 0.18, height * 0.08, 0, width * 0.18, height * 0.08, long * 0.85)
    light.addColorStop(0, "rgba(255,255,255,0.18)")
    light.addColorStop(1, "rgba(255,255,255,0)")
    ctx.fillStyle = light
    ctx.fillRect(0, 0, width, height)
  }

  const { effects } = doc
  const unit = options.scale
  if (effects.pattern !== "none" && effects.patternOpacity > 0 && bg.kind !== "transparent") {
    ctx.save()
    ctx.globalAlpha = (effects.patternOpacity / 100) * 0.35
    const ink = backgroundIsDark(doc) ? "#ffffff" : "#0f172a"
    ctx.fillStyle = ink
    ctx.strokeStyle = ink
    const step = Math.max(8, Math.min(doc.width, doc.height) * 0.035) * unit
    if (effects.pattern === "dots") {
      const r = Math.max(0.75, step * 0.06)
      for (let y = step / 2; y < height; y += step) for (let x = step / 2; x < width; x += step) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill() }
    } else {
      ctx.lineWidth = Math.max(0.75, unit)
      ctx.beginPath()
      if (effects.pattern === "grid") for (let x = step; x < width; x += step) { ctx.moveTo(x, 0); ctx.lineTo(x, height) }
      for (let y = step; y < height; y += step) { ctx.moveTo(0, y); ctx.lineTo(width, y) }
      ctx.stroke()
    }
    ctx.restore()
  }
  if (effects.grain > 0 && bg.kind !== "transparent") {
    ctx.save()
    ctx.globalAlpha = (effects.grain / 100) * 0.18
    ctx.globalCompositeOperation = "overlay"
    ctx.fillStyle = ctx.createPattern(grainCanvas(), "repeat")!
    ctx.fillRect(0, 0, width, height)
    ctx.restore()
  }
}

/* ------------------------------------------------------------------ hero */

function drawShadow(ctx: Ctx, polygons: Point[][], strength: number, size: number) {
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
    // The shape is drawn far off the canvas; only its shadow, offset back, lands.
    for (const polygon of polygons) {
      polygon.forEach((point, index) => (index ? ctx.lineTo(point.x - away, point.y) : ctx.moveTo(point.x - away, point.y)))
      ctx.closePath()
    }
    ctx.fillStyle = "#000"
    ctx.fill("nonzero")
    ctx.restore()
  }
}

/** The code card's size and how to paint it into a frame's screen. */
function codeShot(doc: DesignDocument, code: CodeRender): FrameShot {
  const layout = codeLayout(doc.code, code.charWidth)
  const size = { width: layout.width, height: layout.height }
  const lines = code.lines.slice(0, MAX_CODE_LINES)
  return {
    size,
    paint: (ctx, _source, target) => {
      const s = target.width / size.width
      ctx.save()
      ctx.translate(target.x, target.y)
      ctx.scale(s, s)
      ctx.fillStyle = code.background
      ctx.fillRect(0, 0, size.width, size.height)
      const font = doc.code.fontSize
      if (layout.bar) {
        if (doc.code.chrome === "dots") {
          ;["#ee6b60", "#f3be50", "#62c454"].forEach((color, index) => {
            ctx.beginPath()
            ctx.arc(layout.padX + font * 0.3 + index * font * 0.95, layout.bar / 2 + font * 0.2, font * 0.3, 0, Math.PI * 2)
            ctx.fillStyle = color
            ctx.fill()
          })
        }
        if (doc.code.title) {
          ctx.font = `500 ${font * 0.78}px ${code.family}`
          ctx.fillStyle = code.foreground
          ctx.globalAlpha = 0.55
          ctx.textAlign = "center"
          ctx.textBaseline = "middle"
          ctx.fillText(doc.code.title, size.width / 2, layout.bar / 2 + font * 0.2, size.width - layout.padX * 6)
          ctx.globalAlpha = 1
        }
      }
      ctx.textAlign = "left"
      ctx.textBaseline = "middle"
      lines.forEach((tokens, index) => {
        const y = layout.top + index * layout.lineHeight + layout.lineHeight / 2
        if (doc.code.lineNumbers) {
          ctx.font = `400 ${font}px ${code.family}`
          ctx.fillStyle = code.foreground
          ctx.globalAlpha = 0.32
          ctx.textAlign = "right"
          ctx.fillText(String(index + 1), layout.padX + layout.gutter - layout.charWidth * 1.5, y)
          ctx.globalAlpha = 1
          ctx.textAlign = "left"
        }
        let x = layout.padX + layout.gutter
        for (const token of tokens) {
          if (!token.content) continue
          ctx.font = `${token.italic ? "italic " : ""}${token.bold ? 700 : 400} ${font}px ${code.family}`
          ctx.fillStyle = token.color
          ctx.fillText(token.content, x, y)
          x += ctx.measureText(token.content).width
        }
      })
      ctx.restore()
    },
  }
}

/** The pictures the hero shows, with their sizes; empty when there's nothing to show. */
export function heroShots(doc: DesignDocument, resources: Resources): FrameShot[] {
  if (doc.hero === "code") return resources.code ? [codeShot(doc, resources.code)] : []
  if (doc.hero !== "shots") return []
  return doc.shots.flatMap((shot) => {
    const picture = resources.images.get(shot.assetId)
    if (!picture) return []
    const crop = shot.crop ?? { x: 0, y: 0, width: picture.width, height: picture.height }
    // Assets record their natural size; a picture decoded smaller (never, in practice) is scaled to match.
    const kx = picture.width / (doc.assets[shot.assetId]?.width ?? picture.width)
    const ky = picture.height / (doc.assets[shot.assetId]?.height ?? picture.height)
    return [{
      size: shotSize(doc, shot),
      address: shot.address.trim() || "yourproduct.com",
      paint: (ctx, source, target) => ctx.drawImage(picture, (crop.x + source.x) * kx, (crop.y + source.y) * ky, source.width * kx, source.height * ky, target.x, target.y, target.width, target.height),
    }]
  })
}

/** Where the hero's items land, in document units (shared with the stage's hit testing). */
export function heroLayout(doc: DesignDocument, shots: FrameShot[], pose: Pose = REST): HeroItem[] {
  return placeHero(doc.look, shots.map((shot) => shot.size), { width: doc.width, height: doc.height }, pose, doc.hero === "code" ? "card" : undefined)
}

function drawHero(ctx: Ctx, doc: DesignDocument, resources: Resources, options: RenderOptions) {
  const shots = heroShots(doc, resources)
  if (!shots.length) return
  const pose = options.time === undefined ? REST : poseAt(doc.motion.preset, options.time)
  if (pose.opacity <= 0) return
  const px = options.scale
  const items = heroLayout(doc, shots, pose)
  const canvasShort = Math.min(doc.width, doc.height) * px
  ctx.save()
  ctx.globalAlpha = pose.opacity
  items.forEach((item, index) => {
    const { geometry, tilt, bounds } = item
    const rect = { x: item.rect.x * px, y: item.rect.y * px, width: item.rect.width * px, height: item.rect.height * px }
    const scale = item.scale * px
    const project = makeProjection(geometry.size, tilt)
    const center = { x: geometry.size.width / 2, y: geometry.size.height / 2 }
    const toCanvas = (point: Point) => {
      const p = project({ x: point.x - center.x, y: point.y - center.y })
      return { x: rect.x + (p.x - bounds.x) * scale, y: rect.y + (p.y - bounds.y) * scale }
    }
    drawShadow(ctx, geometry.silhouette.map((part) => outline(part).map(toCanvas)), doc.look.shadow, Math.max(Math.min(rect.width, rect.height), canvasShort * 0.5))

    const flat = isFlat(tilt)
    const resolution = scale * (flat ? 1 : 1.2)
    const pad = 2
    const sprite = makeCanvas(Math.ceil(geometry.size.width * resolution + pad * 2), Math.ceil(geometry.size.height * resolution + pad * 2))
    const sctx = context(sprite)
    sctx.setTransform(resolution, 0, 0, resolution, pad, pad)
    drawFrame(sctx, geometry, shots[index], doc.look.finish, 1 / resolution)
    if (geometry.ring && doc.look.edge > 0) {
      // The border: the ring between its outer edge and the window, in white or near-black at the chosen strength.
      sctx.beginPath()
      roundRect(sctx, geometry.ring, geometry.ring.radius)
      roundRect(sctx, geometry.body, geometry.body.radius)
      sctx.fillStyle = `rgba(${doc.look.edgeTone === "dark" ? "24,24,27" : "255,255,255"},${(doc.look.edge / 100).toFixed(3)})`
      sctx.fill("evenodd")
      // A hairline on the outer edge, so a light border still reads on a light background.
      sctx.beginPath()
      roundRect(sctx, { x: geometry.ring.x + 0.5 / resolution, y: geometry.ring.y + 0.5 / resolution, width: geometry.ring.width - 1 / resolution, height: geometry.ring.height - 1 / resolution }, geometry.ring.radius)
      sctx.strokeStyle = doc.look.edgeTone === "dark" ? "rgba(255,255,255,0.08)" : "rgba(15,23,42,0.08)"
      sctx.lineWidth = 1 / resolution
      sctx.stroke()
    } else if (doc.look.edge > 0 && geometry.frame === "card") {
      sctx.beginPath()
      const inset = 0.75 / resolution
      roundRect(sctx, { x: inset, y: inset, width: geometry.size.width - inset * 2, height: geometry.size.height - inset * 2 }, geometry.body.radius)
      sctx.strokeStyle = `rgba(${doc.look.edgeTone === "dark" ? "18,18,22" : "255,255,255"},${((doc.look.edge / 100) * (doc.look.edgeTone === "dark" ? 0.85 : 0.7)).toFixed(3)})`
      sctx.lineWidth = Math.max(1, (doc.look.edge / 100) * 6 * px) / resolution
      sctx.stroke()
    }

    if (flat) {
      ctx.drawImage(sprite, rect.x - pad, rect.y - pad)
      return
    }
    const fromSprite = (point: Point) => toCanvas({ x: (point.x - pad) / resolution, y: (point.y - pad) / resolution })
    const divisions = Math.min(28, Math.max(10, Math.round(Math.max(rect.width, rect.height) / 60)))
    const base = ctx.getTransform()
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
      ctx.setTransform(base.a * a + base.c * b, base.b * a + base.d * b, base.a * c + base.c * d, base.b * c + base.d * d, base.a * e + base.c * f + base.e, base.b * e + base.d * f + base.f)
      ctx.drawImage(sprite, sx, sy, sw, sh, sx, sy, sw, sh)
      ctx.restore()
    }
  })
  ctx.restore()
}

/* ----------------------------------------------------------------- layers */

let measurer: Ctx | null = null
/** A shared context for measuring text the way the renderer draws it. */
export function measureContext(): Ctx {
  measurer ??= context(makeCanvas(8, 8))
  return measurer
}

function setTracking(ctx: Ctx, pixels: number) {
  if ("letterSpacing" in ctx) (ctx as { letterSpacing: string }).letterSpacing = `${pixels}px`
}

/** The lines a text layer shows, wrapped with its font. */
export function textLines(layer: TextLayer) {
  const ctx = measureContext()
  ctx.font = canvasFont(layer)
  setTracking(ctx, (layer.tracking / 1000) * layer.size)
  const pad = fillPadding(layer)
  const lines = wrapText(layer.text, Math.max(1, layer.width - pad * 2), (text) => ctx.measureText(text).width)
  setTracking(ctx, 0)
  return lines
}

/** The height a text layer needs for its wrapped text. */
export const measuredTextHeight = (layer: TextLayer) => Math.max(1, textLines(layer).length * lineAdvance(layer) + fillPadding(layer) * 2)

function withBox(ctx: Ctx, layer: Layer, px: number, draw: () => void) {
  ctx.save()
  ctx.globalAlpha *= layer.opacity
  if (layer.rotation) {
    const cx = (layer.x + layer.width / 2) * px
    const cy = (layer.y + layer.height / 2) * px
    ctx.translate(cx, cy)
    ctx.rotate((layer.rotation * Math.PI) / 180)
    ctx.translate(-cx, -cy)
  }
  draw()
  ctx.restore()
}

function drawText(ctx: Ctx, layer: TextLayer, px: number) {
  const lines = textLines(layer)
  const pad = fillPadding(layer)
  const advance = lineAdvance(layer)
  if (layer.fill) {
    ctx.beginPath()
    roundRect(ctx, { x: layer.x * px, y: layer.y * px, width: layer.width * px, height: layer.height * px }, layer.size * 0.3 * px)
    ctx.fillStyle = layer.fill
    ctx.fill()
  }
  ctx.font = canvasFont({ ...layer, size: layer.size * px })
  setTracking(ctx, (layer.tracking / 1000) * layer.size * px)
  ctx.fillStyle = layer.color
  ctx.textBaseline = "middle"
  ctx.textAlign = layer.align
  if (layer.shadow) {
    ctx.shadowColor = "rgba(0,0,0,0.38)"
    ctx.shadowBlur = layer.size * 0.22 * px
    ctx.shadowOffsetY = layer.size * 0.05 * px
  }
  const x = layer.align === "left" ? layer.x + pad : layer.align === "right" ? layer.x + layer.width - pad : layer.x + layer.width / 2
  lines.forEach((line, index) => ctx.fillText(line, x * px, (layer.y + pad + index * advance + advance / 2) * px))
  setTracking(ctx, 0)
}

function drawImageLayer(ctx: Ctx, layer: ImageLayer, picture: Picture | undefined, px: number) {
  if (!picture) return
  const box = { x: layer.x * px, y: layer.y * px, width: layer.width * px, height: layer.height * px }
  const radius = layer.radius * px
  if (layer.shadow > 0) {
    ctx.save()
    ctx.shadowColor = `rgba(8,10,20,${(0.1 + layer.shadow / 250).toFixed(3)})`
    ctx.shadowBlur = Math.min(box.width, box.height) * 0.12 * (layer.shadow / 100) * 1.5
    ctx.shadowOffsetY = Math.min(box.width, box.height) * 0.04 * (layer.shadow / 100)
    ctx.beginPath()
    roundRect(ctx, box, radius)
    ctx.fillStyle = "#000"
    ctx.fill()
    ctx.restore()
  }
  ctx.save()
  if (radius > 0) {
    ctx.beginPath()
    roundRect(ctx, box, radius)
    ctx.clip()
  }
  ctx.drawImage(picture, box.x, box.y, box.width, box.height)
  ctx.restore()
}

function drawShape(ctx: Ctx, layer: ShapeLayer, px: number) {
  const box = { x: layer.x * px, y: layer.y * px, width: layer.width * px, height: layer.height * px }
  const stroke = layer.stroke ? layer.strokeWidth * px : 0
  const inner = { x: box.x + stroke / 2, y: box.y + stroke / 2, width: Math.max(1, box.width - stroke), height: Math.max(1, box.height - stroke) }
  ctx.beginPath()
  if (layer.shape === "ellipse") ctx.ellipse(inner.x + inner.width / 2, inner.y + inner.height / 2, inner.width / 2, inner.height / 2, 0, 0, Math.PI * 2)
  else roundRect(ctx, inner, layer.radius * px)
  if (layer.fill) { ctx.fillStyle = layer.fill; ctx.fill() }
  if (layer.stroke && stroke > 0) { ctx.strokeStyle = layer.stroke; ctx.lineWidth = stroke; ctx.lineJoin = "round"; ctx.stroke() }
}

function drawArrow(ctx: Ctx, layer: ArrowLayer, px: number) {
  const c = arrowControl(layer)
  const from = { x: layer.from.x * px, y: layer.from.y * px }
  const to = { x: layer.to.x * px, y: layer.to.y * px }
  const control = { x: c.x * px, y: c.y * px }
  const width = layer.strokeWidth * px
  const head = width * 3.2
  // The line stops short of each head so its round end doesn't poke through the point.
  const trim = (tip: Point, toward: Point) => {
    const length = Math.hypot(tip.x - toward.x, tip.y - toward.y) || 1
    return { x: tip.x + ((toward.x - tip.x) / length) * head * 0.6, y: tip.y + ((toward.y - tip.y) / length) * head * 0.6 }
  }
  const start = layer.heads === "both" ? trim(from, control) : from
  const end = layer.heads === "none" ? to : trim(to, control)
  ctx.beginPath()
  ctx.moveTo(start.x, start.y)
  ctx.quadraticCurveTo(control.x, control.y, end.x, end.y)
  ctx.strokeStyle = layer.color
  ctx.lineWidth = width
  ctx.lineCap = "round"
  ctx.stroke()
  const tip = (point: Point, toward: Point) => {
    const angle = Math.atan2(point.y - toward.y, point.x - toward.x)
    ctx.beginPath()
    ctx.moveTo(point.x, point.y)
    ctx.lineTo(point.x - head * Math.cos(angle - 0.45), point.y - head * Math.sin(angle - 0.45))
    ctx.lineTo(point.x - head * Math.cos(angle + 0.45), point.y - head * Math.sin(angle + 0.45))
    ctx.closePath()
    ctx.fillStyle = layer.color
    ctx.lineJoin = "round"
    ctx.lineWidth = width * 0.5
    ctx.fill()
    ctx.strokeStyle = layer.color
    ctx.stroke()
  }
  if (layer.heads !== "none") tip(to, control)
  if (layer.heads === "both") tip(from, control)
}

/** Blurs or pixelates what's already drawn under the region, by drawing it small and back up. */
function drawRedact(ctx: Ctx, canvas: AnyCanvas, layer: RedactLayer, px: number) {
  const x = Math.max(0, Math.floor(layer.x * px))
  const y = Math.max(0, Math.floor(layer.y * px))
  const right = Math.min(canvas.width, Math.ceil((layer.x + layer.width) * px))
  const bottom = Math.min(canvas.height, Math.ceil((layer.y + layer.height) * px))
  const width = right - x
  const height = bottom - y
  if (width < 2 || height < 2) return
  // Block size in document units, so the look is the same at every export scale.
  const block = Math.max(2, (layer.amount / 100) * 28 * px)
  const smallW = Math.max(1, Math.round(width / block))
  const smallH = Math.max(1, Math.round(height / block))
  const small = makeCanvas(smallW, smallH)
  const sctx = context(small)
  sctx.drawImage(canvas, x, y, width, height, 0, 0, smallW, smallH)
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.beginPath()
  ctx.rect(x, y, width, height)
  ctx.clip()
  if (layer.mode === "pixelate") {
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(small, 0, 0, smallW, smallH, x, y, width, height)
  } else {
    // Twice through a middle size gives a soft blur without ctx.filter (which not every browser draws).
    const midW = Math.max(1, smallW * 3)
    const midH = Math.max(1, smallH * 3)
    const mid = makeCanvas(midW, midH)
    const mctx = context(mid)
    mctx.drawImage(small, 0, 0, midW, midH)
    sctx.clearRect(0, 0, smallW, smallH)
    sctx.drawImage(mid, 0, 0, smallW, smallH)
    mctx.clearRect(0, 0, midW, midH)
    mctx.drawImage(small, 0, 0, midW, midH)
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = "high"
    ctx.drawImage(mid, 0, 0, midW, midH, x, y, width, height)
  }
  ctx.restore()
}

function drawLayer(ctx: Ctx, canvas: AnyCanvas, layer: Layer, resources: Resources, px: number) {
  if (layer.type === "redact") { ctx.save(); ctx.globalAlpha *= layer.opacity; drawRedact(ctx, canvas, layer, px); ctx.restore(); return }
  if (layer.type === "arrow") { ctx.save(); ctx.globalAlpha *= layer.opacity; drawArrow(ctx, layer, px); ctx.restore(); return }
  withBox(ctx, layer, px, () => {
    if (layer.type === "text") drawText(ctx, layer, px)
    else if (layer.type === "image") drawImageLayer(ctx, layer, resources.images.get(layer.assetId), px)
    else if (layer.type === "shape") drawShape(ctx, layer, px)
    else if (layer.type === "highlight") {
      ctx.globalAlpha *= 0.38
      ctx.beginPath()
      roundRect(ctx, { x: layer.x * px, y: layer.y * px, width: layer.width * px, height: layer.height * px }, Math.min(layer.height, layer.width) * 0.12 * px)
      ctx.fillStyle = layer.color
      ctx.fill()
    }
  })
}

/** Draws the design onto `canvas`, which already has its pixel size (the document's size × `options.scale`). */
export function renderDesign(canvas: AnyCanvas, doc: DesignDocument, resources: Resources, options: RenderOptions) {
  const ctx = context(canvas)
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.globalAlpha = 1
  ctx.globalCompositeOperation = "source-over"
  drawBackground(ctx, doc, resources, { width: canvas.width, height: canvas.height }, options)
  drawHero(ctx, doc, resources, options)
  for (const layer of doc.layers) {
    if (layer.hidden || layer.id === options.skip) continue
    drawLayer(ctx, canvas, layer, resources, options.scale)
  }
}

/** The output canvas size for a scale. */
export const pixelSize = (doc: Pick<DesignDocument, "width" | "height">, scale: number): Size => ({ width: Math.round(doc.width * scale), height: Math.round(doc.height * scale) })

/** Plain lines, before Shiki has loaded (or if it can't), in the theme's own colours. */
export function plainCode(doc: DesignDocument, colours: { foreground: string; background: string }, charWidth: number, family: string): CodeRender {
  return { lines: codeLines(doc.code.code).map((line) => [{ content: line, color: colours.foreground, italic: false, bold: false }]), ...colours, charWidth, family }
}

export type { Rect }
