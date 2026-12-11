/**
 * Draws one finished frame with Canvas 2D: the background, the recording in its rounded frame with a shadow and the
 * zoom applied, click effects and the drawn cursor, the camera bubble, annotations (those that stick to the screen moved with the zoom) and captions. The preview on the page and the export worker call
 * this same function, so the export matches the preview; only where the pictures come from differs (<video>
 * elements on the page, decoded VideoSamples in the worker).
 *
 * Motion blur on zoom moves is real temporal blur, not a filter: while the camera is moving, the recording layer
 * is drawn at several moments across the frame's shutter time and averaged.
 */

import { CAPTION_FONT_FAMILY, type CaptionCue } from "../../../lib/media/model/captions.ts"
import { FLAT, type Tilt } from "../../../lib/graphics/perspective.ts"
import { tiltAt, zoomWeight } from "../model/camera3d.ts"
import { at1080, cameraRect, coverCrop, frameRect, gradientLine, SHADOWS, wallpaper } from "../model/layout.ts"
import { drawWallpaper } from "../../../lib/graphics/wallpapers.ts"
import { framed, lookOf, sourceRect } from "../model/look.ts"
import type { Annotation, ScreenProject, TextAnnotation } from "../model/project.ts"
import { splitAt, splitRects, lerpRect } from "../model/split.ts"
import { segments, sourceToProgram, type Segment } from "../model/timeline.ts"
import { drawCaptions } from "./captions.ts"
import { captionCues } from "../model/transcript.ts"
import { cameraAt, cameraTransform, EASINGS, programZooms, WIDE, type Camera, type Rect } from "../model/zoom.ts"
import { clickProgress, cursorAt, cursorOf } from "../model/cursor.ts"
import { keyedCamera } from "./chroma.ts"
import { drawFramedScreen, framedScreenRect, paddedRoom, type FrameCache } from "./frame.ts"

export type Context2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

/** A picture to draw, in its own pixels. */
export type Picture = { width: number; height: number; draw: (context: Context2D, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number) => void }

export const pictureOf = (image: CanvasImageSource, width: number, height: number): Picture => ({
  width, height,
  draw: (context, sx, sy, sw, sh, dx, dy, dw, dh) => context.drawImage(image, sx, sy, sw, sh, dx, dy, dw, dh),
})

export type Pictures = { screen: Picture | null; camera: Picture | null; images: Map<string, Picture> }

/** Where a wallpaper's decoded picture sits in `Pictures.images`, beside the project's own images. */
export const wallpaperKey = (id: string) => `wallpaper:${id}`

/** What doesn't change from frame to frame, worked out once per document. */
export type Scene = { doc: ScreenProject; segs: Segment[]; zooms: ReturnType<typeof programZooms>; captions: CaptionCue[] }

export function makeScene(doc: ScreenProject): Scene {
  const segs = segments(doc)
  return { doc, segs, zooms: programZooms(doc, segs), captions: captionCues(doc) }
}

const FADE = 0.25
const ANIMATION = 0.35
/** Shutter: the blur covers this share of a frame's time. */
const SHUTTER = 0.5
const BLUR_SAMPLES = 5

export type DrawOptions = {
  width: number
  height: number
  time: number
  fps: number
  scratch?: () => OffscreenCanvas | HTMLCanvasElement | null
  /** Ignore zooms (the preview shows the whole frame while a zoom's target is being picked). */
  wide?: boolean
}

/** Draws the frame at source time `time` onto `context`, which is `width`×`height`. */
export function drawComposition(context: Context2D, scene: Scene, pictures: Pictures, { width, height, time, fps, scratch, wide = false }: DrawOptions) {
  const { doc, segs } = scene
  const program = sourceToProgram(segs, time)
  context.setTransform(1, 0, 0, 1, 0, 0)
  context.globalAlpha = 1
  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = "high"

  const camera = wide ? WIDE : cameraAt(scene.zooms, program)
  const blur = doc.style.motionBlur && !wide ? motionSamples(scene, program, camera, fps) : []
  // The frame and 3D camera (render/frame.ts); flat while a zoom's target is picked, so the box matches.
  const look = lookOf(doc.style)
  const weight = wide ? 0 : zoomWeight(scene.zooms, program)
  const split = splitFrame(scene, pictures, program, width, height)
  const shape: ScreenShape | null = framed(look) ? { tilt: wide ? FLAT : tiltAt(look, program, camera, weight), weight, cache: {}, room: split?.room } : null
  drawBackground(context, doc, pictures, width, height)
  drawScreen(context, doc, pictures.screen, camera, width, height, shape, split?.screen)
  if (blur.length) {
    const layer = scratch?.()
    const layerContext = layer?.getContext("2d") as Context2D | null | undefined
    if (layer && layerContext) {
      blur.forEach((sample, index) => {
        layerContext.setTransform(1, 0, 0, 1, 0, 0)
        layerContext.globalAlpha = 1
        drawBackground(layerContext, doc, pictures, width, height)
        drawScreen(layerContext, doc, pictures.screen, sample, width, height, shape, split?.screen)
        context.setTransform(1, 0, 0, 1, 0, 0)
        context.globalAlpha = 1 / (index + 2)
        context.drawImage(layer, 0, 0, width, height)
      })
      context.globalAlpha = 1
    }
  }
  drawClicks(context, doc, time, camera, width, height, split?.screen)
  drawCamera(context, scene, pictures.camera, program, width, height, split)
  const pin = noteTransform(doc, camera, width, height, split?.screen)
  for (const annotation of doc.annotations) drawAnnotation(context, scene, annotation, pictures, time, program, width, height, annotation.stick ? pin : null)
  if (doc.style.captions.burn) drawCaptions(context, doc, time, width, height)
  context.setTransform(1, 0, 0, 1, 0, 0)
  context.globalAlpha = 1
}

/** Earlier moments within the shutter, when the camera is moving enough to blur; none when it's still. */
function motionSamples(scene: Scene, program: number, camera: Camera, fps: number): Camera[] {
  const shutter = SHUTTER / Math.max(1, fps)
  const before = cameraAt(scene.zooms, program - shutter)
  const moving = Math.abs(Math.log(before.scale / camera.scale)) > 0.004 || Math.hypot(before.x - camera.x, before.y - camera.y) * camera.scale > 0.002
  if (!moving) return []
  return Array.from({ length: BLUR_SAMPLES - 1 }, (_, index) => cameraAt(scene.zooms, program - (shutter * (index + 1)) / (BLUR_SAMPLES - 1)))
}

export function drawBackground(context: Context2D, doc: ScreenProject, pictures: Pictures, width: number, height: number) {
  const background = doc.style.background
  context.setTransform(1, 0, 0, 1, 0, 0)
  if (background.kind === "solid") {
    context.fillStyle = background.color
    context.fillRect(0, 0, width, height)
  } else if (background.kind === "gradient") {
    const line = gradientLine(background.angle, width, height)
    const gradient = context.createLinearGradient(line.x0, line.y0, line.x1, line.y1)
    gradient.addColorStop(0, background.from)
    gradient.addColorStop(1, background.to)
    context.fillStyle = gradient
    context.fillRect(0, 0, width, height)
  } else if (background.kind === "image" && pictures.images.get(background.assetId)) {
    const image = pictures.images.get(background.assetId)!
    const crop = coverCrop(image.width, image.height, width, height)
    image.draw(context, crop.x, crop.y, crop.width, crop.height, 0, 0, width, height)
  } else {
    const paper = wallpaper(background.kind === "wallpaper" ? background.id : "")
    const picture = pictures.images.get(wallpaperKey(paper.id))
    if (picture) {
      const crop = coverCrop(picture.width, picture.height, width, height)
      picture.draw(context, crop.x, crop.y, crop.width, crop.height, 0, 0, width, height)
    } else drawWallpaper(context, paper, width, height)
  }
}

/** The recording's box in the frame (before any zoom). */
export function screenRect(doc: ScreenProject, width: number, height: number): Rect {
  if (framed(lookOf(doc.style))) return framedScreenRect(doc, width, height)
  const screen = doc.sources.screen
  const crop = sourceRect(lookOf(doc.style).crop, doc.style.inset, screen?.width || 1920, screen?.height || 1080)
  return frameRect(doc.style, width, height, crop.width, crop.height)
}

/** The screen's frame and 3D angle at this moment, what can be reused between motion-blur samples, and the room it fits in during a split screen. */
type ScreenShape = { tilt: Tilt; weight: number; cache: FrameCache; room?: Rect }

function drawScreen(context: Context2D, doc: ScreenProject, picture: Picture | null, camera: Camera, width: number, height: number, shape: ScreenShape | null, frame = screenRect(doc, width, height)) {
  if (shape) return drawFramedScreen(context, doc, picture, camera, shape.tilt, shape.weight, width, height, shape.cache, shape.room)
  const { scale, tx, ty } = cameraTransform(camera, frame, width, height)
  const radius = at1080(doc.style.radius, width, height)
  const shadow = SHADOWS[doc.style.shadow]
  context.save()
  context.setTransform(scale, 0, 0, scale, tx, ty)
  if (shadow.alpha > 0) {
    context.shadowColor = `rgba(0, 0, 0, ${shadow.alpha})`
    context.shadowBlur = at1080(shadow.blur, width, height) * scale
    context.shadowOffsetY = at1080(shadow.offset, width, height) * scale
    context.fillStyle = "#000"
    roundRect(context, frame.x, frame.y, frame.width, frame.height, radius)
    context.fill()
    context.shadowColor = "transparent"
    context.shadowBlur = 0
    context.shadowOffsetY = 0
  }
  roundRect(context, frame.x, frame.y, frame.width, frame.height, radius)
  context.clip()
  if (picture) {
    const crop = sourceRect(lookOf(doc.style).crop, doc.style.inset, picture.width, picture.height)
    picture.draw(context, crop.x, crop.y, crop.width, crop.height, frame.x, frame.y, frame.width, frame.height)
  } else {
    context.fillStyle = "#111318"
    context.fillRect(frame.x, frame.y, frame.width, frame.height)
  }
  context.restore()
}

/** Where the camera moves a point of the unzoomed frame, both in fractions of the frame. */
export type NoteTransform = { scale: number; tx: number; ty: number }
const STILL: NoteTransform = { scale: 1, tx: 0, ty: 0 }

/** How notes that stick to the screen move under `camera`: the recording's own transform, in frame fractions. */
export function noteTransform(doc: ScreenProject, camera: Camera, width: number, height: number, frame = screenRect(doc, width, height)): NoteTransform {
  if (camera.scale <= 1.0001) return STILL
  const { scale, tx, ty } = cameraTransform(camera, frame, width, height)
  return { scale, tx: tx / width, ty: ty / height }
}

/** A point of the unzoomed frame (fractions) where it shows under `pin`, and back. */
export const pinPoint = (pin: NoteTransform, x: number, y: number) => [x * pin.scale + pin.tx, y * pin.scale + pin.ty] as const
export const unpinPoint = (pin: NoteTransform, x: number, y: number) => [(x - pin.tx) / pin.scale, (y - pin.ty) / pin.scale] as const

function roundRect(context: Context2D, x: number, y: number, width: number, height: number, radius: number) {
  context.beginPath()
  context.roundRect(x, y, width, height, Math.max(0, Math.min(radius, width / 2, height / 2)))
}

/** How visible the camera is at a program time: hidden stretches fade out and back in. */
export function cameraOpacity(scene: Scene, program: number) {
  const style = scene.doc.style.camera
  if (!style.visible || !scene.doc.sources.camera) return 0
  let opacity = 1
  for (const hidden of scene.doc.cameraHidden) {
    const start = sourceToProgram(scene.segs, hidden.start)
    const end = sourceToProgram(scene.segs, hidden.end)
    if (end <= start) continue
    if (program >= start && program <= end) {
      // Fade out over the first FADE seconds of the hidden stretch, back in over the last.
      opacity = Math.min(opacity, Math.max(0, 1 - Math.min(program - start, end - program) / FADE))
    }
  }
  return opacity
}

function drawCamera(context: Context2D, scene: Scene, picture: Picture | null, program: number, width: number, height: number, split: Split | null) {
  const opacity = cameraOpacity(scene, program)
  if (!picture || opacity <= 0) return
  const style = scene.doc.style.camera
  const bubble = cameraRect(style, width, height, picture.width, picture.height)
  const box = split ? split.camera : bubble
  const round = style.shape === "circle" ? Math.min(bubble.width, bubble.height) / 2 : (Math.min(bubble.width, bubble.height) * style.roundness) / 100
  const radius = split ? round + (at1080(scene.doc.style.radius, width, height) - round) * split.mix : round
  const border = at1080(style.border, width, height) * (1 - (split?.mix ?? 0))
  const chroma = lookOf(scene.doc.style).chroma
  if (chroma.enabled) {
    // Green screen: the person is cut out, with a soft shadow that follows them; no backing, border or bubble edge.
    const crop = coverCrop(picture.width, picture.height, box.width, box.height)
    const keyed = keyedCamera(picture, crop, box.width, box.height, style.mirror, chroma)
    if (!keyed) return
    context.save()
    context.setTransform(1, 0, 0, 1, 0, 0)
    context.globalAlpha = opacity
    context.shadowColor = "rgba(0, 0, 0, 0.35)"
    context.shadowBlur = at1080(24, width, height)
    context.shadowOffsetY = at1080(6, width, height)
    context.drawImage(keyed.canvas, 0, 0, keyed.width, keyed.height, box.x, box.y, box.width, box.height)
    context.restore()
    return
  }
  context.save()
  context.setTransform(1, 0, 0, 1, 0, 0)
  context.globalAlpha = opacity
  context.shadowColor = "rgba(0, 0, 0, 0.3)"
  context.shadowBlur = at1080(30, width, height)
  context.shadowOffsetY = at1080(8, width, height)
  context.fillStyle = style.borderColor
  roundRect(context, box.x - border, box.y - border, box.width + border * 2, box.height + border * 2, radius + border)
  context.fill()
  context.shadowColor = "transparent"
  roundRect(context, box.x, box.y, box.width, box.height, radius)
  context.clip()
  const crop = coverCrop(picture.width, picture.height, box.width, box.height)
  if (style.mirror) {
    context.translate(box.x * 2 + box.width, 0)
    context.scale(-1, 1)
  }
  picture.draw(context, crop.x, crop.y, crop.width, crop.height, box.x, box.y, box.width, box.height)
  context.restore()
}

export const annotationFont = (annotation: Pick<TextAnnotation, "bold" | "size">, height: number) => `${annotation.bold ? 700 : 500} ${Math.max(4, Math.round(annotation.size * height))}px ${CAPTION_FONT_FAMILY}`

/** Light text gets a dark backdrop and dark text a light one. */
const isLight = (hex: string) => {
  const value = parseInt(hex.slice(1), 16)
  return ((value >> 16) & 255) * 0.299 + ((value >> 8) & 255) * 0.587 + (value & 255) * 0.114 > 150
}

/** Draws a note; `pin` moves a note that sticks to the screen with the zoom (its size stays as it is). */
function drawAnnotation(context: Context2D, scene: Scene, annotation: Annotation, pictures: Pictures, time: number, program: number, width: number, height: number, pin: NoteTransform | null) {
  if (time < annotation.start || time > annotation.end) return
  const [ax, ay] = pin ? pinPoint(pin, annotation.x, annotation.y) : [annotation.x, annotation.y]
  const start = sourceToProgram(scene.segs, annotation.start)
  const end = sourceToProgram(scene.segs, annotation.end)
  if (end <= start) return
  const shown = program - start
  const left = end - program
  context.save()
  context.setTransform(1, 0, 0, 1, 0, 0)
  if (annotation.kind === "text") {
    const animation = annotation.animation
    const into = EASINGS.snappy(shown / ANIMATION)
    const out = EASINGS.snappy(left / ANIMATION)
    const fade = animation === "none" ? 1 : Math.min(animation === "type" ? 1 : into, out)
    let text = annotation.text
    if (animation === "type") text = text.slice(0, Math.ceil(text.length * Math.min(1, shown / Math.min(1.5, 0.045 * text.length))))
    context.globalAlpha = Math.max(0, Math.min(1, fade))
    const cx = ax * width
    const cy = ay * height + (animation === "slide" ? (1 - into) * height * 0.04 : 0)
    context.translate(cx, cy)
    if (animation === "pop") {
      const grow = 0.8 + 0.2 * Math.min(1, into)
      context.scale(grow, grow)
    }
    context.font = annotationFont(annotation, height)
    context.textAlign = "center"
    context.textBaseline = "middle"
    const lines = text.split("\n")
    const px = annotation.size * height
    const lineHeight = px * 1.25
    const full = annotation.text.split("\n")
    const boxWidth = Math.max(...full.map((line) => context.measureText(line).width))
    const blockHeight = lineHeight * full.length
    if (annotation.box) {
      context.fillStyle = isLight(annotation.color) ? "rgba(10, 12, 18, 0.72)" : "rgba(255, 255, 255, 0.9)"
      roundRect(context, -boxWidth / 2 - px * 0.6, -blockHeight / 2 - px * 0.35, boxWidth + px * 1.2, blockHeight + px * 0.7, px * 0.45)
      context.fill()
    } else {
      context.shadowColor = "rgba(0, 0, 0, 0.35)"
      context.shadowBlur = px * 0.25
    }
    context.fillStyle = annotation.color
    lines.forEach((line, index) => {
      const lineWidth = context.measureText(full[index] ?? line).width
      // Typing reveals left to right within the finished line's place.
      context.textAlign = animation === "type" ? "left" : "center"
      context.fillText(line, animation === "type" ? -lineWidth / 2 : 0, -blockHeight / 2 + lineHeight * (index + 0.5))
    })
  } else if (annotation.kind === "arrow") {
    context.globalAlpha = Math.max(0, Math.min(1, shown / 0.2, left / 0.2))
    const [bx, by] = pin ? pinPoint(pin, annotation.x2, annotation.y2) : [annotation.x2, annotation.y2]
    const x1 = ax * width
    const y1 = ay * height
    const x2 = bx * width
    const y2 = by * height
    const line = at1080(annotation.width, width, height)
    const head = line * 3.2
    const angle = Math.atan2(y2 - y1, x2 - x1)
    context.strokeStyle = annotation.color
    context.fillStyle = annotation.color
    context.lineWidth = line
    context.lineCap = "round"
    context.lineJoin = "round"
    context.shadowColor = "rgba(0, 0, 0, 0.3)"
    context.shadowBlur = line * 1.5
    context.beginPath()
    context.moveTo(x1, y1)
    context.lineTo(x2 - Math.cos(angle) * head * 0.6, y2 - Math.sin(angle) * head * 0.6)
    context.stroke()
    context.beginPath()
    context.moveTo(x2, y2)
    context.lineTo(x2 - Math.cos(angle - 0.45) * head, y2 - Math.sin(angle - 0.45) * head)
    context.lineTo(x2 - Math.cos(angle + 0.45) * head, y2 - Math.sin(angle + 0.45) * head)
    context.closePath()
    context.fill()
  } else {
    const picture = pictures.images.get(annotation.assetId)
    if (picture) {
      context.globalAlpha = Math.max(0, Math.min(1, shown / 0.25, left / 0.25))
      const w = annotation.width * width
      const h = (w * picture.height) / Math.max(1, picture.width)
      picture.draw(context, 0, 0, picture.width, picture.height, ax * width - w / 2, ay * height - h / 2, w, h)
    }
  }
  context.restore()
}

/**
 * The screen's and camera's boxes while a split-screen stretch plays (model/split.ts), moving between the bubble
 * layout and the split. `screen`: the recording's box (zooms and notes aim at it). `room`: with a frame or 3D camera
 * (render/frame.ts), the space the whole frame is fitted into, moving from the padded frame to the split's half.
 */
type Split = { screen: Rect; room?: Rect; camera: Rect; mix: number }

function splitFrame(scene: Scene, pictures: Pictures, program: number, width: number, height: number): Split | null {
  const at = pictures.camera && cameraOpacity(scene, program) > 0 ? splitAt(scene.doc, scene.segs, program) : null
  if (!at || !pictures.camera) return null
  const doc = scene.doc
  const crop = sourceRect(lookOf(doc.style).crop, doc.style.inset, doc.sources.screen?.width || 1920, doc.sources.screen?.height || 1080)
  const rects = splitRects(at.layout, doc.style.padding, width, height, crop.width, crop.height)
  const bubble = cameraRect(doc.style.camera, width, height, pictures.camera.width, pictures.camera.height)
  const camera = lerpRect(bubble, rects.camera, at.mix)
  if (framed(lookOf(doc.style))) {
    const room = lerpRect(paddedRoom(doc, width, height), rects.screen, at.mix)
    return { screen: framedScreenRect(doc, width, height, room), room, camera, mix: at.mix }
  }
  return { screen: lerpRect(screenRect(doc, width, height), rects.screen, at.mix), camera, mix: at.mix }
}

/* ------------------------------------------------------------ Clicks and cursor */

/** The classic pointer, tip at 0,0, 18 units tall. */
const ARROW: [number, number][] = [[0, 0], [0, 15.6], [3.7, 12.2], [6.3, 18], [8.9, 16.9], [6.4, 11.3], [11.2, 11.3]]

const rgba = (hex: string, alpha: number) => {
  const value = parseInt(hex.slice(1), 16)
  return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${Math.max(0, Math.min(1, alpha))})`
}
const easeOut = (t: number) => 1 - (1 - Math.max(0, Math.min(1, t))) ** 3

/**
 * Click effects and the drawn cursor (model/cursor.ts), on the recording: they move and grow with the zoom, as the
 * recording's own pixels do, and are clipped to its box.
 */
function drawClicks(context: Context2D, doc: ScreenProject, time: number, camera: Camera, width: number, height: number, frame = screenRect(doc, width, height)) {
  const clicks = doc.clicks
  if (!clicks?.length) return
  const style = cursorOf(doc.style)
  const pose = style.kind === "none" ? null : cursorAt(clicks, time)
  const active = style.effect === "none" ? [] : clicks.flatMap((click) => { const progress = clickProgress(click, time); return progress === null ? [] : [{ click, progress }] })
  if (!pose && !active.length) return
  const { scale, tx, ty } = cameraTransform(camera, frame, width, height)
  const point = (x: number, y: number) => [(frame.x + x * frame.width) * scale + tx, (frame.y + y * frame.height) * scale + ty] as const
  // One unit: the height of the pointer at size 1, a share of the recording's height so it reads at any resolution.
  const unit = frame.height * 0.04 * style.size * scale
  context.save()
  context.setTransform(1, 0, 0, 1, 0, 0)
  roundRect(context, frame.x * scale + tx, frame.y * scale + ty, frame.width * scale, frame.height * scale, at1080(doc.style.radius, width, height) * scale)
  context.clip()
  for (const { click, progress } of active) {
    const [cx, cy] = point(click.x, click.y)
    drawEffect(context, style.effect, style.color, cx, cy, unit, progress, click.end - click.start, { x: frame.x * scale + tx, y: frame.y * scale + ty, width: frame.width * scale, height: frame.height * scale })
  }
  if (pose) {
    const [cx, cy] = point(pose.x, pose.y)
    drawPointer(context, style.kind, style.color, style.highlight, cx, cy, unit, pose.press, pose.opacity)
  }
  context.restore()
}

function drawEffect(context: Context2D, effect: string, color: string, x: number, y: number, unit: number, progress: number, length: number, box: Rect) {
  // Ripples and rings are quick whatever the click's length; a spotlight holds for all of it.
  const quick = Math.min(1, (progress * length) / Math.min(length, 0.7))
  // Small, around the pointer's tip, the way a real click reads; a spotlight lights a wider circle.
  const radius = unit * 0.95
  const spot = unit * 2.6
  context.save()
  if (effect === "ripple") {
    for (const delay of [0, 0.22]) {
      const t = (quick - delay) / (1 - delay)
      if (t <= 0 || t >= 1) continue
      context.strokeStyle = rgba(color, (1 - t) * 0.95)
      context.lineWidth = Math.max(1, unit * 0.16 * (1 - t * 0.5))
      context.beginPath()
      context.arc(x, y, radius * (0.25 + easeOut(t) * 0.95), 0, Math.PI * 2)
      context.stroke()
    }
    if (quick < 1) {
      context.fillStyle = rgba(color, 0.3 * (1 - quick))
      context.beginPath()
      context.arc(x, y, radius * 0.4, 0, Math.PI * 2)
      context.fill()
    }
  } else if (effect === "ring") {
    if (quick < 1) {
      const grow = quick < 0.35 ? 0.55 + 0.6 * easeOut(quick / 0.35) : 1.15 - 0.15 * easeOut((quick - 0.35) / 0.65)
      context.strokeStyle = rgba(color, quick < 0.55 ? 1 : 1 - (quick - 0.55) / 0.45)
      context.lineWidth = Math.max(1.5, unit * 0.22)
      context.shadowColor = "rgba(0, 0, 0, 0.25)"
      context.shadowBlur = unit * 0.3
      context.beginPath()
      context.arc(x, y, radius * 0.62 * grow, 0, Math.PI * 2)
      context.stroke()
    }
  } else if (effect === "pulse") {
    if (quick < 1) {
      context.fillStyle = rgba(color, 0.5 * (1 - quick))
      context.beginPath()
      context.arc(x, y, radius * (0.3 + 0.9 * easeOut(quick)), 0, Math.PI * 2)
      context.fill()
    }
  } else if (effect === "spotlight") {
    // Dims the recording around the click: in over the first quarter second, out over the last.
    const seconds = progress * length
    const fade = Math.min(1, seconds / 0.25, (length - seconds) / 0.3)
    context.fillStyle = `rgba(0, 0, 0, ${0.5 * Math.max(0, fade)})`
    context.beginPath()
    context.rect(box.x, box.y, box.width, box.height)
    context.arc(x, y, spot * (1 + 0.15 * (1 - easeOut(seconds / 0.35))), 0, Math.PI * 2, true)
    context.fill("evenodd")
    context.strokeStyle = rgba(color, 0.9 * Math.max(0, fade))
    context.lineWidth = Math.max(1, unit * 0.1)
    context.beginPath()
    context.arc(x, y, spot, 0, Math.PI * 2)
    context.stroke()
  }
  context.restore()
}

function drawPointer(context: Context2D, kind: string, color: string, highlight: boolean, x: number, y: number, unit: number, press: number, opacity: number) {
  context.save()
  context.globalAlpha = opacity
  if (highlight) {
    const glow = context.createRadialGradient(x, y, 0, x, y, unit * 1.3)
    glow.addColorStop(0, rgba(color, 0.45))
    glow.addColorStop(0.7, rgba(color, 0.25))
    glow.addColorStop(1, rgba(color, 0))
    context.fillStyle = glow
    context.beginPath()
    context.arc(x, y, unit * 1.3, 0, Math.PI * 2)
    context.fill()
  }
  const squeeze = 1 - 0.16 * press
  if (kind === "arrow" || kind === "light") {
    const k = (unit / 18) * squeeze
    context.translate(x, y)
    context.scale(k, k)
    context.beginPath()
    ARROW.forEach(([px, py], index) => (index ? context.lineTo(px, py) : context.moveTo(px, py)))
    context.closePath()
    context.lineJoin = "round"
    context.shadowColor = "rgba(0, 0, 0, 0.35)"
    context.shadowBlur = 2.2
    context.shadowOffsetY = 1
    context.lineWidth = 1.5
    context.strokeStyle = kind === "arrow" ? "#ffffff" : "#111111"
    context.stroke()
    context.shadowColor = "transparent"
    context.fillStyle = kind === "arrow" ? "#111111" : "#ffffff"
    context.fill()
    context.stroke()
  } else if (kind === "dot") {
    const radius = unit * 0.32 * squeeze
    context.shadowColor = "rgba(0, 0, 0, 0.35)"
    context.shadowBlur = unit * 0.25
    context.fillStyle = "#ffffff"
    context.beginPath()
    context.arc(x, y, radius + Math.max(1, unit * 0.07), 0, Math.PI * 2)
    context.fill()
    context.shadowColor = "transparent"
    context.fillStyle = color
    context.beginPath()
    context.arc(x, y, radius, 0, Math.PI * 2)
    context.fill()
  } else if (kind === "touch") {
    const radius = unit * 0.75 * squeeze
    context.fillStyle = `rgba(255, 255, 255, ${0.3 + 0.25 * press})`
    context.strokeStyle = "rgba(255, 255, 255, 0.85)"
    context.lineWidth = Math.max(1, unit * 0.08)
    context.shadowColor = "rgba(0, 0, 0, 0.3)"
    context.shadowBlur = unit * 0.3
    context.beginPath()
    context.arc(x, y, radius, 0, Math.PI * 2)
    context.fill()
    context.shadowColor = "transparent"
    context.stroke()
    context.fillStyle = rgba(color, 0.55)
    context.beginPath()
    context.arc(x, y, radius * 0.45, 0, Math.PI * 2)
    context.fill()
  }
  context.restore()
}
