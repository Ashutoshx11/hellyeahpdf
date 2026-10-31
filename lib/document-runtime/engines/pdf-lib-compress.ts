import { PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, decodePDFRawStream, type PDFObject, type PDFRef } from "pdf-lib"

import { DocumentJobError, type CompressionLevel, type PdfArtifact, type PdfProgress, type PdfSource } from "../contracts.ts"
import { openSource, outputBaseName } from "./pdf-lib-adapter.ts"
import { channels, number, singleFilter, unpredictPng } from "./pdf-image-streams.ts"

export { unpredictPng }

type Report = (stage: PdfProgress["stage"], completed?: number, total?: number) => void
export type DecodedImage = { width: number; height: number; rgba: Uint8ClampedArray }

/** Pixel work needs a browser; tests pass a stand-in. */
export type ImageCodec = {
  decodeJpeg: (bytes: Uint8Array) => Promise<DecodedImage>
  encodeJpeg: (image: DecodedImage, width: number, height: number, quality: number) => Promise<Uint8Array>
}

// Same quality/size pairs BentoPDF uses for its image presets ("medium" and "low").
export const COMPRESSION_PRESETS: Record<Exclude<CompressionLevel, "lossless">, { quality: number; maxDimension: number }> = {
  balanced: { quality: 0.75, maxDimension: 2500 },
  strong: { quality: 0.5, maxDimension: 1500 },
}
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

export type CompressionStats = { images: number; recompressed: number }

/** Re-encodes photo-like images; text, vectors, fonts and anything we can't decode exactly are left untouched. */
export async function recompressImages(document: PDFDocument, level: Exclude<CompressionLevel, "lossless">, codec: ImageCodec, report: Report = () => {}): Promise<CompressionStats> {
  const { quality, maxDimension } = COMPRESSION_PRESETS[level]
  const images: Array<[PDFRef, PDFRawStream]> = []
  for (const [ref, object] of document.context.enumerateIndirectObjects() as Array<[PDFRef, PDFObject]>) {
    if (object instanceof PDFRawStream && object.dict.lookup(PDFName.of("Subtype")) === PDFName.of("Image")) images.push([ref, object])
  }

  let recompressed = 0
  for (let index = 0; index < images.length; index += 1) {
    const [ref, stream] = images[index]
    report("transforming", index, images.length)
    const { dict } = stream
    const width = number(dict, "Width")
    const height = number(dict, "Height")
    const filter = singleFilter(dict)
    const space = channels(dict)
    // Masks, unusual bit depths, decode arrays and other colour models keep their exact original bytes.
    if (!width || !height || filter === null || !space || number(dict, "BitsPerComponent") !== 8
      || dict.has(PDFName.of("ImageMask")) || dict.has(PDFName.of("Decode")) || dict.has(PDFName.of("Mask"))
      || width * height < 64 * 64) continue

    try {
      const pixels = await pixelsOf(stream, filter, width, height, space.colors, codec)
      if (!pixels) continue
      const scale = Math.min(1, maxDimension / Math.max(pixels.width, pixels.height))
      const targetWidth = Math.max(1, Math.round(pixels.width * scale))
      const targetHeight = Math.max(1, Math.round(pixels.height * scale))
      const jpeg = await codec.encodeJpeg(pixels, targetWidth, targetHeight, quality)
      if (jpeg.length > stream.contents.length * minimumSaving) continue

      const next = dict.clone(document.context)
      for (const key of ["Filter", "DecodeParms", "Length", "Width", "Height", "BitsPerComponent"]) next.delete(PDFName.of(key))
      next.set(PDFName.of("Filter"), PDFName.of("DCTDecode"))
      next.set(PDFName.of("Width"), PDFNumber.of(targetWidth))
      next.set(PDFName.of("Height"), PDFNumber.of(targetHeight))
      next.set(PDFName.of("BitsPerComponent"), PDFNumber.of(8))
      if (!space.keepColorSpace) next.set(PDFName.of("ColorSpace"), PDFName.of("DeviceRGB"))
      // An /SMask keeps its own resolution; PDF viewers scale it to the image.
      document.context.assign(ref, PDFRawStream.of(next, jpeg))
      recompressed += 1
    } catch {
      // One image we cannot decode should not cost the user the rest of the savings.
    }
  }
  // Progress needs a non-zero total, so a PDF without images reports nothing here.
  if (images.length) report("transforming", images.length, images.length)
  return { images: images.length, recompressed }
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

export async function compressPdf(source: PdfSource, level: CompressionLevel, report: Report, codec: ImageCodec | null = browserImageCodec()): Promise<PdfArtifact & { compression: CompressionStats }> {
  const document = await openSource(source)
  let stats: CompressionStats = { images: 0, recompressed: 0 }
  if (level !== "lossless") {
    if (!codec) throw new DocumentJobError("WORKER_UNAVAILABLE", "This browser can’t re-encode images here. Choose Lossless, or try an up-to-date browser.")
    stats = await recompressImages(document, level, codec, report)
  }
  document.setProducer("Hell Yeah PDF")
  report("saving")
  const bytes = await document.save({ useObjectStreams: true, updateFieldAppearances: false })
  report("validating")
  try {
    if ((await PDFDocument.load(bytes, { updateMetadata: false })).getPageCount() !== document.getPageCount()) throw new Error("Unexpected page count")
  } catch {
    throw new DocumentJobError("INVALID_OUTPUT", "The compressed PDF could not be verified. Your original file is unchanged; please try again.")
  }
  // Never hand back something bigger than what the user gave us.
  const smaller = bytes.byteLength < source.file.size
  return {
    blob: smaller ? new Blob([new Uint8Array(bytes)], { type: "application/pdf" }) : new Blob([await source.file.arrayBuffer()], { type: "application/pdf" }),
    fileName: `${outputBaseName(source.file.name)}-compressed.pdf`,
    pageCount: document.getPageCount(),
    sourceIds: [source.id],
    compression: stats,
  }
}
