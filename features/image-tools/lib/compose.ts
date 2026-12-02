/**
 * Draws the passport photo, its print sheet and collages. Runs in the compose worker on an OffscreenCanvas,
 * or on the page with an ordinary canvas in browsers without one. No React, no DOM at import time.
 */

import { cellRadius, cellRects, getLayout, styleInPixels, type CollageStyle } from "../model/collage.ts"
import { MIME, sniffFormat, type OutputFormat } from "../model/formats.ts"
import { canvasLimitError, type Rect, type Size } from "../model/geometry.ts"
import { adjustPixels, mmToPixels, mmToPoints, presetMillimetres, PRINT_DPI, setJpegDpi, SHEETS, tileSheet, type PassportPreset, type SheetId, type SheetLayout } from "../model/passport.ts"
import { placedRect, type Placement } from "../model/placement.ts"
import { UserFacingError, type Progress } from "./one-shot-worker.ts"
import { decode, type Surface } from "./process.ts"

type AnyCanvas = OffscreenCanvas | HTMLCanvasElement
type Context2D = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D

async function open(file: Blob) {
  return decode(file, sniffFormat(new Uint8Array(await file.slice(0, 512).arrayBuffer())))
}

function context(canvas: AnyCanvas, alpha = true) {
  const found = canvas.getContext("2d", { alpha }) as Context2D | null
  if (!found) throw new UserFacingError("The browser ran out of memory for this image. Close other tabs and try again.")
  found.imageSmoothingEnabled = true
  found.imageSmoothingQuality = "high"
  return found
}

function release(...canvases: (AnyCanvas | null)[]) {
  for (const canvas of canvases) if (canvas) { canvas.width = 0; canvas.height = 0 }
}

async function encode(surface: Surface, canvas: AnyCanvas, format: OutputFormat, quality: number) {
  let blob: Blob
  try {
    blob = await surface.encode(canvas, MIME[format], quality)
  } catch {
    throw new UserFacingError("The browser ran out of memory saving this image. Try a smaller size or close other tabs.")
  }
  if (blob.type !== MIME[format]) throw new UserFacingError(`This browser can’t save ${format.toUpperCase()} images. Choose another format.`)
  return blob
}

async function jpegAtDpi(surface: Surface, canvas: AnyCanvas, quality: number) {
  const blob = await encode(surface, canvas, "jpeg", quality)
  return new Blob([setJpegDpi(new Uint8Array(await blob.arrayBuffer()), PRINT_DPI) as Uint8Array<ArrayBuffer>], { type: "image/jpeg" })
}

/* --------------------------------------------------------------- passport */

export type PassportRequest = {
  kind: "passport"
  file: Blob
  preset: PassportPreset
  /** The photo's size in pixels at 300 dpi. */
  size: Size
  placement: Placement
  brightness: number
  contrast: number
  background: string
  sheet: SheetId
}

export type PassportResult = { kind: "passport"; photo: Blob; sheetJpg: Blob; sheetPdf: Blob; layout: SheetLayout; sheetSize: Size }

const CUT_COLOUR = "#a3a3a3"

export async function renderPassport(request: PassportRequest, surface: Surface, progress: Progress): Promise<PassportResult> {
  const { size } = request
  progress(0.05, "Opening the photo")
  const bitmap = await open(request.file)
  let layer: AnyCanvas | null = null
  let photo: AnyCanvas | null = null
  let sheet: AnyCanvas | null = null
  try {
    progress(0.2, "Drawing the photo")
    // The photo is drawn and adjusted on its own layer, then laid over the background so the background
    // colour stays exactly as chosen.
    layer = surface.create(size.width, size.height)
    const layerContext = context(layer)
    const rect = placedRect({ width: bitmap.width, height: bitmap.height }, size, request.placement)
    layerContext.drawImage(bitmap, rect.x, rect.y, rect.width, rect.height)
    if (request.brightness || request.contrast) {
      const pixels = layerContext.getImageData(0, 0, size.width, size.height)
      adjustPixels(pixels.data, request.brightness, request.contrast)
      layerContext.putImageData(pixels, 0, 0)
    }
    photo = surface.create(size.width, size.height)
    const photoContext = context(photo, false)
    photoContext.fillStyle = request.background
    photoContext.fillRect(0, 0, size.width, size.height)
    photoContext.drawImage(layer, 0, 0)
    release(layer)
    layer = null
    const photoBlob = await jpegAtDpi(surface, photo, 0.95)

    progress(0.5, "Laying out the print sheet")
    const layout = tileSheet(SHEETS[request.sheet], presetMillimetres(request.preset))
    if (!layout.cells.length) throw new UserFacingError(`A ${request.preset.width} × ${request.preset.height} ${request.preset.unit} photo doesn’t fit on a ${SHEETS[request.sheet].label} sheet. Choose the larger sheet.`)
    const sheetSize = { width: mmToPixels(layout.width), height: mmToPixels(layout.height) }
    const tooLarge = canvasLimitError(sheetSize)
    if (tooLarge) throw new UserFacingError(tooLarge)
    sheet = surface.create(sheetSize.width, sheetSize.height)
    const sheetContext = context(sheet, false)
    sheetContext.fillStyle = "#ffffff"
    sheetContext.fillRect(0, 0, sheetSize.width, sheetSize.height)
    // Cut lines run edge to edge; the photos then cover them, so they show only in the gaps and margins.
    sheetContext.fillStyle = CUT_COLOUR
    for (const x of layout.cuts.x) sheetContext.fillRect(mmToPixels(x) - 1, 0, 2, sheetSize.height)
    for (const y of layout.cuts.y) sheetContext.fillRect(0, mmToPixels(y) - 1, sheetSize.width, 2)
    for (const cell of layout.cells) sheetContext.drawImage(photo, mmToPixels(cell.x), mmToPixels(cell.y), size.width, size.height)
    progress(0.7, "Saving the sheet")
    const sheetJpg = await jpegAtDpi(surface, sheet, 0.95)

    progress(0.85, "Making the PDF")
    const sheetPdf = await sheetToPdf(new Uint8Array(await photoBlob.arrayBuffer()), layout)
    progress(1)
    return { kind: "passport", photo: photoBlob, sheetJpg, sheetPdf, layout, sheetSize }
  } finally {
    bitmap.close()
    release(layer, photo, sheet)
  }
}

/** The sheet as a PDF at its real paper size: each copy is the same embedded JPEG, and cut lines are vector lines. */
async function sheetToPdf(photo: Uint8Array, layout: SheetLayout) {
  const { PDFDocument, rgb } = await import("pdf-lib")
  const pdf = await PDFDocument.create()
  pdf.setTitle("Passport photos")
  pdf.setProducer("HellYeah")
  pdf.setCreator("HellYeah Passport Photo")
  const width = mmToPoints(layout.width)
  const height = mmToPoints(layout.height)
  const page = pdf.addPage([width, height])
  const image = await pdf.embedJpg(photo)
  const grey = rgb(0.64, 0.64, 0.64)
  for (const x of layout.cuts.x) page.drawLine({ start: { x: mmToPoints(x), y: 0 }, end: { x: mmToPoints(x), y: height }, thickness: 0.35, color: grey })
  for (const y of layout.cuts.y) page.drawLine({ start: { x: 0, y: height - mmToPoints(y) }, end: { x: width, y: height - mmToPoints(y) }, thickness: 0.35, color: grey })
  for (const cell of layout.cells) {
    page.drawImage(image, { x: mmToPoints(cell.x), y: height - mmToPoints(cell.y + cell.height), width: mmToPoints(cell.width), height: mmToPoints(cell.height) })
  }
  const bytes = await pdf.save()
  return new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "application/pdf" })
}

/* ---------------------------------------------------------------- collage */

export type CollageCell = { photo: string; placement: Placement } | null

export type CollageRequest = {
  kind: "collage"
  photos: { id: string; file: Blob }[]
  layout: string
  cells: CollageCell[]
  size: Size
  style: CollageStyle
  background: string
  format: "png" | "jpeg"
  quality: number
}

export type CollageResult = { kind: "collage"; blob: Blob; width: number; height: number }

function roundedRect(context: Context2D, rect: Rect, radius: number) {
  const r = cellRadius(rect, radius)
  const { x, y, width, height } = rect
  context.beginPath()
  context.moveTo(x + r, y)
  context.arcTo(x + width, y, x + width, y + height, r)
  context.arcTo(x + width, y + height, x, y + height, r)
  context.arcTo(x, y + height, x, y, r)
  context.arcTo(x, y, x + width, y, r)
  context.closePath()
}

export async function renderCollage(request: CollageRequest, surface: Surface, progress: Progress): Promise<CollageResult> {
  const { size } = request
  const tooLarge = canvasLimitError(size)
  if (tooLarge) throw new UserFacingError(tooLarge)
  const layout = getLayout(request.layout)
  const { spacing, radius } = styleInPixels(size, request.style)
  const rects = cellRects(layout, size, spacing)
  const files = new Map(request.photos.map((photo) => [photo.id, photo.file]))
  const canvas = surface.create(size.width, size.height)
  try {
    const draw = context(canvas, request.format !== "jpeg")
    draw.fillStyle = request.background
    draw.fillRect(0, 0, size.width, size.height)
    const filled = request.cells.filter(Boolean).length
    let done = 0
    for (const [index, cell] of request.cells.entries()) {
      const rect = rects[index]
      const file = cell && files.get(cell.photo)
      if (!rect || !cell || !file) continue
      progress(0.05 + (0.8 * done) / Math.max(1, filled), `Placing photo ${done + 1} of ${filled}`)
      const bitmap = await open(file)
      try {
        const placed = placedRect({ width: bitmap.width, height: bitmap.height }, rect, cell.placement)
        draw.save()
        roundedRect(draw, rect, radius)
        draw.clip()
        draw.drawImage(bitmap, rect.x + placed.x, rect.y + placed.y, placed.width, placed.height)
        draw.restore()
      } finally {
        bitmap.close()
      }
      done++
    }
    progress(0.9, "Saving")
    const blob = await encode(surface, canvas, request.format, request.quality)
    progress(1)
    return { kind: "collage", blob, width: size.width, height: size.height }
  } finally {
    release(canvas)
  }
}

export type ComposeRequest = PassportRequest | CollageRequest
export type ComposeResult = PassportResult | CollageResult

export function compose(request: ComposeRequest, surface: Surface, progress: Progress): Promise<ComposeResult> {
  return request.kind === "passport" ? renderPassport(request, surface, progress) : renderCollage(request, surface, progress)
}
