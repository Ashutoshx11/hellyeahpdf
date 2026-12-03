/**
 * Draws a mockup with Canvas 2D: the background, then each device drawn flat into its own sprite, then the sprite
 * warped onto the canvas through a fine triangle mesh so tilts get real perspective. Runs on the page (the preview)
 * and for exports, on the same code path, so what you see is what you save.
 */

import {
  affineFromTriangles, boundsOf, CANVAS_SHAPES, coverSource, growTriangle, isFlat, layoutRow, makeProjection, meshTriangles, projectedCorners, tiltsFor,
  type Point, type Rect, type Size,
} from "../model/geometry.ts"
import { frameGeometry, screenSize, type FrameGeometry } from "../model/frames.ts"
import { drawFrame, outline, type FrameShot } from "../../../lib/graphics/device-frames.ts"
import { drawWallpaper, wallpaper } from "../../../lib/graphics/wallpapers.ts"
import { DEFAULT_ADDRESS, gradientById, grainTile, MIME, type MockupOptions } from "../model/settings.ts"

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
type AnyCanvas = HTMLCanvasElement | OffscreenCanvas

export type ShotSource = { image: CanvasImageSource; size: Size; address?: string }
export type RenderInput = {
  options: MockupOptions
  shots: ShotSource[]
  background?: { image: CanvasImageSource; size: Size } | null
  /** The chosen wallpaper's decoded picture (its average colour shows until it has loaded). */
  wallpaper?: ImageBitmap | null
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
  if (options.background === "wallpaper") {
    drawWallpaper(ctx, wallpaper(options.wallpaper), width, height, input.wallpaper)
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

/* ------------------------------------------------------------- compose */

const frameShot = (shot: ShotSource): FrameShot => ({
  size: shot.size,
  address: shot.address?.trim() || DEFAULT_ADDRESS,
  paint: (ctx, source, target) => ctx.drawImage(shot.image, source.x, source.y, source.width, source.height, target.x, target.y, target.width, target.height),
})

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
    drawFrame(sctx, geometry, frameShot(shots[index]), options.finish, pixel / resolution)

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
