import type JSZipType from "jszip"
import { PDFDocument, PDFName } from "pdf-lib"

import { DocumentJobError, type DocumentArtifact, type PdfArtifact, type PdfJobRequest, type PdfProgress, type PdfSource } from "../contracts.ts"
import { openSource, outputBaseName, saveVerified } from "./pdf-lib-adapter.ts"
import { compressPdf } from "./pdf-lib-compress.ts"

type Report = (stage: PdfProgress["stage"], completed?: number, total?: number) => void
type PageToolRequest = Exclude<PdfJobRequest, { operation: "pdf.inspect" | "pdf.merge" | "pdf.rotate" | "pdf.prepare-filing" | "pdf.from-images" | "pdf.unlock" | "pdf.protect" | "pdf.scrub-text" | "pdf.extract-images" | "pdf.stamp-text" | "pdf.flatten" | "pdf.remove-annotations" | "pdf.repair" | "pdf.from-text" | "pdf.read-metadata" | "pdf.set-metadata" | "pdf.add-text-layer" }>

const a4: [number, number] = [595.28, 841.89]
const letter: [number, number] = [612, 792]

function invalid(message: string): never {
  throw new DocumentJobError("INVALID_REQUEST", message)
}

/** Parses "1-3, 5, 9-7" into zero-based groups; reversed ranges stay reversed. */
export function parsePageGroups(value: string, pageCount: number) {
  const input = value.trim()
  if (!input) invalid("Enter a page range, such as 1-3, 5, 8-10.")

  return input.split(",").map((rawGroup) => {
    const group = rawGroup.trim()
    const range = group.match(/^(\d+)\s*-\s*(\d+)$/)
    const single = group.match(/^\d+$/)
    let pages: number[]

    if (range) {
      const start = Number(range[1])
      const end = Number(range[2])
      const step = start <= end ? 1 : -1
      pages = Array.from({ length: Math.abs(end - start) + 1 }, (_, index) => start + index * step)
    } else if (single) {
      pages = [Number(group)]
    } else {
      invalid(`“${group}” is not a valid page or range.`)
    }

    if (pages.some((page) => page < 1 || page > pageCount)) invalid(`Page selection must stay between 1 and ${pageCount}.`)
    return pages.map((page) => page - 1)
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
  const name = outputBaseName(source.file.name)
  const outputs: { fileName: string; bytes: Uint8Array; pages: number }[] = []

  for (let index = 0; index < groups.length; index += 1) {
    const output = await PDFDocument.create()
    const copied = await output.copyPages(document, groups[index])
    copied.forEach((page) => output.addPage(page))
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

  const output = await PDFDocument.create()
  const maxPages = Math.max(firstIndices.length, secondIndices.length)
  for (let index = 0; index < maxPages; index += 1) {
    if (firstIndices[index] !== undefined) output.addPage((await output.copyPages(first, [firstIndices[index]]))[0])
    if (secondIndices[index] !== undefined) output.addPage((await output.copyPages(second, [secondIndices[index]]))[0])
    report("transforming", index + 1, maxPages)
  }
  const pages = output.getPageCount()
  return pdfArtifact(await saveVerified(output, pages, verifyFailure("mixed"), report), "alternated-mix.pdf", pages, sources)
}

async function pagesPerSheet(source: PdfSource, perSheet: 2 | 4, report: Report) {
  const document = withContents(await openSource(source))
  const output = await PDFDocument.create()
  const columns = perSheet === 4 ? 2 : 1
  const rows = 2
  const gutter = 16
  const cellWidth = (a4[0] - gutter * (columns + 1)) / columns
  const cellHeight = (a4[1] - gutter * (rows + 1)) / rows
  const total = document.getPageCount()

  for (let start = 0; start < total; start += perSheet) {
    const outputPage = output.addPage(a4)
    const batch = document.getPages().slice(start, start + perSheet)
    const embedded = await output.embedPages(batch)

    embedded.forEach((page, index) => {
      const column = index % columns
      const row = Math.floor(index / columns)
      const scale = Math.min(cellWidth / page.width, cellHeight / page.height)
      const width = page.width * scale
      const height = page.height * scale
      const x = gutter + column * (cellWidth + gutter) + (cellWidth - width) / 2
      const y = a4[1] - gutter - (row + 1) * cellHeight - row * gutter + (cellHeight - height) / 2
      outputPage.drawPage(page, { x, y, width, height })
    })
    report("transforming", start + batch.length, total)
  }

  const sheets = output.getPageCount()
  return pdfArtifact(await saveVerified(output, sheets, verifyFailure("combined"), report), `${outputBaseName(source.file.name)}-${perSheet}-up.pdf`, sheets, [source])
}

async function flip(source: PdfSource, direction: "horizontal" | "vertical", report: Report) {
  const document = withContents(await openSource(source))
  const output = await PDFDocument.create()
  const total = document.getPageCount()

  for (let index = 0; index < total; index += 1) {
    const sourcePage = document.getPage(index)
    const embedded = await output.embedPage(sourcePage)
    const { width, height } = sourcePage.getSize()
    const page = output.addPage([width, height])
    page.drawPage(embedded, direction === "horizontal"
      ? { x: width, y: 0, xScale: -1, yScale: 1 }
      : { x: 0, y: height, xScale: 1, yScale: -1 })
    report("transforming", index + 1, total)
  }

  return pdfArtifact(await saveVerified(output, total, verifyFailure("flipped"), report), `${outputBaseName(source.file.name)}-${direction}-flip.pdf`, total, [source])
}

async function organize(source: PdfSource, order: string, report: Report, suffix = "organized") {
  const document = await openSource(source)
  const indices = parsePageGroups(order, document.getPageCount()).flat()
  if (!indices.length) invalid("Keep at least one page in the output.")
  const output = await PDFDocument.create()
  const copied = await output.copyPages(document, indices)
  copied.forEach((page) => output.addPage(page))
  report("transforming", indices.length, indices.length)
  return pdfArtifact(await saveVerified(output, indices.length, verifyFailure(suffix), report), `${outputBaseName(source.file.name)}-${suffix}.pdf`, indices.length, [source])
}

/** Removes pages in place, so forms, links and bookmarks on the remaining pages are kept. */
async function deletePages(source: PdfSource, pages: string, report: Report) {
  const document = await openSource(source)
  const total = document.getPageCount()
  const removed = [...new Set(parsePageGroups(pages, total).flat())].sort((first, second) => second - first)
  if (removed.length >= total) invalid("That would delete every page. Keep at least one.")
  removed.forEach((index) => document.removePage(index))
  report("transforming", removed.length, removed.length)
  const left = total - removed.length
  return pdfArtifact(await saveVerified(document, left, verifyFailure("trimmed"), report), `${outputBaseName(source.file.name)}-trimmed.pdf`, left, [source])
}

async function reverse(source: PdfSource, report: Report) {
  const document = await openSource(source)
  const total = document.getPageCount()
  return organize(source, `${total}-1`, report, "reversed")
}

async function crop(source: PdfSource, marginMm: number, pageSize: "original" | "a4" | "letter", report: Report) {
  const document = withContents(await openSource(source))
  const output = await PDFDocument.create()
  const margin = marginMm * 2.83465
  const total = document.getPageCount()

  for (let index = 0; index < total; index += 1) {
    const sourcePage = document.getPage(index)
    const { width, height } = sourcePage.getSize()
    if (margin * 2 >= width || margin * 2 >= height) invalid("The crop margin is larger than one or more pages.")
    const croppedWidth = width - margin * 2
    const croppedHeight = height - margin * 2
    const embedded = await output.embedPage(sourcePage, { left: margin, bottom: margin, right: width - margin, top: height - margin })
    const outputSize: [number, number] = pageSize === "a4" ? a4 : pageSize === "letter" ? letter : [croppedWidth, croppedHeight]
    const page = output.addPage(outputSize)
    const scale = Math.min(outputSize[0] / croppedWidth, outputSize[1] / croppedHeight)
    const drawnWidth = croppedWidth * scale
    const drawnHeight = croppedHeight * scale
    page.drawPage(embedded, {
      x: (outputSize[0] - drawnWidth) / 2,
      y: (outputSize[1] - drawnHeight) / 2,
      width: drawnWidth,
      height: drawnHeight,
    })
    report("transforming", index + 1, total)
  }

  return pdfArtifact(await saveVerified(output, total, verifyFailure("resized"), report), `${outputBaseName(source.file.name)}-resized.pdf`, total, [source])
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
      for (let pageIndex = 0; pageIndex < document.getPageCount(); pageIndex += 1) {
        const output = await PDFDocument.create()
        output.addPage((await output.copyPages(document, [pageIndex]))[0])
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
    case "pdf.pages-per-sheet": return pagesPerSheet(source, request.perSheet, report)
    case "pdf.flip": return flip(source, request.direction, report)
    case "pdf.organize": return organize(source, request.order, report)
    case "pdf.extract-pages": return organize(source, request.pages, report, "extracted")
    case "pdf.delete-pages": return deletePages(source, request.pages, report)
    case "pdf.reverse": return reverse(source, report)
    case "pdf.crop": return crop(source, request.marginMm, request.pageSize, report)
    case "pdf.zip": return packageZip(request.sources, request.mode, report)
  }
}
