/**
 * Draws a compositing plan (model/compose.ts) with Canvas 2D. The preview on the page and the export worker call
 * this same function on their own canvases, so the export matches what the preview shows; only where each picture
 * comes from differs (a <video> element on the page, a decoded VideoSample in the worker).
 */

import type { FramePlan, MediaLayer, TextLayer } from "../model/compose.ts"
import { drawWallpaper, wallpaper } from "../../../lib/graphics/wallpapers.ts"

export type Context2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

/** A picture to draw, addressed in the asset's own display pixels whatever size the bitmap really is. */
export type PictureSource = {
  draw: (context: Context2D, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number) => void
}

/** The picture for a media layer, or null when it isn't ready (the layer is skipped). */
export type SourceFor = (layer: MediaLayer) => PictureSource | null

/** A source from any CanvasImageSource whose size may differ from the asset's (a downscaled preview bitmap). */
export function imageSource(image: CanvasImageSource, imageWidth: number, imageHeight: number, assetWidth: number, assetHeight: number): PictureSource {
  const kx = imageWidth / Math.max(1, assetWidth)
  const ky = imageHeight / Math.max(1, assetHeight)
  return { draw: (context, sx, sy, sw, sh, dx, dy, dw, dh) => context.drawImage(image, sx * kx, sy * ky, sw * kx, sh * ky, dx, dy, dw, dh) }
}

export const FONT_STACK: Record<TextLayer["font"], string> = { sans: "sans-serif", serif: "serif", mono: "monospace" }

export const textFont = (layer: Pick<TextLayer, "font" | "bold" | "size">, scale = 1) => `${layer.bold ? 700 : 400} ${Math.max(1, layer.size * scale)}px ${FONT_STACK[layer.font]}`

/** A decoded wallpaper picture (lib/graphics/wallpapers.ts `loadWallpaper`). */
export type Backdrop = CanvasImageSource & { width: number; height: number }

/**
 * Draws the plan. `scale` is canvas pixels per project pixel (the preview draws smaller; a half-size export draws at
 * 0.5). The canvas is cleared to the background first: the wallpaper's picture (`backdrop`) when the project has
 * one, else its average colour while it loads, else the background colour. Pictures are drawn through the plan's
 * camera (zoom regions); titles, fills and the wallpaper aren't.
 */
export function drawFrame(context: Context2D, plan: FramePlan, sourceFor: SourceFor, scale: number, backdrop?: Backdrop | null) {
  context.setTransform(1, 0, 0, 1, 0, 0)
  context.globalAlpha = 1
  context.globalCompositeOperation = "source-over"
  const width = Math.round(plan.width * scale), height = Math.round(plan.height * scale)
  if (plan.wallpaper) {
    drawWallpaper(context, wallpaper(plan.wallpaper), width, height, backdrop)
  } else {
    context.fillStyle = plan.background
    context.fillRect(0, 0, width, height)
  }
  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = "high"
  for (const layer of plan.layers) {
    if (layer.opacity <= 0) continue
    context.setTransform(scale, 0, 0, scale, 0, 0)
    context.globalAlpha = Math.min(1, layer.opacity)
    if (layer.type === "fill") {
      context.fillStyle = layer.color
      context.fillRect(0, 0, plan.width, plan.height)
    } else if (layer.type === "media") {
      const source = sourceFor(layer)
      if (!source) continue
      const camera = plan.camera
      context.setTransform(scale * camera.scale, 0, 0, scale * camera.scale, scale * camera.x, scale * camera.y)
      context.translate(layer.cx, layer.cy)
      if (layer.rotation) context.rotate((layer.rotation * Math.PI) / 180)
      const { x, y, width, height } = layer.source
      source.draw(context, x, y, width, height, -layer.width / 2, -layer.height / 2, layer.width, layer.height)
    } else {
      drawText(context, layer)
    }
  }
  context.setTransform(1, 0, 0, 1, 0, 0)
  context.globalAlpha = 1
}

/** A title: lines centred on its position, over an optional box. */
function drawText(context: Context2D, layer: TextLayer) {
  const lines = layer.text.split("\n")
  context.font = textFont(layer)
  const lineHeight = layer.size * 1.2
  const width = Math.max(...lines.map((line) => context.measureText(line).width))
  const height = lineHeight * lines.length
  context.translate(layer.cx, layer.cy)
  if (layer.rotation) context.rotate((layer.rotation * Math.PI) / 180)
  if (layer.box && layer.boxOpacity > 0) {
    const padX = layer.size * 0.4
    const padY = layer.size * 0.2
    const alpha = context.globalAlpha
    context.globalAlpha = alpha * layer.boxOpacity
    context.fillStyle = layer.box
    context.fillRect(-width / 2 - padX, -height / 2 - padY, width + padX * 2, height + padY * 2)
    context.globalAlpha = alpha
  }
  context.fillStyle = layer.color
  context.textAlign = "center"
  context.textBaseline = "middle"
  lines.forEach((line, index) => context.fillText(line, 0, -height / 2 + lineHeight * (index + 0.5)))
}
