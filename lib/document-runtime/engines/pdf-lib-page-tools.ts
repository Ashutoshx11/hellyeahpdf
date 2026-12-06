import type JSZipType from "jszip"
import { PDFDocument, PDFName, degrees, rgb, type PDFEmbeddedPage, type PDFPage } from "pdf-lib"

import { DocumentJobError, type DocumentArtifact, type PagesPerSheet, type PdfArtifact, type PdfJobRequest, type PdfProgress, type PdfSource, type SheetSize } from "../contracts.ts"
import { displayedPage, dropUnreachable, pageTurn, openSource, outputBaseName, saveVerified } from "./pdf-lib-adapter.ts"
import { detachRemovedPages, detachStructure, restoreStructure, type RestoreOptions, type SourceStructure } from "./pdf-lib-structure.ts"
import { compressPdf } from "./pdf-lib-compress.ts"
import type { PageExtrasRequest } from "./pdf-lib-page-extras.ts"
import { parseRangePart, rangeParts } from "../page-ranges.ts"

type Report = (stage: PdfProgress["stage"], completed?: number, total?: number) => void
type PageToolRequest = Exclude<PdfJobRequest, { operation: "pdf.inspect" | "pdf.merge" | "pdf.rotate" | "pdf.prepare-filing" | "pdf.from-images" | "pdf.unlock" | "pdf.protect" | "pdf.scrub-text" | "pdf.extract-images" | "pdf.stamp-text" | "pdf.flatten" | "pdf.remove-annotations" | "pdf.repair" | "pdf.from-text" | "pdf.read-metadata" | "pdf.set-metadata" | "pdf.add-text-layer" | "pdf.recolor" | "pdf.mark-changes" | "pdf.place-images" | PageExtrasRequest["operation"] }>

const a4: [number, number] = [595.28, 841.89]
const letter: [number, number] = [612, 792]

function invalid(message: string): never {
  throw new DocumentJobError("INVALID_REQUEST", message)
}

/** Parses "1-3, 5, 9-7, 12-" into zero-based groups; reversed ranges stay reversed and "12-" runs to the end. */
export function parsePageGroups(value: string, pageCount: number) {
  const input = value.trim()
  if (!input) invalid("Enter a page range, such as 1-3, 5, 8-10.")

  const groups = rangeParts(input)
  if (!groups.length) invalid("Enter a page range, such as 1-3, 5, 8-10.")
  return groups.map((group) => {
    const bounds = parseRangePart(group, pageCount)
    if (!bounds) invalid(`“${group}” is not a valid page or range.`)
    const [start, end] = bounds
    if (start < 1 || end < 1 || start > pageCount || end > pageCount) invalid(`Page selection must stay between 1 and ${pageCount}.`)
    const step = start <= end ? 1 : -1
    return Array.from({ length: Math.abs(end - start) + 1 }, (_, index) => start + index * step - 1)
  })
}

/**
 * Blank pages (and pages that only hold form fields) have no content stream, which pdf-lib refuses to
 * embed. Give them an empty one so flip, crop and n-up treat them like any other page.
 */
function withContents(document: PDFDocument) {
  for (const page of document.getPages()) {
    if (!page.node.Contents()) page.node.set(PDFName.of("Contents"), document.context.register(document.context.flateStream("")))
  }
  return document
}

/**
 * Copies pages into `output` with their bookmarks, internal links, form fields and metadata, and nothing
 * else of the source: pages that weren't asked for don't ride along inside the new file.
 */
async function copyWithStructure(output: PDFDocument, structure: SourceStructure, indices: number[]) {
  const pages = await output.copyPages(structure.document, indices)
  pages.forEach((page) => output.addPage(page))
  restoreStructure(output, [{ structure, indices, pages }])
  dropUnreachable(output)
  return pages
}

/** For pages that were redrawn rather than copied: bookmarks go to the page showing them, plus the metadata. */
function carryOutline(output: PDFDocument, structure: SourceStructure, sheets: PDFPage[], options: RestoreOptions = { outline: "fit" }) {
  restoreStructure(output, [{ structure, indices: sheets.map((_, index) => index), pages: sheets }], { links: false, forms: false, ...options })
}

function pdfArtifact(bytes: Uint8Array, fileName: string, pageCount: number, sources: PdfSource[]): PdfArtifact {
  return { blob: new Blob([new Uint8Array(bytes)], { type: "application/pdf" }), fileName, pageCount, sourceIds: sources.map((source) => source.id) }
}

function verifyFailure(action: string) {
  return `The ${action} PDF could not be verified. Your original file is unchanged; please try again.`
}

async function createZip() {
  const { default: JSZip } = await import("jszip")
  return new JSZip()
}

/** Adds a file without overwriting an earlier entry that has the same name. */
function addUnique(zip: JSZipType, used: Set<string>, fileName: string, data: Uint8Array) {
  const dot = fileName.toLowerCase().endsWith(".pdf") ? fileName.length - 4 : fileName.length
  let name = fileName
  for (let copy = 2; used.has(name.toLowerCase()); copy += 1) name = `${fileName.slice(0, dot)}-${copy}${fileName.slice(dot)}`
  used.add(name.toLowerCase())
  zip.file(name, data)
}

async function zipArtifact(zip: JSZipType, fileName: string, fileCount: number, sources: PdfSource[], report: Report): Promise<DocumentArtifact> {
  let last = -1
  const blob = await zip.generateAsync(
    { type: "blob", mimeType: "application/zip", compression: "DEFLATE", compressionOptions: { level: 6 } },
    (metadata) => {
      const percent = Math.min(100, Math.round(metadata.percent))
      if (percent !== last) report("packaging", (last = percent), 100)
    },
  )
  return { blob, fileName, fileCount, sourceIds: sources.map((source) => source.id) }
}

async function split(source: PdfSource, mode: "every" | "ranges", ranges: string, report: Report) {
  const document = await openSource(source)
  const groups = mode === "every" ? document.getPageIndices().map((index) => [index]) : parsePageGroups(ranges, document.getPageCount())
  const structure = detachStructure(document)
  const name = outputBaseName(source.file.name)
  const outputs: { fileName: string; bytes: Uint8Array; pages: number }[] = []

  for (let index = 0; index < groups.length; index += 1) {
    const output = await PDFDocument.create()
    const copied = await copyWithStructure(output, structure, groups[index])
    const label = groups[index].map((page) => page + 1).join("-")
    outputs.push({ fileName: `${name}-pages-${label}.pdf`, bytes: await saveVerified(output, copied.length, verifyFailure("split")), pages: copied.length })
    report("transforming", index + 1, groups.length)
  }

  if (outputs.length === 1) return pdfArtifact(outputs[0].bytes, outputs[0].fileName, outputs[0].pages, [source])
  const zip = await createZip()
  const used = new Set<string>()
  outputs.forEach((output) => addUnique(zip, used, output.fileName, output.bytes))
  return zipArtifact(zip, `${name}-split.zip`, outputs.length, [source], report)
}

async function alternate(sources: PdfSource[], reverseSecond: boolean, report: Report) {
  const first = await openSource(sources[0])
  const second = await openSource(sources[1])
  const firstIndices = first.getPageIndices()
  const secondIndices = second.getPageIndices()
  if (reverseSecond) secondIndices.reverse()

  const firstStructure = detachStructure(first)
  const secondStructure = detachStructure(second)
  const output = await PDFDocument.create()
  // One copy call per document, so fonts and images shared by its pages are copied once.
  const firstPages = await output.copyPages(first, firstIndices)
  const secondPages = await output.copyPages(second, secondIndices)
  const maxPages = Math.max(firstPages.length, secondPages.length)
  for (let index = 0; index < maxPages; index += 1) {
    if (firstPages[index]) output.addPage(firstPages[index])
    if (secondPages[index]) output.addPage(secondPages[index])
    report("transforming", index + 1, maxPages)
  }
  restoreStructure(output, [{ structure: firstStructure, indices: firstIndices, pages: firstPages }, { structure: secondStructure, indices: secondIndices, pages: secondPages }])
  dropUnreachable(output)
  const pages = output.getPageCount()
  return pdfArtifact(await saveVerified(output, pages, verifyFailure("mixed"), report), "alternated-mix.pdf", pages, sources)
}

type Shown = { embedded: PDFEmbeddedPage; width: number; height: number; turn: number }
type Cell = { x: number; y: number; width: number; height: number }

const sheetSizes: Record<SheetSize, [number, number]> = { a4, letter }

/**
 * Embeds pages the way they are displayed: only what is inside each crop box, turned by its /Rotate.
 * One call for all pages, so fonts and images they share are copied into the output once.
 */
async function embedShown(output: PDFDocument, pages: PDFPage[]): Promise<Shown[]> {
  const boxes = pages.map((page) => page.getCropBox()).map((box) => ({ left: box.x, bottom: box.y, right: box.x + box.width, top: box.y + box.height }))
  const embedded = await output.embedPages(pages, boxes)
  return pages.map((page, index) => {
    const { width, height } = displayedPage(page)
    return { embedded: embedded[index], width, height, turn: pageTurn(page) }
  })
}

/** Draws a page scaled to fit and centred in the cell, the right way up. */
function drawFitted(sheet: PDFPage, shown: Shown, cell: Cell, border = false) {
  const scale = Math.min(cell.width / shown.width, cell.height / shown.height)
  const width = shown.width * scale
  const height = shown.height * scale
  const x = cell.x + (cell.width - width) / 2
  const y = cell.y + (cell.height - height) / 2
  // Turning the drawing about its corner moves it, so start from the corner that ends up bottom-left.
  const [originX, originY] = shown.turn === 90 ? [x, y + height] : shown.turn === 180 ? [x + width, y + height] : shown.turn === 270 ? [x + width, y] : [x, y]
  sheet.drawPage(shown.embedded, { x: originX, y: originY, width: shown.embedded.width * scale, height: shown.embedded.height * scale, rotate: degrees(-shown.turn) })
  if (border) sheet.drawRectangle({ x, y, width, height, borderColor: rgb(0.62, 0.62, 0.62), borderWidth: 0.5 })
}

const grids: Record<PagesPerSheet, [number, number]> = { 2: [2, 1], 4: [2, 2], 6: [3, 2], 9: [3, 3], 16: [4, 4] }

/** The sheet orientation and grid that show the pages largest, judged on the first page. */
function sheetLayout(perSheet: PagesPerSheet, size: [number, number], page: { width: number; height: number }) {
  const margin = 18
  const gutter = 10
  const [long, short] = grids[perSheet]
  let best: { sheet: [number, number]; columns: number; rows: number; cells: Cell[]; scale: number } | undefined
  for (const sheet of [size, [size[1], size[0]] as [number, number]]) {
    for (const [columns, rows] of [[long, short], [short, long]]) {
      const width = (sheet[0] - margin * 2 - gutter * (columns - 1)) / columns
      const height = (sheet[1] - margin * 2 - gutter * (rows - 1)) / rows
      const scale = Math.min(width / page.width, height / page.height)
      if (best && scale <= best.scale + 1e-6) continue
      const cells = Array.from({ length: columns * rows }, (_, index) => ({
        x: margin + (index % columns) * (width + gutter),
        y: sheet[1] - margin - (Math.floor(index / columns) + 1) * height - Math.floor(index / columns) * gutter,
        width,
        height,
      }))
      best = { sheet, columns, rows, cells, scale }
    }
  }
  return best!
}

async function pagesPerSheet(source: PdfSource, perSheet: PagesPerSheet, sheetSize: SheetSize, border: boolean, report: Report) {
  const document = withContents(await openSource(source))
  const output = await PDFDocument.create()
  const pages = document.getPages()
  const layout = sheetLayout(perSheet, sheetSizes[sheetSize], displayedPage(pages[0]))
  const shown = await embedShown(output, pages)
  const sheetOf: PDFPage[] = []

  for (let start = 0; start < pages.length; start += perSheet) {
    const sheet = output.addPage(layout.sheet)
    const batch = shown.slice(start, start + perSheet)
    batch.forEach((page, index) => { drawFitted(sheet, page, layout.cells[index], border); sheetOf.push(sheet) })
    report("transforming", start + batch.length, pages.length)
  }
  carryOutline(output, detachStructure(document), sheetOf)

  const sheets = output.getPageCount()
  return pdfArtifact(await saveVerified(output, sheets, verifyFailure("combined"), report), `${outputBaseName(source.file.name)}-${perSheet}-up.pdf`, sheets, [source])
}

/**
 * Which pages go on each side of each folded sheet, as [left, right] page indexes; indexes past the
 * end are blank. Printed double-sided (flip on the short edge), folded and stapled, it reads in order.
 */
export function bookletOrder(pageCount: number, binding: "left" | "right") {
  const padded = Math.ceil(pageCount / 4) * 4
  const sides: Array<[number, number]> = []
  for (let sheet = 0; sheet < padded / 4; sheet += 1) {
    sides.push([padded - 1 - sheet * 2, sheet * 2], [sheet * 2 + 1, padded - 2 - sheet * 2])
  }
  return binding === "left" ? sides : sides.map(([left, right]) => [right, left] as [number, number])
}

async function booklet(source: PdfSource, sheetSize: SheetSize, binding: "left" | "right", report: Report) {
  const document = withContents(await openSource(source))
  const output = await PDFDocument.create()
  const pages = document.getPages()
  const [short, long] = sheetSizes[sheetSize]
  const half = long / 2
  const margin = 18
  const sides = bookletOrder(pages.length, binding)
  const shown = await embedShown(output, pages)

  for (const [index, side] of sides.entries()) {
    const sheet = output.addPage([long, short])
    for (const [slot, pageIndex] of side.entries()) {
      if (pageIndex >= pages.length) continue
      drawFitted(sheet, shown[pageIndex], { x: slot * half + margin, y: margin, width: half - margin * 2, height: short - margin * 2 })
    }
    report("transforming", index + 1, sides.length)
  }

  // Bookmarks would point into imposed sheets that read out of order; keep just the title and author.
  carryOutline(output, detachStructure(document), [], { outline: "none" })
  return pdfArtifact(await saveVerified(output, sides.length, verifyFailure("booklet"), report), `${outputBaseName(source.file.name)}-booklet.pdf`, sides.length, [source])
}

/** Adds blank pages in place, each the size and orientation of the page before it (or after it, at the start). */
async function insertBlank(source: PdfSource, where: "start" | "end" | "after" | "every", pages: string, every: number, count: number, report: Report) {
  const document = await openSource(source)
  const total = document.getPageCount()
  // Positions are "after this many pages": 0 is before the first page.
  let positions: number[]
  if (where === "start") positions = [0]
  else if (where === "end") positions = [total]
  else if (where === "after") positions = [...new Set(parsePageGroups(pages, total).flat().map((index) => index + 1))]
  else {
    positions = Array.from({ length: Math.floor(total / every) }, (_, index) => (index + 1) * every)
    if (!positions.length) invalid(`This PDF has fewer than ${every} pages, so no blank pages would be added.`)
  }
  const added = positions.length * count
  if (total + added > 10_000) invalid("That would make more than 10,000 pages. Add fewer blank pages.")

  for (const position of positions.sort((first, second) => second - first)) {
    const { width, height } = displayedPage(document.getPage(Math.max(0, position - 1)))
    for (let copy = 0; copy < count; copy += 1) document.insertPage(position, [width, height])
  }
  withContents(document)
  report("transforming", added, added)
  return pdfArtifact(await saveVerified(document, total + added, verifyFailure("padded"), report), `${outputBaseName(source.file.name)}-with-blanks.pdf`, total + added, [source])
}

/** Cuts every page in two (left then right, or top then bottom, as the page is shown) without redrawing it. */
async function splitHalves(source: PdfSource, cut: "vertical" | "horizontal", report: Report) {
  const document = await openSource(source)
  const output = await PDFDocument.create()
  const total = document.getPageCount()
  // Geometry is read before the structure is detached; both halves of a page keep its links and fields.
  const shownPages = document.getPages().map((page) => displayedPage(page))
  const structure = detachStructure(document)

  // One copy call for every page, so resources the pages share are copied once.
  const indices = document.getPageIndices().flatMap((index) => [index, index])
  const copies = await output.copyPages(document, indices)

  for (let index = 0; index < total; index += 1) {
    const { width, height, toPage } = shownPages[index]
    const halves: Cell[] = cut === "vertical"
      ? [{ x: 0, y: 0, width: width / 2, height }, { x: width / 2, y: 0, width: width / 2, height }]
      : [{ x: 0, y: height / 2, width, height: height / 2 }, { x: 0, y: 0, width, height: height / 2 }]
    copies.slice(index * 2, index * 2 + 2).forEach((page, copy) => {
      const half = halves[copy]
      const [first, second] = [toPage(half.x, half.y), toPage(half.x + half.width, half.y + half.height)]
      const [x, y] = [Math.min(first.x, second.x), Math.min(first.y, second.y)]
      const [boxWidth, boxHeight] = [Math.abs(first.x - second.x), Math.abs(first.y - second.y)]
      page.setMediaBox(x, y, boxWidth, boxHeight)
      page.setCropBox(x, y, boxWidth, boxHeight)
      for (const name of ["BleedBox", "TrimBox", "ArtBox"]) page.node.delete(PDFName.of(name))
      output.addPage(page)
    })
    report("transforming", index + 1, total)
  }
  restoreStructure(output, [{ structure, indices, pages: copies }])
  dropUnreachable(output)

  return pdfArtifact(await saveVerified(output, total * 2, verifyFailure("split"), report), `${outputBaseName(source.file.name)}-halves.pdf`, total * 2, [source])
}

/**
 * Mirrors each page as it is displayed. The visible area is redrawn on a page of the same size and
 * /Rotate, so a page stored sideways flips across the axis the reader sees. Links can't survive a mirror.
 */
async function flip(source: PdfSource, direction: "horizontal" | "vertical", report: Report) {
  const document = withContents(await openSource(source))
  const output = await PDFDocument.create()
  const pages = document.getPages()
  const shown = await embedShown(output, pages)

  pages.forEach((sourcePage, index) => {
    const { embedded, turn } = shown[index]
    const { width, height } = embedded
    const page = output.addPage([width, height])
    page.setRotation(degrees(turn))
    // On a page shown a quarter turn, the reader's left-right is the stored page's up-down.
    const acrossStoredWidth = (direction === "horizontal") === (turn === 0 || turn === 180)
    page.drawPage(embedded, acrossStoredWidth ? { x: width, y: 0, xScale: -1, yScale: 1 } : { x: 0, y: height, xScale: 1, yScale: -1 })
    report("transforming", index + 1, pages.length)
  })
  carryOutline(output, detachStructure(document), output.getPages())

  return pdfArtifact(await saveVerified(output, pages.length, verifyFailure("flipped"), report), `${outputBaseName(source.file.name)}-${direction}-flip.pdf`, pages.length, [source])
}

async function organize(source: PdfSource, order: string | ((total: number) => string), report: Report, suffix = "organized") {
  const document = await openSource(source)
  const total = document.getPageCount()
  const indices = parsePageGroups(typeof order === "function" ? order(total) : order, total).flat()
  if (!indices.length) invalid("Keep at least one page in the output.")
  const output = await PDFDocument.create()
  await copyWithStructure(output, detachStructure(document), indices)
  report("transforming", indices.length, indices.length)
  return pdfArtifact(await saveVerified(output, indices.length, verifyFailure(suffix), report), `${outputBaseName(source.file.name)}-${suffix}.pdf`, indices.length, [source])
}

/**
 * Removes pages in place, so forms, links and bookmarks on the remaining pages are kept. Bookmarks, links and
 * fields that pointed at a removed page go too, and so do the removed pages' contents: nothing of them is left in the file.
 */
async function deletePages(source: PdfSource, pages: string, report: Report) {
  const document = await openSource(source)
  const total = document.getPageCount()
  const removed = [...new Set(parsePageGroups(pages, total).flat())].sort((first, second) => second - first)
  if (removed.length >= total) invalid("That would delete every page. Keep at least one.")
  detachRemovedPages(document, new Set(removed))
  removed.forEach((index) => document.removePage(index))
  dropUnreachable(document)
  report("transforming", removed.length, removed.length)
  const left = total - removed.length
  return pdfArtifact(await saveVerified(document, left, verifyFailure("trimmed"), report), `${outputBaseName(source.file.name)}-trimmed.pdf`, left, [source])
}

function reverse(source: PdfSource, report: Report) {
  return organize(source, (total) => `${total}-1`, report, "reversed")
}

/**
 * Trims the same margin from every edge of each page as it is displayed. Ported from BentoPDF's crop:
 * the page boxes are changed in place, so text, links, form fields and bookmarks all stay. Fitting to
 * A4 or Letter then redraws the cropped pages, turned the way they were shown.
 */
async function crop(source: PdfSource, marginMm: number, pageSize: "original" | "a4" | "letter", report: Report) {
  const document = withContents(await openSource(source))
  const margin = marginMm * 2.83465
  const pages = document.getPages()

  pages.forEach((page, index) => {
    const { width, height, toPage } = displayedPage(page)
    if (margin * 2 >= width || margin * 2 >= height) invalid("The crop margin is larger than one or more pages.")
    const [first, second] = [toPage(margin, margin), toPage(width - margin, height - margin)]
    const [x, y] = [Math.min(first.x, second.x), Math.min(first.y, second.y)]
    const [boxWidth, boxHeight] = [Math.abs(first.x - second.x), Math.abs(first.y - second.y)]
    page.setMediaBox(x, y, boxWidth, boxHeight)
    page.setCropBox(x, y, boxWidth, boxHeight)
    for (const name of ["BleedBox", "TrimBox", "ArtBox"]) page.node.delete(PDFName.of(name))
    report("transforming", index + 1, pages.length)
  })

  if (pageSize === "original") {
    return pdfArtifact(await saveVerified(document, pages.length, verifyFailure("cropped"), report), `${outputBaseName(source.file.name)}-cropped.pdf`, pages.length, [source])
  }

  const output = await PDFDocument.create()
  const [shortSide, longSide] = sheetSizes[pageSize]
  for (const shown of await embedShown(output, pages)) {
    // The paper turns to match the page, so a landscape page isn't shrunk onto portrait paper.
    const size: [number, number] = shown.width > shown.height ? [longSide, shortSide] : [shortSide, longSide]
    drawFitted(output.addPage(size), shown, { x: 0, y: 0, width: size[0], height: size[1] })
  }
  carryOutline(output, detachStructure(document), output.getPages())
  return pdfArtifact(await saveVerified(output, pages.length, verifyFailure("resized"), report), `${outputBaseName(source.file.name)}-resized.pdf`, pages.length, [source])
}

async function packageZip(sources: PdfSource[], mode: "originals" | "pages", report: Report) {
  const zip = await createZip()
  const used = new Set<string>()
  let fileCount = 0

  for (let index = 0; index < sources.length; index += 1) {
    const source = sources[index]
    if (mode === "originals") {
      // Opening proves each entry is a readable PDF before it is packaged unchanged.
      await openSource(source)
      addUnique(zip, used, source.file.name, new Uint8Array(await source.file.arrayBuffer()))
      fileCount += 1
    } else {
      const document = await openSource(source)
      const structure = detachStructure(document)
      for (let pageIndex = 0; pageIndex < document.getPageCount(); pageIndex += 1) {
        const output = await PDFDocument.create()
        await copyWithStructure(output, structure, [pageIndex])
        addUnique(zip, used, `${outputBaseName(source.file.name)}-page-${pageIndex + 1}.pdf`, await saveVerified(output, 1, verifyFailure("extracted")))
        fileCount += 1
      }
    }
    report("transforming", index + 1, sources.length)
  }

  return zipArtifact(zip, "hell-yeah-pdfs.zip", fileCount, sources, report)
}

export function runPageTool(request: PageToolRequest, report: Report): Promise<DocumentArtifact> {
  const [source] = request.sources
  switch (request.operation) {
    case "pdf.optimize": return compressPdf(source, request.level ?? "lossless", report)
    case "pdf.split": return split(source, request.mode, request.ranges, report)
    case "pdf.alternate": return alternate(request.sources, request.reverseSecond, report)
    case "pdf.pages-per-sheet": return pagesPerSheet(source, request.perSheet, request.sheet ?? "a4", request.border ?? false, report)
    case "pdf.booklet": return booklet(source, request.sheet, request.binding, report)
    case "pdf.insert-blank": return insertBlank(source, request.where, request.pages, request.every, request.count, report)
    case "pdf.split-halves": return splitHalves(source, request.cut, report)
    case "pdf.flip": return flip(source, request.direction, report)
    case "pdf.organize": return organize(source, request.order, report)
    case "pdf.extract-pages": return organize(source, request.pages, report, "extracted")
    case "pdf.delete-pages": return deletePages(source, request.pages, report)
    case "pdf.reverse": return reverse(source, report)
    case "pdf.crop": return crop(source, request.marginMm, request.pageSize, report)
    case "pdf.zip": return packageZip(request.sources, request.mode, report)
  }
}
