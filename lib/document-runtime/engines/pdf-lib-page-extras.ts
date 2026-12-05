/*
 * Page tools adapted from BentoPDF (https://github.com/alam00000/bentopdf, AGPL-3.0):
 * background colour, duplex collate, combine into one page, fix page size, rotate by any angle,
 * overlay / underlay, posterize and page labels.
 *
 * Differences from BentoPDF: pages are embedded as vectors instead of being rendered to pictures
 * (combine and posterize), so text stays sharp and selectable; overlay uses pdf-lib instead of qpdf;
 * page labels are written directly instead of through CPDF; and every tool honours each page's
 * /Rotate and crop box, so pages come out the way they look in a viewer.
 */
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, degrees, rgb, type PDFEmbeddedPage, type PDFPage } from "pdf-lib"

import { DocumentJobError, type PageLabelRule, type PageLabelStyle, type PaperSize, type PdfArtifact, type PdfJobRequest, type PdfProgress, type PdfSource } from "../contracts.ts"
import { displayedPage, dropUnreachable, pageTurn, openSource, outputBaseName, saveVerified } from "./pdf-lib-adapter.ts"
import { detachStructure, restoreStructure } from "./pdf-lib-structure.ts"
import { parsePageSelection } from "../page-ranges.ts"
import { plural } from "../../text/count.ts"

type Report = (stage: PdfProgress["stage"], completed?: number, total?: number) => void
export type PageExtrasRequest = Extract<PdfJobRequest, { operation: "pdf.background" | "pdf.duplex-collate" | "pdf.combine-one-page" | "pdf.fit-page-size" | "pdf.rotate-angle" | "pdf.overlay" | "pdf.posterize" | "pdf.page-labels" }>

const MM = 72 / 25.4
/** PDF viewers refuse pages larger than 14,400 points (200 inches) on a side. */
const MAX_PAGE_SIDE = 14_400
export const PAPER: Record<PaperSize, [number, number]> = {
  a3: [841.89, 1190.55], a4: [595.28, 841.89], a5: [419.53, 595.28], letter: [612, 792], legal: [612, 1008],
}

function invalid(message: string): never {
  throw new DocumentJobError("INVALID_REQUEST", message)
}

function verifyFailure(action: string) {
  return `The ${action} PDF could not be verified. Your original file is unchanged; please try again.`
}

function pdfArtifact(bytes: Uint8Array, fileName: string, pageCount: number, sources: PdfSource[]): PdfArtifact {
  return { blob: new Blob([new Uint8Array(bytes)], { type: "application/pdf" }), fileName, pageCount, sourceIds: sources.map((source) => source.id) }
}

export function hexColor(value: string) {
  const number = parseInt(value.slice(1), 16)
  return rgb(((number >> 16) & 255) / 255, ((number >> 8) & 255) / 255, (number & 255) / 255)
}

/** Blank pages have no content stream, which pdf-lib refuses to embed; give them an empty one. */
function withContents(document: PDFDocument) {
  for (const page of document.getPages()) {
    if (!page.node.Contents()) page.node.set(PDFName.of("Contents"), document.context.register(document.context.flateStream("")))
  }
  return document
}

/** A page's visible area (its crop box) as a drawable object, plus the way it is turned for display. */
async function embedVisible(output: PDFDocument, page: PDFPage) {
  const box = page.getCropBox()
  const embedded = await output.embedPage(page, { left: box.x, bottom: box.y, right: box.x + box.width, top: box.y + box.height })
  const turn = pageTurn(page)
  const { width, height } = displayedPage(page)
  return { embedded, turn, width, height, boxWidth: box.width, boxHeight: box.height }
}

type Visible = Awaited<ReturnType<typeof embedVisible>>

/** Draws a page upright, as a viewer shows it, filling the rectangle (x, y, displayed width × scale …). */
function drawUpright(target: PDFPage, page: Visible, x: number, y: number, scale: number, embedded: PDFEmbeddedPage = page.embedded) {
  const w = page.boxWidth * scale
  const h = page.boxHeight * scale
  // drawPage turns counter-clockwise around (x, y); /Rotate turns clockwise. Shift so the turned box lands at (x, y).
  if (page.turn === 90) target.drawPage(embedded, { x, y: y + w, width: w, height: h, rotate: degrees(-90) })
  else if (page.turn === 180) target.drawPage(embedded, { x: x + w, y: y + h, width: w, height: h, rotate: degrees(180) })
  else if (page.turn === 270) target.drawPage(embedded, { x: x + h, y, width: w, height: h, rotate: degrees(90) })
  else target.drawPage(embedded, { x, y, width: w, height: h })
}

/** Moves the content stream pdf-lib just added to the front, so what it drew sits behind the page. */
function sendLastDrawingToBack(page: PDFPage) {
  const contents = page.node.Contents()
  if (!(contents instanceof PDFArray) || contents.size() < 2) return
  const last = contents.get(contents.size() - 1)
  contents.remove(contents.size() - 1)
  contents.insert(0, last)
}

/** Draws on a copy of each chosen page in its own coordinates; links, form fields and comments are kept. */
async function background(source: PdfSource, color: string, pages: string, report: Report) {
  const document = await openSource(source)
  const total = document.getPageCount()
  const chosen = parsePageSelection(pages, total)
  for (const [step, index] of chosen.entries()) {
    const page = document.getPage(index)
    const media = page.getMediaBox()
    page.drawRectangle({ x: media.x, y: media.y, width: media.width, height: media.height, color: hexColor(color) })
    sendLastDrawingToBack(page)
    report("transforming", step + 1, chosen.length)
  }
  return pdfArtifact(await saveVerified(document, total, verifyFailure("coloured"), report), `${outputBaseName(source.file.name)}-background.pdf`, total, [source])
}

/** The order a stack of fronts then backs belongs in: f1, b1, f2, b2… */
export function duplexOrder(pageCount: number, backsReversed: boolean) {
  if (pageCount < 2 || pageCount % 2) invalid(`Duplex collate needs an even number of pages — all the fronts, then all the backs. This PDF has ${pageCount}.`)
  const half = pageCount / 2
  return Array.from({ length: half }, (_, index) => [index, half + (backsReversed ? half - 1 - index : index)]).flat()
}

async function duplexCollate(source: PdfSource, backsReversed: boolean, report: Report) {
  const document = await openSource(source)
  const order = duplexOrder(document.getPageCount(), backsReversed)
  const structure = detachStructure(document)
  const output = await PDFDocument.create()
  const copied = await output.copyPages(document, order)
  copied.forEach((page, index) => { output.addPage(page); report("transforming", index + 1, copied.length) })
  restoreStructure(output, [{ structure, indices: order, pages: copied }])
  dropUnreachable(output)
  return pdfArtifact(await saveVerified(output, order.length, verifyFailure("collated"), report), `${outputBaseName(source.file.name)}-collated.pdf`, order.length, [source])
}

async function combineOnePage(source: PdfSource, direction: "vertical" | "horizontal", gapMm: number, separator: boolean, report: Report) {
  const document = withContents(await openSource(source))
  const output = await PDFDocument.create()
  const pages: Visible[] = []
  for (const [index, page] of document.getPages().entries()) {
    pages.push(await embedVisible(output, page))
    report("transforming", index + 1, document.getPageCount() * 2)
  }
  const gap = gapMm * MM
  const vertical = direction === "vertical"
  const across = Math.max(...pages.map((page) => vertical ? page.width : page.height))
  const along = pages.reduce((sum, page) => sum + (vertical ? page.height : page.width), 0) + gap * (pages.length - 1)
  // Keep inside the 200-inch limit by shrinking the whole sheet evenly; it stays vector, so zooming in loses nothing.
  const scale = Math.min(1, MAX_PAGE_SIDE / along, MAX_PAGE_SIDE / across)
  const [sheetWidth, sheetHeight] = vertical ? [across * scale, along * scale] : [along * scale, across * scale]
  const sheet = output.addPage([sheetWidth, sheetHeight])
  let offset = 0
  for (const [index, page] of pages.entries()) {
    const w = page.width * scale
    const h = page.height * scale
    if (vertical) drawUpright(sheet, page, (sheetWidth - w) / 2, sheetHeight - offset - h, scale)
    else drawUpright(sheet, page, offset, (sheetHeight - h) / 2, scale)
    offset += (vertical ? h : w) + gap * scale
    if (separator && index < pages.length - 1) {
      const middle = offset - (gap * scale) / 2
      const thickness = Math.max(0.5, Math.min(2, gap * scale / 4))
      if (vertical) sheet.drawLine({ start: { x: 0, y: sheetHeight - middle }, end: { x: sheetWidth, y: sheetHeight - middle }, thickness, color: rgb(0.6, 0.6, 0.6) })
      else sheet.drawLine({ start: { x: middle, y: 0 }, end: { x: middle, y: sheetHeight }, thickness, color: rgb(0.6, 0.6, 0.6) })
    }
    report("transforming", pages.length + index + 1, pages.length * 2)
  }
  restoreStructure(output, [{ structure: detachStructure(document), indices: [], pages: [] }], { outline: "none" })
  return pdfArtifact(await saveVerified(output, 1, verifyFailure("combined"), report), `${outputBaseName(source.file.name)}-one-page.pdf`, 1, [source])
}

async function fitPageSize(source: PdfSource, size: PaperSize, orientation: "auto" | "portrait" | "landscape", fit: "fit" | "fill", backgroundColor: string, report: Report) {
  const document = withContents(await openSource(source))
  const output = await PDFDocument.create()
  const total = document.getPageCount()
  const [short, long] = PAPER[size]
  for (const [index, page] of document.getPages().entries()) {
    const visible = await embedVisible(output, page)
    const landscape = orientation === "landscape" || (orientation === "auto" && visible.width > visible.height)
    const [width, height] = landscape ? [long, short] : [short, long]
    const sheet = output.addPage([width, height])
    sheet.drawRectangle({ x: 0, y: 0, width, height, color: hexColor(backgroundColor) })
    const scale = (fit === "fill" ? Math.max : Math.min)(width / visible.width, height / visible.height)
    drawUpright(sheet, visible, (width - visible.width * scale) / 2, (height - visible.height * scale) / 2, scale)
    report("transforming", index + 1, total)
  }
  // Pages are redrawn, so links can't follow; bookmarks open the right page, and the title and author stay.
  restoreStructure(output, [{ structure: detachStructure(document), indices: document.getPageIndices(), pages: output.getPages() }], { links: false, forms: false, outline: "fit" })
  return pdfArtifact(await saveVerified(output, total, verifyFailure("resized"), report), `${outputBaseName(source.file.name)}-${size}.pdf`, total, [source])
}

async function rotateAngle(source: PdfSource, angle: number, pages: string, report: Report) {
  const document = withContents(await openSource(source))
  const total = document.getPageCount()
  const chosen = new Set(parsePageSelection(pages, total))
  const output = await PDFDocument.create()
  const clockwise = Math.round(angle * 10) / 10
  // Tilted pages are redrawn from the page as it is, so read its geometry before detaching links and bookmarks.
  const structure = detachStructure(document)
  for (let index = 0; index < total; index += 1) {
    const page = document.getPage(index)
    if (!chosen.has(index) || clockwise % 90 === 0) {
      // Right angles (and pages left alone) keep the page itself, so links and form fields survive.
      const [copy] = await output.copyPages(document, [index])
      if (chosen.has(index)) copy.setRotation(degrees((((pageTurn(copy) + clockwise) % 360) + 360) % 360))
      output.addPage(copy)
    } else {
      // Any other angle tilts the upright page on a sheet just big enough to hold it (as BentoPDF does).
      const visible = await embedVisible(output, page)
      const upright = await PDFDocument.create()
      const flat = upright.addPage([visible.width, visible.height])
      drawUpright(flat, await embedVisible(upright, page), 0, 0, 1)
      // pdf-lib writes embedded pages lazily; flush so the flat page's drawing exists before it's reused.
      await upright.flush()
      const embedded = await output.embedPage(flat)
      const radians = (-clockwise * Math.PI) / 180
      const cos = Math.cos(radians)
      const sin = Math.sin(radians)
      const width = visible.width * Math.abs(cos) + visible.height * Math.abs(sin)
      const height = visible.width * Math.abs(sin) + visible.height * Math.abs(cos)
      const sheet = output.addPage([width, height])
      sheet.drawPage(embedded, {
        x: width / 2 - ((visible.width / 2) * cos - (visible.height / 2) * sin),
        y: height / 2 - ((visible.width / 2) * sin + (visible.height / 2) * cos),
        width: visible.width,
        height: visible.height,
        rotate: degrees(-clockwise),
      })
    }
    report("transforming", index + 1, total)
  }
  // Pages turned by right angles (or left alone) are copies, so their links and fields come back; tilted ones keep bookmarks.
  restoreStructure(output, [{ structure, indices: document.getPageIndices(), pages: output.getPages() }], { outline: clockwise % 90 === 0 ? "exact" : "fit" })
  // Embedded pages are written lazily; write them first so nothing they need looks unused.
  await output.flush()
  dropUnreachable(output)
  return pdfArtifact(await saveVerified(output, total, verifyFailure("rotated"), report), `${outputBaseName(source.file.name)}-rotated.pdf`, total, [source])
}

/** Which page of the second PDF goes on each page of the first; -1 for none. */
export function overlayPlan(basePages: number, overlayPages: number, repeat: boolean) {
  return Array.from({ length: basePages }, (_, index) => index < overlayPages ? index : repeat ? index % overlayPages : -1)
}

async function overlay(sources: PdfSource[], mode: "overlay" | "underlay", repeat: boolean, report: Report) {
  const [baseSource, layerSource] = sources
  const base = await openSource(baseSource)
  const layer = withContents(await openSource(layerSource))
  const upright = await PDFDocument.create()
  const total = base.getPageCount()
  const plan = overlayPlan(total, layer.getPageCount(), repeat)
  const flatLayers = new Map<number, { page: PDFPage; width: number; height: number }>()
  for (const [index, layerIndex] of plan.entries()) {
    if (layerIndex < 0) continue
    if (!flatLayers.has(layerIndex)) {
      // Lay the layer page flat (as it is displayed), so it can be placed upright on any base page.
      const visible = await embedVisible(upright, layer.getPage(layerIndex))
      const flat = upright.addPage([visible.width, visible.height])
      drawUpright(flat, visible, 0, 0, 1)
      await upright.flush()
      flatLayers.set(layerIndex, { page: flat, width: visible.width, height: visible.height })
    }
    const flat = flatLayers.get(layerIndex)!
    const embedded = await base.embedPage(flat.page)
    const page = base.getPage(index)
    const shown = displayedPage(page)
    // Fit the layer into the base page as displayed, centred. toPage maps the displayed corner into the page's
    // own coordinates and adds the page's turn, so the layer reads upright on screen.
    const scale = Math.min(shown.width / flat.width, shown.height / flat.height)
    const w = flat.width * scale
    const h = flat.height * scale
    const at = shown.toPage((shown.width - w) / 2, (shown.height - h) / 2)
    page.drawPage(embedded, { x: at.x, y: at.y, width: w, height: h, rotate: degrees(at.angle) })
    if (mode === "underlay") sendLastDrawingToBack(page)
    report("transforming", index + 1, total)
  }
  const suffix = mode === "underlay" ? "underlay" : "overlay"
  return pdfArtifact(await saveVerified(base, total, verifyFailure(`${suffix}ed`), report), `${outputBaseName(baseSource.file.name)}-${suffix}.pdf`, total, sources)
}

async function posterize(source: PdfSource, rows: number, columns: number, overlapMm: number, report: Report) {
  const document = withContents(await openSource(source))
  const output = await PDFDocument.create()
  const upright = await PDFDocument.create()
  const total = document.getPageCount()
  let made = 0
  for (const [index, page] of document.getPages().entries()) {
    // Lay the page flat first, so tiles are cut from what the reader sees.
    const visible = await embedVisible(upright, page)
    const flat = upright.addPage([visible.width, visible.height])
    drawUpright(flat, visible, 0, 0, 1)
    await upright.flush()
    const { width, height } = visible
    const tileWidth = width / columns
    const tileHeight = height / rows
    // The printed overlap, measured on the enlarged sheet, in the page's own units.
    const overlap = (overlapMm * MM) / Math.max(columns, rows)
    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        const left = Math.max(0, column * tileWidth - overlap)
        const right = Math.min(width, (column + 1) * tileWidth + overlap)
        const top = Math.min(height, height - row * tileHeight + overlap)
        const bottom = Math.max(0, height - (row + 1) * tileHeight - overlap)
        const tile = await output.embedPage(flat, { left, bottom, right, top })
        const sheet = output.addPage([width, height])
        const scale = Math.min(width / (right - left), height / (top - bottom))
        const w = (right - left) * scale
        const h = (top - bottom) * scale
        sheet.drawPage(tile, { x: (width - w) / 2, y: (height - h) / 2, width: w, height: h })
        made += 1
      }
    }
    report("transforming", index + 1, total)
  }
  restoreStructure(output, [{ structure: detachStructure(document), indices: [], pages: [] }], { outline: "none" })
  return pdfArtifact(await saveVerified(output, made, verifyFailure("posterized"), report), `${outputBaseName(source.file.name)}-poster-${rows}x${columns}.pdf`, made, [source])
}

const labelStyles: Record<Exclude<PageLabelStyle, "none">, string> = {
  decimal: "D", "roman-lower": "r", "roman-upper": "R", "letters-lower": "a", "letters-upper": "A",
}

/** The /PageLabels ranges in page order; page 1 always gets a range (plain numbers unless a rule says otherwise). */
export function labelRanges(rules: PageLabelRule[], pageCount: number) {
  const sorted = [...rules].sort((a, b) => a.fromPage - b.fromPage)
  for (const rule of sorted) if (rule.fromPage > pageCount) invalid(`A rule starts on page ${rule.fromPage}, but this PDF has ${plural(pageCount, "page")}.`)
  if (new Set(sorted.map((rule) => rule.fromPage)).size !== sorted.length) invalid("Two rules start on the same page. Keep one rule per starting page.")
  if (sorted[0]?.fromPage !== 1) sorted.unshift({ fromPage: 1, style: "decimal", prefix: "", start: 1 })
  return sorted
}

async function pageLabels(source: PdfSource, rules: PageLabelRule[], report: Report) {
  const document = await openSource(source)
  const total = document.getPageCount()
  const nums: (PDFNumber | PDFDict)[] = []
  for (const rule of labelRanges(rules, total)) {
    const entry = document.context.obj({}) as PDFDict
    if (rule.style !== "none") entry.set(PDFName.of("S"), PDFName.of(labelStyles[rule.style]))
    // A hex text string is UTF-16 when needed, so a prefix in any language reads back as typed.
    if (rule.prefix) entry.set(PDFName.of("P"), PDFHexString.fromText(rule.prefix))
    if (rule.start !== 1) entry.set(PDFName.of("St"), PDFNumber.of(rule.start))
    nums.push(PDFNumber.of(rule.fromPage - 1), entry)
  }
  document.catalog.set(PDFName.of("PageLabels"), document.context.obj({ Nums: nums }))
  report("transforming", 1, 1)
  return pdfArtifact(await saveVerified(document, total, verifyFailure("labelled"), report), `${outputBaseName(source.file.name)}-labelled.pdf`, total, [source])
}

export function runPageExtras(request: PageExtrasRequest, report: Report): Promise<PdfArtifact> {
  const [source] = request.sources
  switch (request.operation) {
    case "pdf.background": return background(source, request.color, request.pages, report)
    case "pdf.duplex-collate": return duplexCollate(source, request.backsReversed, report)
    case "pdf.combine-one-page": return combineOnePage(source, request.direction, request.gapMm, request.separator, report)
    case "pdf.fit-page-size": return fitPageSize(source, request.size, request.orientation, request.fit, request.background, report)
    case "pdf.rotate-angle": return rotateAngle(source, request.angle, request.pages, report)
    case "pdf.overlay": return overlay(request.sources, request.mode, request.repeat, report)
    case "pdf.posterize": return posterize(source, request.rows, request.columns, request.overlapMm, report)
    case "pdf.page-labels": return pageLabels(source, request.rules, report)
  }
}
