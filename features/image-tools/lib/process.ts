/**
 * Processes one image: decode, draw, encode. Runs in the image worker on an OffscreenCanvas, or on the page with
 * an ordinary canvas when a browser has no OffscreenCanvas. No React, no DOM at import time.
 */

import { FORMAT_LABEL, MIME, sniffFormat, type OutputFormat, type SniffedFormat } from "../model/formats.ts"
import { canvasLimitError } from "../model/geometry.ts"
import { backgroundFor, HIGH_QUALITY, outputFormatFor, planJob, qualityFor, type ImageJob, type JobResult, type Stage } from "../model/jobs.ts"
import { inspectMetadata, MetadataError, stripMetadata } from "../model/metadata.ts"
import { paintJob } from "./paint.ts"

type AnyCanvas = OffscreenCanvas | HTMLCanvasElement
type Context2D = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D

/** Where pixels are drawn and saved: OffscreenCanvas in the worker, a page canvas otherwise. */
export type Surface = {
  create: (width: number, height: number) => AnyCanvas
  encode: (canvas: AnyCanvas, type: string, quality: number) => Promise<Blob>
}

export const offscreenSurface: Surface = {
  create: (width, height) => new OffscreenCanvas(width, height),
  encode: (canvas, type, quality) => (canvas as OffscreenCanvas).convertToBlob({ type, quality }),
}

export const pageSurface: Surface = {
  create: (width, height) => Object.assign(document.createElement("canvas"), { width, height }),
  encode: (canvas, type, quality) => new Promise((resolve, reject) => {
    (canvas as HTMLCanvasElement).toBlob((blob) => (blob ? resolve(blob) : reject(new ImageJobError("encode", "The browser couldn't save this image."))), type, quality)
  }),
}

/** A failure that belongs to one file, worded for the person using the tool. */
export class ImageJobError extends Error {
  readonly code: "decode" | "too-large" | "encode" | "damaged"
  constructor(code: "decode" | "too-large" | "encode" | "damaged", message: string) {
    super(message)
    this.code = code
    this.name = "ImageJobError"
  }
}

export function cannotOpen(format: SniffedFormat) {
  if (format === "heic") return "This browser can’t open HEIC photos. Try Safari, or save the photo as JPG on your device first."
  if (format === "svg") return "SVG files are drawings, not photos, and aren’t supported here yet."
  if (format === "tiff") return "This browser can’t open TIFF images."
  if (format === "unknown") return "This doesn’t look like an image this browser can open."
  return `This ${FORMAT_LABEL[format]} couldn’t be read. It may be damaged or incomplete.`
}

/** Decodes an image the right way up, with a message people understand when it can’t be opened. */
export async function decode(file: Blob, format: SniffedFormat) {
  if (format === "svg" || format === "unknown") throw new ImageJobError("decode", cannotOpen(format))
  try {
    // "from-image" applies the EXIF orientation, so sideways phone photos come out upright.
    return await createImageBitmap(file, { imageOrientation: "from-image" })
  } catch {
    throw new ImageJobError("decode", cannotOpen(format))
  }
}

export function release(canvas: AnyCanvas) {
  // Shrinking the canvas frees its pixels now instead of whenever garbage collection runs.
  canvas.width = 0
  canvas.height = 0
}

type Draw = { job: ImageJob; format: OutputFormat; quality: number; background: string }

/** Decodes, draws the planned part at the planned size, and encodes. The bitmap and canvas are freed either way. */
async function render(file: Blob, input: SniffedFormat, draw: Draw, surface: Surface, progress: (stage: Stage) => void) {
  progress("decoding")
  const bitmap = await decode(file, input)
  let canvas: AnyCanvas | null = null
  let logo: ImageBitmap | null = null
  try {
    const mark = draw.job.kind === "watermark" ? draw.job.mark : null
    if (mark?.kind === "logo" && mark.logo) {
      logo = await createImageBitmap(mark.logo).catch(() => {
        throw new ImageJobError("decode", "The logo couldn’t be opened. Try a PNG or JPG.")
      })
    }
    const sourceWidth = bitmap.width
    const sourceHeight = bitmap.height
    const plan = planJob(draw.job, { width: sourceWidth, height: sourceHeight })
    const tooLarge = canvasLimitError(plan)
    if (tooLarge) throw new ImageJobError("too-large", tooLarge)
    progress("drawing")
    canvas = surface.create(plan.width, plan.height)
    const context = canvas.getContext("2d", { alpha: draw.format !== "jpeg" }) as Context2D | null
    if (!context) throw new ImageJobError("too-large", "The browser ran out of memory for this image. Try a smaller size or close other tabs.")
    if (draw.format === "jpeg") {
      context.fillStyle = draw.background
      context.fillRect(0, 0, plan.width, plan.height)
    }
    paintJob(context, bitmap, draw.job, plan, { logo })
    bitmap.close()
    progress("encoding")
    let blob: Blob
    try {
      blob = await surface.encode(canvas, MIME[draw.format], draw.quality)
    } catch {
      throw new ImageJobError("encode", "The browser ran out of memory saving this image. Try a smaller size or close other tabs.")
    }
    // Browsers that can't write a format quietly hand back PNG instead.
    if (blob.type !== MIME[draw.format]) throw new ImageJobError("encode", `This browser can’t save ${FORMAT_LABEL[draw.format]} images. Choose another format.`)
    return { blob, width: plan.width, height: plan.height, sourceWidth, sourceHeight }
  } finally {
    bitmap.close()
    logo?.close()
    if (canvas) release(canvas)
  }
}

async function strip(file: Blob, input: SniffedFormat, encodable: ReadonlySet<OutputFormat>, surface: Surface, progress: (stage: Stage) => void): Promise<JobResult> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  let stripped: ReturnType<typeof stripMetadata> | null = null
  try {
    stripped = stripMetadata(bytes)
  } catch (error) {
    // A container too damaged to edit safely may still decode: redrawing it keeps only the pixels.
    if (!(error instanceof MetadataError)) throw error
  }
  const before = stripped?.before ?? { ...inspectSafely(bytes), supported: false }
  if (stripped && before.supported && before.orientation === 1) {
    const blob = new Blob([stripped.bytes as Uint8Array<ArrayBuffer>], { type: MIME[before.format as OutputFormat] })
    // Dimensions come from a decode only when cheap to get; the container edit never touches pixels.
    let size = { width: 0, height: 0 }
    try {
      const bitmap = await createImageBitmap(blob)
      size = { width: bitmap.width, height: bitmap.height }
      bitmap.close()
    } catch { /* still a valid result; the size just isn't shown */ }
    return { blob, input, format: before.format, ...size, sourceWidth: size.width, sourceHeight: size.height, before: before.found, after: inspectMetadata(stripped.bytes).found }
  }
  // A rotated photo, or a format whose container this tool can't edit: draw it again, which keeps only pixels.
  const format = outputFormatFor({ kind: "strip" }, input, encodable)
  const drawn = await render(file, input, { job: { kind: "strip" }, format, quality: HIGH_QUALITY, background: "#ffffff" }, surface, progress)
  const after = inspectMetadata(new Uint8Array(await drawn.blob.arrayBuffer())).found
  return { ...drawn, input, format, reencoded: before.supported ? "rotation" : "format", before: before.found, after }
}

function inspectSafely(bytes: Uint8Array) {
  try {
    return inspectMetadata(bytes)
  } catch {
    return { format: sniffFormat(bytes), found: [], orientation: 1, colorProfile: false, supported: false }
  }
}

/** Runs one job on one file. Throws ImageJobError for problems with the file itself. */
export async function processImage(file: Blob, job: ImageJob, encodable: ReadonlySet<OutputFormat>, surface: Surface, progress: (stage: Stage) => void = () => {}): Promise<JobResult> {
  progress("reading")
  const input = sniffFormat(new Uint8Array(await file.slice(0, 512).arrayBuffer()))
  if (job.kind === "strip") {
    const result = await strip(file, input, encodable, surface, progress)
    progress("done")
    return result
  }
  const format = outputFormatFor(job, input, encodable)
  const drawn = await render(file, input, { job, format, quality: qualityFor(job), background: backgroundFor(job) }, surface, progress)
  progress("done")
  // Compressing an already-tight file can make it bigger: then the original is the better result.
  if (job.kind === "compress" && drawn.blob.size >= file.size) {
    return { ...drawn, blob: file, input, format: input, width: drawn.sourceWidth, height: drawn.sourceHeight, keptOriginal: true }
  }
  return { ...drawn, input, format }
}
