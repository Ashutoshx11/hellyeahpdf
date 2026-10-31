import { PDFDocument, StandardFonts, rgb } from "pdf-lib"

import { DocumentJobError, type FilingArtifact, type FilingLabel, type PdfJobRequest, type PdfProgress, type PdfSource } from "../contracts.ts"
import { openSource, outputBaseName } from "./pdf-lib-adapter.ts"
import { browserImageCodec, recompressImages, type CompressionStats, type ImageCodec } from "./pdf-lib-compress.ts"

type Report = (stage: PdfProgress["stage"], completed?: number, total?: number) => void
type FilingRequest = Extract<PdfJobRequest, { operation: "pdf.prepare-filing" }>

function invalid(message: string): never {
  throw new DocumentJobError("INVALID_REQUEST", message)
}

/** Filing selections: empty or "all" keeps every page; repeated pages are kept once, in first-mentioned order. */
export function parsePageSelection(value: string, pageCount: number) {
  const input = value.trim()
  if (!input || input.toLowerCase() === "all") return Array.from({ length: pageCount }, (_, index) => index)

  const pages: number[] = []
  for (const rawPart of input.split(",")) {
    const part = rawPart.trim()
    const range = part.match(/^(\d+)\s*-\s*(\d+)$/)
    const single = part.match(/^\d+$/)
    if (!range && !single) invalid(`“${part}” is not a valid page or range.`)
    const start = range ? Number(range[1]) : Number(part)
    const end = range ? Number(range[2]) : start
    const step = start <= end ? 1 : -1
    for (let page = start; step > 0 ? page <= end : page >= end; page += step) {
      if (page < 1 || page > pageCount) invalid(`Page selection must stay between 1 and ${pageCount}.`)
      if (!pages.includes(page - 1)) pages.push(page - 1)
    }
  }
  if (!pages.length) invalid("Keep at least one page in the filing set.")
  return pages
}

async function combine(sources: PdfSource[], report: Report) {
  const output = await PDFDocument.create()
  report("merging", 0, sources.length)
  for (let index = 0; index < sources.length; index += 1) {
    const source = await openSource(sources[index])
    const pages = await output.copyPages(source, source.getPageIndices())
    pages.forEach((page) => output.addPage(page))
    report("merging", index + 1, sources.length)
  }
  return output
}

async function selectPages(source: PDFDocument, indices: number[]) {
  const output = await PDFDocument.create()
  const pages = await output.copyPages(source, indices)
  pages.forEach((page) => output.addPage(page))
  return output
}

async function addPageNumbers(document: PDFDocument) {
  const font = await document.embedFont(StandardFonts.Helvetica)
  document.getPages().forEach((page, index) => {
    const label = `${index + 1} / ${document.getPageCount()}`
    const size = 8
    const width = font.widthOfTextAtSize(label, size)
    page.drawText(label, { x: page.getWidth() - width - 18, y: 12, size, font, color: rgb(0.42, 0.42, 0.46) })
  })
}

async function addLabels(document: PDFDocument, labels: FilingLabel[], position: FilingRequest["labelPosition"]) {
  const active = labels.filter((item) => item.label.trim() && item.pages.trim())
  if (!active.length) invalid("Add at least one annexure label and page range.")
  const font = await document.embedFont(StandardFonts.HelveticaBold)
  const touched = new Set<number>()

  for (const item of active) {
    const label = item.label.trim().toUpperCase()
    try {
      font.encodeText(label)
    } catch {
      invalid(`“${item.label.trim()}” uses characters the label font cannot print. Use English letters, numbers and basic punctuation.`)
    }
    for (const pageIndex of parsePageSelection(item.pages, document.getPageCount())) {
      const page = document.getPage(pageIndex)
      const fontSize = 9
      const horizontalPadding = 8
      const boxWidth = font.widthOfTextAtSize(label, fontSize) + horizontalPadding * 2
      const boxHeight = 22
      const x = position === "top-left" ? 18 : page.getWidth() - boxWidth - 18
      const y = page.getHeight() - boxHeight - 18
      page.drawRectangle({ x, y, width: boxWidth, height: boxHeight, color: rgb(1, 0.82, 0.15), borderColor: rgb(0.16, 0.16, 0.16), borderWidth: 0.75, opacity: 0.96 })
      page.drawText(label, { x: x + horizontalPadding, y: y + 7, size: fontSize, font, color: rgb(0.08, 0.08, 0.08) })
      touched.add(pageIndex)
    }
  }
  return touched.size
}

async function saveFiling(document: PDFDocument) {
  document.setProducer("Hell Yeah PDF · GST Filing Prep")
  document.setModificationDate(new Date())
  return document.save({ useObjectStreams: true, updateFieldAppearances: false })
}

/** Halves page groups until each part fits the byte cap; a single page that cannot fit stays visible as oversized. */
async function splitToLimit(document: PDFDocument, request: FilingRequest, baseName: string, sources: PdfSource[], report: Report): Promise<FilingArtifact[]> {
  const pending: number[][] = [document.getPageIndices()]
  const parts: Array<{ bytes: Uint8Array; pageCount: number }> = []

  report("saving")
  while (pending.length) {
    const indices = pending.shift()!
    const bytes = await saveFiling(await selectPages(document, indices))
    if (request.splitOversized && bytes.byteLength > request.maxBytes && indices.length > 1) {
      const middle = Math.ceil(indices.length / 2)
      pending.unshift(indices.slice(0, middle), indices.slice(middle))
    } else {
      parts.push({ bytes, pageCount: indices.length })
    }
  }

  report("validating")
  for (const part of parts) {
    try {
      if ((await PDFDocument.load(part.bytes, { updateMetadata: false })).getPageCount() !== part.pageCount) throw new Error("Unexpected page count")
    } catch {
      throw new DocumentJobError("INVALID_OUTPUT", "A prepared filing PDF could not be verified. Your source files are unchanged; please try again.")
    }
  }

  return parts.map((part, index) => ({
    blob: new Blob([new Uint8Array(part.bytes)], { type: "application/pdf" }),
    fileName: `${baseName}${parts.length > 1 ? `-part-${index + 1}` : "-prepared"}.pdf`,
    pageCount: part.pageCount,
    sourceIds: sources.map((source) => source.id),
    withinLimit: part.bytes.byteLength <= request.maxBytes,
  }))
}

type FilingResult = { artifacts: FilingArtifact[]; labelledPages: number; compression: CompressionStats }

/**
 * Composes the shared steps in the order the architecture plan sets out:
 * select/merge → label → number → compress images (optional) → split to the byte cap.
 */
export async function prepareFiling(request: FilingRequest, report: Report, codec: ImageCodec | null = browserImageCodec()): Promise<FilingResult> {
  const { sources } = request
  const level = request.compression ?? "lossless"
  if (level !== "lossless" && !codec) {
    throw new DocumentJobError("WORKER_UNAVAILABLE", "This browser can’t compress images here. Turn image compression off, or try an up-to-date browser.")
  }
  const compression: CompressionStats = { images: 0, recompressed: 0 }
  const shrink = async (document: PDFDocument) => {
    if (level === "lossless") return
    const stats = await recompressImages(document, level, codec!)
    compression.images += stats.images
    compression.recompressed += stats.recompressed
  }

  if (request.mode === "batch") {
    const artifacts: FilingArtifact[] = []
    for (let index = 0; index < sources.length; index += 1) {
      const document = await openSource(sources[index])
      if (request.addPageNumbers) await addPageNumbers(document)
      await shrink(document)
      artifacts.push(...await splitToLimit(document, request, outputBaseName(sources[index].file.name), [sources[index]], () => {}))
      report("transforming", index + 1, sources.length)
    }
    return { artifacts, labelledPages: 0, compression }
  }

  const combined = await combine(sources, report)
  if (request.mode === "single") {
    const document = await selectPages(combined, parsePageSelection(request.pageRange, combined.getPageCount()))
    if (request.addPageNumbers) await addPageNumbers(document)
    await shrink(document)
    const baseName = sources.length > 1 ? "gst-filing-set" : outputBaseName(sources[0].file.name)
    return { artifacts: await splitToLimit(document, request, baseName, sources, report), labelledPages: 0, compression }
  }

  report("transforming")
  const labelledPages = await addLabels(combined, request.labels, request.labelPosition)
  if (request.addPageNumbers) await addPageNumbers(combined)
  await shrink(combined)
  return { artifacts: await splitToLimit(combined, request, "gst-annexures", sources, report), labelledPages, compression }
}
