/**
 * The AI tools' work on one image, inside the AI worker: decode, prepare the model's input, run the model,
 * put its output back on the photo and encode. The pixel maths lives in ../model; this file owns canvases
 * and the onnxruntime session.
 */

import type * as Ort from "onnxruntime-web"

import type { AiJob, AiResult } from "../model/ai-jobs.ts"
import { planInpaint, strokeBounds, toModelMask, blendMasked, type Stroke } from "../model/ai-mask.ts"
import type { Backend } from "../model/ai-models.ts"
import { applyCutout, blurPlane, channel, cropRgba, halve, hasTransparency, ISNET, parseHex, planarBytesToRgba, planarToRgba, resizePlane, rgbaToPlanar, rgbaToPlanarBytes } from "../model/ai-pixels.ts"
import { planTiles, sizeLimit, TILE, upscaledSize, upscaleLimit } from "../model/ai-tiling.ts"
import { FORMAT_LABEL, MIME, sniffFormat, type OutputFormat } from "../model/formats.ts"
import type { Rect } from "../model/geometry.ts"
import { decode, ImageJobError, release } from "./process.ts"

export type Runtime = { ort: typeof Ort; session: Ort.InferenceSession; backend: Backend }

type Progress = (value: number) => void

const ISNET_SIZE = 1024

function context(canvas: OffscreenCanvas) {
  const context = canvas.getContext("2d", { willReadFrequently: true })
  if (!context) throw new ImageJobError("too-large", "The browser ran out of memory for this image. Try a smaller one or close other tabs.")
  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = "high"
  return context
}

async function encode(canvas: OffscreenCanvas, format: OutputFormat, quality: number) {
  let blob: Blob
  try {
    blob = await canvas.convertToBlob({ type: MIME[format], quality })
  } catch {
    throw new ImageJobError("encode", "The browser ran out of memory saving this image. Try a smaller one or close other tabs.")
  }
  if (blob.type !== MIME[format]) throw new ImageJobError("encode", `This browser can’t save ${FORMAT_LABEL[format]} images. Choose another format.`)
  return blob
}

/** Decodes and checks the file; the caller closes the bitmap. */
async function open(file: Blob) {
  const input = sniffFormat(new Uint8Array(await file.slice(0, 512).arrayBuffer()))
  const bitmap = await decode(file, input)
  return { input, bitmap }
}

/** Runs one job. Throws ImageJobError for problems with the image itself. */
export async function processAi(file: Blob, job: AiJob, runtime: Runtime, progress: Progress): Promise<AiResult> {
  progress(0.03)
  const { input, bitmap } = await open(file)
  try {
    const size = { width: bitmap.width, height: bitmap.height }
    if (job.kind === "upscale") {
      const limit = upscaleLimit(size, job.factor)
      if (limit) throw new ImageJobError("too-large", limit)
    } else {
      const limit = sizeLimit(size)
      if (limit) throw new ImageJobError("too-large", limit)
    }
    const run = job.kind === "remove-background" ? removeBackground : job.kind === "upscale" ? upscale : inpaint
    const { blob, width, height } = await run(bitmap, job as never, runtime, progress)
    progress(1)
    return { blob, input, format: job.format, width, height, sourceWidth: size.width, sourceHeight: size.height, backend: runtime.backend }
  } finally {
    bitmap.close()
  }
}

/* ------------------------------------------------------ remove background */

async function removeBackground(bitmap: ImageBitmap, job: Extract<AiJob, { kind: "remove-background" }>, { ort, session }: Runtime, progress: Progress) {
  const { width, height } = bitmap
  // The model sees the whole photo squeezed to 1024 × 1024; its mask is stretched back afterwards.
  const small = new OffscreenCanvas(ISNET_SIZE, ISNET_SIZE)
  const smallContext = context(small)
  smallContext.drawImage(bitmap, 0, 0, ISNET_SIZE, ISNET_SIZE)
  const tensor = new ort.Tensor("float32", rgbaToPlanar(smallContext.getImageData(0, 0, ISNET_SIZE, ISNET_SIZE).data, ISNET_SIZE, ISNET_SIZE, ISNET), [1, 3, ISNET_SIZE, ISNET_SIZE])
  release(small)
  progress(0.1)
  const outputs = await session.run({ [session.inputNames[0]]: tensor })
  tensor.dispose()
  const output = outputs[session.outputNames[0]]
  const mask = (await output.getData()) as Float32Array
  output.dispose()
  progress(0.8)
  // Stretch to the full range, as ISNet's own inference does, so a confident subject is fully opaque.
  let low = Infinity
  let high = -Infinity
  for (const value of mask) { if (value < low) low = value; if (value > high) high = value }
  const span = high - low || 1
  for (let index = 0; index < mask.length; index++) mask[index] = (mask[index] - low) / span

  let alpha = new Uint8Array(resizePlane(mask, ISNET_SIZE, ISNET_SIZE, width, height, 255, new Uint8ClampedArray(width * height)).buffer)
  // "Soft edge" 1–10 blurs by that many thousandths of the longest side, so it looks the same at any size.
  const radius = Math.round((job.feather * Math.max(width, height)) / 1000)
  if (radius > 0) alpha = blurPlane(alpha, width, height, radius)
  progress(0.88)

  const canvas = new OffscreenCanvas(width, height)
  const full = context(canvas)
  full.drawImage(bitmap, 0, 0)
  const pixels = full.getImageData(0, 0, width, height)
  applyCutout(pixels.data, alpha, job.background ? parseHex(job.background) : null)
  full.putImageData(pixels, 0, 0)
  progress(0.92)
  try {
    return { blob: await encode(canvas, job.format, job.quality), width, height }
  } finally {
    release(canvas)
  }
}

/* --------------------------------------------------------------- upscale */

async function upscale(bitmap: ImageBitmap, job: Extract<AiJob, { kind: "upscale" }>, { ort, session, backend }: Runtime, progress: Progress) {
  const { width, height } = bitmap
  const source = new OffscreenCanvas(width, height)
  const sourceContext = context(source)
  sourceContext.drawImage(bitmap, 0, 0)
  const rgba = sourceContext.getImageData(0, 0, width, height).data
  release(source)
  const alphaPlane = hasTransparency(rgba) ? channel(rgba, 3) : null
  // JPEG has no transparency: transparent areas become white, as in Convert Images.
  const flatten = alphaPlane && job.format === "jpeg" ? ([255, 255, 255] as [number, number, number]) : null

  const out = upscaledSize({ width, height }, job.factor)
  const canvas = new OffscreenCanvas(out.width, out.height)
  const target = context(canvas)
  const { tile, overlap } = TILE[backend]
  const tiles = planTiles({ width, height }, tile, overlap)
  const f = job.factor
  progress(0.05)
  for (const [index, { read, core }] of tiles.entries()) {
    const tensor = new ort.Tensor("float32", rgbaToPlanar(cropRgba(rgba, width, read), read.width, read.height), [1, 3, read.height, read.width])
    const outputs = await session.run({ [session.inputNames[0]]: tensor })
    tensor.dispose()
    const output = outputs[session.outputNames[0]]
    const scaled = planarToRgba((await output.getData()) as Float32Array, read.width * 4, read.height * 4)
    output.dispose()
    // Keep the core: the overlap was only context.
    const coreRect: Rect = { x: (core.x - read.x) * 4, y: (core.y - read.y) * 4, width: core.width * 4, height: core.height * 4 }
    let pixels = cropRgba(scaled, read.width * 4, coreRect)
    if (f === 2) pixels = halve(pixels, coreRect.width, coreRect.height)
    const tileWidth = core.width * f
    const tileHeight = core.height * f
    if (alphaPlane) {
      // The model is RGB only; alpha is scaled smoothly from the read area so tiles agree at their edges.
      const readAlpha = new Uint8Array(read.width * read.height)
      for (let row = 0; row < read.height; row++) readAlpha.set(alphaPlane.subarray((read.y + row) * width + read.x, (read.y + row) * width + read.x + read.width), row * read.width)
      const big = resizePlane(readAlpha, read.width, read.height, read.width * f, read.height * f, 1, new Uint8ClampedArray(read.width * f * read.height * f))
      const offsetX = (core.x - read.x) * f
      const offsetY = (core.y - read.y) * f
      const alpha = new Uint8Array(tileWidth * tileHeight)
      for (let row = 0; row < tileHeight; row++) alpha.set(big.subarray((offsetY + row) * read.width * f + offsetX, (offsetY + row) * read.width * f + offsetX + tileWidth), row * tileWidth)
      applyCutout(pixels, alpha, flatten)
    }
    target.putImageData(new ImageData(pixels, tileWidth, tileHeight), core.x * f, core.y * f)
    progress(0.05 + (0.87 * (index + 1)) / tiles.length)
  }
  try {
    return { blob: await encode(canvas, job.format, job.quality), width: out.width, height: out.height }
  } finally {
    release(canvas)
  }
}

/* ---------------------------------------------------------- remove objects */

/** Draws the strokes, moved and scaled into a crop, as white on transparent; returns the coverage plane. */
function rasterize(strokes: Stroke[], crop: Rect, scale: number, width: number, height: number, grow: number) {
  const canvas = new OffscreenCanvas(width, height)
  const paint = context(canvas)
  paint.strokeStyle = "#fff"
  paint.fillStyle = "#fff"
  paint.lineCap = "round"
  paint.lineJoin = "round"
  for (const stroke of strokes) {
    const radius = stroke.radius * scale + grow
    const points = stroke.points.map(([x, y]) => [(x - crop.x) * scale, (y - crop.y) * scale] as const)
    if (points.length === 1) {
      paint.beginPath()
      paint.arc(points[0][0], points[0][1], radius, 0, Math.PI * 2)
      paint.fill()
      continue
    }
    paint.lineWidth = radius * 2
    paint.beginPath()
    paint.moveTo(points[0][0], points[0][1])
    for (const [x, y] of points.slice(1)) paint.lineTo(x, y)
    paint.stroke()
  }
  const plane = channel(paint.getImageData(0, 0, width, height).data, 3)
  release(canvas)
  return plane
}

async function inpaint(bitmap: ImageBitmap, job: Extract<AiJob, { kind: "inpaint" }>, { ort, session }: Runtime, progress: Progress) {
  const { width, height } = bitmap
  const bounds = strokeBounds(job.strokes, { width, height })
  if (!bounds) throw new ImageJobError("decode", "Paint over what you want removed first.")
  const plan = planInpaint(bounds, { width, height })
  const { crop } = plan

  const canvas = new OffscreenCanvas(width, height)
  const full = context(canvas)
  full.drawImage(bitmap, 0, 0)

  // Only the crop goes to the model, scaled down if it's large, so a 40-megapixel photo costs the same as a small one.
  const modelCanvas = new OffscreenCanvas(plan.width, plan.height)
  const modelContext = context(modelCanvas)
  modelContext.drawImage(canvas, crop.x, crop.y, crop.width, crop.height, 0, 0, plan.width, plan.height)
  const modelPixels = modelContext.getImageData(0, 0, plan.width, plan.height).data
  // A couple of extra pixels around the brush catch the object's soft outline.
  const hole = toModelMask(rasterize(job.strokes, crop, plan.scale, plan.width, plan.height, 2))
  progress(0.1)
  const image = new ort.Tensor("uint8", rgbaToPlanarBytes(modelPixels, plan.width, plan.height), [1, 3, plan.height, plan.width])
  const mask = new ort.Tensor("uint8", hole, [1, 1, plan.height, plan.width])
  const outputs = await session.run({ [session.inputNames[0]]: image, [session.inputNames[1]]: mask })
  image.dispose()
  mask.dispose()
  const output = outputs[session.outputNames[0]]
  const filled = planarBytesToRgba((await output.getData()) as Uint8Array, plan.width, plan.height)
  output.dispose()
  progress(0.85)

  // Back to the crop's real size, then only the painted pixels (feathered by 2 px) replace the original.
  modelContext.putImageData(new ImageData(filled, plan.width, plan.height), 0, 0)
  const back = new OffscreenCanvas(crop.width, crop.height)
  const backContext = context(back)
  backContext.drawImage(modelCanvas, 0, 0, plan.width, plan.height, 0, 0, crop.width, crop.height)
  const replacement = backContext.getImageData(0, 0, crop.width, crop.height).data
  release(modelCanvas)
  release(back)
  const weight = blurPlane(rasterize(job.strokes, crop, 1, crop.width, crop.height, 2), crop.width, crop.height, 2)
  const original = full.getImageData(crop.x, crop.y, crop.width, crop.height)
  blendMasked(original.data, replacement, weight)
  full.putImageData(original, crop.x, crop.y)
  progress(0.92)
  try {
    return { blob: await encode(canvas, job.format, job.quality), width, height }
  } finally {
    release(canvas)
  }
}
