import type { CompressionLevel, DocumentArtifact, PdfOperationOptions, PdfSource, StampPosition, TextStamp } from "../../../lib/document-runtime/contracts.ts"

export type PageToolSlug =
  | "compress-pdf"
  | "split-pdf"
  | "alternate-mix"
  | "pages-per-sheet"
  | "flip-mirror"
  | "organize-pages"
  | "crop-resize"
  | "pdf-to-zip"
  | "extract-images"
  | "add-watermark"
  | "page-numbers"
  | "header-footer"
  | "bates-numbering"
  | "delete-pages"
  | "extract-pages"
  | "reverse-pages"
  | "flatten-pdf"
  | "remove-annotations"
  | "repair-pdf"

export type EdgePosition = Exclude<StampPosition, "center" | "tile">
export const EDGE_POSITIONS: EdgePosition[] = ["top-left", "top-center", "top-right", "bottom-left", "bottom-center", "bottom-right"]
export type NumberFormat = "n" | "n-of-total" | "page-n" | "page-n-of-total"

export type PageToolOptions = {
  splitMode: "every" | "custom"
  pageRange: string
  reverseSecond: boolean
  pagesPerSheet: 2 | 4
  flipDirection: "horizontal" | "vertical"
  pageOrder: string
  pageSize: "original" | "a4" | "letter"
  cropMargin: number
  zipMode: "originals" | "pages"
  compression: CompressionLevel
  minimumImageSize: number
  /** Which pages text tools write on: "all" or a list such as 2-10. */
  stampPages: string
  textColor: string
  fontSize: number
  startNumber: number
  watermarkText: string
  watermarkLayout: "center" | "tile"
  watermarkSize: number
  watermarkOpacity: number
  watermarkAngle: number
  numberFormat: NumberFormat
  numberPosition: EdgePosition
  headerFooter: Record<EdgePosition, string>
  batesPrefix: string
  batesDigits: number
  batesPosition: EdgePosition
  removePages: string
  extractPages: string
  keepLinks: boolean
}

const numberTexts: Record<NumberFormat, string> = { n: "{n}", "n-of-total": "{n} / {total}", "page-n": "Page {n}", "page-n-of-total": "Page {n} of {total}" }

function stamp(text: string, position: StampPosition, options: PageToolOptions, patch: Partial<TextStamp> = {}): TextStamp {
  return { text, position, fontSize: options.fontSize, color: options.textColor, opacity: 1, rotation: 0, font: "sans", bold: false, ...patch }
}

/** The text each stamping tool draws; {n} counts the chosen pages from the start number. */
export function toolStamps(tool: PageToolSlug, options: PageToolOptions): TextStamp[] {
  switch (tool) {
    case "add-watermark":
      return options.watermarkText.trim() ? [stamp(options.watermarkText, options.watermarkLayout, options, {
        fontSize: options.watermarkSize, opacity: options.watermarkOpacity, rotation: options.watermarkAngle, bold: true,
      })] : []
    case "page-numbers": return [stamp(numberTexts[options.numberFormat], options.numberPosition, options)]
    case "header-footer": return EDGE_POSITIONS.filter((position) => options.headerFooter[position].trim()).map((position) => stamp(options.headerFooter[position], position, options))
    case "bates-numbering": return [stamp(`${options.batesPrefix}{n:${options.batesDigits}}`, options.batesPosition, options, { font: "mono" })]
    default: return []
  }
}

/** What a Bates number looks like, for the preview next to the settings. */
export function batesPreview(options: PageToolOptions) {
  return `${options.batesPrefix}${String(options.startNumber).padStart(options.batesDigits, "0")}`
}

export type SelectedPdf = PdfSource & { pageCount: number }

export type PageToolOutput = {
  blob: Blob
  fileName: string
  detail: string
}

/** Translates the screen's options into the worker operation for a tool. */
export function toolOperation(tool: PageToolSlug, options: PageToolOptions): PdfOperationOptions {
  switch (tool) {
    case "compress-pdf": return { operation: "pdf.optimize", level: options.compression }
    case "split-pdf": return { operation: "pdf.split", mode: options.splitMode === "every" ? "every" : "ranges", ranges: options.pageRange }
    case "alternate-mix": return { operation: "pdf.alternate", reverseSecond: options.reverseSecond }
    case "pages-per-sheet": return { operation: "pdf.pages-per-sheet", perSheet: options.pagesPerSheet }
    case "flip-mirror": return { operation: "pdf.flip", direction: options.flipDirection }
    case "organize-pages": return { operation: "pdf.organize", order: options.pageOrder }
    case "crop-resize": return { operation: "pdf.crop", marginMm: Math.max(0, options.cropMargin || 0), pageSize: options.pageSize }
    case "pdf-to-zip": return { operation: "pdf.zip", mode: options.zipMode }
    case "extract-images": return { operation: "pdf.extract-images", minimumSize: options.minimumImageSize }
    case "add-watermark":
    case "page-numbers":
    case "header-footer":
    case "bates-numbering":
      return { operation: "pdf.stamp-text", stamps: toolStamps(tool, options), pages: options.stampPages.trim() || "all", startNumber: Math.max(0, Math.floor(options.startNumber) || 0) }
    case "delete-pages": return { operation: "pdf.delete-pages", pages: options.removePages }
    case "extract-pages": return { operation: "pdf.extract-pages", pages: options.extractPages }
    case "reverse-pages": return { operation: "pdf.reverse" }
    case "flatten-pdf": return { operation: "pdf.flatten" }
    case "remove-annotations": return { operation: "pdf.remove-annotations", keepLinks: options.keepLinks }
    case "repair-pdf": return { operation: "pdf.repair" }
  }
}

function plural(count: number, word: string) {
  return `${count} ${word}${count === 1 ? "" : "s"}`
}

/** A short, honest summary of what the downloaded file contains. */
export function outputDetail(tool: PageToolSlug, options: PageToolOptions, artifact: DocumentArtifact, files: SelectedPdf[]) {
  if ("fileCount" in artifact) {
    if (tool === "extract-images") {
      const skipped = artifact.skipped ? ` · ${plural(artifact.skipped, "picture")} skipped (format can’t be saved exactly)` : ""
      return `${plural(artifact.fileCount, "picture")} saved${skipped}`
    }
    if (tool === "pdf-to-zip") return options.zipMode === "originals" ? `${plural(artifact.fileCount, "PDF")} packaged` : `${plural(artifact.fileCount, "page PDF")} packaged`
    return `${plural(artifact.fileCount, "PDF")} created`
  }
  const pages = artifact.pageCount
  switch (tool) {
    case "compress-pdf": {
      const original = files[0]?.file.size ?? 0
      const reduction = original ? Math.round((Math.max(0, original - artifact.blob.size) / original) * 100) : 0
      const images = artifact.compression
      const imageNote = images?.recompressed ? ` · ${plural(images.recompressed, "image")} re-encoded` : ""
      if (reduction > 0) return `${reduction}% smaller${imageNote}`
      return options.compression === "lossless" || !images?.images
        ? "Already compact — no size reduction found"
        : "No smaller version found — your original is unchanged"
    }
    case "split-pdf": return `${plural(pages, "page")} extracted`
    case "alternate-mix": return `${pages} pages interleaved`
    case "pages-per-sheet": return `${pages} output sheets created`
    case "flip-mirror": return `${pages} pages flipped ${options.flipDirection === "horizontal" ? "horizontally" : "vertically"}`
    case "organize-pages": return `${pages} pages arranged`
    case "crop-resize": return `${pages} pages cropped and resized`
    case "pdf-to-zip": return `${plural(pages, "PDF")} packaged`
    case "extract-images": return `${plural(pages, "picture")} saved`
    case "add-watermark": return `Watermark added to ${options.stampPages.trim().toLowerCase() === "all" ? `all ${plural(pages, "page")}` : `pages ${options.stampPages}`}`
    case "page-numbers": return `Page numbers added, starting at ${options.startNumber}`
    case "header-footer": return "Header and footer added"
    case "bates-numbering": return `Bates numbers added, starting at ${batesPreview(options)}`
    case "delete-pages": return `${plural(pages, "page")} left`
    case "extract-pages": return `${plural(pages, "page")} extracted`
    case "reverse-pages": return `${plural(pages, "page")} reversed`
    case "flatten-pdf": {
      const changed = artifact.changed ?? 0
      return `${changed} ${changed === 1 ? "field or annotation" : "fields and annotations"} flattened`
    }
    case "remove-annotations": return `${plural(artifact.changed ?? 0, "annotation")} removed`
    case "repair-pdf": return artifact.problemsFound ? `Problems found and fixed · ${plural(pages, "page")} recovered` : "No problems found — a cleanly rewritten copy was saved"
  }
}
