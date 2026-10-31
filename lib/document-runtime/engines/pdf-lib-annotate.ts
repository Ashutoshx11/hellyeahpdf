import {
  PDFArray, PDFDict, PDFName, PDFNumber, PDFRawStream, PDFRef, PDFStream, StandardFonts,
  concatTransformationMatrix, degrees, drawObject, popGraphicsState, pushGraphicsState, rgb,
  type PDFDocument, type PDFFont, type PDFPage,
} from "pdf-lib"

// fontkit's prebuilt subsetter uses a Babel generator that expects a global regeneratorRuntime.
import "regenerator-runtime/runtime.js"
import fontkit from "@pdf-lib/fontkit"

import { DocumentJobError, type PdfArtifact, type PdfProgress, type PdfSource, type StampFont, type StampPosition, type TextStamp } from "../contracts.ts"
import { openSource, outputBaseName, saveVerified } from "./pdf-lib-adapter.ts"
import { parsePageGroups } from "./pdf-lib-page-tools.ts"

type Report = (stage: PdfProgress["stage"], completed?: number, total?: number) => void

// Must match the pinned dejavu-fonts-ttf version that scripts/sync-font-assets.mjs copies to /public.
// DejaVu, not Noto: @pdf-lib/fontkit's subsetter drops glyphs from the Noto Sans build we tried, and
// DejaVu subsets cleanly while covering ₹, Cyrillic, Greek and extended Latin.
export const DEJAVU_VERSION = "2.37.3"
/** DejaVu Sans bytes, regular or bold. */
export type FontLoader = (bold: boolean) => Promise<Uint8Array>

export const browserFonts: FontLoader = async (bold) => {
  const response = await fetch(new URL(`/fonts/dejavu/${DEJAVU_VERSION}/DejaVuSans${bold ? "-Bold" : ""}.ttf`, self.location.origin))
  if (!response.ok) throw new DocumentJobError("WORKER_UNAVAILABLE", "The font for this text could not load. Check your connection to this site and try again.")
  return new Uint8Array(await response.arrayBuffer())
}

function artifact(bytes: Uint8Array, fileName: string, pageCount: number, source: PdfSource): PdfArtifact {
  return { blob: new Blob([new Uint8Array(bytes)], { type: "application/pdf" }), fileName, pageCount, sourceIds: [source.id] }
}

const fontNames: Record<StampFont, [StandardFonts, StandardFonts]> = {
  sans: [StandardFonts.Helvetica, StandardFonts.HelveticaBold],
  serif: [StandardFonts.TimesRoman, StandardFonts.TimesRomanBold],
  mono: [StandardFonts.Courier, StandardFonts.CourierBold],
}

function hexColor(value: string) {
  const match = /^#?([0-9a-f]{6})$/i.exec(value.trim())
  const number = match ? parseInt(match[1], 16) : 0
  return rgb(((number >> 16) & 255) / 255, ((number >> 8) & 255) / 255, (number & 255) / 255)
}

export type StampValues = { n: number; page: number; total: number; date: string; file: string }

/** Fills {n}, {n:6} (zero-padded), {page}, {total}, {date} and {file}. */
export function fillStampText(text: string, values: StampValues) {
  return text
    .replace(/\{n(?::(\d{1,2}))?\}/g, (_, width?: string) => String(values.n).padStart(Number(width ?? 0), "0"))
    .replace(/\{page\}/g, String(values.page))
    .replace(/\{total\}/g, String(values.total))
    .replace(/\{date\}/g, values.date)
    .replace(/\{file\}/g, values.file)
}

const MARGIN = 28

/**
 * The page as it is displayed (after /Rotate, within the crop box): its size, and a function that maps a
 * point and angle on that displayed page back into the page's own coordinates.
 */
export function displayedPage(page: PDFPage) {
  const box = page.getCropBox()
  const turn = ((page.getRotation().angle % 360) + 360) % 360
  const [width, height] = turn === 90 || turn === 270 ? [box.height, box.width] : [box.width, box.height]
  const toPage = (vx: number, vy: number, angle = 0) => {
    const [x, y] = turn === 90 ? [box.width - vy, vx] : turn === 180 ? [box.width - vx, box.height - vy] : turn === 270 ? [vy, box.height - vx] : [vx, vy]
    return { x: box.x + x, y: box.y + y, angle: angle + turn }
  }
  return { width, height, toPage }
}

/**
 * Where the text starts and at what angle, worked out on the page as it is displayed (so a page with
 * /Rotate still gets its footer along the visible bottom), then mapped back into the page's own space.
 */
function placements(page: PDFPage, position: StampPosition, width: number, height: number, angle: number) {
  const { width: visibleWidth, height: visibleHeight, toPage } = displayedPage(page)

  const visual: Array<[number, number, number]> = []
  // Rotated text is centred on its anchor; corner and edge text stays level.
  const centred = (cx: number, cy: number) => {
    const radians = (angle * Math.PI) / 180
    const dx = (width / 2) * Math.cos(radians) - (height / 2) * Math.sin(radians)
    const dy = (width / 2) * Math.sin(radians) + (height / 2) * Math.cos(radians)
    visual.push([cx - dx, cy - dy, angle])
  }
  const [vertical, horizontal] = position.split("-") as [string, string | undefined]
  if (position === "center") centred(visibleWidth / 2, visibleHeight / 2)
  else if (position === "tile") {
    const stepX = Math.max(width * 1.4, 160)
    const stepY = Math.max(height * 6, 140)
    for (let y = stepY / 2; y < visibleHeight + stepY; y += stepY) {
      for (let x = stepX / 2 - (Math.round(y / stepY) % 2) * (stepX / 2); x < visibleWidth + stepX; x += stepX) centred(x, y)
    }
  } else {
    const x = horizontal === "left" ? MARGIN : horizontal === "right" ? visibleWidth - MARGIN - width : (visibleWidth - width) / 2
    const y = vertical === "top" ? visibleHeight - MARGIN - height * 0.8 : MARGIN
    visual.push([x, y, 0])
  }

  return visual.map(([vx, vy, a]) => toPage(vx, vy, a))
}

/** The width, or null when the font can't encode the text (the standard fonts only cover Latin text). */
function measure(font: PDFFont, text: string, size: number) {
  try {
    return font.widthOfTextAtSize(text, size)
  } catch {
    return null
  }
}

/**
 * Chooses a font per piece of text. The standard fonts add nothing to the file; when they can't show the
 * text, DejaVu Sans is embedded with only the glyphs used. Missing glyphs would draw as empty boxes, so
 * coverage is checked first and unsupported scripts get a clear error. Indic scripts are refused even
 * where glyphs exist: they need shaping (reordering vowel signs, half forms) that pdf-lib can't do.
 */
export function fontPicker(document: PDFDocument, loadFont: FontLoader) {
  const fonts = new Map<string, Promise<PDFFont>>()
  const covers = new Map<boolean, Promise<(codePoint: number) => boolean>>()
  const embed = (key: string, load: () => Promise<PDFFont>) => {
    if (!fonts.has(key)) fonts.set(key, load())
    return fonts.get(key)!
  }
  const unicodeBytes = new Map<boolean, Promise<Uint8Array>>()
  const bytesFor = (bold: boolean) => {
    if (!unicodeBytes.has(bold)) unicodeBytes.set(bold, loadFont(bold))
    return unicodeBytes.get(bold)!
  }
  /** With `unicode`, DejaVu is used even where a standard font would do, so a document can stay in one typeface. */
  return async (stamp: Pick<TextStamp, "font" | "bold" | "fontSize">, text: string, unicode = false) => {
    const standardName = fontNames[stamp.font][stamp.bold ? 1 : 0]
    const standard = await embed(standardName, () => document.embedFont(standardName))
    const width = unicode ? null : measure(standard, text, stamp.fontSize)
    if (width !== null) return { font: standard, width }
    if (!covers.has(stamp.bold)) covers.set(stamp.bold, bytesFor(stamp.bold).then((bytes) => {
      const parsed = fontkit.create(bytes)
      return (codePoint: number) => parsed.hasGlyphForCodePoint(codePoint)
    }))
    const hasGlyph = await covers.get(stamp.bold)!
    const indic = [...text].find((character) => /[\u0900-\u0DFF]/.test(character))
    if (indic) throw new DocumentJobError("INVALID_REQUEST", "Hindi and other Indian scripts can’t be drawn correctly yet: their letters need joining and reordering that this PDF writer doesn’t do. Latin, Greek, Cyrillic and ₹ work.")
    const missing = [...text].find((character) => character.trim() && !hasGlyph(character.codePointAt(0)!))
    if (missing) throw new DocumentJobError("INVALID_REQUEST", `“${missing}” can’t be drawn yet. Latin, Greek, Cyrillic and ₹ are supported.`)
    const dejavu = await embed(stamp.bold ? "dejavu-bold" : "dejavu", async () => {
      document.registerFontkit(fontkit)
      return document.embedFont(await bytesFor(stamp.bold), { subset: true })
    })
    return { font: dejavu, width: measure(dejavu, text, stamp.fontSize) ?? 0 }
  }
}

/** Watermarks, page numbers, headers and footers, and Bates numbers: text drawn onto chosen pages. */
export async function stampText(source: PdfSource, stamps: TextStamp[], pages: string, startNumber: number, report: Report, loadFont: FontLoader = browserFonts): Promise<PdfArtifact> {
  const document = await openSource(source)
  const total = document.getPageCount()
  const chosen = pages.trim().toLowerCase() === "all" || !pages.trim() ? [...Array(total).keys()] : [...new Set(parsePageGroups(pages, total).flat())].sort((a, b) => a - b)
  const fontFor = fontPicker(document, loadFont)
  const date = new Date().toLocaleDateString("en-CA")
  const file = outputBaseName(source.file.name)
  const allPages = document.getPages()

  for (const [index, pageIndex] of chosen.entries()) {
    const page = allPages[pageIndex]
    for (const stamp of stamps) {
      const text = fillStampText(stamp.text, { n: startNumber + index, page: pageIndex + 1, total, date, file })
      if (!text.trim()) continue
      const { font, width } = await fontFor(stamp, text)
      for (const at of placements(page, stamp.position, width, stamp.fontSize, stamp.rotation)) {
        page.drawText(text, { x: at.x, y: at.y, size: stamp.fontSize, font, color: hexColor(stamp.color), opacity: stamp.opacity, rotate: degrees(at.angle) })
      }
    }
    report("transforming", index + 1, chosen.length)
  }

  report("saving")
  return artifact(await saveVerified(document, total, "The stamped PDF could not be verified. Your original is unchanged."), `${file}-stamped.pdf`, total, source)
}

function annotations(page: PDFPage) {
  const value = page.node.lookup(PDFName.of("Annots"))
  return value instanceof PDFArray ? value : null
}

function flag(annotation: PDFDict, bit: number) {
  const value = annotation.lookup(PDFName.of("F"))
  return value instanceof PDFNumber && (value.asNumber() & bit) !== 0
}

function numbers(value: unknown, count: number) {
  if (!(value instanceof PDFArray) || value.size() < count) return null
  const list = Array.from({ length: count }, (_, index) => value.lookup(index))
  return list.every((item) => item instanceof PDFNumber) ? list.map((item) => (item as PDFNumber).asNumber()) : null
}

/** The appearance that shows when the annotation is not hovered or pressed, honouring /AS for checkboxes. */
function normalAppearance(document: PDFDocument, annotation: PDFDict) {
  const appearances = annotation.lookup(PDFName.of("AP"))
  if (!(appearances instanceof PDFDict)) return null
  let normal = appearances.get(PDFName.of("N"))
  const resolved = normal instanceof PDFRef ? document.context.lookup(normal) : normal
  if (resolved instanceof PDFDict && !(resolved instanceof PDFStream)) {
    const state = annotation.lookup(PDFName.of("AS"))
    normal = state instanceof PDFName ? resolved.get(state) : undefined
  }
  if (!(normal instanceof PDFRef)) return null
  const stream = document.context.lookup(normal)
  return stream instanceof PDFRawStream || stream instanceof PDFStream ? { ref: normal, stream } : null
}

/**
 * Draws one annotation's appearance into the page content where it was shown. The form's BBox, after its
 * own Matrix, is mapped onto the annotation's Rect (ISO 32000-1 §12.5.5).
 */
function bake(document: PDFDocument, page: PDFPage, annotation: PDFDict, name: string) {
  const appearance = normalAppearance(document, annotation)
  const rect = numbers(annotation.lookup(PDFName.of("Rect")), 4)
  if (!appearance || !rect) return false
  const box = numbers(appearance.stream.dict.lookup(PDFName.of("BBox")), 4)
  if (!box) return false
  const [a, b, c, d, e, f] = numbers(appearance.stream.dict.lookup(PDFName.of("Matrix")), 6) ?? [1, 0, 0, 1, 0, 0]
  const corners = [[box[0], box[1]], [box[2], box[1]], [box[0], box[3]], [box[2], box[3]]].map(([x, y]) => [a * x + c * y + e, b * x + d * y + f])
  const minX = Math.min(...corners.map(([x]) => x)), maxX = Math.max(...corners.map(([x]) => x))
  const minY = Math.min(...corners.map(([, y]) => y)), maxY = Math.max(...corners.map(([, y]) => y))
  if (maxX - minX <= 0 || maxY - minY <= 0) return false
  const [left, bottom, right, top] = [Math.min(rect[0], rect[2]), Math.min(rect[1], rect[3]), Math.max(rect[0], rect[2]), Math.max(rect[1], rect[3])]
  const scaleX = (right - left) / (maxX - minX)
  const scaleY = (top - bottom) / (maxY - minY)

  let resources = page.node.Resources()
  if (!resources) { resources = document.context.obj({}); page.node.set(PDFName.of("Resources"), resources) }
  let xobjects = resources.lookup(PDFName.of("XObject"))
  if (!(xobjects instanceof PDFDict)) { xobjects = document.context.obj({}); resources.set(PDFName.of("XObject"), xobjects) }
  ;(xobjects as PDFDict).set(PDFName.of(name), appearance.ref)
  // pdf-lib wraps the page's own content in q/Q first, so its graphics state can't leak into the appearance.
  page.pushOperators(pushGraphicsState(), concatTransformationMatrix(scaleX, 0, 0, scaleY, left - minX * scaleX, bottom - minY * scaleY), drawObject(name), popGraphicsState())
  return true
}

/** Turns form fields and visible annotations into ordinary page content; links and hidden items are left alone. */
export async function flattenPdf(source: PdfSource, report: Report): Promise<PdfArtifact> {
  const document = await openSource(source)
  let flattened = 0
  // getForm() would add an empty form to a PDF without one, so it is only asked for when there is one.
  if (document.catalog.has(PDFName.of("AcroForm"))) {
    const form = document.getForm()
    const fields = form.getFields().length
    try { form.flatten() } catch { form.flatten({ updateFieldAppearances: false }) }
    flattened += fields
  }
  const pages = document.getPages()
  for (const [index, page] of pages.entries()) {
    const list = annotations(page)
    if (list) {
      const kept: PDFRef[] = []
      for (let item = 0; item < list.size(); item += 1) {
        const ref = list.get(item)
        const annotation = list.lookup(item)
        if (!(annotation instanceof PDFDict) || !(ref instanceof PDFRef)) continue
        const subtype = annotation.lookup(PDFName.of("Subtype"))
        if (subtype === PDFName.of("Popup")) continue
        // Links keep working; hidden (bit 2) and no-view (bit 6) annotations never show, so they aren't drawn;
        // anything without an appearance to draw is left as it was.
        const hidden = flag(annotation, 2) || flag(annotation, 32)
        if (subtype !== PDFName.of("Link") && !hidden && bake(document, page, annotation, `HypFlat${index}x${item}`)) flattened += 1
        else kept.push(ref)
      }
      if (kept.length) page.node.set(PDFName.of("Annots"), document.context.obj(kept))
      else page.node.delete(PDFName.of("Annots"))
    }
    report("transforming", index + 1, pages.length)
  }
  if (!flattened) throw new DocumentJobError("INVALID_REQUEST", "This PDF has no form fields or annotations to flatten.")
  report("saving")
  const bytes = await saveVerified(document, pages.length, "The flattened PDF could not be verified. Your original is unchanged.")
  return { ...artifact(bytes, `${outputBaseName(source.file.name)}-flattened.pdf`, pages.length, source), changed: flattened }
}

/** Removes comments, highlights, stamps and drawings. Links stay unless asked; form fields stay. */
export async function removeAnnotations(source: PdfSource, keepLinks: boolean, report: Report): Promise<PdfArtifact> {
  const document = await openSource(source)
  let removed = 0
  const pages = document.getPages()
  for (const [index, page] of pages.entries()) {
    const list = annotations(page)
    if (list) {
      const kept: PDFRef[] = []
      for (let item = 0; item < list.size(); item += 1) {
        const ref = list.get(item)
        const annotation = list.lookup(item)
        const subtype = annotation instanceof PDFDict ? annotation.lookup(PDFName.of("Subtype")) : null
        if (ref instanceof PDFRef && (subtype === PDFName.of("Widget") || (keepLinks && subtype === PDFName.of("Link")))) kept.push(ref)
        else if (subtype !== PDFName.of("Popup")) removed += 1
      }
      if (kept.length) page.node.set(PDFName.of("Annots"), document.context.obj(kept))
      else page.node.delete(PDFName.of("Annots"))
    }
    report("transforming", index + 1, pages.length)
  }
  if (!removed) throw new DocumentJobError("INVALID_REQUEST", "This PDF has no annotations to remove.")
  report("saving")
  const bytes = await saveVerified(document, pages.length, "The cleaned PDF could not be verified. Your original is unchanged.")
  return { ...artifact(bytes, `${outputBaseName(source.file.name)}-no-annotations.pdf`, pages.length, source), changed: removed }
}
