import type { CompressionLevel, DocumentArtifact, PageLabelRule, PagesPerSheet, PaperSize, PdfOperationOptions, PdfSource, SheetSize, StampPosition, TextStamp } from "../../../lib/document-runtime/contracts.ts"

export type PageToolSlug =
  | "compress-pdf"
  | "split-pdf"
  | "alternate-mix"
  | "pages-per-sheet"
  | "booklet"
  | "add-blank-pages"
  | "split-pages-in-half"
  | "grayscale-pdf"
  | "invert-colors"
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
  | "background-color"
  | "duplex-collate"
  | "combine-one-page"
  | "fix-page-size"
  | "rotate-custom"
  | "overlay-pdf"
  | "posterize-pdf"
  | "page-labels"

export type EdgePosition = Exclude<StampPosition, "center" | "tile">
export const EDGE_POSITIONS: EdgePosition[] = ["top-left", "top-center", "top-right", "bottom-left", "bottom-center", "bottom-right"]
export type NumberFormat = "n" | "n-of-total" | "page-n" | "page-n-of-total"

export type PageToolOptions = {
  splitMode: "every" | "custom"
  pageRange: string
  reverseSecond: boolean
  pagesPerSheet: PagesPerSheet
  sheetSize: SheetSize
  sheetBorder: boolean
  bookletBinding: "left" | "right"
  blankWhere: "start" | "end" | "after" | "every"
  blankAfter: string
  blankEvery: number
  blankCount: number
  halvesCut: "vertical" | "horizontal"
  flipDirection: "horizontal" | "vertical"
  pageOrder: string
  pageSize: "original" | "a4" | "letter"
  cropMargin: number
  zipMode: "originals" | "pages"
  compression: CompressionLevel | "target"
  /** Used when compression is "target". */
  compressionTargetMb: number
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
  backgroundColor: string
  backsReversed: boolean
  combineDirection: "vertical" | "horizontal"
  combineGapMm: number
  combineSeparator: boolean
  fitSize: PaperSize
  fitOrientation: "auto" | "portrait" | "landscape"
  fitMode: "fit" | "fill"
  fitBackground: string
  rotateAngle: number
  overlayMode: "overlay" | "underlay"
  overlayRepeat: boolean
  posterRows: number
  posterColumns: number
  posterOverlapMm: number
  labelRules: PageLabelRule[]
}

/** What each page tool starts with; Workflow Studio's nodes start from the same settings. */
export const DEFAULT_PAGE_TOOL_OPTIONS: PageToolOptions = {
  splitMode: "every",
  pageRange: "1-3, 4, 5-7",
  reverseSecond: false,
  pagesPerSheet: 2,
  sheetSize: "a4",
  sheetBorder: false,
  bookletBinding: "left",
  blankWhere: "end",
  blankAfter: "",
  blankEvery: 2,
  blankCount: 1,
  halvesCut: "vertical",
  flipDirection: "horizontal",
  pageOrder: "",
  pageSize: "original",
  cropMargin: 0,
  zipMode: "originals",
  minimumImageSize: 32,
  compression: "balanced",
  compressionTargetMb: 5,
  stampPages: "all",
  textColor: "#000000",
  fontSize: 11,
  startNumber: 1,
  watermarkText: "CONFIDENTIAL",
  watermarkLayout: "center",
  watermarkSize: 56,
  watermarkOpacity: 0.2,
  watermarkAngle: 45,
  numberFormat: "page-n-of-total",
  numberPosition: "bottom-center",
  headerFooter: { "top-left": "", "top-center": "", "top-right": "", "bottom-left": "{file}", "bottom-center": "", "bottom-right": "Page {n} of {total}" },
  batesPrefix: "",
  batesDigits: 6,
  batesPosition: "bottom-right",
  removePages: "",
  extractPages: "",
  keepLinks: true,
  backgroundColor: "#fff6d6",
  backsReversed: true,
  combineDirection: "vertical",
  combineGapMm: 0,
  combineSeparator: false,
  fitSize: "a4",
  fitOrientation: "auto",
  fitMode: "fit",
  fitBackground: "#ffffff",
  rotateAngle: 15,
  overlayMode: "overlay",
  overlayRepeat: true,
  posterRows: 2,
  posterColumns: 2,
  posterOverlapMm: 10,
  labelRules: [{ fromPage: 1, style: "decimal", prefix: "", start: 1 }],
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
    case "compress-pdf": return { operation: "pdf.optimize", level: options.compression === "target" ? { maxBytes: Math.round(options.compressionTargetMb * 1024 * 1024) } : options.compression }
    case "split-pdf": return { operation: "pdf.split", mode: options.splitMode === "every" ? "every" : "ranges", ranges: options.pageRange }
    case "alternate-mix": return { operation: "pdf.alternate", reverseSecond: options.reverseSecond }
    case "pages-per-sheet": return { operation: "pdf.pages-per-sheet", perSheet: options.pagesPerSheet, sheet: options.sheetSize, border: options.sheetBorder }
    case "booklet": return { operation: "pdf.booklet", sheet: options.sheetSize, binding: options.bookletBinding }
    case "add-blank-pages": return {
      operation: "pdf.insert-blank", where: options.blankWhere, pages: options.blankAfter,
      every: Math.max(1, Math.floor(options.blankEvery) || 1), count: Math.min(50, Math.max(1, Math.floor(options.blankCount) || 1)),
    }
    case "split-pages-in-half": return { operation: "pdf.split-halves", cut: options.halvesCut }
    case "grayscale-pdf": return { operation: "pdf.recolor", mode: "grayscale" }
    case "invert-colors": return { operation: "pdf.recolor", mode: "invert" }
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
    case "background-color": return { operation: "pdf.background", color: options.backgroundColor, pages: options.stampPages.trim() || "all" }
    case "duplex-collate": return { operation: "pdf.duplex-collate", backsReversed: options.backsReversed }
    case "combine-one-page": return { operation: "pdf.combine-one-page", direction: options.combineDirection, gapMm: Math.min(100, Math.max(0, options.combineGapMm || 0)), separator: options.combineSeparator }
    case "fix-page-size": return { operation: "pdf.fit-page-size", size: options.fitSize, orientation: options.fitOrientation, fit: options.fitMode, background: options.fitBackground }
    case "rotate-custom": return { operation: "pdf.rotate-angle", angle: Math.min(360, Math.max(-360, options.rotateAngle || 0)), pages: options.stampPages.trim() || "all" }
    case "overlay-pdf": return { operation: "pdf.overlay", mode: options.overlayMode, repeat: options.overlayRepeat }
    case "posterize-pdf": return { operation: "pdf.posterize", rows: options.posterRows, columns: options.posterColumns, overlapMm: Math.min(50, Math.max(0, options.posterOverlapMm || 0)) }
    case "page-labels": return { operation: "pdf.page-labels", rules: [...options.labelRules].sort((a, b) => a.fromPage - b.fromPage) }
  }
}

export function formatBytes(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(bytes > 10 * 1024 * 1024 ? 0 : 1)} MB`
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
      if (images?.target) {
        const size = formatBytes(artifact.blob.size)
        const target = formatBytes(images.target.maxBytes)
        if (!images.target.fits) return `Smallest readable size is ${size}, still over ${target}. Text, fonts and drawings can’t shrink further.`
        return `${size} · under ${target}${images.recompressed && images.quality ? ` · images at ${Math.round(images.quality * 100)}% quality` : ""}`
      }
      const imageNote = images?.recompressed ? ` · ${plural(images.recompressed, "image")} re-encoded` : ""
      if (reduction > 0) return `${reduction}% smaller${imageNote}`
      return options.compression === "lossless" || !images?.images
        ? "Already compact — no size reduction found"
        : "No smaller version found — your original is unchanged"
    }
    case "split-pdf": return `${plural(pages, "page")} extracted`
    case "alternate-mix": return `${pages} pages interleaved`
    case "pages-per-sheet": return `${plural(pages, "sheet")} created`
    case "booklet": return `${plural(pages / 2, "sheet")} to print on both sides (${plural(pages, "side")})`
    case "add-blank-pages": return `${plural(pages - (files[0]?.pageCount ?? pages), "blank page")} added · ${plural(pages, "page")} in all`
    case "split-pages-in-half": return `${plural(pages / 2, "page")} cut into ${pages}`
    case "grayscale-pdf": return `${plural(pages, "page")} in greyscale`
    case "invert-colors": return `${plural(pages, "page")} inverted`
    case "flip-mirror": return `${pages} pages flipped ${options.flipDirection === "horizontal" ? "horizontally" : "vertically"}`
    case "organize-pages": return `${pages} pages arranged`
    case "crop-resize": return options.pageSize === "original" ? `${plural(pages, "page")} cropped` : `${plural(pages, "page")} cropped and fitted to ${options.pageSize === "a4" ? "A4" : "US Letter"}`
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
    case "background-color": return `Background coloured on ${options.stampPages.trim().toLowerCase() === "all" ? `all ${plural(pages, "page")}` : `pages ${options.stampPages}`}`
    case "duplex-collate": return `${plural(pages, "page")} put in front-and-back order`
    case "combine-one-page": return `${plural(files[0]?.pageCount ?? 0, "page")} joined into one ${options.combineDirection === "vertical" ? "tall" : "wide"} page`
    case "fix-page-size": return `${plural(pages, "page")} on ${options.fitSize === "letter" || options.fitSize === "legal" ? `US ${options.fitSize[0].toUpperCase()}${options.fitSize.slice(1)}` : options.fitSize.toUpperCase()}`
    case "rotate-custom": return `Pages turned ${options.rotateAngle}° clockwise`
    case "overlay-pdf": return `${plural(pages, "page")} with the second PDF ${options.overlayMode === "overlay" ? "on top" : "underneath"}`
    case "posterize-pdf": return `${plural(pages, "tile")} to print · ${options.posterRows} × ${options.posterColumns} per page`
    case "page-labels": return `${plural(options.labelRules.length, "labelling rule")} saved · ${plural(pages, "page")}`
    case "repair-pdf": return artifact.problemsFound ? `Problems found and fixed · ${plural(pages, "page")} recovered` : "No problems found — a cleanly rewritten copy was saved"
  }
}
