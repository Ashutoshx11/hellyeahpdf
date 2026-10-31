import type { CompressionLevel, DocumentArtifact, PdfOperationOptions, PdfSource } from "../../../lib/document-runtime/contracts.ts"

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
  }
}
