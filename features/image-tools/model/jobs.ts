/** What each image tool asks the engine to do with one file, and the pure decisions behind it. */

import { keepFormat, type OutputFormat, type SniffedFormat } from "./formats.ts"
import { centeredCrop, planResize, toPixels, type RelativeRect, type RenderPlan, type ResizeOptions, type Size } from "./geometry.ts"
import { turnedSize, type AdjustSpec, type TurnSpec, type WatermarkSpec } from "./effects.ts"
import type { MetadataKind } from "./metadata.ts"

export type ToolKind = "compress" | "convert" | "resize" | "crop" | "strip" | "rotate" | "watermark" | "adjust" | "remove-background" | "upscale"

/** "Same as original" or a fixed format. */
export type FormatChoice = OutputFormat | "keep"

export type CropSpec = {
  /** Width ÷ height of the centred crop; null keeps the whole image unless a box is set. */
  aspect: number | null
  /** A box placed by hand, as fractions of the image. Wins over `aspect`. */
  box?: RelativeRect
}

export type ImageJob =
  | { kind: "compress"; quality: number; format: FormatChoice }
  | { kind: "convert"; format: OutputFormat; quality: number; background: string }
  | { kind: "resize"; resize: ResizeOptions; format: FormatChoice; quality: number }
  | { kind: "crop"; crop: CropSpec; format: FormatChoice; quality: number }
  | { kind: "strip" }
  | { kind: "rotate"; turn: TurnSpec; format: FormatChoice; quality: number }
  | { kind: "watermark"; mark: WatermarkSpec; format: FormatChoice; quality: number }
  | { kind: "adjust"; adjust: AdjustSpec; format: FormatChoice; quality: number }

export type JobResult = {
  blob: Blob
  /** What the file was, read from its bytes. */
  input: SniffedFormat
  format: SniffedFormat
  width: number
  height: number
  sourceWidth: number
  sourceHeight: number
  /** Compressing made it bigger, so this is the original file, untouched. */
  keptOriginal?: boolean
  /** Remove metadata had to draw the picture again (to apply its rotation, or for a format it can't edit). */
  reencoded?: "rotation" | "format"
  /** Remove metadata: what the file had, and what's left. */
  before?: MetadataKind[]
  after?: MetadataKind[]
  /** AI tools: what the model ran on. */
  backend?: "webgpu" | "wasm"
}

export type Stage = "reading" | "decoding" | "drawing" | "encoding" | "done"

export const STAGE_PROGRESS: Record<Stage, number> = { reading: 0.1, decoding: 0.3, drawing: 0.55, encoding: 0.75, done: 1 }

/** Quality for re-saving when the user didn't choose one: high enough that nobody sees a difference. */
export const HIGH_QUALITY = 0.95

/** The format a job saves in, given what came in and what this browser can write. */
export function outputFormatFor(job: ImageJob, input: SniffedFormat, encodable: ReadonlySet<OutputFormat>): OutputFormat {
  if (job.kind === "convert") return job.format
  if (job.kind === "strip") return keepFormat(input, encodable)
  return job.format === "keep" ? keepFormat(input, encodable) : job.format
}

/** Which part of the decoded image to draw, and at what size. */
export function planJob(job: ImageJob, size: Size): RenderPlan {
  if (job.kind === "resize") return planResize(size, job.resize)
  if (job.kind === "crop") {
    const source = job.crop.box ? toPixels(job.crop.box, size) : centeredCrop(size, job.crop.aspect)
    return { source, width: source.width, height: source.height }
  }
  if (job.kind === "rotate") return { source: { x: 0, y: 0, width: size.width, height: size.height }, ...turnedSize(size, job.turn.turn) }
  return { source: { x: 0, y: 0, width: size.width, height: size.height }, width: size.width, height: size.height }
}

export function qualityFor(job: ImageJob) {
  return job.kind === "strip" ? HIGH_QUALITY : job.quality
}

/** JPEG has no transparency: what shows through where the picture was see-through. */
export function backgroundFor(job: ImageJob) {
  return job.kind === "convert" && /^#[0-9a-f]{6}$/i.test(job.background) ? job.background : "#ffffff"
}

const SUFFIX: Record<ToolKind, string> = { compress: "compressed", convert: "converted", resize: "resized", crop: "cropped", strip: "clean", rotate: "rotated", watermark: "watermarked", adjust: "edited", "remove-background": "no-bg", upscale: "upscaled" }

/**
 * The output's name suffix. A conversion to a new format just changes the extension (photo.png → photo.jpg);
 * the suffix only appears when the format stays the same, so the copy never shadows the original.
 */
export function suffixFor(kind: ToolKind, input: SniffedFormat, output: SniffedFormat) {
  if (kind === "convert" && input !== output) return ""
  return SUFFIX[kind]
}
