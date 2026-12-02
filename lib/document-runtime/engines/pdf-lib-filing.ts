import { PDFDocument, StandardFonts, rgb } from "pdf-lib"

import { DocumentJobError, type CompressionStats, type FilingArtifact, type FilingLabel, type PdfJobRequest, type PdfProgress, type PdfSource } from "../contracts.ts"
import { parsePageSelection } from "../page-ranges.ts"
import { noPauses, openSource, outputBaseName, readOptions } from "./pdf-lib-adapter.ts"
import { COMPRESSION_PRESETS, LADDER, browserImageCodec, fitToBytes, measureImages, type ImageCodec } from "./pdf-lib-compress.ts"

type Report = (stage: PdfProgress["stage"], completed?: number, total?: number) => void
type FilingRequest = Extract<PdfJobRequest, { operation: "pdf.prepare-filing" }>

function invalid(message: string): never {
  throw new DocumentJobError("INVALID_REQUEST", message)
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
  return document.save({ useObjectStreams: true, updateFieldAppearances: false, ...noPauses })
}

type Part = { pages: number[]; bytes: Uint8Array }

const noCodec = "This browser can’t compress images here. Turn image compression off, or try an up-to-date browser."

const savePages = async (document: PDFDocument, pages: number[]) => saveFiling(await selectPages(document, pages))

/** Halves page groups until each part fits the byte cap; a single page that cannot fit stays visible as oversized. */
async function planParts(document: PDFDocument, request: FilingRequest): Promise<Part[]> {
  const pending: number[][] = [document.getPageIndices()]
  const parts: Part[] = []
  while (pending.length) {
    const pages = pending.shift()!
    const bytes = await savePages(document, pages)
    if (request.splitOversized && bytes.byteLength > request.maxBytes && pages.length > 1) {
      const middle = Math.ceil(pages.length / 2)
      pending.unshift(pages.slice(0, middle), pages.slice(middle))
    } else {
      parts.push({ pages, bytes })
    }
  }
  return parts
}

/** Plans parts with every image at the floor, so there are as few as possible, then gives each part the mildest rung that fits it. */
async function fitParts(document: PDFDocument, request: FilingRequest, codec: ImageCodec | null, report: Report): Promise<{ parts: Part[]; stats: CompressionStats }> {
  const pages = document.getPageIndices()
  const whole = await savePages(document, pages)
  // Already within the cap: skip decoding every image for a search that would pick the original anyway.
  if (whole.byteLength <= request.maxBytes) return { parts: [{ pages, bytes: whole }], stats: { images: 0, recompressed: 0 } }
  if (!codec) throw new DocumentJobError("WORKER_UNAVAILABLE", noCodec)
  const ladder = await measureImages(document, LADDER, codec, report)
  ladder.apply(ladder.steps)
  report("saving")
  const parts: Part[] = []
  let strongest = 0
  for (const planned of await planParts(document, request)) {
    const fit = await fitToBytes(ladder, request.maxBytes, () => savePages(document, planned.pages))
    strongest = Math.max(strongest, fit.step)
    parts.push({ pages: planned.pages, bytes: fit.bytes })
  }
  return { parts, stats: ladder.apply(strongest) }
}

async function toArtifacts(parts: Part[], request: FilingRequest, baseName: string, sources: PdfSource[], report: Report): Promise<FilingArtifact[]> {
  report("validating")
  for (const part of parts) {
    try {
      if ((await PDFDocument.load(part.bytes, readOptions)).getPageCount() !== part.pages.length) throw new Error("Unexpected page count")
    } catch {
      throw new DocumentJobError("INVALID_OUTPUT", "A prepared filing PDF could not be verified. Your source files are unchanged; please try again.")
    }
  }

  return parts.map((part, index) => ({
    blob: new Blob([new Uint8Array(part.bytes)], { type: "application/pdf" }),
    fileName: `${baseName}${parts.length > 1 ? `-part-${index + 1}` : "-prepared"}.pdf`,
    pageCount: part.pages.length,
    sourceIds: sources.map((source) => source.id),
    withinLimit: part.bytes.byteLength <= request.maxBytes,
    firstPage: part.pages[0] + 1,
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
  if ((level === "balanced" || level === "strong") && !codec) throw new DocumentJobError("WORKER_UNAVAILABLE", noCodec)
  const compression: CompressionStats = { images: 0, recompressed: 0 }
  const tally = (stats: CompressionStats) => {
    compression.images += stats.images
    compression.recompressed += stats.recompressed
    if (stats.quality !== undefined && (compression.quality === undefined || stats.quality < compression.quality)) {
      compression.quality = stats.quality
      compression.maxDimension = stats.maxDimension
    }
  }
  const file = async (document: PDFDocument, baseName: string, fileSources: PdfSource[], fileReport: Report) => {
    if (level === "fit") {
      const { parts, stats } = await fitParts(document, request, codec, fileReport)
      tally(stats)
      return toArtifacts(parts, request, baseName, fileSources, fileReport)
    }
    if (level !== "lossless") tally((await measureImages(document, [COMPRESSION_PRESETS[level]], codec!)).apply(1))
    fileReport("saving")
    return toArtifacts(await planParts(document, request), request, baseName, fileSources, fileReport)
  }

  if (request.mode === "batch") {
    const artifacts: FilingArtifact[] = []
    for (let index = 0; index < sources.length; index += 1) {
      const document = await openSource(sources[index])
      if (request.addPageNumbers) await addPageNumbers(document)
      artifacts.push(...await file(document, outputBaseName(sources[index].file.name), [sources[index]], () => {}))
      report("transforming", index + 1, sources.length)
    }
    return { artifacts, labelledPages: 0, compression }
  }

  const combined = await combine(sources, report)
  if (request.mode === "single") {
    const document = await selectPages(combined, parsePageSelection(request.pageRange, combined.getPageCount()))
    if (request.addPageNumbers) await addPageNumbers(document)
    const baseName = sources.length > 1 ? "gst-filing-set" : outputBaseName(sources[0].file.name)
    return { artifacts: await file(document, baseName, sources, report), labelledPages: 0, compression }
  }

  report("transforming")
  const labelledPages = await addLabels(combined, request.labels, request.labelPosition)
  if (request.addPageNumbers) await addPageNumbers(combined)
  return { artifacts: await file(combined, "gst-annexures", sources, report), labelledPages, compression }
}
