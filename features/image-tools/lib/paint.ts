/**
 * Draws one image job onto a 2D context: the planned part of the picture (turned and flipped for Rotate), then a
 * watermark or the colour changes on top. The worker uses it at full size and the live preview at a small size;
 * every measure is relative to the picture, so both look the same. No DOM at import time.
 */

import { applyAdjust, markCentres, markFontSize, markLogoSize, type WatermarkSpec } from "../model/effects.ts"
import type { RenderPlan, Size } from "../model/geometry.ts"
import type { ImageJob } from "../model/jobs.ts"

type Context2D = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D
type Picture = ImageBitmap | HTMLImageElement | HTMLCanvasElement | OffscreenCanvas

/** What a job draws besides the picture, decoded beforehand (drawing is synchronous). */
export type PaintExtras = { logo?: ImageBitmap | null }

export function paintJob(context: Context2D, picture: Picture, job: ImageJob, plan: RenderPlan, extras: PaintExtras = {}) {
  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = "high"
  const { source } = plan
  if (job.kind === "rotate") {
    const { turn, flipH, flipV } = job.turn
    const turned = turn % 180 !== 0
    const width = turned ? plan.height : plan.width
    const height = turned ? plan.width : plan.height
    context.save()
    context.translate(plan.width / 2, plan.height / 2)
    // Flips are as seen after turning, so turning is applied to the picture first.
    context.scale(flipH ? -1 : 1, flipV ? -1 : 1)
    context.rotate((turn * Math.PI) / 180)
    context.drawImage(picture, source.x, source.y, source.width, source.height, -width / 2, -height / 2, width, height)
    context.restore()
  } else {
    context.drawImage(picture, source.x, source.y, source.width, source.height, 0, 0, plan.width, plan.height)
  }
  if (job.kind === "watermark") paintWatermark(context, plan, job.mark, extras.logo ?? null)
  if (job.kind === "adjust") {
    const pixels = context.getImageData(0, 0, plan.width, plan.height)
    applyAdjust(pixels.data, job.adjust)
    context.putImageData(pixels, 0, 0)
  }
}

/** The box a mark covers once it leans at `angle` degrees, so corner marks stay inside the picture. */
function leanedSize(size: Size, angle: number): Size {
  const radians = (angle * Math.PI) / 180
  const cos = Math.abs(Math.cos(radians))
  const sin = Math.abs(Math.sin(radians))
  return { width: size.width * cos + size.height * sin, height: size.width * sin + size.height * cos }
}

export function paintWatermark(context: Context2D, image: Size, mark: WatermarkSpec, logo: ImageBitmap | null) {
  const text = mark.text.trim()
  if (mark.kind === "text" ? !text : !logo) return
  context.save()
  context.globalAlpha = Math.min(1, Math.max(0, mark.opacity / 100))
  let size: Size
  if (mark.kind === "logo" && logo) {
    size = markLogoSize(image, logo, mark.size)
  } else {
    const fontSize = markFontSize(image, mark.size)
    context.font = `600 ${fontSize}px system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif`
    context.textAlign = "center"
    context.textBaseline = "middle"
    context.fillStyle = /^#[0-9a-f]{6}$/i.test(mark.color) ? mark.color : "#ffffff"
    // A soft shadow keeps light text readable on light parts of a photo, and dark text on dark parts.
    context.shadowColor = isLight(mark.color) ? "rgba(0, 0, 0, 0.35)" : "rgba(255, 255, 255, 0.3)"
    context.shadowBlur = fontSize * 0.12
    size = { width: Math.min(context.measureText(text).width, image.width * 0.94), height: fontSize }
  }
  const radians = (-mark.angle * Math.PI) / 180
  for (const centre of markCentres(image, mark.position === "tile" ? size : leanedSize(size, mark.angle), mark.position, mark.angle)) {
    context.save()
    context.translate(centre.x, centre.y)
    context.rotate(radians)
    if (mark.kind === "logo" && logo) context.drawImage(logo, -size.width / 2, -size.height / 2, size.width, size.height)
    else context.fillText(text, 0, 0, size.width)
    context.restore()
  }
  context.restore()
}

function isLight(color: string) {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color)
  if (!match) return true
  const [r, g, b] = match.slice(1).map((part) => parseInt(part, 16))
  return 0.299 * r + 0.587 * g + 0.114 * b > 140
}
