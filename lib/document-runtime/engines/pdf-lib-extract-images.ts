import { PDFArray, PDFDict, PDFHexString, PDFName, PDFRawStream, PDFRef, PDFString, decodePDFRawStream, type PDFDocument } from "pdf-lib"

import { DocumentJobError, type PdfProgress, type PdfSource, type ZipArtifact } from "../contracts.ts"
import { openSource, outputBaseName } from "./pdf-lib-adapter.ts"
import { channels, number, singleFilter, unpredictPng } from "./pdf-image-streams.ts"
import { encodePng, type PngChannels } from "./png-encoder.ts"

type Report = (stage: PdfProgress["stage"], completed?: number, total?: number) => void
export type ExtractedImage = { name: string; bytes: Uint8Array }

/** Image XObjects in page order (including those inside form XObjects), each listed once. */
function imagesByPage(document: PDFDocument) {
  const seen = new Set<string>()
  const found: Array<{ page: number; ref: PDFRef; stream: PDFRawStream }> = []
  const visit = (resources: PDFDict | undefined, page: number, depth: number) => {
    const xobjects = resources?.lookup(PDFName.of("XObject"))
    if (!(xobjects instanceof PDFDict) || depth > 6) return
    for (const value of xobjects.values()) {
      if (!(value instanceof PDFRef) || seen.has(value.toString())) continue
      const stream = document.context.lookup(value)
      if (!(stream instanceof PDFRawStream)) continue
      seen.add(value.toString())
      const subtype = stream.dict.lookup(PDFName.of("Subtype"))
      if (subtype === PDFName.of("Image")) found.push({ page, ref: value, stream })
      else if (subtype === PDFName.of("Form")) visit(stream.dict.lookup(PDFName.of("Resources")) as PDFDict | undefined, page, depth + 1)
    }
  }
  document.getPages().forEach((page, index) => visit(page.node.Resources(), index + 1, 0))
  return found
}

/** Flate/unfiltered 8-bit samples, with PNG predictors undone. */
function rawSamples(stream: PDFRawStream, width: number, height: number, colors: number) {
  let data = decodePDFRawStream(stream).decode()
  const params = stream.dict.lookup(PDFName.of("DecodeParms"))
  const predictor = params instanceof PDFDict ? number(params, "Predictor") ?? 1 : 1
  if (predictor >= 10) data = unpredictPng(data, width, height, colors) ?? new Uint8Array()
  else if (predictor !== 1) return null
  return data.length >= width * height * colors ? data : null
}

/** An indexed (palette) colour space over RGB or gray, as [base channels, palette bytes]. */
function palette(stream: PDFRawStream): [1 | 3, Uint8Array] | null {
  const space = stream.dict.lookup(PDFName.of("ColorSpace"))
  if (!(space instanceof PDFArray) || space.size() !== 4 || space.lookup(0) !== PDFName.of("Indexed")) return null
  const base = space.lookup(1)
  const colors = base === PDFName.of("DeviceRGB") ? 3 : base === PDFName.of("DeviceGray") ? 1 : null
  if (!colors) return null
  const lookup = space.lookup(3)
  const bytes = lookup instanceof PDFRawStream ? decodePDFRawStream(lookup).decode()
    : lookup instanceof PDFString || lookup instanceof PDFHexString ? lookup.asBytes() : null
  return bytes ? [colors, bytes] : null
}

/** A same-size 8-bit soft mask becomes the PNG's alpha channel. */
function alphaOf(stream: PDFRawStream, width: number, height: number) {
  const mask = stream.dict.lookup(PDFName.of("SMask"))
  if (!(mask instanceof PDFRawStream) || number(mask.dict, "Width") !== width || number(mask.dict, "Height") !== height
    || number(mask.dict, "BitsPerComponent") !== 8 || ![ "", "/FlateDecode"].includes(singleFilter(mask.dict) ?? "-")) return null
  return rawSamples(mask, width, height, 1)
}

async function toFile(stream: PDFRawStream): Promise<{ extension: string; bytes: Uint8Array } | null> {
  const { dict } = stream
  const filter = singleFilter(dict)
  // JPEG and JPEG 2000 are already image files: saved byte-for-byte, never re-encoded.
  if (filter === "/DCTDecode") return { extension: "jpg", bytes: stream.contents }
  if (filter === "/JPXDecode") return { extension: "jp2", bytes: stream.contents }
  const width = number(dict, "Width")
  const height = number(dict, "Height")
  if (!width || !height || (filter !== "" && filter !== "/FlateDecode") || number(dict, "BitsPerComponent") !== 8 || dict.has(PDFName.of("Decode"))) return null

  let colors: 1 | 3
  let samples: Uint8Array | null
  const indexed = palette(stream)
  if (indexed) {
    const [base, lookup] = indexed
    const indices = rawSamples(stream, width, height, 1)
    if (!indices) return null
    samples = new Uint8Array(width * height * base)
    for (let pixel = 0; pixel < width * height; pixel += 1) samples.set(lookup.subarray(indices[pixel] * base, indices[pixel] * base + base), pixel * base)
    colors = base
  } else {
    const space = channels(dict)
    if (!space) return null
    colors = space.colors
    samples = rawSamples(stream, width, height, colors)
  }
  if (!samples) return null

  const alpha = alphaOf(stream, width, height)
  if (!alpha) return { extension: "png", bytes: await encodePng(width, height, colors, samples) }
  const withAlpha = new Uint8Array(width * height * (colors + 1))
  for (let pixel = 0; pixel < width * height; pixel += 1) {
    withAlpha.set(samples.subarray(pixel * colors, pixel * colors + colors), pixel * (colors + 1))
    withAlpha[pixel * (colors + 1) + colors] = alpha[pixel]
  }
  return { extension: "png", bytes: await encodePng(width, height, (colors + 1) as PngChannels, withAlpha) }
}

/**
 * Saves the pictures embedded in a PDF. Images that can't be written exactly (CMYK samples, 1-bit masks,
 * unusual encodings) are counted as skipped rather than converted lossily.
 */
export async function extractImages(source: PdfSource, minimumSize: number, report: Report): Promise<ZipArtifact & { skipped: number }> {
  const document = await openSource(source)
  const candidates = imagesByPage(document)
  const stem = outputBaseName(source.file.name)
  const files: ExtractedImage[] = []
  let skipped = 0
  const perPage = new Map<number, number>()
  for (const [index, { page, stream }] of candidates.entries()) {
    const width = number(stream.dict, "Width") ?? 0
    const height = number(stream.dict, "Height") ?? 0
    if (width < minimumSize || height < minimumSize || stream.dict.has(PDFName.of("ImageMask"))) continue
    let file: Awaited<ReturnType<typeof toFile>> = null
    try { file = await toFile(stream) } catch { file = null }
    if (!file) { skipped += 1; continue }
    const count = (perPage.get(page) ?? 0) + 1
    perPage.set(page, count)
    files.push({ name: `${stem}-page-${page}-image-${count}.${file.extension}`, bytes: file.bytes })
    report("transforming", index + 1, candidates.length)
  }
  if (!files.length) {
    throw new DocumentJobError("INVALID_REQUEST", skipped
      ? `This PDF’s ${skipped} picture${skipped === 1 ? " uses" : "s use"} formats that can’t be saved exactly (for example CMYK). Try PDF to Images to save whole pages instead.`
      : "No pictures were found in this PDF. Text and drawings aren’t images; try PDF to Images to save whole pages.")
  }

  const { default: JSZip } = await import("jszip")
  const zip = new JSZip()
  for (const file of files) zip.file(file.name, file.bytes)
  report("packaging", 0, 100)
  // Most images are already compressed, so the ZIP only stores them.
  const blob = await zip.generateAsync({ type: "blob", mimeType: "application/zip", compression: "STORE" })
  report("packaging", 100, 100)
  return { blob, fileName: `${stem}-images.zip`, fileCount: files.length, sourceIds: [source.id], skipped }
}
