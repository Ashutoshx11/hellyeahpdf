/**
 * Draws a document with Canvas 2D. The canvas on screen and every export call this same function, so what
 * you download is what you see; only the image resolution differs (a downscaled preview on screen, the
 * original file on export). The caller sets the base transform: document pixels → device pixels.
 */

import { cropOf } from "../model/crop.ts"
import type { AssetInfo, BlendMode, EditorDocument, ImageLayer, Layer, ShapeLayer, TextLayer } from "../model/document.ts"
import { adjustPixels, blurPixels, canvasFilter, colorFilter, isNeutral } from "../model/filters.ts"
import { canvasFont, lineAdvance, wrapText } from "../model/text.ts"

export type Context2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
export type ImageSource = { image: CanvasImageSource; width: number; height: number }
/** The bitmap to draw for an image layer, or null while it's still decoding. */
export type SourceFor = (layer: ImageLayer) => ImageSource | null

const COMPOSITE: Record<BlendMode, GlobalCompositeOperation> = {
  normal: "source-over",
  multiply: "multiply",
  screen: "screen",
  overlay: "overlay",
  darken: "darken",
  lighten: "lighten",
}

let filtersWork: boolean | null = null

/** Whether `ctx.filter` really filters here (Safari long accepted the property and ignored it). */
export function canvasFiltersWork() {
  if (filtersWork !== null) return filtersWork
  try {
    const canvas = makeCanvas(1, 1)
    const context = canvas.getContext("2d") as Context2D | null
    if (!context || !("filter" in context)) return (filtersWork = false)
    context.filter = "brightness(0%)"
    context.fillStyle = "#ffffff"
    context.fillRect(0, 0, 1, 1)
    filtersWork = context.getImageData(0, 0, 1, 1).data[0] < 10
  } catch {
    filtersWork = false
  }
  return filtersWork
}

/** An OffscreenCanvas where there is one, otherwise a detached <canvas>. */
export function makeCanvas(width: number, height: number): OffscreenCanvas | HTMLCanvasElement {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(width, height)
  return Object.assign(document.createElement("canvas"), { width, height })
}

export function renderDocument(context: Context2D, doc: EditorDocument, sourceFor: SourceFor, options: { background?: boolean } = {}) {
  const base = context.getTransform()
  // Device pixels per document pixel, for blur radii and hairlines.
  const scale = Math.hypot(base.a, base.b) || 1
  if (options.background !== false && doc.background.kind === "color") {
    context.fillStyle = doc.background.color
    context.fillRect(0, 0, doc.width, doc.height)
  }
  for (const layer of doc.layers) {
    if (!layer.visible || layer.opacity <= 0) continue
    context.save()
    context.globalAlpha = layer.opacity
    context.globalCompositeOperation = COMPOSITE[layer.blend]
    context.translate(layer.x + layer.width / 2, layer.y + layer.height / 2)
    if (layer.rotation) context.rotate((layer.rotation * Math.PI) / 180)
    if (layer.flipX || layer.flipY) context.scale(layer.flipX ? -1 : 1, layer.flipY ? -1 : 1)
    drawLayer(context, layer, sourceFor, scale, doc.assets)
    context.restore()
  }
}

function drawLayer(context: Context2D, layer: Layer, sourceFor: SourceFor, scale: number, assets: Record<string, AssetInfo>) {
  if (layer.type === "image") return drawImage(context, layer, sourceFor, scale, assets[layer.assetId])
  if (layer.type === "text") return drawText(context, layer)
  return drawShape(context, layer)
}

function drawImage(context: Context2D, layer: ImageLayer, sourceFor: SourceFor, scale: number, asset: AssetInfo | undefined) {
  const source = sourceFor(layer)
  if (!source) return
  const { width: w, height: h } = layer
  // The crop is in the original's pixels; the bitmap drawn may be a smaller preview of it.
  const crop = layer.crop && asset ? cropOf(layer, asset) : null
  const kx = asset ? source.width / asset.width : 1
  const ky = asset ? source.height / asset.height : 1
  const part = crop ? { x: crop.x * kx, y: crop.y * ky, width: crop.width * kx, height: crop.height * ky } : { x: 0, y: 0, width: source.width, height: source.height }
  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = "high"
  if (isNeutral(layer.adjustments)) {
    context.drawImage(source.image, part.x, part.y, part.width, part.height, -w / 2, -h / 2, w, h)
    return
  }
  if (canvasFiltersWork()) {
    context.filter = canvasFilter(layer.adjustments, layer.adjustments.blur * scale)
    context.drawImage(source.image, part.x, part.y, part.width, part.height, -w / 2, -h / 2, w, h)
    context.filter = "none"
    return
  }
  // No canvas filters: the same adjustments done on the pixels, cached per bitmap and settings. Uncropped, the
  // blur's spill around the edges is drawn too; cropped, the part is cut from the blurred copy.
  const adjusted = adjustedCopy(source, layer, part.width / w)
  if (crop) {
    context.drawImage(adjusted.canvas, adjusted.pad + part.x, adjusted.pad + part.y, part.width, part.height, -w / 2, -h / 2, w, h)
    return
  }
  const unit = w / source.width
  context.drawImage(adjusted.canvas, -w / 2 - adjusted.pad * unit, -h / 2 - adjusted.pad * (h / source.height), w + adjusted.pad * 2 * unit, h + adjusted.pad * 2 * (h / source.height))
}

const adjustedCache = new WeakMap<object, { key: string; canvas: OffscreenCanvas | HTMLCanvasElement; pad: number }>()

function adjustedCopy(source: ImageSource, layer: ImageLayer, bitmapPerLayerPixel: number) {
  // Blur is in layer pixels; on the bitmap it's scaled by how much the bitmap is shrunk or stretched.
  const sigma = Math.round(layer.adjustments.blur * bitmapPerLayerPixel * 10) / 10
  const key = `${colorFilter(layer.adjustments).join(" ")}|${sigma}`
  const cached = adjustedCache.get(source.image as object)
  if (cached?.key === key) return cached
  const pad = Math.ceil(sigma * 3)
  const canvas = makeCanvas(source.width + pad * 2, source.height + pad * 2)
  const context = canvas.getContext("2d") as Context2D
  context.drawImage(source.image, pad, pad, source.width, source.height)
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height)
  adjustPixels(pixels.data, layer.adjustments)
  if (sigma > 0) blurPixels(pixels.data, canvas.width, canvas.height, sigma)
  context.putImageData(pixels, 0, 0)
  const entry = { key, canvas, pad }
  adjustedCache.set(source.image as object, entry)
  return entry
}

/** Lines of a text layer as they'll be drawn, measured with the layer's font. */
export function layoutText(context: Context2D, layer: TextLayer) {
  context.font = canvasFont(layer)
  return wrapText(layer.text, layer.width, (text) => context.measureText(text).width)
}

function drawText(context: Context2D, layer: TextLayer) {
  const lines = layoutText(context, layer)
  const advance = lineAdvance(layer)
  context.fillStyle = layer.color
  context.textBaseline = "middle"
  context.textAlign = layer.align
  const x = layer.align === "left" ? -layer.width / 2 : layer.align === "right" ? layer.width / 2 : 0
  const top = -layer.height / 2
  lines.forEach((line, index) => context.fillText(line, x, top + advance * index + advance / 2))
}

function drawShape(context: Context2D, layer: ShapeLayer) {
  const { width: w, height: h } = layer
  context.beginPath()
  if (layer.shape === "line") {
    context.moveTo(-w / 2, 0)
    context.lineTo(w / 2, 0)
    context.lineCap = "round"
  } else if (layer.shape === "ellipse") {
    context.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2)
  } else {
    const radius = Math.min(layer.radius, w / 2, h / 2)
    if (radius > 0 && "roundRect" in context) context.roundRect(-w / 2, -h / 2, w, h, radius)
    else if (radius > 0) roundedPath(context, -w / 2, -h / 2, w, h, radius)
    else context.rect(-w / 2, -h / 2, w, h)
  }
  if (layer.fill && layer.shape !== "line") {
    context.fillStyle = layer.fill
    context.fill()
  }
  if (layer.stroke && layer.strokeWidth > 0) {
    context.strokeStyle = layer.stroke
    context.lineWidth = layer.strokeWidth
    context.lineJoin = "round"
    context.stroke()
  }
}

function roundedPath(context: Context2D, x: number, y: number, w: number, h: number, r: number) {
  context.moveTo(x + r, y)
  context.arcTo(x + w, y, x + w, y + h, r)
  context.arcTo(x + w, y + h, x, y + h, r)
  context.arcTo(x, y + h, x, y, r)
  context.arcTo(x, y, x + w, y, r)
  context.closePath()
}
