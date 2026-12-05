import { PDFDocument, degrees, type PDFImage } from "pdf-lib"

import { DocumentJobError, type PdfArtifact, type PdfJobRequest, type PdfProgress, type PdfSource } from "../contracts.ts"
import { saveVerified } from "./pdf-lib-adapter.ts"

type Report = (stage: PdfProgress["stage"], completed?: number, total?: number) => void
type ImagesRequest = Extract<PdfJobRequest, { operation: "pdf.from-images" }>
type ImageKind = "jpeg" | "png" | "heic" | "other"

const pageSizes = { a4: [595.28, 841.89], letter: [612, 792] } as const
const margins = { none: 0, small: 18, large: 36 } as const
// Pixels become points at 96 DPI unless the file declares a finer resolution (a scan at 300 DPI keeps its
// paper size); no page may exceed the 200-inch PDF limit.
const screenDpi = 96
const maximumPagePoints = 14_400

export function sniffImage(bytes: Uint8Array): ImageKind {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpeg"
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "png"
  const brand = String.fromCharCode(...bytes.slice(8, 12))
  if (String.fromCharCode(...bytes.slice(4, 8)) === "ftyp" && /^(heic|heix|hevc|heim|heis|mif1|msf1)$/.test(brand)) return "heic"
  return "other"
}

/**
 * The resolution an image file declares: a JPEG's JFIF density or a PNG's pHYs chunk. Cameras and screenshots
 * usually say 72, which isn't a real paper size, so anything at or below 96 DPI is treated as "not stated".
 */
export function declaredDpi(bytes: Uint8Array): number | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let dpi: number | null = null
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes.length > 18 && bytes[2] === 0xff && bytes[3] === 0xe0 && String.fromCharCode(...bytes.subarray(6, 11)) === "JFIF\0") {
    const units = bytes[13]
    const x = view.getUint16(14)
    const y = view.getUint16(16)
    if (x === y && units === 1) dpi = x
    if (x === y && units === 2) dpi = x * 2.54
  } else if (bytes[0] === 0x89 && bytes[1] === 0x50) {
    for (let offset = 8; offset + 8 <= bytes.length;) {
      const length = view.getUint32(offset)
      const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8))
      if (type === "pHYs" && length === 9 && offset + 17 <= bytes.length) {
        const x = view.getUint32(offset + 8)
        if (x === view.getUint32(offset + 12) && bytes[offset + 16] === 1) dpi = Math.round(x * 0.254) / 10
        break
      }
      if (type === "IDAT") break
      offset += 12 + length
    }
  }
  return dpi && dpi > screenDpi + 0.5 && dpi <= 2400 ? dpi : null
}

/** Reads the EXIF orientation (1–8) from a JPEG; 1 means "already upright". */
export function jpegOrientation(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let offset = 2
  while (offset + 4 <= view.byteLength && view.getUint8(offset) === 0xff) {
    const marker = view.getUint8(offset + 1)
    const length = view.getUint16(offset + 2)
    // Image data starts at SOS; EXIF always comes before it.
    if (marker === 0xda || length < 2) break
    const exif = offset + 4
    if (marker === 0xe1 && exif + 14 <= view.byteLength && view.getUint32(exif) === 0x45786966 && view.getUint16(exif + 4) === 0) {
      const tiff = exif + 6
      const little = view.getUint16(tiff) === 0x4949
      const ifd = tiff + view.getUint32(tiff + 4, little)
      if (ifd + 2 > view.byteLength) return 1
      const entries = view.getUint16(ifd, little)
      for (let index = 0; index < entries; index += 1) {
        const entry = ifd + 2 + index * 12
        if (entry + 12 > view.byteLength) return 1
        if (view.getUint16(entry, little) === 0x0112) {
          const value = view.getUint16(entry + 8, little)
          return value >= 1 && value <= 8 ? value : 1
        }
      }
      return 1
    }
    offset += 2 + length
  }
  return 1
}

function unreadable(name: string): never {
  throw new DocumentJobError("INVALID_IMAGE", `“${name}” could not be read as an image. Choose a JPG, PNG, WebP, GIF, BMP or AVIF file.`)
}

/** Lets the browser decode formats PDF cannot embed directly (and mirrored JPEGs), producing a lossless PNG. */
async function decodeToPng(bytes: Uint8Array, name: string) {
  if (typeof createImageBitmap !== "function" || typeof OffscreenCanvas !== "function") {
    throw new DocumentJobError("INVALID_IMAGE", `This browser can’t convert “${name}” here. Use a JPG or PNG copy instead.`)
  }
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)]))
  } catch {
    unreadable(name)
  }
  try {
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    const context = canvas.getContext("2d")
    if (!context) unreadable(name)
    context.drawImage(bitmap, 0, 0)
    return new Uint8Array(await (await canvas.convertToBlob({ type: "image/png" })).arrayBuffer())
  } finally {
    bitmap.close()
  }
}

async function embed(output: PDFDocument, source: PdfSource): Promise<{ image: PDFImage; quarterTurns: 0 | 90 | 180 | 270; dpi: number }> {
  const name = source.file.name
  const bytes = new Uint8Array(await source.file.arrayBuffer())
  return { ...await embedBytes(output, bytes, name, source), dpi: declaredDpi(bytes) ?? screenDpi }
}

async function embedBytes(output: PDFDocument, bytes: Uint8Array, name: string, source: PdfSource): Promise<{ image: PDFImage; quarterTurns: 0 | 90 | 180 | 270 }> {
  const kind = sniffImage(bytes)
  if (kind === "heic") throw new DocumentJobError("INVALID_IMAGE", `“${name}” is a HEIC photo, which browsers can’t read. Export it as JPG first.`)
  try {
    if (kind === "jpeg") {
      const orientation = jpegOrientation(bytes)
      const turns = ({ 1: 0, 3: 180, 6: 90, 8: 270 } as const)[orientation as 1 | 3 | 6 | 8]
      // Upright and rotated JPEGs are embedded as-is, so there is no re-compression or quality loss.
      if (turns !== undefined) return { image: await output.embedJpg(bytes), quarterTurns: turns }
      return { image: await output.embedPng(await decodeToPng(bytes, name)), quarterTurns: 0 }
    }
    if (kind === "png") return { image: await output.embedPng(bytes), quarterTurns: 0 }
    // A file that claims to be JPG/PNG but doesn't start like one is damaged, not an exotic format.
    if (/\.(jpe?g|png)$/i.test(name) || /^image\/(jpeg|png)$/.test(source.file.type)) unreadable(name)
    return { image: await output.embedPng(await decodeToPng(bytes, name)), quarterTurns: 0 }
  } catch (error) {
    if (error instanceof DocumentJobError) throw error
    unreadable(name)
  }
}

function fileStem(name: string) {
  return name.replace(/\.[a-z0-9]+$/i, "").replace(/[^a-z0-9-_]+/gi, "-").replace(/^-|-$/g, "") || "image"
}

export async function imagesToPdf(request: ImagesRequest, report: Report): Promise<PdfArtifact> {
  const output = await PDFDocument.create()
  const margin = margins[request.margin]
  const { sources } = request

  for (let index = 0; index < sources.length; index += 1) {
    const { image, quarterTurns, dpi } = await embed(output, sources[index])
    const sideways = quarterTurns === 90 || quarterTurns === 270
    // Lay the page out unrotated, then set /Rotate so viewers show it upright.
    let raw: [number, number]
    if (request.pageSize === "image") {
      const scale = Math.min(72 / dpi, (maximumPagePoints - margin * 2) / Math.max(image.width, image.height))
      raw = [image.width * scale + margin * 2, image.height * scale + margin * 2]
    } else {
      const [short, long] = pageSizes[request.pageSize]
      const displayedLandscape = sideways ? image.height > image.width : image.width > image.height
      const displayed: [number, number] = displayedLandscape ? [long, short] : [short, long]
      raw = sideways ? [displayed[1], displayed[0]] : displayed
    }
    const page = output.addPage(raw)
    const scale = Math.min((raw[0] - margin * 2) / image.width, (raw[1] - margin * 2) / image.height)
    const width = image.width * scale
    const height = image.height * scale
    page.drawImage(image, { x: (raw[0] - width) / 2, y: (raw[1] - height) / 2, width, height })
    if (quarterTurns) page.setRotation(degrees(quarterTurns))
    report("transforming", index + 1, sources.length)
  }

  const bytes = await saveVerified(output, sources.length, "The PDF could not be verified. Your images are unchanged; please try again.", report)
  return {
    blob: new Blob([new Uint8Array(bytes)], { type: "application/pdf" }),
    fileName: sources.length === 1 ? `${fileStem(sources[0].file.name)}.pdf` : "images.pdf",
    pageCount: sources.length,
    sourceIds: sources.map((source) => source.id),
  }
}
