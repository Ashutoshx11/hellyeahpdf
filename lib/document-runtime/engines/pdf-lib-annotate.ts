import {
  PDFArray, PDFBool, PDFCheckBox, PDFDict, PDFDropdown, PDFName, PDFNumber, PDFOptionList, PDFRadioGroup, PDFRawStream, PDFRef, PDFStream, PDFTextField, StandardFonts,
  concatTransformationMatrix, degrees, drawObject, popGraphicsState, pushGraphicsState, rgb,
  type PDFDocument, type PDFField, type PDFFont, type PDFForm, type PDFObject, type PDFPage,
} from "pdf-lib"

// fontkit's prebuilt subsetter uses a Babel generator that expects a global regeneratorRuntime.
import "regenerator-runtime/runtime.js"
import fontkit from "@pdf-lib/fontkit"

import { HARFBUZZ_VERSION, HarfBuzz, type HarfBuzzBinaries } from "../shaping/harfbuzz.ts"
import { ShapedFont, type DrawOptions } from "../shaping/shaped-font.ts"
import { DocumentJobError, type PdfArtifact, type PdfProgress, type PdfSource, type StampFont, type StampPosition, type TextStamp } from "../contracts.ts"
import { displayedPage, dropUnreachable, openSource, outputBaseName, saveVerified } from "./pdf-lib-adapter.ts"

export { displayedPage }
import { parsePageGroups } from "./pdf-lib-page-tools.ts"

type Report = (stage: PdfProgress["stage"], completed?: number, total?: number) => void

// Must match the pinned dejavu-fonts-ttf version that scripts/sync-font-assets.mjs copies to /public.
// DejaVu, not Noto: @pdf-lib/fontkit's subsetter drops glyphs from the Noto Sans build we tried, and
// DejaVu subsets cleanly while covering ₹, Cyrillic, Greek and extended Latin.
export const DEJAVU_VERSION = "2.37.3"
// Must match the pinned @expo-google-fonts/noto-sans-devanagari version that the same script copies.
export const NOTO_DEVANAGARI_VERSION = "0.4.2"

/** Where the text tools get their fonts and the HarfBuzz shaper: from this site, or from disk in tests. */
export type FontLoader = {
  /** DejaVu Sans, regular or bold: ₹, Greek, Cyrillic and extended Latin. */
  dejavu: (bold: boolean) => Promise<Uint8Array>
  /** Noto Sans Devanagari, regular or bold: Hindi and other Devanagari text, with Latin, digits and ₹. */
  devanagari: (bold: boolean) => Promise<Uint8Array>
  harfbuzz: () => Promise<HarfBuzzBinaries>
}

async function fromSite(path: string) {
  const response = await fetch(new URL(path, self.location.origin))
  if (!response.ok) throw new DocumentJobError("WORKER_UNAVAILABLE", "The font for this text could not load. Check your connection to this site and try again.")
  return new Uint8Array(await response.arrayBuffer())
}

export const browserFonts: FontLoader = {
  dejavu: (bold) => fromSite(`/fonts/dejavu/${DEJAVU_VERSION}/DejaVuSans${bold ? "-Bold" : ""}.ttf`),
  devanagari: (bold) => fromSite(`/fonts/noto-devanagari/${NOTO_DEVANAGARI_VERSION}/NotoSansDevanagari-${bold ? "Bold" : "Regular"}.ttf`),
  harfbuzz: async () => ({
    shaper: await fromSite(`/harfbuzz/${HARFBUZZ_VERSION}/harfbuzz.wasm`),
    subsetter: await fromSite(`/harfbuzz/${HARFBUZZ_VERSION}/harfbuzz-subset.wasm`),
  }),
}

// One HarfBuzz per worker (or test run) and loader.
const harfbuzzes = new WeakMap<FontLoader, Promise<HarfBuzz>>()
function harfbuzzFor(loader: FontLoader) {
  let loading = harfbuzzes.get(loader)
  if (!loading) {
    loading = loader.harfbuzz().then((binaries) => HarfBuzz.load(binaries))
    loading.catch(() => harfbuzzes.delete(loader))
    harfbuzzes.set(loader, loading)
  }
  return loading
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

/** The gap kept between edge text and the page edge: 28 pt, or less on small pages such as receipts and labels. */
export function stampMargin(visibleWidth: number, visibleHeight: number) {
  return Math.min(MARGIN, Math.max(4, Math.min(visibleWidth, visibleHeight) * 0.1))
}

/**
 * How much to shrink a stamp so it stays on the page: edge text must fit between the side margins and a
 * centred (possibly turned) watermark inside the margins. Tiled text is meant to run off the edges. 1 = as asked.
 */
export function stampFit(visibleWidth: number, visibleHeight: number, position: StampPosition, width: number, height: number, angle: number) {
  if (position === "tile" || width <= 0) return 1
  const margin = stampMargin(visibleWidth, visibleHeight)
  const room = [visibleWidth - margin * 2, visibleHeight - margin * 2]
  if (position !== "center") return Math.min(1, room[0] / width)
  const radians = (angle * Math.PI) / 180
  const [cos, sin] = [Math.abs(Math.cos(radians)), Math.abs(Math.sin(radians))]
  return Math.min(1, room[0] / (width * cos + height * sin), room[1] / (width * sin + height * cos))
}

/**
 * Where the text starts and at what angle, worked out on the page as it is displayed (so a page with
 * /Rotate still gets its footer along the visible bottom), then mapped back into the page's own space.
 */
function placements(page: PDFPage, position: StampPosition, width: number, height: number, angle: number) {
  const { width: visibleWidth, height: visibleHeight, toPage } = displayedPage(page)
  const margin = stampMargin(visibleWidth, visibleHeight)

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
    const x = horizontal === "left" ? margin : horizontal === "right" ? visibleWidth - margin - width : (visibleWidth - width) / 2
    const y = vertical === "top" ? visibleHeight - margin - height * 0.8 : margin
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

/** A typeface chosen for some text: its width at the size asked for, and how to draw it. */
export type TextFace = { typeface: string; width: number; draw: (page: PDFPage, text: string, options: DrawOptions) => void }

const DEVANAGARI = /[\u0900-\u097F\uA8E0-\uA8FF\u1CD0-\u1CFF]/
// Bengali, Gurmukhi, Gujarati, Odia, Tamil, Telugu, Kannada, Malayalam and Sinhala.
const OTHER_INDIC = /[\u0980-\u0DFF]/

/**
 * Chooses a typeface per piece of text:
 * - Latin text uses the standard PDF fonts, which add nothing to the file.
 * - ₹, Greek, Cyrillic and extended Latin use DejaVu Sans, embedded with only the glyphs used.
 * - Hindi and other Devanagari text use Noto Sans Devanagari, shaped by HarfBuzz so vowel signs, half
 *   forms and conjuncts come out right (see shaping/shaped-font.ts).
 * Missing glyphs would draw as empty boxes, so coverage is checked first and anything else gets a clear
 * error. `prefer` keeps a document in one typeface: "unicode" uses DejaVu even where a standard font would
 * do, and "devanagari" uses Noto for every line it can show. Call `finish` before saving.
 */
export function fontPicker(document: PDFDocument, loader: FontLoader) {
  const fonts = new Map<string, Promise<PDFFont>>()
  const covers = new Map<boolean, Promise<(codePoint: number) => boolean>>()
  const embed = (key: string, load: () => Promise<PDFFont>) => {
    if (!fonts.has(key)) fonts.set(key, load())
    return fonts.get(key)!
  }
  const unicodeBytes = new Map<boolean, Promise<Uint8Array>>()
  const bytesFor = (bold: boolean) => {
    if (!unicodeBytes.has(bold)) unicodeBytes.set(bold, loader.dejavu(bold))
    return unicodeBytes.get(bold)!
  }
  const shaped = new Map<boolean, Promise<ShapedFont>>()
  const shapedFont = (bold: boolean) => {
    if (!shaped.has(bold)) {
      shaped.set(bold, Promise.all([harfbuzzFor(loader), loader.devanagari(bold)])
        .then(([harfbuzz, bytes]) => new ShapedFont(document, harfbuzz, bytes, bold ? "NotoSansDevanagari-Bold" : "NotoSansDevanagari-Regular")))
    }
    return shaped.get(bold)!
  }
  const plain = (font: PDFFont, typeface: string, text: string, size: number): TextFace => ({
    typeface,
    width: measure(font, text, size) ?? 0,
    draw: (page, value, options) => page.drawText(value, { ...options, font }),
  })

  const pick = async (stamp: Pick<TextStamp, "font" | "bold" | "fontSize">, text: string, prefer: "standard" | "unicode" | "devanagari" = "standard"): Promise<TextFace> => {
    const devanagari = DEVANAGARI.test(text)
    if (devanagari || prefer === "devanagari") {
      const font = await shapedFont(stamp.bold)
      if (font.covers(text)) {
        return { typeface: "devanagari", width: font.width(text, stamp.fontSize), draw: (page, value, options) => font.draw(page, value, options) }
      }
      if (devanagari) {
        const missing = [...text].find((character) => character.trim() && !font.covers(character))
        throw new DocumentJobError("INVALID_REQUEST", `“${missing}” can’t be drawn together with Hindi text yet. Hindi, Latin, digits and ₹ work together.`)
      }
    }
    if (OTHER_INDIC.test(text)) {
      throw new DocumentJobError("INVALID_REQUEST", "Bengali, Tamil, Telugu and other Indian scripts besides Hindi (Devanagari) can’t be drawn yet. Hindi, Latin, Greek, Cyrillic and ₹ work.")
    }
    const standardName = fontNames[stamp.font][stamp.bold ? 1 : 0]
    const standard = await embed(standardName, () => document.embedFont(standardName))
    if (prefer === "standard" && measure(standard, text, stamp.fontSize) !== null) return plain(standard, standardName, text, stamp.fontSize)
    if (!covers.has(stamp.bold)) covers.set(stamp.bold, bytesFor(stamp.bold).then((bytes) => {
      const parsed = fontkit.create(bytes)
      return (codePoint: number) => parsed.hasGlyphForCodePoint(codePoint)
    }))
    const hasGlyph = await covers.get(stamp.bold)!
    const missing = [...text].find((character) => character.trim() && !hasGlyph(character.codePointAt(0)!))
    if (missing) throw new DocumentJobError("INVALID_REQUEST", `“${missing}” can’t be drawn yet. Latin, Greek, Cyrillic, Hindi and ₹ are supported.`)
    const dejavu = await embed(stamp.bold ? "dejavu-bold" : "dejavu", async () => {
      document.registerFontkit(fontkit)
      return document.embedFont(await bytesFor(stamp.bold), { subset: true })
    })
    return plain(dejavu, stamp.bold ? "dejavu-bold" : "dejavu", text, stamp.fontSize)
  }
  /** Writes the shaped fonts' glyphs into the document. */
  const finish = async () => {
    for (const font of shaped.values()) (await font).finish()
  }
  return Object.assign(pick, { finish })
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
      const face = await fontFor(stamp, text)
      // Text too long for a small page is drawn smaller rather than running off it.
      const shown = displayedPage(page)
      const fit = stampFit(shown.width, shown.height, stamp.position, face.width, stamp.fontSize, stamp.rotation)
      const size = stamp.fontSize * fit
      for (const at of placements(page, stamp.position, face.width * fit, size, stamp.rotation)) {
        face.draw(page, text, { x: at.x, y: at.y, size, color: hexColor(stamp.color), opacity: stamp.opacity, rotate: degrees(at.angle) })
      }
    }
    report("transforming", index + 1, chosen.length)
  }

  await fontFor.finish()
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
    // A checkbox or radio button shows its /AS state; without one, its field's value (which may sit on a parent).
    let state = annotation.lookup(PDFName.of("AS"))
    for (let node: PDFDict | undefined = annotation, depth = 0; !(state instanceof PDFName) && node && depth < 8; node = node.lookupMaybe(PDFName.of("Parent"), PDFDict), depth += 1) state = node.lookup(PDFName.of("V"))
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

/**
 * Ported from BentoPDF: before flattening, delete password fields and widgets marked hidden or no-view.
 * pdf-lib would otherwise draw them, printing a typed password or a hidden value onto the page for good.
 */
function removeHiddenFormFields(document: PDFDocument) {
  const form = document.getForm()
  const removed = new Set<PDFRef>()
  const hidden = (widget: PDFDict) => flag(widget, 2) || flag(widget, 32)
  for (const field of form.getFields()) {
    const removeAll = field instanceof PDFTextField && field.isPassword()
    const kids = field.acroField.Kids()
    if (kids) {
      for (let index = kids.size() - 1; index >= 0; index -= 1) {
        const widget = kids.lookup(index)
        const ref = kids.get(index)
        if (ref instanceof PDFRef && (removeAll || (widget instanceof PDFDict && hidden(widget)))) {
          removed.add(ref)
          kids.remove(index)
        }
      }
      if (kids.size() > 0) continue
    } else if (!removeAll && !hidden(field.acroField.dict)) {
      continue
    }
    form.acroForm.removeField(field.acroField)
    removed.add(field.ref)
  }
  if (!removed.size) return 0
  for (const page of document.getPages()) {
    const list = annotations(page)
    if (!list) continue
    for (let index = list.size() - 1; index >= 0; index -= 1) {
      const ref = list.get(index)
      if (ref instanceof PDFRef && removed.has(ref)) list.remove(index)
    }
  }
  for (const ref of removed) document.context.delete(ref)
  return removed.size
}

/** The text a field shows: its value, or for a list, the chosen options. */
function shownValues(field: PDFField) {
  if (field instanceof PDFTextField) return [field.getText() ?? ""]
  if (field instanceof PDFDropdown || field instanceof PDFOptionList) return field.getSelected()
  return []
}

/**
 * Redraws the fields whose stored picture can't be trusted before they're baked in. A form marked
 * NeedAppearances asks viewers to draw every field from its value, so its stored pictures are often stale
 * (an old value) or blank; fields with no picture at all need one too. Text is drawn in Helvetica, or in
 * DejaVu Sans when a value needs ₹, Greek, Cyrillic or other characters Helvetica lacks. A value neither
 * can draw (such as Hindi, which needs shaping) keeps the field's own picture.
 */
async function refreshFieldAppearances(document: PDFDocument, form: PDFForm, loadFont: FontLoader) {
  const redrawAll = form.acroForm.dict.lookup(PDFName.of("NeedAppearances")) === PDFBool.True
  let helvetica: PDFFont | undefined
  let unicode: Promise<{ font: PDFFont; covers: (text: string) => boolean }> | undefined
  const unicodeFont = () => unicode ??= loadFont.dejavu(false).then(async (bytes) => {
    const parsed = fontkit.create(bytes)
    document.registerFontkit(fontkit)
    return { font: await document.embedFont(bytes, { subset: true }), covers: (text: string) => [...text].every((character) => !character.trim() || parsed.hasGlyphForCodePoint(character.codePointAt(0)!)) }
  })
  for (const field of form.getFields()) {
    try {
      if (field instanceof PDFCheckBox || field instanceof PDFRadioGroup) {
        // Their pictures are per state; only a missing one is drawn.
        if (field.needsAppearancesUpdate()) field.updateAppearances()
        continue
      }
      if (!(field instanceof PDFTextField || field instanceof PDFDropdown || field instanceof PDFOptionList)) continue
      if (!redrawAll && !field.needsAppearancesUpdate()) continue
      const text = shownValues(field).join("\n")
      helvetica ??= await document.embedFont(StandardFonts.Helvetica)
      let font: PDFFont | null = measure(helvetica, text, 10) === null ? null : helvetica
      if (!font && !DEVANAGARI.test(text) && !OTHER_INDIC.test(text)) {
        const candidate = await unicodeFont()
        if (candidate.covers(text)) font = candidate.font
      }
      if (font) field.updateAppearances(font)
    } catch {
      // A field pdf-lib can't redraw keeps the picture it came with.
    }
  }
}

/**
 * Turns form fields and visible annotations into ordinary page content; links and hidden items are left alone.
 * Every widget and annotation is drawn the same way, from its appearance mapped onto its rectangle (see `bake`),
 * so fields with a /Matrix or an offset BBox land where viewers showed them.
 */
export async function flattenPdf(source: PdfSource, report: Report, loadFont: FontLoader = browserFonts): Promise<PdfArtifact> {
  const document = await openSource(source)
  let flattened = 0
  // getForm() would add an empty form to a PDF without one, so it is only asked for when there is one.
  const hasForm = document.catalog.has(PDFName.of("AcroForm"))
  if (hasForm) {
    const form = document.getForm()
    removeHiddenFormFields(document)
    flattened += form.getFields().length
    await refreshFieldAppearances(document, form, loadFont)
  }
  const pages = document.getPages()
  for (const [index, page] of pages.entries()) {
    const list = annotations(page)
    if (list) {
      const kept: PDFObject[] = []
      for (let item = 0; item < list.size(); item += 1) {
        const entry = list.get(item)
        const annotation = list.lookup(item)
        if (!(annotation instanceof PDFDict)) continue
        const subtype = annotation.lookup(PDFName.of("Subtype"))
        if (subtype === PDFName.of("Popup")) continue
        // Hidden (bit 2) and no-view (bit 6) items never show, so they aren't drawn.
        const hidden = flag(annotation, 2) || flag(annotation, 32)
        if (subtype === PDFName.of("Widget")) {
          // Form widgets leave with the form, drawn if they had something to show.
          const drawn = !hidden && bake(document, page, annotation, `HypFlat${index}x${item}`)
          if (drawn && !hasForm) flattened += 1
          if (!drawn && !hasForm) kept.push(entry)
          continue
        }
        // Links keep working; anything without an appearance to draw is left as it was.
        if (subtype !== PDFName.of("Link") && !hidden && bake(document, page, annotation, `HypFlat${index}x${item}`)) flattened += 1
        else kept.push(entry)
      }
      if (kept.length) page.node.set(PDFName.of("Annots"), document.context.obj(kept))
      else page.node.delete(PDFName.of("Annots"))
    }
    report("transforming", index + 1, pages.length)
  }
  if (hasForm) {
    // pdf-lib keeps the form it read and revisits its fields on save, so its list is emptied before it goes.
    document.getForm().acroForm.dict.set(PDFName.of("Fields"), document.context.obj([]))
    document.catalog.delete(PDFName.of("AcroForm"))
  }
  if (!flattened) throw new DocumentJobError("INVALID_REQUEST", "This PDF has no form fields or annotations to flatten.")
  // Removed fields leave their values and appearance streams behind as unused objects; drop them.
  dropUnreachable(document)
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
      const kept: PDFObject[] = []
      for (let item = 0; item < list.size(); item += 1) {
        const annotation = list.lookup(item)
        const subtype = annotation instanceof PDFDict ? annotation.lookup(PDFName.of("Subtype")) : null
        // Kept as they were listed, whether a reference or written inline.
        if (subtype === PDFName.of("Widget") || (keepLinks && subtype === PDFName.of("Link"))) kept.push(list.get(item))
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
