import type JSZipType from "jszip"
import { PDFDocument, StandardFonts, rgb } from "pdf-lib"

export type GstPrepMode = "single" | "batch" | "annexure"
export type GstPortalPreset = "scn" | "apl"

export type GstPrepInput = {
  id: string
  file: File
  bytes: Uint8Array
  pageCount: number
}

export type AnnexureMapping = {
  id: string
  label: string
  pages: string
}

export type GstPrepOptions = {
  portal: GstPortalPreset
  pageRange: string
  splitOversized: boolean
  addPageNumbers: boolean
  labelPosition: "top-left" | "top-right"
}

export type GstPrepOutput = {
  id: string
  blob: Blob
  fileName: string
  pageCount: number
  size: number
  withinLimit: boolean
  detail: string
}

export const GST_PORTAL_PRESETS: Record<GstPortalPreset, { label: string; fileLimit: number; maxBytes: number; helper: string }> = {
  scn: { label: "SCN reply", fileLimit: 4, maxBytes: 5 * 1024 * 1024, helper: "Up to 4 files · 5 MB each" },
  apl: { label: "Appeal", fileLimit: 5, maxBytes: 5 * 1024 * 1024, helper: "Up to 5 files · 5 MB each" },
}

function cleanName(fileName: string) {
  return fileName.replace(/\.pdf$/i, "").replace(/[^a-z0-9-_]+/gi, "-").replace(/^-|-$/g, "") || "gst-filing"
}

function pdfBlob(bytes: Uint8Array) {
  return new Blob([new Uint8Array(bytes)], { type: "application/pdf" })
}

export function parsePageSelection(value: string, pageCount: number) {
  const input = value.trim()
  if (!input || input.toLowerCase() === "all") return Array.from({ length: pageCount }, (_, index) => index)

  const pages: number[] = []
  for (const rawPart of input.split(",")) {
    const part = rawPart.trim()
    const range = part.match(/^(\d+)\s*-\s*(\d+)$/)
    const single = part.match(/^\d+$/)
    if (!range && !single) throw new Error(`“${part}” is not a valid page or range.`)
    const start = range ? Number(range[1]) : Number(part)
    const end = range ? Number(range[2]) : start
    const step = start <= end ? 1 : -1
    for (let page = start; step > 0 ? page <= end : page >= end; page += step) {
      if (page < 1 || page > pageCount) throw new Error(`Page selection must stay between 1 and ${pageCount}.`)
      if (!pages.includes(page - 1)) pages.push(page - 1)
    }
  }
  if (!pages.length) throw new Error("Keep at least one page in the filing set.")
  return pages
}

async function combineInputs(inputs: GstPrepInput[]) {
  const output = await PDFDocument.create()
  for (const input of inputs) {
    const source = await PDFDocument.load(input.bytes, { updateMetadata: false })
    const pages = await output.copyPages(source, source.getPageIndices())
    pages.forEach((page) => output.addPage(page))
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

async function saveDocument(document: PDFDocument) {
  document.setProducer("Hell Yeah PDF · GST Filing Prep")
  document.setModificationDate(new Date())
  return document.save({ useObjectStreams: true, updateFieldAppearances: false })
}

async function splitToLimit(document: PDFDocument, maximumBytes: number, baseName: string, forceSplit: boolean) {
  const allPages = document.getPageIndices()
  const pending: number[][] = [allPages]
  const parts: Array<{ bytes: Uint8Array; pageCount: number }> = []

  while (pending.length) {
    const indices = pending.shift()!
    const candidate = await selectPages(document, indices)
    const bytes = await saveDocument(candidate)
    if (forceSplit && bytes.byteLength > maximumBytes && indices.length > 1) {
      const middle = Math.ceil(indices.length / 2)
      pending.unshift(indices.slice(0, middle), indices.slice(middle))
    } else {
      parts.push({ bytes, pageCount: indices.length })
    }
  }

  return parts.map((part, index) => {
    const suffix = parts.length > 1 ? `-part-${index + 1}` : "-prepared"
    const blob = pdfBlob(part.bytes)
    return {
      id: crypto.randomUUID(),
      blob,
      fileName: `${baseName}${suffix}.pdf`,
      pageCount: part.pageCount,
      size: blob.size,
      withinLimit: blob.size <= maximumBytes,
      detail: blob.size <= maximumBytes ? "Ready for portal upload" : "Single page exceeds the selected portal limit",
    } satisfies GstPrepOutput
  })
}

async function prepareSingle(inputs: GstPrepInput[], options: GstPrepOptions, onProgress: (progress: number) => void) {
  const portal = GST_PORTAL_PRESETS[options.portal]
  onProgress(14)
  const combined = await combineInputs(inputs)
  const chosen = parsePageSelection(options.pageRange, combined.getPageCount())
  const document = await selectPages(combined, chosen)
  if (options.addPageNumbers) await addPageNumbers(document)
  onProgress(58)
  return splitToLimit(document, portal.maxBytes, inputs.length > 1 ? "gst-filing-set" : cleanName(inputs[0].file.name), options.splitOversized)
}

async function prepareBatch(inputs: GstPrepInput[], options: GstPrepOptions, onProgress: (progress: number) => void) {
  const portal = GST_PORTAL_PRESETS[options.portal]
  const outputs: GstPrepOutput[] = []
  for (let index = 0; index < inputs.length; index += 1) {
    const source = await PDFDocument.load(inputs[index].bytes, { updateMetadata: false })
    if (options.addPageNumbers) await addPageNumbers(source)
    outputs.push(...await splitToLimit(source, portal.maxBytes, cleanName(inputs[index].file.name), options.splitOversized))
    onProgress(12 + Math.round(((index + 1) / inputs.length) * 80))
  }
  return outputs
}

async function prepareAnnexures(inputs: GstPrepInput[], options: GstPrepOptions, mappings: AnnexureMapping[], onProgress: (progress: number) => void) {
  const portal = GST_PORTAL_PRESETS[options.portal]
  const document = await combineInputs(inputs)
  const activeMappings = mappings.filter((mapping) => mapping.label.trim() && mapping.pages.trim())
  if (!activeMappings.length) throw new Error("Add at least one annexure label and page range.")
  const font = await document.embedFont(StandardFonts.HelveticaBold)
  const touched = new Set<number>()

  activeMappings.forEach((mapping) => {
    const pages = parsePageSelection(mapping.pages, document.getPageCount())
    pages.forEach((pageIndex) => {
      const page = document.getPage(pageIndex)
      const label = mapping.label.trim().toUpperCase()
      const fontSize = 9
      const horizontalPadding = 8
      const boxWidth = font.widthOfTextAtSize(label, fontSize) + horizontalPadding * 2
      const boxHeight = 22
      const x = options.labelPosition === "top-left" ? 18 : page.getWidth() - boxWidth - 18
      const y = page.getHeight() - boxHeight - 18
      page.drawRectangle({ x, y, width: boxWidth, height: boxHeight, color: rgb(1, 0.82, 0.15), borderColor: rgb(0.16, 0.16, 0.16), borderWidth: 0.75, opacity: 0.96 })
      page.drawText(label, { x: x + horizontalPadding, y: y + 7, size: fontSize, font, color: rgb(0.08, 0.08, 0.08) })
      touched.add(pageIndex)
    })
  })
  if (options.addPageNumbers) await addPageNumbers(document)
  onProgress(68)
  const outputs = await splitToLimit(document, portal.maxBytes, "gst-annexures", options.splitOversized)
  return outputs.map((output) => ({ ...output, detail: `${touched.size} labelled page${touched.size === 1 ? "" : "s"} · ${output.detail.toLowerCase()}` }))
}

export async function processGstFiling(mode: GstPrepMode, inputs: GstPrepInput[], options: GstPrepOptions, mappings: AnnexureMapping[], onProgress: (progress: number) => void) {
  if (!inputs.length) throw new Error("Add at least one PDF to continue.")
  onProgress(4)
  const outputs = mode === "single"
    ? await prepareSingle(inputs, options, onProgress)
    : mode === "batch"
      ? await prepareBatch(inputs, options, onProgress)
      : await prepareAnnexures(inputs, options, mappings, onProgress)
  onProgress(100)
  return outputs
}

export async function downloadGstOutputs(outputs: GstPrepOutput[]) {
  if (!outputs.length) return
  if (outputs.length === 1) {
    const url = URL.createObjectURL(outputs[0].blob)
    const anchor = document.createElement("a")
    anchor.href = url
    anchor.download = outputs[0].fileName
    anchor.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1_000)
    return
  }
  const { default: JSZip } = await import("jszip")
  const zip: JSZipType = new JSZip()
  outputs.forEach((output) => zip.file(output.fileName, output.blob))
  const blob = await zip.generateAsync({ type: "blob", compression: "DEFLATE", compressionOptions: { level: 6 } })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement("a")
  anchor.href = url
  anchor.download = "gst-filing-ready.zip"
  anchor.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000)
}
