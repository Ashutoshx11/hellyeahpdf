/**
 * The recording in a frame (a browser window, a laptop, a monitor, or just its rounded corners) and under the 3D
 * camera. The frames are Device Mockups' drawings (lib/graphics/device-frames.ts); the tilt is drawn the way Device
 * Mockups draws it: the framed screen is painted flat into a sprite, then warped onto the canvas through a fine
 * mesh of triangles, each drawn with its own affine transform, which approximates the perspective projection that
 * Canvas 2D can't do directly. Zooms apply on top, so a zoom into a tilted screen moves like a camera.
 *
 * Used by render/draw.ts for both the preview and the export, so they match.
 */

import { drawFrame, frameGeometry, outline, type FrameGeometry, type FrameShot } from "../../../lib/graphics/device-frames.ts"
import { affineFromTriangles, boundsOf, growTriangle, isFlat, makeProjection, meshTriangles, type Point, type Rect, type Size, type Tilt } from "../../../lib/graphics/perspective.ts"
import { layoutWeight, tiltEnvelope } from "../model/camera3d.ts"
import { at1080, SHADOWS } from "../model/layout.ts"
import { lookOf, sourceRect, type Look } from "../model/look.ts"
import type { ScreenProject } from "../model/project.ts"
import { cameraTransform, type Camera } from "../model/zoom.ts"

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
/** Same shape as render/draw.ts's Picture (kept separate so the two files don't import each other). */
type Painter = { width: number; height: number; draw: (context: Ctx, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number) => void }

/** How far the eye is from the screen, in multiples of the frame's longer side (Device Mockups uses 2.6; a demo reads better a little closer). */
export const PERSPECTIVE = 2

/** The frame's layout on a `width`×`height` canvas, before any zoom. */
export type ScreenLayout = {
  geometry: FrameGeometry
  /** Canvas pixels per frame unit. */
  k: number
  /** Where the frame's centre lands, in frame units from the canvas centre (it is moved so a tilted frame looks centred). */
  shift: Point
  /** The recording's box on the canvas, flat (zooms aim at it). */
  screen: Rect
  /** The part of the recording shown, in its own pixels. */
  source: Rect
  /** Where the middle of the space the frame is fitted into is, in canvas pixels. */
  center: Point
}

const screenShape = (ratio: number): Size => (ratio >= 1 ? { width: 1000, height: 1000 / ratio } : { width: 1000 * ratio, height: 1000 })

function geometryFor(look: Look, screen: Size, radiusUnits: number): FrameGeometry {
  if (look.frame === "none") {
    const body = { x: 0, y: 0, ...screen, radius: radiusUnits }
    return { frame: "card", size: { ...screen }, screen: body, body, silhouette: [body], landscape: screen.width > screen.height }
  }
  // Browser corners follow the style's roundness (frameGeometry takes them as % of the short side); devices keep theirs.
  return frameGeometry(look.frame, screen, (radiusUnits / Math.min(screen.width, screen.height)) * 100)
}

/** The frame's corners under each angle the look can take, as one box around them all (frame units, centred). */
function envelopeBounds(size: Size, tilts: Tilt[]): Rect {
  const [w, h] = [size.width / 2, size.height / 2]
  const corners = tilts.flatMap((tilt) => {
    const project = makeProjection(size, tilt, PERSPECTIVE)
    return [{ x: -w, y: -h }, { x: w, y: -h }, { x: w, y: h }, { x: -w, y: h }].map(project)
  })
  return boundsOf(corners)
}

/** The space inside the padding, in canvas pixels. */
export function paddedRoom(doc: ScreenProject, width: number, height: number): Rect {
  const pad = (Math.min(30, Math.max(0, doc.style.padding)) / 100) * Math.min(width, height)
  return { x: pad, y: pad, width: Math.max(1, width - pad * 2), height: Math.max(1, height - pad * 2) }
}

/**
 * Lays the frame out inside the padding (or inside `space`, a split screen's half, model/split.ts). With the 3D camera on, it's sized so the screen fits at every angle the
 * look can take (it doesn't breathe as the camera moves); `weight` blends from the flat layout to that one when the
 * 3D camera only applies during zooms.
 */
export function screenLayout(doc: ScreenProject, width: number, height: number, weight: number, space: Rect = paddedRoom(doc, width, height)): ScreenLayout {
  const look = lookOf(doc.style)
  const recording = doc.sources.screen
  const source = sourceRect(look.crop, doc.style.inset, recording?.width || 1920, recording?.height || 1080)
  const screen = screenShape(source.width / Math.max(1, source.height))
  const room = { width: Math.max(1, space.width), height: Math.max(1, space.height) }
  const center = { x: space.x + space.width / 2, y: space.y + space.height / 2 }
  const size = geometryFor(look, screen, 0).size
  const flatK = Math.min(room.width / size.width, room.height / size.height)
  const w = layoutWeight(look, weight)
  let k = flatK
  let shift = { x: 0, y: 0 }
  const tilts = tiltEnvelope(look)
  if (w > 0 && !(tilts.length === 1 && isFlat(tilts[0]))) {
    const bounds = envelopeBounds(size, tilts)
    const tiltK = Math.min(room.width / bounds.width, room.height / bounds.height)
    k = flatK + (tiltK - flatK) * w
    shift = { x: (bounds.x + bounds.width / 2) * w, y: (bounds.y + bounds.height / 2) * w }
  }
  const geometry = geometryFor(look, screen, at1080(doc.style.radius, width, height) / k)
  const at = (point: Point) => ({ x: center.x + k * (point.x - geometry.size.width / 2 - shift.x), y: center.y + k * (point.y - geometry.size.height / 2 - shift.y) })
  const corner = at(geometry.screen)
  return { geometry, k, shift, source, center, screen: { x: corner.x, y: corner.y, width: geometry.screen.width * k, height: geometry.screen.height * k } }
}

/** Where the recording sits with the camera at rest (no zoom): for zoom targets and notes. */
export const framedScreenRect = (doc: ScreenProject, width: number, height: number, space?: Rect) => screenLayout(doc, width, height, 0, space).screen

/** Reused between calls: the flat framed screen, painted once per frame and warped for each motion-blur sample. */
export type FrameCache = { sprite?: { canvas: OffscreenCanvas | HTMLCanvasElement; resolution: number; pad: number } }

let spriteCanvas: OffscreenCanvas | HTMLCanvasElement | null = null
function sprite(width: number, height: number) {
  if (!spriteCanvas) spriteCanvas = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(width, height) : document.createElement("canvas")
  if (spriteCanvas.width < width || spriteCanvas.height < height || spriteCanvas.width > width * 2 || spriteCanvas.height > height * 2) {
    spriteCanvas.width = width
    spriteCanvas.height = height
  }
  return spriteCanvas
}

/** Soft shadow of the projected outline: the shape is drawn far off the canvas and only its shadow lands. */
function drawShadow(ctx: Ctx, polygons: Point[][], blur: number, offset: number, alpha: number) {
  const away = 100_000
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.shadowColor = `rgba(0, 0, 0, ${alpha})`
  ctx.shadowBlur = blur
  ctx.shadowOffsetX = away
  ctx.shadowOffsetY = offset
  ctx.beginPath()
  for (const polygon of polygons) {
    polygon.forEach((point, index) => (index ? ctx.lineTo(point.x - away, point.y) : ctx.moveTo(point.x - away, point.y)))
    ctx.closePath()
  }
  ctx.fillStyle = "#000"
  ctx.fill()
  ctx.restore()
}

/** Draws the framed recording at `tilt`, with the zoom `camera` on top; `space`: fitted into this box instead of the padded frame (a split screen). */
export function drawFramedScreen(ctx: Ctx, doc: ScreenProject, picture: Painter | null, camera: Camera, tilt: Tilt, weight: number, width: number, height: number, cache: FrameCache = {}, space?: Rect) {
  const look = lookOf(doc.style)
  const layout = screenLayout(doc, width, height, weight, space)
  const { geometry, k, shift, source, center } = layout
  const zoom = cameraTransform(camera, layout.screen, width, height)
  const project = makeProjection(geometry.size, tilt, PERSPECTIVE)
  const half = { x: geometry.size.width / 2, y: geometry.size.height / 2 }
  const toCanvas = (point: Point): Point => {
    const p = project({ x: point.x - half.x, y: point.y - half.y })
    return { x: (center.x + k * (p.x - shift.x)) * zoom.scale + zoom.tx, y: (center.y + k * (p.y - shift.y)) * zoom.scale + zoom.ty }
  }

  const shadow = SHADOWS[doc.style.shadow]
  if (shadow.alpha > 0) {
    drawShadow(ctx, geometry.silhouette.map((part) => outline(part).map(toCanvas)), at1080(shadow.blur, width, height) * zoom.scale, at1080(shadow.offset, width, height) * zoom.scale, shadow.alpha)
  }

  const shot: FrameShot = {
    size: { width: source.width, height: source.height },
    address: look.address,
    paint: (context, part, target) => {
      if (picture) {
        // The recording's own pixels may differ from what the project recorded (a re-encode); scale into them.
        const sx = picture.width / Math.max(1, doc.sources.screen?.width || picture.width)
        const sy = picture.height / Math.max(1, doc.sources.screen?.height || picture.height)
        picture.draw(context, (source.x + part.x) * sx, (source.y + part.y) * sy, part.width * sx, part.height * sy, target.x, target.y, target.width, target.height)
      } else {
        context.fillStyle = "#111318"
        context.fillRect(target.x, target.y, target.width, target.height)
      }
    },
  }
  const unit = k * zoom.scale
  const hair = Math.max(0.5, at1080(1, width, height)) / unit

  ctx.save()
  if (isFlat(tilt)) {
    const origin = toCanvas({ x: 0, y: 0 })
    ctx.setTransform(unit, 0, 0, unit, origin.x, origin.y)
    drawFrame(ctx, geometry, shot, look.finish, hair)
    ctx.restore()
    return
  }

  // The flat frame at the size it's shown (a little more for the near side), capped so the sprite stays small.
  if (!cache.sprite) {
    const limit = Math.min(4096 / geometry.size.width, 4096 / geometry.size.height, Math.sqrt(9e6 / (geometry.size.width * geometry.size.height)))
    const resolution = Math.min(unit * 1.2, limit)
    const pad = 2
    const canvas = sprite(Math.ceil(geometry.size.width * resolution + pad * 2), Math.ceil(geometry.size.height * resolution + pad * 2))
    const sctx = canvas.getContext("2d") as Ctx
    sctx.setTransform(1, 0, 0, 1, 0, 0)
    sctx.clearRect(0, 0, canvas.width, canvas.height)
    sctx.imageSmoothingEnabled = true
    sctx.imageSmoothingQuality = "high"
    sctx.setTransform(resolution, 0, 0, resolution, pad, pad)
    drawFrame(sctx, geometry, shot, look.finish, hair * (unit / resolution))
    cache.sprite = { canvas, resolution, pad }
  }
  const { canvas, resolution, pad } = cache.sprite
  const spriteSize = { width: Math.ceil(geometry.size.width * resolution + pad * 2), height: Math.ceil(geometry.size.height * resolution + pad * 2) }
  const fromSprite = (point: Point) => toCanvas({ x: (point.x - pad) / resolution, y: (point.y - pad) / resolution })
  const shown = boundsOf([fromSprite({ x: 0, y: 0 }), fromSprite({ x: spriteSize.width, y: 0 }), fromSprite({ x: spriteSize.width, y: spriteSize.height }), fromSprite({ x: 0, y: spriteSize.height })])
  const divisions = Math.min(20, Math.max(8, Math.round(Math.max(shown.width, shown.height) / 90)))
  for (const triangle of meshTriangles(spriteSize, divisions, fromSprite)) {
    const [a, b, c, d, e, f] = affineFromTriangles(triangle.source, triangle.target)
    const grown = growTriangle(triangle.target, 0.6)
    const box = boundsOf(triangle.source)
    const sx = Math.max(0, Math.floor(box.x) - 2)
    const sy = Math.max(0, Math.floor(box.y) - 2)
    const sw = Math.min(spriteSize.width - sx, Math.ceil(box.width) + 4)
    const sh = Math.min(spriteSize.height - sy, Math.ceil(box.height) + 4)
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.beginPath()
    ctx.moveTo(grown[0].x, grown[0].y)
    ctx.lineTo(grown[1].x, grown[1].y)
    ctx.lineTo(grown[2].x, grown[2].y)
    ctx.closePath()
    ctx.clip()
    ctx.setTransform(a, b, c, d, e, f)
    ctx.drawImage(canvas, sx, sy, sw, sh, sx, sy, sw, sh)
    ctx.restore()
  }
  ctx.restore()
}
