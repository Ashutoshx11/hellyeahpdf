import type JSZipType from "jszip"
import { degrees, PDFDocument } from "pdf-lib"

export type PageToolSlug =
  | "merge-pdfs"
  | "compress-pdf"
  | "split-pdf"
  | "alternate-mix"
  | "pages-per-sheet"
  | "flip-mirror"
  | "organize-pages"
  | "rotate-pdf"
  | "crop-resize"
  | "pdf-to-zip"

export type PageToolOptions = {
  splitMode: "every" | "custom"
  pageRange: string
  reverseSecond: boolean
  pagesPerSheet: 2 | 4
  flipDirection: "horizontal" | "vertical"
  pageOrder: string
  rotation: 90 | 180 | 270
  pageSize: "original" | "a4" | "letter"
  cropMargin: number
  zipMode: "originals" | "pages"
}

export type PageToolInput = {
  file: File
  pageCount: number
  bytes: Uint8Array
  document: PDFDocument
}

export type PageToolOutput = {
  blob: Blob
  fileName: string
  detail: string
}

const pdfMime = "application/pdf"
const zipMime = "application/zip"

function baseName(fileName: string) {
  return fileName.replace(/\.pdf$/i, "").replace(/[^a-z0-9-_]+/gi, "-").replace(/^-|-$/g, "") || "document"
}

function loadPdf(input: PageToolInput) {
  return input.document
}

async function createZip() {
  const { default: JSZip } = await import("jszip")
  return new JSZip()
}

function parsePageGroups(value: string, pageCount: number) {
  const input = value.trim()
  if (!input) throw new Error("Enter a page range, such as 1-3, 5, 8-10.")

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
      throw new Error(`“${group}” is not a valid page or range.`)
    }

    if (pages.some((page) => page < 1 || page > pageCount)) {
      throw new Error(`Page selection must stay between 1 and ${pageCount}.`)
    }
    return pages.map((page) => page - 1)
  })
}

async function savePdf(document: PDFDocument) {
  return document.save({ useObjectStreams: true, updateFieldAppearances: true })
}

function pdfBlob(bytes: Uint8Array) {
  return new Blob([new Uint8Array(bytes)], { type: pdfMime })
}

async function zipBlob(zip: JSZipType, onProgress: (progress: number) => void) {
  return zip.generateAsync(
    { type: "blob", mimeType: zipMime, compression: "DEFLATE", compressionOptions: { level: 6 } },
    (metadata) => onProgress(Math.max(8, Math.min(98, Math.round(metadata.percent))))
  )
}

async function mergePdfs(files: PageToolInput[], onProgress: (progress: number) => void): Promise<PageToolOutput> {
  if (files.length < 2) throw new Error("Add at least two PDFs to merge.")
  const output = await PDFDocument.create()

  for (let index = 0; index < files.length; index += 1) {
    const source = loadPdf(files[index])
    const pages = await output.copyPages(source, source.getPageIndices())
    pages.forEach((page) => output.addPage(page))
    onProgress(Math.round(((index + 1) / files.length) * 90))
  }

  const bytes = await savePdf(output)
  return { blob: pdfBlob(bytes), fileName: "merged.pdf", detail: `${output.getPageCount()} pages merged` }
}

async function compressPdf(input: PageToolInput): Promise<PageToolOutput> {
  const source = loadPdf(input)
  source.setProducer("Hell Yeah PDF")
  const bytes = await source.save({ useObjectStreams: true, updateFieldAppearances: false })
  const saved = Math.max(0, input.file.size - bytes.byteLength)
  const reduction = input.file.size ? Math.round((saved / input.file.size) * 100) : 0
  return {
    blob: pdfBlob(bytes),
    fileName: `${baseName(input.file.name)}-compressed.pdf`,
    detail: reduction > 0 ? `${reduction}% smaller` : "Safely optimized without quality loss",
  }
}

async function splitPdf(input: PageToolInput, options: PageToolOptions, onProgress: (progress: number) => void): Promise<PageToolOutput> {
  const source = loadPdf(input)
  const groups = options.splitMode === "every"
    ? source.getPageIndices().map((index) => [index])
    : parsePageGroups(options.pageRange, source.getPageCount())
  const zip = await createZip()
  const name = baseName(input.file.name)

  for (let index = 0; index < groups.length; index += 1) {
    const output = await PDFDocument.create()
    const copied = await output.copyPages(source, groups[index])
    copied.forEach((page) => output.addPage(page))
    const label = groups[index].map((page) => page + 1).join("-")
    zip.file(`${name}-pages-${label}.pdf`, await savePdf(output))
    onProgress(Math.round(((index + 1) / groups.length) * 75))
  }

  if (groups.length === 1) {
    const onlyFile = Object.values(zip.files)[0]
    return {
      blob: await onlyFile.async("blob"),
      fileName: onlyFile.name,
      detail: `${groups[0].length} page${groups[0].length === 1 ? "" : "s"} extracted`,
    }
  }

  return {
    blob: await zipBlob(zip, onProgress),
    fileName: `${name}-split.zip`,
    detail: `${groups.length} PDFs created`,
  }
}

async function alternateMix(files: PageToolInput[], options: PageToolOptions): Promise<PageToolOutput> {
  if (files.length !== 2) throw new Error("Add exactly two PDFs to alternate and mix.")
  const [first, second] = files.map(loadPdf)
  const firstIndices = first.getPageIndices()
  const secondIndices = second.getPageIndices()
  if (options.reverseSecond) secondIndices.reverse()

  const output = await PDFDocument.create()
  const maxPages = Math.max(firstIndices.length, secondIndices.length)
  for (let index = 0; index < maxPages; index += 1) {
    if (firstIndices[index] !== undefined) {
      const [page] = await output.copyPages(first, [firstIndices[index]])
      output.addPage(page)
    }
    if (secondIndices[index] !== undefined) {
      const [page] = await output.copyPages(second, [secondIndices[index]])
      output.addPage(page)
    }
  }

  return {
    blob: pdfBlob(await savePdf(output)),
    fileName: "alternated-mix.pdf",
    detail: `${output.getPageCount()} pages interleaved`,
  }
}

async function pagesPerSheet(input: PageToolInput, options: PageToolOptions, onProgress: (progress: number) => void): Promise<PageToolOutput> {
  const source = loadPdf(input)
  const output = await PDFDocument.create()
  const sheet: [number, number] = [595.28, 841.89]
  const perSheet = options.pagesPerSheet
  const columns = perSheet === 4 ? 2 : 1
  const rows = 2
  const gutter = 16
  const cellWidth = (sheet[0] - gutter * (columns + 1)) / columns
  const cellHeight = (sheet[1] - gutter * (rows + 1)) / rows

  for (let start = 0; start < source.getPageCount(); start += perSheet) {
    const outputPage = output.addPage(sheet)
    const batch = source.getPages().slice(start, start + perSheet)
    const embedded = await output.embedPages(batch)

    embedded.forEach((page, index) => {
      const column = index % columns
      const row = Math.floor(index / columns)
      const scale = Math.min(cellWidth / page.width, cellHeight / page.height)
      const width = page.width * scale
      const height = page.height * scale
      const x = gutter + column * (cellWidth + gutter) + (cellWidth - width) / 2
      const y = sheet[1] - gutter - (row + 1) * cellHeight - row * gutter + (cellHeight - height) / 2
      outputPage.drawPage(page, { x, y, width, height })
    })
    onProgress(Math.round(((start + batch.length) / source.getPageCount()) * 90))
  }

  return {
    blob: pdfBlob(await savePdf(output)),
    fileName: `${baseName(input.file.name)}-${perSheet}-up.pdf`,
    detail: `${output.getPageCount()} output sheets created`,
  }
}

async function flipMirror(input: PageToolInput, options: PageToolOptions, onProgress: (progress: number) => void): Promise<PageToolOutput> {
  const source = loadPdf(input)
  const output = await PDFDocument.create()

  for (let index = 0; index < source.getPageCount(); index += 1) {
    const sourcePage = source.getPage(index)
    const embedded = await output.embedPage(sourcePage)
    const { width, height } = sourcePage.getSize()
    const page = output.addPage([width, height])
    page.drawPage(embedded, options.flipDirection === "horizontal"
      ? { x: width, y: 0, xScale: -1, yScale: 1 }
      : { x: 0, y: height, xScale: 1, yScale: -1 })
    onProgress(Math.round(((index + 1) / source.getPageCount()) * 90))
  }

  return {
    blob: pdfBlob(await savePdf(output)),
    fileName: `${baseName(input.file.name)}-${options.flipDirection}-flip.pdf`,
    detail: `${source.getPageCount()} pages flipped ${options.flipDirection === "horizontal" ? "horizontally" : "vertically"}`,
  }
}

async function organizePages(input: PageToolInput, options: PageToolOptions): Promise<PageToolOutput> {
  const source = loadPdf(input)
  const order = parsePageGroups(options.pageOrder, source.getPageCount()).flat()
  if (!order.length) throw new Error("Keep at least one page in the output.")
  const output = await PDFDocument.create()
  const copied = await output.copyPages(source, order)
  copied.forEach((page) => output.addPage(page))
  return {
    blob: pdfBlob(await savePdf(output)),
    fileName: `${baseName(input.file.name)}-organized.pdf`,
    detail: `${order.length} pages arranged`,
  }
}

async function rotatePdf(input: PageToolInput, options: PageToolOptions): Promise<PageToolOutput> {
  const source = loadPdf(input)
  const output = await PDFDocument.create()
  const pages = await output.copyPages(source, source.getPageIndices())
  pages.forEach((page) => {
    const angle = (page.getRotation().angle + options.rotation) % 360
    page.setRotation(degrees(angle))
    output.addPage(page)
  })
  return {
    blob: pdfBlob(await savePdf(output)),
    fileName: `${baseName(input.file.name)}-rotated.pdf`,
    detail: `${pages.length} pages rotated ${options.rotation}°`,
  }
}

async function cropResize(input: PageToolInput, options: PageToolOptions, onProgress: (progress: number) => void): Promise<PageToolOutput> {
  const source = loadPdf(input)
  const output = await PDFDocument.create()
  const margin = Math.max(0, options.cropMargin) * 2.83465

  for (let index = 0; index < source.getPageCount(); index += 1) {
    const sourcePage = source.getPage(index)
    const { width, height } = sourcePage.getSize()
    if (margin * 2 >= width || margin * 2 >= height) throw new Error("The crop margin is larger than one or more pages.")
    const croppedWidth = width - margin * 2
    const croppedHeight = height - margin * 2
    const embedded = await output.embedPage(sourcePage, {
      left: margin,
      bottom: margin,
      right: width - margin,
      top: height - margin,
    })
    const outputSize: [number, number] = options.pageSize === "a4"
      ? [595.28, 841.89]
      : options.pageSize === "letter"
        ? [612, 792]
        : [croppedWidth, croppedHeight]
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
    onProgress(Math.round(((index + 1) / source.getPageCount()) * 90))
  }

  return {
    blob: pdfBlob(await savePdf(output)),
    fileName: `${baseName(input.file.name)}-resized.pdf`,
    detail: `${output.getPageCount()} pages cropped and resized`,
  }
}

async function pdfToZip(files: PageToolInput[], options: PageToolOptions, onProgress: (progress: number) => void): Promise<PageToolOutput> {
  const zip = await createZip()

  if (options.zipMode === "originals") {
    for (let index = 0; index < files.length; index += 1) {
      zip.file(files[index].file.name, files[index].bytes)
      onProgress(Math.round(((index + 1) / files.length) * 55))
    }
  } else {
    let completed = 0
    const totalPages = files.reduce((sum, item) => sum + item.pageCount, 0)
    for (const item of files) {
      const source = loadPdf(item)
      for (let pageIndex = 0; pageIndex < source.getPageCount(); pageIndex += 1) {
        const output = await PDFDocument.create()
        const [page] = await output.copyPages(source, [pageIndex])
        output.addPage(page)
        zip.file(`${baseName(item.file.name)}-page-${pageIndex + 1}.pdf`, await savePdf(output))
        completed += 1
        onProgress(Math.round((completed / totalPages) * 70))
      }
    }
  }

  return {
    blob: await zipBlob(zip, onProgress),
    fileName: "hell-yeah-pdfs.zip",
    detail: options.zipMode === "originals" ? `${files.length} PDFs packaged` : `${files.reduce((sum, item) => sum + item.pageCount, 0)} page PDFs packaged`,
  }
}

export async function processPageTool(
  tool: PageToolSlug,
  files: PageToolInput[],
  options: PageToolOptions,
  onProgress: (progress: number) => void
): Promise<PageToolOutput> {
  if (!files.length) throw new Error("Add a PDF to continue.")
  onProgress(4)

  switch (tool) {
    case "merge-pdfs": return mergePdfs(files, onProgress)
    case "compress-pdf": return compressPdf(files[0])
    case "split-pdf": return splitPdf(files[0], options, onProgress)
    case "alternate-mix": return alternateMix(files, options)
    case "pages-per-sheet": return pagesPerSheet(files[0], options, onProgress)
    case "flip-mirror": return flipMirror(files[0], options, onProgress)
    case "organize-pages": return organizePages(files[0], options)
    case "rotate-pdf": return rotatePdf(files[0], options)
    case "crop-resize": return cropResize(files[0], options, onProgress)
    case "pdf-to-zip": return pdfToZip(files, options, onProgress)
  }
}
