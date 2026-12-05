/**
 * Cropping, without losing anything: an image layer keeps its whole image and a `crop` rectangle in the image's
 * own pixels, and its box shows just that part. Changing the crop moves and resizes the box so the part that
 * stays keeps its place on the canvas (at the layer's scale, turn and flips). The canvas itself can be cropped
 * to a selection or fitted around the layers. Pure functions, unit tested.
 */

import { MAX_PIXELS, MAX_SIDE, type AssetInfo, type Crop, type EditorDocument, type ImageLayer, type Layer } from "./document.ts"
import { bounds, toDocument, toLocal, type Handle, type Point, type Rect } from "./transform.ts"

export type { Crop }

/** The box a layer's whole image would fill, at the layer's scale and turn. */
export type Frame = { x: number; y: number; width: number; height: number; rotation: number }

const fullCrop = (asset: Pick<AssetInfo, "width" | "height">): Crop => ({ x: 0, y: 0, width: asset.width, height: asset.height })

/** A crop with every value checked: whole pixels inside the image, at least one pixel each way. */
export function cleanCrop(crop: Partial<Crop>, asset: Pick<AssetInfo, "width" | "height">): Crop {
  const whole = (value: unknown, fallback: number) => (typeof value === "number" && Number.isFinite(value) ? Math.round(value) : fallback)
  const x = Math.min(asset.width - 1, Math.max(0, whole(crop.x, 0)))
  const y = Math.min(asset.height - 1, Math.max(0, whole(crop.y, 0)))
  const width = Math.min(asset.width - x, Math.max(1, whole(crop.width, asset.width)))
  const height = Math.min(asset.height - y, Math.max(1, whole(crop.height, asset.height)))
  return { x, y, width, height }
}

export const isFullCrop = (crop: Crop, asset: Pick<AssetInfo, "width" | "height">) => crop.x === 0 && crop.y === 0 && crop.width === asset.width && crop.height === asset.height

/** The part of the image a layer shows. */
export const cropOf = (layer: ImageLayer, asset: Pick<AssetInfo, "width" | "height">): Crop => (layer.crop ? cleanCrop(layer.crop, asset) : fullCrop(asset))

/** Where the middle of `crop` sits, from the middle of the frame, in the layer's own (turned, flipped) frame. */
function offset(crop: Crop, asset: Pick<AssetInfo, "width" | "height">, scale: Point, flip: Pick<Layer, "flipX" | "flipY">): Point {
  const x = (crop.x + crop.width / 2 - asset.width / 2) * scale.x
  const y = (crop.y + crop.height / 2 - asset.height / 2) * scale.y
  return { x: flip.flipX ? -x : x, y: flip.flipY ? -y : y }
}

/** The box the layer's whole image would fill, uncropped, keeping the shown part where it is. */
export function fullFrame(layer: ImageLayer, asset: Pick<AssetInfo, "width" | "height">): Frame {
  const crop = cropOf(layer, asset)
  const scale = { x: layer.width / crop.width, y: layer.height / crop.height }
  const shift = offset(crop, asset, scale, layer)
  const middle = toDocument(layer, { x: -shift.x, y: -shift.y })
  const width = asset.width * scale.x
  const height = asset.height * scale.y
  return { x: middle.x - width / 2, y: middle.y - height / 2, width, height, rotation: layer.rotation }
}

/** The layer box that shows `crop` of an image laid out in `frame`. */
export function boxForCrop(frame: Frame, asset: Pick<AssetInfo, "width" | "height">, crop: Crop, flip: Pick<Layer, "flipX" | "flipY">) {
  const scale = { x: frame.width / asset.width, y: frame.height / asset.height }
  const middle = toDocument(frame, offset(crop, asset, scale, flip))
  const width = crop.width * scale.x
  const height = crop.height * scale.y
  const round = (value: number) => Math.round(value * 1000) / 1000
  return { x: round(middle.x - width / 2), y: round(middle.y - height / 2), width: round(width), height: round(height) }
}

/**
 * The change that crops a layer to `crop` (in image pixels), keeping what stays visible in place. A crop of
 * the whole image is stored as none.
 */
export function cropLayer(layer: ImageLayer, asset: Pick<AssetInfo, "width" | "height">, crop: Partial<Crop>) {
  const next = cleanCrop({ ...cropOf(layer, asset), ...crop }, asset)
  const box = boxForCrop(fullFrame(layer, asset), asset, next, layer)
  return { ...box, crop: isFullCrop(next, asset) ? undefined : next }
}

/** A document point as a pixel of the layer's whole image (not clamped: it can be outside the image). */
export function imagePoint(frame: Frame, asset: Pick<AssetInfo, "width" | "height">, flip: Pick<Layer, "flipX" | "flipY">, point: Point): Point {
  const local = toLocal(frame, point)
  const x = flip.flipX ? -local.x : local.x
  const y = flip.flipY ? -local.y : local.y
  return { x: (x + frame.width / 2) * (asset.width / frame.width), y: (y + frame.height / 2) * (asset.height / frame.height) }
}

/** A handle as it acts on the image: a flipped layer's left handle moves the image's right edge. */
export function imageHandle(handle: Handle, flip: Pick<Layer, "flipX" | "flipY">): Handle {
  let result: string = handle
  if (flip.flipX) result = result.replace(/[ew]/, (side) => (side === "e" ? "w" : "e"))
  if (flip.flipY) result = result.replace(/^[ns]/, (side) => (side === "n" ? "s" : "n"))
  return result as Handle
}

/**
 * The crop after dragging an image-space `handle` to `point` (image pixels). The opposite side stays put; edges
 * stop at the image's edges and a pixel short of the opposite side. `keepAspect` keeps the starting shape on
 * the corners.
 */
export function dragCropHandle(start: Crop, handle: Handle, point: Point, asset: Pick<AssetInfo, "width" | "height">, keepAspect = false): Crop {
  let left = start.x
  let top = start.y
  let right = start.x + start.width
  let bottom = start.y + start.height
  const px = Math.round(point.x)
  const py = Math.round(point.y)
  if (handle.includes("w")) left = Math.max(0, Math.min(px, right - 1))
  if (handle.includes("e")) right = Math.min(asset.width, Math.max(px, left + 1))
  if (handle.startsWith("n")) top = Math.max(0, Math.min(py, bottom - 1))
  if (handle.startsWith("s")) bottom = Math.min(asset.height, Math.max(py, top + 1))
  if (keepAspect && handle.length === 2) {
    const ratio = start.width / start.height
    // The smaller of the two changes wins, so the corner never leaves the image.
    let width = right - left
    let height = bottom - top
    if (width / height > ratio) width = Math.max(1, Math.round(height * ratio))
    else height = Math.max(1, Math.round(width / ratio))
    if (handle.includes("w")) left = right - width
    else right = left + width
    if (handle.startsWith("n")) top = bottom - height
    else bottom = top + height
  }
  return cleanCrop({ x: left, y: top, width: right - left, height: bottom - top }, asset)
}

/** The crop moved by (dx, dy) image pixels, kept inside the image, its size unchanged. */
export function moveCrop(start: Crop, dx: number, dy: number, asset: Pick<AssetInfo, "width" | "height">): Crop {
  const x = Math.min(asset.width - start.width, Math.max(0, Math.round(start.x + dx)))
  const y = Math.min(asset.height - start.height, Math.max(0, Math.round(start.y + dy)))
  return { ...start, x, y }
}

// ── The canvas ──

/** The box around these layers (all visible ones when no ids are given), or null when there are none. */
export function layersBounds(doc: EditorDocument, ids?: string[]): Rect | null {
  const chosen = doc.layers.filter((layer) => (ids ? ids.includes(layer.id) : layer.visible))
  if (!chosen.length) return null
  const boxes = chosen.map((layer) => bounds(layer))
  const x = Math.min(...boxes.map((box) => box.x))
  const y = Math.min(...boxes.map((box) => box.y))
  const right = Math.max(...boxes.map((box) => box.x + box.width))
  const bottom = Math.max(...boxes.map((box) => box.y + box.height))
  return { x, y, width: right - x, height: bottom - y }
}

/**
 * The canvas cut (or grown) to `rect`, rounded out to whole pixels: every layer moves by the same whole number
 * of pixels so it stays where it was relative to the others, and nothing is lost outside the canvas.
 */
export function cropCanvas(doc: EditorDocument, rect: Rect): EditorDocument {
  // A hair of tolerance so 99.9999 counts as 100 after rotation maths.
  const left = Math.floor(rect.x + 1e-6)
  const top = Math.floor(rect.y + 1e-6)
  const width = Math.min(MAX_SIDE, Math.max(1, Math.ceil(rect.x + rect.width - 1e-6) - left))
  // Past the pixels a browser can draw, the bottom is cut off so the design stays exportable.
  const height = Math.min(MAX_SIDE, Math.floor(MAX_PIXELS / width), Math.max(1, Math.ceil(rect.y + rect.height - 1e-6) - top))
  if (left === 0 && top === 0 && width === doc.width && height === doc.height) return doc
  const layers = left || top ? doc.layers.map((layer) => ({ ...layer, x: layer.x - left, y: layer.y - top })) : doc.layers
  return { ...doc, width, height, layers }
}
