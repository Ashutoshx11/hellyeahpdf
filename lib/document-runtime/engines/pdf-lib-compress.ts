import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFRef, PDFStream, decodePDFRawStream, type PDFObject } from "pdf-lib"

import { DocumentJobError, type CompressionGoal, type CompressionLevel, type CompressionStats, type PdfArtifact, type PdfProgress, type PdfSource } from "../contracts.ts"
import { dropUnreachable, noPauses, openSource, outputBaseName, readOptions } from "./pdf-lib-adapter.ts"
import { channels, number, singleFilter, unpredictPng } from "./pdf-image-streams.ts"

export { unpredictPng }

type Report = (stage: PdfProgress["stage"], completed?: number, total?: number) => void
export type DecodedImage = { width: number; height: number; rgba: Uint8ClampedArray }

/** Pixel work needs a browser; tests pass a stand-in. */
export type ImageCodec = {
  decodeJpeg: (bytes: Uint8Array) => Promise<DecodedImage>
  encodeJpeg: (image: DecodedImage, width: number, height: number, quality: number) => Promise<Uint8Array>
}

export type Rung = { quality: number; maxDimension: number }
/** Every lossy setting, best to worst. The last rung is the readability floor (see docs/compression.md); a size search never goes below it. */
export const LADDER: readonly Rung[] = [
  { quality: 0.85, maxDimension: 3500 },
  { quality: 0.75, maxDimension: 2500 },
  { quality: 0.6, maxDimension: 2000 },
  { quality: 0.5, maxDimension: 1500 },
]
export const LADDER_FLOOR = LADDER.length - 1
// Balanced and strong are BentoPDF's "medium" and "low" image presets.
export const COMPRESSION_PRESETS: Record<Exclude<CompressionLevel, "lossless">, Rung> = { balanced: LADDER[1], strong: LADDER[3] }
// Keep a recompressed image only when it saves at least this much; otherwise the original stays.
const minimumSaving = 0.9

/** Removes EXIF segments: PDF ignores JPEG orientation, but a browser decoder would apply it. */
export function stripExif(bytes: Uint8Array) {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return bytes
  const parts: Uint8Array[] = [bytes.subarray(0, 2)]
  let offset = 2
  while (offset + 4 <= bytes.length && bytes[offset] === 0xff) {
    const marker = bytes[offset + 1]
    if (marker === 0xda) break
    const length = (bytes[offset + 2] << 8) | bytes[offset + 3]
    const isExif = marker === 0xe1 && String.fromCharCode(...bytes.subarray(offset + 4, offset + 8)) === "Exif"
    if (!isExif) parts.push(bytes.subarray(offset, offset + 2 + length))
    offset += 2 + length
  }
  parts.push(bytes.subarray(offset))
  const output = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let at = 0
  for (const part of parts) { output.set(part, at); at += part.length }
  return output
}

async function pixelsOf(stream: PDFRawStream, filter: string, width: number, height: number, colors: 1 | 3, codec: ImageCodec): Promise<DecodedImage | null> {
  if (filter === "/DCTDecode") return codec.decodeJpeg(stripExif(stream.contents))
  if (filter !== "/FlateDecode" && filter !== "") return null
  let data = decodePDFRawStream(stream).decode()
  const params = stream.dict.lookup(PDFName.of("DecodeParms"))
  const predictor = params instanceof PDFDict ? number(params, "Predictor") ?? 1 : 1
  if (predictor >= 10) {
    const unpredicted = unpredictPng(data, width, height, colors)
    if (!unpredicted) return null
    data = unpredicted
  } else if (predictor !== 1) return null
  if (data.length < width * height * colors) return null
  const rgba = new Uint8ClampedArray(width * height * 4)
  for (let pixel = 0; pixel < width * height; pixel += 1) {
    const source = pixel * colors
    rgba[pixel * 4] = data[source]
    rgba[pixel * 4 + 1] = data[colors === 3 ? source + 1 : source]
    rgba[pixel * 4 + 2] = data[colors === 3 ? source + 2 : source]
    rgba[pixel * 4 + 3] = 255
  }
  return { width, height, rgba }
}

/** A document's images measured at every rung: step 0 is the original, step n is rung n. */
export type ImageLadder = {
  readonly steps: number
  /** Points every image at its bytes for `step`; a plain assignment, so it can run any number of times in any order. */
  apply(step: number): CompressionStats
}

function jpegStream(document: PDFDocument, dict: PDFDict, keepColorSpace: boolean, jpeg: Uint8Array, width: number, height: number) {
  const next = dict.clone(document.context)
  for (const key of ["Filter", "DecodeParms", "Length", "Width", "Height", "BitsPerComponent"]) next.delete(PDFName.of(key))
  next.set(PDFName.of("Filter"), PDFName.of("DCTDecode"))
  next.set(PDFName.of("Width"), PDFNumber.of(width))
  next.set(PDFName.of("Height"), PDFNumber.of(height))
  next.set(PDFName.of("BitsPerComponent"), PDFNumber.of(8))
  if (!keepColorSpace) next.set(PDFName.of("ColorSpace"), PDFName.of("DeviceRGB"))
  // An /SMask keeps its own resolution; PDF viewers scale it to the image.
  return PDFRawStream.of(next, jpeg)
}

/** Decodes each photo-like image once and encodes it at every rung; text, vectors, fonts and anything we can't decode exactly are left untouched. */
export async function measureImages(document: PDFDocument, rungs: readonly Rung[], codec: ImageCodec, report: Report = () => {}): Promise<ImageLadder> {
  const images: Array<[PDFRef, PDFRawStream]> = []
  // Soft masks and stencil masks are images too, but they hold transparency: one channel that must stay
  // exact and DeviceGray. A JPEG of one (re-labelled RGB) would smear or break the picture's see-through parts.
  const masks = new Set<string>()
  for (const [ref, object] of document.context.enumerateIndirectObjects() as Array<[PDFRef, PDFObject]>) {
    if (!(object instanceof PDFRawStream) || object.dict.lookup(PDFName.of("Subtype")) !== PDFName.of("Image")) continue
    images.push([ref, object])
    for (const key of ["SMask", "Mask"]) {
      const mask = object.dict.get(PDFName.of(key))
      if (mask instanceof PDFRef) masks.add(mask.tag)
    }
  }

  const measured: Array<{ ref: PDFRef; perStep: PDFRawStream[] }> = []
  for (let index = 0; index < images.length; index += 1) {
    const [ref, stream] = images[index]
    report("transforming", index, images.length)
    const { dict } = stream
    const width = number(dict, "Width")
    const height = number(dict, "Height")
    const filter = singleFilter(dict)
    const space = channels(dict)
    // Masks, unusual bit depths, decode arrays and other colour models keep their exact original bytes.
    if (masks.has(ref.tag) || !width || !height || filter === null || !space || number(dict, "BitsPerComponent") !== 8
      || dict.has(PDFName.of("ImageMask")) || dict.has(PDFName.of("Decode")) || dict.has(PDFName.of("Mask"))
      || width * height < 64 * 64) continue

    try {
      const pixels = await pixelsOf(stream, filter, width, height, space.colors, codec)
      if (!pixels) continue
      const perStep = [stream]
      for (const { quality, maxDimension } of rungs) {
        const previous = perStep[perStep.length - 1]
        const scale = Math.min(1, maxDimension / Math.max(pixels.width, pixels.height))
        const targetWidth = Math.max(1, Math.round(pixels.width * scale))
        const targetHeight = Math.max(1, Math.round(pixels.height * scale))
        const jpeg = await codec.encodeJpeg(pixels, targetWidth, targetHeight, quality)
        // Keeping the previous step when this one isn't smaller makes bytes non-increasing, which the size search relies on.
        perStep.push(jpeg.length <= stream.contents.length * minimumSaving && jpeg.length < previous.contents.length
          ? jpegStream(document, dict, space.keepColorSpace, jpeg, targetWidth, targetHeight) : previous)
      }
      measured.push({ ref, perStep })
    } catch {
      // One image we cannot decode should not cost the user the rest of the savings.
    }
  }
  // Progress needs a non-zero total, so a PDF without images reports nothing here.
  if (images.length) report("transforming", images.length, images.length)

  return {
    steps: rungs.length,
    apply(step) {
      let recompressed = 0
      for (const { ref, perStep } of measured) {
        document.context.assign(ref, perStep[step])
        if (perStep[step] !== perStep[0]) recompressed += 1
      }
      if (!recompressed) return { images: images.length, recompressed }
      const { quality, maxDimension } = rungs[step - 1]
      return { images: images.length, recompressed, quality, maxDimension }
    },
  }
}

export type Fit = { bytes: Uint8Array; step: number; fits: boolean }

/** The mildest step whose rendered bytes fit `maxBytes`, else the floor with `fits: false`. Leaves the ladder applied at the returned step. */
export async function fitToBytes(ladder: ImageLadder, maxBytes: number, render: () => Promise<Uint8Array>): Promise<Fit> {
  const attempt = (step: number) => {
    ladder.apply(step)
    return render()
  }
  const original = await attempt(0)
  if (original.byteLength <= maxBytes) return { bytes: original, step: 0, fits: true }
  let best = await attempt(ladder.steps)
  if (best.byteLength > maxBytes) return { bytes: best, step: ladder.steps, fits: false }
  // Invariant: step `over` renders above maxBytes, step `under` renders within it.
  let over = 0
  let under = ladder.steps
  while (under - over > 1) {
    const middle = (over + under) >> 1
    const bytes = await attempt(middle)
    if (bytes.byteLength <= maxBytes) {
      under = middle
      best = bytes
    } else over = middle
  }
  ladder.apply(under)
  return { bytes: best, step: under, fits: true }
}

/** Browser codec: decodes and resizes with ImageBitmap + OffscreenCanvas inside the worker. */
export function browserImageCodec(): ImageCodec | null {
  if (typeof createImageBitmap !== "function" || typeof OffscreenCanvas !== "function") return null
  return {
    async decodeJpeg(bytes) {
      const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: "image/jpeg" }))
      try {
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
        const context = canvas.getContext("2d")
        if (!context) throw new Error("No 2D context")
        context.drawImage(bitmap, 0, 0)
        return { width: bitmap.width, height: bitmap.height, rgba: context.getImageData(0, 0, bitmap.width, bitmap.height).data }
      } finally {
        bitmap.close()
      }
    },
    async encodeJpeg(image, width, height, quality) {
      const source = new OffscreenCanvas(image.width, image.height)
      source.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(image.rgba), image.width, image.height), 0, 0)
      const target = new OffscreenCanvas(width, height)
      const context = target.getContext("2d")!
      context.imageSmoothingQuality = "high"
      context.drawImage(source, 0, 0, width, height)
      return new Uint8Array(await (await target.convertToBlob({ type: "image/jpeg", quality })).arrayBuffer())
    },
  }
}

/** Streams that are better left exactly as they are: XMP metadata is meant to stay readable without a PDF parser. */
const keepRaw = new Set(["/Metadata", "/XRef", "/ObjStm"])

/**
 * Lossless savings found in real files: objects nothing uses any more (left behind by editors), streams
 * stored twice (the same logo or font on every page of a merged file), and streams stored without any
 * compression. Returns how many objects were dropped, merged and compressed.
 */
export function tidyStreams(document: PDFDocument) {
  const { context } = document
  const before = context.enumerateIndirectObjects().length
  dropUnreachable(document)
  const dropped = before - context.enumerateIndirectObjects().length

  // Same dictionary and bytes: keep one copy and point every user at it.
  const firsts = new Map<string, Array<[PDFRef, PDFRawStream]>>()
  const replace = new Map<string, PDFRef>()
  for (const [ref, object] of context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFRawStream)) continue
    const key = `${object.contents.length}:${hash(object.contents)}:${object.dict.toString()}`
    const candidates = firsts.get(key) ?? []
    const same = candidates.find(([, other]) => equalBytes(other.contents, object.contents))
    if (same) replace.set(ref.tag, same[0])
    else firsts.set(key, [...candidates, [ref, object]])
  }
  if (replace.size) {
    const swap = (value: PDFObject | undefined) => value instanceof PDFRef ? replace.get(value.tag) : undefined
    const visit = (value: PDFObject) => {
      if (value instanceof PDFDict || value instanceof PDFStream) {
        const dict = value instanceof PDFStream ? value.dict : value
        for (const [key, item] of dict.entries()) {
          const next = swap(item)
          if (next) dict.set(key, next)
          else if (!(item instanceof PDFRef)) visit(item)
        }
      } else if (value instanceof PDFArray) {
        for (let index = 0; index < value.size(); index += 1) {
          const item = value.get(index)
          const next = swap(item)
          if (next) value.set(index, next)
          else if (!(item instanceof PDFRef)) visit(item)
        }
      }
    }
    for (const [, object] of context.enumerateIndirectObjects()) visit(object)
    for (const tag of replace.keys()) {
      const [objectNumber, generation] = tag.split(" ").map(Number)
      context.delete(PDFRef.of(objectNumber, generation))
    }
  }

  let compressed = 0
  for (const [ref, object] of context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFRawStream) || object.contents.length < 64) continue
    const { dict } = object
    const type = dict.lookup(PDFName.of("Type"))
    if (dict.has(PDFName.of("Filter")) || dict.has(PDFName.of("DecodeParms")) || (type instanceof PDFName && keepRaw.has(type.asString()))) continue
    const flated = context.flateStream(object.contents)
    if (flated.contents.length >= object.contents.length * 0.95) continue
    for (const [key, value] of dict.entries()) if (key !== PDFName.of("Length") && key !== PDFName.of("Filter")) flated.dict.set(key, value)
    context.assign(ref, flated)
    compressed += 1
  }
  return { dropped, merged: replace.size, compressed }
}

function hash(bytes: Uint8Array) {
  let value = 0x811c9dc5
  const step = Math.max(1, Math.floor(bytes.length / 4096))
  for (let index = 0; index < bytes.length; index += step) value = Math.imul(value ^ bytes[index], 0x01000193)
  return value >>> 0
}

function equalBytes(first: Uint8Array, second: Uint8Array) {
  if (first.length !== second.length) return false
  for (let index = 0; index < first.length; index += 1) if (first[index] !== second[index]) return false
  return true
}

export async function compressPdf(source: PdfSource, goal: CompressionGoal, report: Report, codec: ImageCodec | null = browserImageCodec()): Promise<PdfArtifact & { compression: CompressionStats }> {
  const document = await openSource(source)
  document.setProducer("HellYeah")
  tidyStreams(document)
  const save = () => {
    report("saving")
    return document.save({ useObjectStreams: true, updateFieldAppearances: false, ...noPauses })
  }
  let stats: CompressionStats = { images: 0, recompressed: 0 }
  let bytes: Uint8Array
  if (goal === "lossless") bytes = await save()
  else if (!codec) {
    throw new DocumentJobError("WORKER_UNAVAILABLE", typeof goal === "string"
      ? "This browser can’t re-encode images here. Choose Lossless, or try an up-to-date browser."
      : "This browser can’t re-encode images to reach a target size here. Choose Lossless, or try an up-to-date browser.")
  } else if (typeof goal === "string") {
    stats = (await measureImages(document, [COMPRESSION_PRESETS[goal]], codec, report)).apply(1)
    bytes = await save()
  } else {
    const ladder = await measureImages(document, LADDER, codec, report)
    const fit = await fitToBytes(ladder, goal.maxBytes, save)
    stats = ladder.apply(fit.step)
    bytes = fit.bytes
  }
  report("validating")
  try {
    if ((await PDFDocument.load(bytes, readOptions)).getPageCount() !== document.getPageCount()) throw new Error("Unexpected page count")
  } catch {
    throw new DocumentJobError("INVALID_OUTPUT", "The compressed PDF could not be verified. Your original file is unchanged; please try again.")
  }
  // Never hand back something bigger than what the user gave us.
  const smaller = bytes.byteLength < source.file.size
  const blob = smaller ? new Blob([new Uint8Array(bytes)], { type: "application/pdf" }) : new Blob([await source.file.arrayBuffer()], { type: "application/pdf" })
  if (typeof goal !== "string") {
    stats = { ...(smaller ? stats : { images: stats.images, recompressed: 0 }), target: { maxBytes: goal.maxBytes, fits: blob.size <= goal.maxBytes } }
  }
  return {
    blob,
    fileName: `${outputBaseName(source.file.name)}-compressed.pdf`,
    pageCount: document.getPageCount(),
    sourceIds: [source.id],
    compression: stats,
  }
}
