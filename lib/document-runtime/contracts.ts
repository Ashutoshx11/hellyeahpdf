export const PDF_LIMITS = {
  maximumFiles: 30,
  maximumFileBytes: 250 * 1024 * 1024,
  maximumTotalBytes: 500 * 1024 * 1024,
} as const

export const IMAGE_LIMITS = {
  maximumFiles: 100,
  maximumFileBytes: 50 * 1024 * 1024,
  maximumTotalBytes: 500 * 1024 * 1024,
} as const

export type DocumentErrorCode =
  | "INVALID_REQUEST" | "INVALID_PDF" | "INVALID_IMAGE" | "PASSWORD_PROTECTED" | "LIMIT_EXCEEDED"
  | "INVALID_OUTPUT" | "WORKER_UNAVAILABLE" | "WORKER_FAILED" | "TIMEOUT" | "CANCELLED" | "BUSY"

export type DocumentError = { code: DocumentErrorCode; message: string }

export class DocumentJobError extends Error {
  readonly code: DocumentErrorCode

  constructor(code: DocumentErrorCode, message: string) {
    super(message)
    this.name = "DocumentJobError"
    this.code = code
  }
}

export type PdfSource = { id: string; file: File }
export type JobIdentity = { jobId: string; sessionId: string; revision: number }
export type PdfRotation = 90 | 180 | 270
/** lossless: structure only. balanced/strong: also re-encode photos and scans as smaller JPEGs. */
export type CompressionLevel = "lossless" | "balanced" | "strong"
export type SizeTarget = { maxBytes: number }
/** A level (what saved recipes send) or a byte target; a request can't carry both. */
export type CompressionGoal = CompressionLevel | SizeTarget
/** Images found and re-encoded; `quality`/`maxDimension` name the rung used, `target.fits` comes from the returned bytes. */
export type CompressionStats = { images: number; recompressed: number; quality?: number; maxDimension?: number; target?: { maxBytes: number; fits: boolean } }
export type FilingLabel = { label: string; pages: string }
export type StampPosition = "top-left" | "top-center" | "top-right" | "center" | "bottom-left" | "bottom-center" | "bottom-right" | "tile"
export type SheetSize = "a4" | "letter"
export const PAGES_PER_SHEET = [2, 4, 6, 9, 16] as const
export type PagesPerSheet = (typeof PAGES_PER_SHEET)[number]
/**
 * A change to mark on the revised PDF, in its own coordinates: "added" highlights the rectangles,
 * "removed" puts a note at the first one. The note says what changed.
 */
export type ChangeMark = { pageIndex: number; kind: "added" | "removed"; rects: Array<[number, number, number, number]>; note: string }
/**
 * Where a picture goes on a page, as fractions of the page as shown (after /Rotate): left, top, width and
 * height, from the top-left corner. The picture is drawn upright as the page is seen.
 */
export type ImagePlacement = { pageIndex: number; box: [number, number, number, number] }
/** A PNG (a signature, initials or a stamp) and every place it goes. */
export type PlacedImage = { png: Blob; placements: ImagePlacement[] }
export type StampFont = "sans" | "serif" | "mono"
/** One recognised word, in pixels of the rendered page image (origin top-left). */
export type OcrWord = { text: string; box: [number, number, number, number] }
/** A line of recognised words; `baseline` is the image row the letters sit on. */
export type OcrLine = { words: OcrWord[]; baseline: number }
export type OcrPage = { pageIndex: number; imageWidth: number; imageHeight: number; lines: OcrLine[] }
export type PdfMetadata = { title: string; author: string; subject: string; keywords: string; creator: string; producer: string }
/** Text drawn on pages; {n}, {n:6}, {page}, {total}, {date} and {file} are filled in per page. */
export type TextStamp = { text: string; position: StampPosition; fontSize: number; color: string; opacity: number; rotation: number; font: StampFont; bold: boolean }
export type PdfOperationOptions =
  | { operation: "pdf.inspect" }
  | { operation: "pdf.merge" }
  | { operation: "pdf.optimize"; level?: CompressionGoal }
  | { operation: "pdf.rotate"; rotation: PdfRotation }
  | { operation: "pdf.split"; mode: "every" | "ranges"; ranges: string }
  | { operation: "pdf.organize"; order: string }
  | { operation: "pdf.flip"; direction: "horizontal" | "vertical" }
  | { operation: "pdf.crop"; marginMm: number; pageSize: "original" | "a4" | "letter" }
  /** Older requests carry only perSheet: A4 sheets, no borders. */
  | { operation: "pdf.pages-per-sheet"; perSheet: PagesPerSheet; sheet?: SheetSize; border?: boolean }
  /** Folded-booklet order on landscape sheets, two pages a side; right binding is for right-to-left books. */
  | { operation: "pdf.booklet"; sheet: SheetSize; binding: "left" | "right" }
  /** Blank pages the size of their neighbour: at the start, the end, after the listed pages, or after every N pages. */
  | { operation: "pdf.insert-blank"; where: "start" | "end" | "after" | "every"; pages: string; every: number; count: number }
  /** Greyscale or inverted as displayed and printed, with the text kept; see pdf-lib-color.ts. */
  | { operation: "pdf.recolor"; mode: "grayscale" | "invert" }
  | { operation: "pdf.mark-changes"; marks: ChangeMark[] }
  | { operation: "pdf.place-images"; images: PlacedImage[] }
  /** Cuts each page in two along the middle of the page as shown: "vertical" gives left and right halves. */
  | { operation: "pdf.split-halves"; cut: "vertical" | "horizontal" }
  | { operation: "pdf.alternate"; reverseSecond: boolean }
  /** Paints a solid colour behind the content of the chosen pages ("all" or a list such as 2-5). */
  | { operation: "pdf.background"; color: string; pages: string }
  /** One scan of all fronts followed by all backs becomes front, back, front, back… */
  | { operation: "pdf.duplex-collate"; backsReversed: boolean }
  /** Every page placed on one long page, top to bottom or left to right; gap in mm. */
  | { operation: "pdf.combine-one-page"; direction: "vertical" | "horizontal"; gapMm: number; separator: boolean }
  /** Every page scaled onto one paper size; "auto" turns the paper to match each page. */
  | { operation: "pdf.fit-page-size"; size: PaperSize; orientation: "auto" | "portrait" | "landscape"; fit: "fit" | "fill"; background: string }
  /** Clockwise angle in degrees; multiples of 90 turn the page, other angles tilt the content on a larger page. */
  | { operation: "pdf.rotate-angle"; angle: number; pages: string }
  /** Draws the second PDF over (or under) the first, page by page; repeat cycles a shorter second PDF. */
  | { operation: "pdf.overlay"; mode: "overlay" | "underlay"; repeat: boolean }
  /** Cuts each page into rows × columns tiles, each printed on a sheet the size of the original page. */
  | { operation: "pdf.posterize"; rows: number; columns: number; overlapMm: number }
  /** Page numbering shown by PDF viewers, such as i, ii, iii for the front matter then 1, 2, 3. */
  | { operation: "pdf.page-labels"; rules: PageLabelRule[] }
  | { operation: "pdf.zip"; mode: "originals" | "pages" }
  /** The password is used once in the worker and never stored; an empty one opens restriction-only PDFs. */
  | { operation: "pdf.unlock"; password: string }
  /** Removes these redacted words from text kept outside the page drawing (annotations, metadata, bookmarks). */
  | { operation: "pdf.scrub-text"; terms: string[] }
  /** Saves embedded pictures; images narrower or shorter than minimumSize pixels (icons, dots) are left out. */
  | { operation: "pdf.extract-images"; minimumSize: number }
  | { operation: "pdf.stamp-text"; stamps: TextStamp[]; pages: string; startNumber: number }
  | { operation: "pdf.extract-pages"; pages: string }
  | { operation: "pdf.delete-pages"; pages: string }
  | { operation: "pdf.reverse" }
  | { operation: "pdf.flatten" }
  | { operation: "pdf.remove-annotations"; keepLinks: boolean }
  | { operation: "pdf.repair" }
  | { operation: "pdf.from-text"; text: string; fontSize: number; pageSize: "a4" | "letter"; font: StampFont; title: string; markdown?: boolean }
  | { operation: "pdf.read-metadata" }
  | { operation: "pdf.add-text-layer"; pages: OcrPage[] }
  | { operation: "pdf.set-metadata"; metadata: PdfMetadata; clear: boolean }
  /** Passwords are used once in the worker and never stored. Limits need a separate owner password. */
  | { operation: "pdf.protect"; password: string; ownerPassword: string; allowPrinting: boolean; allowCopying: boolean; allowEditing: boolean }
  | { operation: "pdf.from-images"; pageSize: "image" | "a4" | "letter"; margin: "none" | "small" | "large" }
  | {
    operation: "pdf.prepare-filing"
    mode: "single" | "batch" | "annexure"
    pageRange: string
    maxBytes: number
    splitOversized: boolean
    addPageNumbers: boolean
    labelPosition: "top-left" | "top-right"
    labels: FilingLabel[]
    /** Shrinks images before splitting to the byte cap; "fit" shrinks each part only as far as `maxBytes` needs. Omitted means lossless. */
    compression?: CompressionLevel | "fit"
  }
export type PdfOperation = PdfOperationOptions["operation"]
export type PaperSize = "a3" | "a4" | "a5" | "letter" | "legal"
export const PAPER_SIZES: PaperSize[] = ["a4", "a3", "a5", "letter", "legal"]
export type PageLabelStyle = "decimal" | "roman-lower" | "roman-upper" | "letters-lower" | "letters-upper" | "none"
export const PAGE_LABEL_STYLES: PageLabelStyle[] = ["decimal", "roman-lower", "roman-upper", "letters-lower", "letters-upper", "none"]
/** From `fromPage` (1-based) onwards, pages are labelled `prefix` + the number in `style`, counting from `start`. */
export type PageLabelRule = { fromPage: number; style: PageLabelStyle; prefix: string; start: number }
type PdfJobBase = JobIdentity & { version: 1; sources: PdfSource[] }
export type PdfJobRequest = PdfJobBase & PdfOperationOptions
export type PdfInspection =
  | { id: string; status: "ready"; pageCount: number; signatures: number }
  | { id: string; status: "error"; error: DocumentError }

export type PdfArtifact = {
  blob: Blob
  fileName: string
  pageCount: number
  sourceIds: string[]
  /** Set by compression: how many images were found and how many were re-encoded smaller. */
  compression?: CompressionStats
  /** Set by unlock: false when the PDF wasn't encrypted, so the original bytes came back unchanged. */
  wasLocked?: boolean
  /** Set by flatten and remove-annotations: how many fields and annotations were changed. */
  changed?: number
  /** Set by repair: whether qpdf found (and fixed) problems, rather than just rewriting a healthy file. */
  problemsFound?: boolean
}

export type ZipArtifact = {
  blob: Blob
  fileName: string
  fileCount: number
  sourceIds: string[]
  /** Set by image extraction: pictures that couldn't be saved exactly. */
  skipped?: number
}

export type DocumentArtifact = PdfArtifact | ZipArtifact

/** One upload-ready part; `withinLimit` compares its actual bytes with the requested cap. `firstPage` is 1-based within the prepared set (batch: its source). */
export type FilingArtifact = PdfArtifact & { withinLimit: boolean; firstPage: number }

export type PdfProgress = JobIdentity & {
  kind: "progress"
  stage: "reading" | "merging" | "transforming" | "saving" | "validating" | "packaging"
  completed?: number
  total?: number
}
export type PdfJobResult = JobIdentity & (
  | { kind: "complete"; operation: "pdf.inspect"; inspections: PdfInspection[] }
  | { kind: "complete"; operation: "pdf.merge" | "pdf.rotate" | "pdf.from-images" | "pdf.unlock" | "pdf.protect" | "pdf.scrub-text" | "pdf.repair" | "pdf.from-text" | "pdf.set-metadata" | "pdf.add-text-layer"; artifact: PdfArtifact }
  | { kind: "complete"; operation: "pdf.read-metadata"; metadata: PdfMetadata; pageCount: number }
  | { kind: "complete"; operation: Exclude<PdfOperation, "pdf.inspect" | "pdf.merge" | "pdf.rotate" | "pdf.prepare-filing" | "pdf.from-images" | "pdf.unlock" | "pdf.protect" | "pdf.scrub-text" | "pdf.repair" | "pdf.from-text" | "pdf.set-metadata" | "pdf.read-metadata" | "pdf.add-text-layer">; artifact: DocumentArtifact }
  | { kind: "complete"; operation: "pdf.prepare-filing"; artifacts: FilingArtifact[]; labelledPages: number; compression?: CompressionStats }
)
export type PdfJobFailure = JobIdentity & { kind: "error"; error: DocumentError }
export type PdfJobEvent = PdfProgress | PdfJobResult | PdfJobFailure

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null
}

export function hasJobIdentity(value: unknown): value is JobIdentity & Record<string, unknown> {
  return isRecord(value)
    && typeof value.jobId === "string" && value.jobId.length > 0 && value.jobId.length <= 100
    && typeof value.sessionId === "string" && value.sessionId.length > 0 && value.sessionId.length <= 100
    && Number.isSafeInteger(value.revision) && Number(value.revision) >= 0
}

export function sameJob(first: JobIdentity, second: JobIdentity) {
  return first.jobId === second.jobId && first.sessionId === second.sessionId && first.revision === second.revision
}

export function validatePdfSources(sources: PdfSource[], minimumFiles = 1) {
  if (sources.length < minimumFiles) throw new DocumentJobError("INVALID_REQUEST", `Add at least ${minimumFiles} PDF${minimumFiles === 1 ? "" : "s"} to continue.`)
  if (sources.length > PDF_LIMITS.maximumFiles) throw new DocumentJobError("LIMIT_EXCEEDED", "Choose no more than 30 PDFs.")
  const ids = new Set<string>()
  let total = 0
  for (const source of sources) {
    if (!isRecord(source) || typeof source.id !== "string" || !source.id || ids.has(source.id)
      || !(source.file instanceof Blob) || typeof source.file.name !== "string") {
      throw new DocumentJobError("INVALID_REQUEST", "The selected files could not be read. Please select them again.")
    }
    ids.add(source.id)
    const file = source.file
    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
      throw new DocumentJobError("INVALID_PDF", `“${file.name}” isn’t a PDF. Only PDF files can be added here.`)
    }
    if (file.size === 0) throw new DocumentJobError("INVALID_PDF", `“${file.name}” is empty. Choose a PDF containing at least one page.`)
    if (file.size > PDF_LIMITS.maximumFileBytes) throw new DocumentJobError("LIMIT_EXCEEDED", `“${file.name}” is over 250 MB. Keep each PDF at or below 250 MB.`)
    total += file.size
  }
  if (total > PDF_LIMITS.maximumTotalBytes) throw new DocumentJobError("LIMIT_EXCEEDED", "Keep the combined selection at or below 500 MB.")
}

const operations = new Set<string>([
  "pdf.inspect", "pdf.merge", "pdf.optimize", "pdf.rotate", "pdf.split", "pdf.organize",
  "pdf.flip", "pdf.crop", "pdf.pages-per-sheet", "pdf.alternate", "pdf.zip", "pdf.prepare-filing", "pdf.from-images", "pdf.unlock", "pdf.protect", "pdf.scrub-text", "pdf.extract-images",
  "pdf.stamp-text", "pdf.extract-pages", "pdf.delete-pages", "pdf.reverse", "pdf.flatten", "pdf.remove-annotations", "pdf.repair",
  "pdf.from-text", "pdf.read-metadata", "pdf.set-metadata", "pdf.add-text-layer", "pdf.booklet", "pdf.insert-blank", "pdf.split-halves", "pdf.recolor", "pdf.mark-changes", "pdf.place-images",
  "pdf.background", "pdf.duplex-collate", "pdf.combine-one-page", "pdf.fit-page-size", "pdf.rotate-angle", "pdf.overlay", "pdf.posterize", "pdf.page-labels",
])
const singleSourceOperations = new Set<string>(["pdf.background", "pdf.duplex-collate", "pdf.combine-one-page", "pdf.fit-page-size", "pdf.rotate-angle", "pdf.posterize", "pdf.page-labels", "pdf.place-images", "pdf.mark-changes", "pdf.recolor", "pdf.booklet", "pdf.insert-blank", "pdf.split-halves", "pdf.add-text-layer", "pdf.read-metadata", "pdf.set-metadata", "pdf.stamp-text", "pdf.extract-pages", "pdf.delete-pages", "pdf.reverse", "pdf.flatten", "pdf.remove-annotations", "pdf.repair", "pdf.unlock", "pdf.protect", "pdf.scrub-text", "pdf.extract-images", "pdf.optimize", "pdf.rotate", "pdf.split", "pdf.organize", "pdf.flip", "pdf.crop", "pdf.pages-per-sheet"])

function invalidRequest(message: string): never {
  throw new DocumentJobError("INVALID_REQUEST", message)
}

function isColor(value: unknown) {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value)
}

function isNumberBetween(value: unknown, min: number, max: number) {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max
}

function isPageList(value: unknown) {
  return typeof value === "string" && value.length <= 4_000
}

function validateOperationOptions(value: Record<string, unknown>) {
  switch (value.operation) {
    case "pdf.rotate":
      if (value.rotation !== 90 && value.rotation !== 180 && value.rotation !== 270) invalidRequest("Choose a rotation of 90°, 180° or 270°.")
      break
    case "pdf.split":
      if ((value.mode !== "every" && value.mode !== "ranges") || !isPageList(value.ranges)) invalidRequest("Choose how to split this PDF.")
      break
    case "pdf.organize":
      if (!isPageList(value.order)) invalidRequest("Enter a page order, such as 3, 1-2.")
      break
    case "pdf.flip":
      if (value.direction !== "horizontal" && value.direction !== "vertical") invalidRequest("Choose a horizontal or vertical flip.")
      break
    case "pdf.crop":
      if (typeof value.marginMm !== "number" || !Number.isFinite(value.marginMm) || value.marginMm < 0 || value.marginMm > 500
        || (value.pageSize !== "original" && value.pageSize !== "a4" && value.pageSize !== "letter")) invalidRequest("Enter a crop margin and page size.")
      break
    case "pdf.pages-per-sheet":
      if (!PAGES_PER_SHEET.includes(value.perSheet as PagesPerSheet)) invalidRequest("Choose 2, 4, 6, 9 or 16 pages per sheet.")
      if ((value.sheet !== undefined && value.sheet !== "a4" && value.sheet !== "letter") || (value.border !== undefined && typeof value.border !== "boolean")) invalidRequest("Choose a sheet size.")
      break
    case "pdf.booklet":
      if ((value.sheet !== "a4" && value.sheet !== "letter") || (value.binding !== "left" && value.binding !== "right")) invalidRequest("Choose a sheet size and binding edge.")
      break
    case "pdf.insert-blank":
      if (!["start", "end", "after", "every"].includes(String(value.where)) || !isPageList(value.pages)) invalidRequest("Choose where to add the blank pages.")
      if (value.where === "after" && !String(value.pages).trim()) invalidRequest("Enter the pages to add blanks after, such as 1, 4.")
      if (!Number.isSafeInteger(value.every) || Number(value.every) < 1 || Number(value.every) > 10_000) invalidRequest("Enter how often to add a blank page.")
      if (!Number.isSafeInteger(value.count) || Number(value.count) < 1 || Number(value.count) > 50) invalidRequest("Add between 1 and 50 blank pages at a time.")
      break
    case "pdf.place-images": {
      const fraction = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value >= -0.001 && value <= 1.001
      const valid = Array.isArray(value.images) && value.images.length > 0 && value.images.length <= 20 && value.images.every((image: unknown) => isRecord(image)
        && image.png instanceof Blob && image.png.size > 0 && image.png.size <= 10 * 1024 * 1024
        && Array.isArray(image.placements) && image.placements.length > 0 && image.placements.length <= 1_000
        && image.placements.every((placement: unknown) => isRecord(placement) && Number.isSafeInteger(placement.pageIndex) && Number(placement.pageIndex) >= 0
          && Array.isArray(placement.box) && placement.box.length === 4 && placement.box.every(fraction) && Number(placement.box[2]) > 0 && Number(placement.box[3]) > 0))
      if (!valid) invalidRequest("Place your signature on a page first.")
      break
    }
    case "pdf.mark-changes": {
      const finite = (value: unknown) => typeof value === "number" && Number.isFinite(value)
      const valid = Array.isArray(value.marks) && value.marks.length > 0 && value.marks.length <= 20_000 && value.marks.every((mark: unknown) => isRecord(mark)
        && Number.isSafeInteger(mark.pageIndex) && Number(mark.pageIndex) >= 0 && (mark.kind === "added" || mark.kind === "removed")
        && typeof mark.note === "string" && mark.note.length <= 4_000
        && Array.isArray(mark.rects) && mark.rects.length > 0 && mark.rects.length <= 2_000
        && mark.rects.every((rect: unknown) => Array.isArray(rect) && rect.length === 4 && rect.every(finite)))
      if (!valid) invalidRequest("There are no changes to mark, or they couldn’t be read. Compare the files again.")
      break
    }
    case "pdf.recolor":
      if (value.mode !== "grayscale" && value.mode !== "invert") invalidRequest("Choose greyscale or invert.")
      break
    case "pdf.split-halves":
      if (value.cut !== "vertical" && value.cut !== "horizontal") invalidRequest("Choose where to cut the pages.")
      break
    case "pdf.alternate":
      if (typeof value.reverseSecond !== "boolean") invalidRequest("Choose whether to reverse the second PDF.")
      if (Array.isArray(value.sources) && value.sources.length !== 2) invalidRequest("Add exactly two PDFs to alternate and mix.")
      break
    case "pdf.zip":
      if (value.mode !== "originals" && value.mode !== "pages") invalidRequest("Choose what to put in the ZIP.")
      break
    case "pdf.background":
      if (!isColor(value.color) || !isPageList(value.pages)) invalidRequest("Choose a colour and the pages to colour.")
      break
    case "pdf.duplex-collate":
      if (typeof value.backsReversed !== "boolean") invalidRequest("Choose the order the backs were scanned in.")
      break
    case "pdf.combine-one-page":
      if ((value.direction !== "vertical" && value.direction !== "horizontal") || !isNumberBetween(value.gapMm, 0, 100) || typeof value.separator !== "boolean") invalidRequest("Choose a direction and gap.")
      break
    case "pdf.fit-page-size":
      if (!PAPER_SIZES.includes(value.size as PaperSize) || !["auto", "portrait", "landscape"].includes(String(value.orientation))
        || (value.fit !== "fit" && value.fit !== "fill") || !isColor(value.background)) invalidRequest("Choose a paper size, orientation and fit.")
      break
    case "pdf.rotate-angle":
      if (!isNumberBetween(value.angle, -360, 360) || !isPageList(value.pages)) invalidRequest("Enter an angle between -360° and 360°.")
      break
    case "pdf.overlay":
      if ((value.mode !== "overlay" && value.mode !== "underlay") || typeof value.repeat !== "boolean") invalidRequest("Choose overlay or underlay.")
      if (Array.isArray(value.sources) && value.sources.length !== 2) invalidRequest("Add the main PDF and the PDF to lay over it.")
      break
    case "pdf.posterize":
      if (!Number.isSafeInteger(value.rows) || !Number.isSafeInteger(value.columns) || Number(value.rows) < 1 || Number(value.columns) < 1
        || Number(value.rows) > 8 || Number(value.columns) > 8 || Number(value.rows) * Number(value.columns) < 2 || !isNumberBetween(value.overlapMm, 0, 50)) {
        invalidRequest("Choose 1 to 8 rows and columns (at least 2 tiles) and an overlap up to 50 mm.")
      }
      break
    case "pdf.page-labels": {
      const valid = Array.isArray(value.rules) && value.rules.length > 0 && value.rules.length <= 100 && value.rules.every((rule: unknown) => isRecord(rule)
        && Number.isSafeInteger(rule.fromPage) && Number(rule.fromPage) >= 1 && PAGE_LABEL_STYLES.includes(rule.style as PageLabelStyle)
        && typeof rule.prefix === "string" && rule.prefix.length <= 100 && Number.isSafeInteger(rule.start) && Number(rule.start) >= 1 && Number(rule.start) <= 1_000_000)
      if (!valid) invalidRequest("Check each labelling rule: a starting page, a style, an optional prefix and a first number.")
      break
    }
    case "pdf.optimize":
      if (isRecord(value.level)) {
        if (!Number.isSafeInteger(value.level.maxBytes) || Number(value.level.maxBytes) < 10_000) invalidRequest("Choose a target size of at least 0.01 MB.")
      } else if (value.level !== undefined && value.level !== "lossless" && value.level !== "balanced" && value.level !== "strong") invalidRequest("Choose a compression level.")
      break
    case "pdf.extract-images":
      if (!Number.isSafeInteger(value.minimumSize) || Number(value.minimumSize) < 0 || Number(value.minimumSize) > 2_000) invalidRequest("Choose a minimum image size.")
      break
    case "pdf.stamp-text": {
      const positions = ["top-left", "top-center", "top-right", "center", "bottom-left", "bottom-center", "bottom-right", "tile"]
      const valid = Array.isArray(value.stamps) && value.stamps.length > 0 && value.stamps.length <= 12 && value.stamps.every((stamp: unknown) => isRecord(stamp)
        && typeof stamp.text === "string" && stamp.text.length <= 500 && positions.includes(String(stamp.position))
        && typeof stamp.fontSize === "number" && stamp.fontSize >= 4 && stamp.fontSize <= 200
        && typeof stamp.color === "string" && /^#[0-9a-f]{6}$/i.test(stamp.color)
        && typeof stamp.opacity === "number" && stamp.opacity >= 0.05 && stamp.opacity <= 1
        && typeof stamp.rotation === "number" && stamp.rotation >= -360 && stamp.rotation <= 360
        && (stamp.font === "sans" || stamp.font === "serif" || stamp.font === "mono") && typeof stamp.bold === "boolean")
      if (Array.isArray(value.stamps) && value.stamps.length === 0) invalidRequest("Enter some text to add.")
      if (!valid || !isPageList(value.pages) || !Number.isSafeInteger(value.startNumber) || Number(value.startNumber) < 0 || Number(value.startNumber) > 999_999_999) {
        invalidRequest("Check the text, size, colour and pages, then try again.")
      }
      break
    }
    case "pdf.extract-pages":
    case "pdf.delete-pages":
      if (!isPageList(value.pages) || !String(value.pages).trim()) invalidRequest("Enter the pages, such as 2, 5-7.")
      break
    case "pdf.from-text":
      if (typeof value.text !== "string" || !value.text.trim()) invalidRequest("Type or add some text first.")
      if ((value.text as string).length > 5_000_000) invalidRequest("That text is too long. Keep it under 5 million characters.")
      if (typeof value.fontSize !== "number" || value.fontSize < 6 || value.fontSize > 48 || (value.pageSize !== "a4" && value.pageSize !== "letter")
        || (value.font !== "sans" && value.font !== "serif" && value.font !== "mono") || typeof value.title !== "string" || value.title.length > 200
        || (value.markdown !== undefined && typeof value.markdown !== "boolean")) invalidRequest("Choose a font, size and page size.")
      break
    case "pdf.set-metadata": {
      const metadata = value.metadata
      const fields = ["title", "author", "subject", "keywords", "creator", "producer"]
      if (typeof value.clear !== "boolean" || !isRecord(metadata) || !fields.every((key) => typeof metadata[key] === "string" && (metadata[key] as string).length <= 2_000)) {
        invalidRequest("Check the document details and try again.")
      }
      break
    }
    case "pdf.add-text-layer": {
      const finite = (value: unknown) => typeof value === "number" && Number.isFinite(value)
      const valid = Array.isArray(value.pages) && value.pages.length <= 5_000 && value.pages.every((page: unknown) => isRecord(page)
        && Number.isSafeInteger(page.pageIndex) && Number(page.pageIndex) >= 0 && finite(page.imageWidth) && Number(page.imageWidth) > 0 && finite(page.imageHeight) && Number(page.imageHeight) > 0
        && Array.isArray(page.lines) && page.lines.length <= 10_000 && page.lines.every((line: unknown) => isRecord(line) && finite(line.baseline)
          && Array.isArray(line.words) && line.words.length <= 1_000 && line.words.every((word: unknown) => isRecord(word)
            && typeof word.text === "string" && word.text.length <= 500 && Array.isArray(word.box) && word.box.length === 4 && word.box.every(finite))))
      if (!valid) invalidRequest("The recognised text could not be added. Please try again.")
      break
    }
    case "pdf.remove-annotations":
      if (typeof value.keepLinks !== "boolean") invalidRequest("Choose whether to keep links.")
      break
    case "pdf.scrub-text":
      if (!Array.isArray(value.terms) || value.terms.length > 500 || !value.terms.every((term: unknown) => typeof term === "string" && term.length <= 2_000)) invalidRequest("The redacted text list is not valid. Please try again.")
      break
    case "pdf.unlock":
      if (typeof value.password !== "string" || value.password.length > 1024) invalidRequest("Enter the PDF’s password.")
      break
    case "pdf.protect": {
      const text = (key: string) => typeof value[key] === "string" && (value[key] as string).length <= 1024
      if (!text("password") || !(value.password as string).length || !text("ownerPassword")
        || typeof value.allowPrinting !== "boolean" || typeof value.allowCopying !== "boolean" || typeof value.allowEditing !== "boolean") invalidRequest("Enter a password to protect this PDF.")
      const limited = !value.allowPrinting || !value.allowCopying || !value.allowEditing
      if (limited && (!value.ownerPassword || value.ownerPassword === value.password)) invalidRequest("Limits need a separate owner password, different from the open password.")
      break
    }
    case "pdf.from-images":
      if ((value.pageSize !== "image" && value.pageSize !== "a4" && value.pageSize !== "letter")
        || (value.margin !== "none" && value.margin !== "small" && value.margin !== "large")) invalidRequest("Choose a page size and margin.")
      break
    case "pdf.prepare-filing":
      if ((value.mode !== "single" && value.mode !== "batch" && value.mode !== "annexure") || !isPageList(value.pageRange)
        || !Number.isSafeInteger(value.maxBytes) || Number(value.maxBytes) <= 0
        || typeof value.splitOversized !== "boolean" || typeof value.addPageNumbers !== "boolean"
        || (value.labelPosition !== "top-left" && value.labelPosition !== "top-right")
        || (value.compression !== undefined && value.compression !== "lossless" && value.compression !== "balanced" && value.compression !== "strong" && value.compression !== "fit")) invalidRequest("These filing options are not supported. Reload the tool and try again.")
      if (!Array.isArray(value.labels) || value.labels.length > 100 || !value.labels.every((item: unknown) => isRecord(item)
        && typeof item.label === "string" && item.label.length <= 80 && isPageList(item.pages))) invalidRequest("Keep annexure labels under 80 characters, with up to 100 labels.")
      break
  }
  if (singleSourceOperations.has(String(value.operation)) && Array.isArray(value.sources) && value.sources.length > 1) {
    invalidRequest("Choose one PDF for this tool.")
  }
}

const imageExtensions = /\.(jpe?g|png|webp|gif|bmp|avif)$/i

export function validateImageSources(sources: PdfSource[]) {
  if (sources.length < 1) throw new DocumentJobError("INVALID_REQUEST", "Add at least 1 image to continue.")
  if (sources.length > IMAGE_LIMITS.maximumFiles) throw new DocumentJobError("LIMIT_EXCEEDED", "Choose no more than 100 images.")
  const ids = new Set<string>()
  let total = 0
  for (const source of sources) {
    if (!isRecord(source) || typeof source.id !== "string" || !source.id || ids.has(source.id)
      || !(source.file instanceof Blob) || typeof source.file.name !== "string") {
      throw new DocumentJobError("INVALID_REQUEST", "The selected images could not be read. Please select them again.")
    }
    ids.add(source.id)
    const file = source.file
    if (/\.(heic|heif)$/i.test(file.name) || /image\/hei[cf]/.test(file.type)) {
      throw new DocumentJobError("INVALID_IMAGE", `“${file.name}” is a HEIC photo, which browsers can’t read. Export it as JPG first (on iPhone: Settings → Camera → Formats → Most Compatible).`)
    }
    if (!file.type.startsWith("image/") && !imageExtensions.test(file.name)) {
      throw new DocumentJobError("INVALID_IMAGE", `“${file.name}” isn’t an image. Only JPG, PNG, WebP, GIF, BMP or AVIF images can be added here.`)
    }
    if (file.size === 0) throw new DocumentJobError("INVALID_IMAGE", `“${file.name}” is empty.`)
    if (file.size > IMAGE_LIMITS.maximumFileBytes) throw new DocumentJobError("LIMIT_EXCEEDED", `“${file.name}” is over 50 MB. Keep each image at or below 50 MB.`)
    total += file.size
  }
  if (total > IMAGE_LIMITS.maximumTotalBytes) throw new DocumentJobError("LIMIT_EXCEEDED", "Keep the combined selection at or below 500 MB.")
}

export function validatePdfJobRequest(value: unknown): PdfJobRequest {
  if (!hasJobIdentity(value) || !isRecord(value) || value.version !== 1
    || !operations.has(String(value.operation)) || !Array.isArray(value.sources)) {
    invalidRequest("This document request is not supported. Reload the tool and try again.")
  }
  validateOperationOptions(value)
  if (value.operation === "pdf.from-images") {
    validateImageSources(value.sources)
    return value as PdfJobRequest
  }
  if (value.operation === "pdf.from-text") {
    if (value.sources.length) invalidRequest("Text to PDF takes text, not files.")
    return value as PdfJobRequest
  }
  validatePdfSources(value.sources, value.operation === "pdf.merge" || value.operation === "pdf.alternate" || value.operation === "pdf.overlay" ? 2 : 1)
  return value as PdfJobRequest
}

const errorCodes = new Set<DocumentErrorCode>([
  "INVALID_REQUEST", "INVALID_PDF", "INVALID_IMAGE", "PASSWORD_PROTECTED", "LIMIT_EXCEEDED", "INVALID_OUTPUT",
  "WORKER_UNAVAILABLE", "WORKER_FAILED", "TIMEOUT", "CANCELLED", "BUSY",
])

function isDocumentError(value: unknown): value is DocumentError {
  return isRecord(value) && errorCodes.has(value.code as DocumentErrorCode) && typeof value.message === "string"
}

export function isPdfJobEvent(value: unknown): value is PdfJobEvent {
  if (!hasJobIdentity(value) || !isRecord(value)) return false
  if (value.kind === "error") return isDocumentError(value.error)
  if (value.kind === "progress") {
    if (!["reading", "merging", "transforming", "saving", "validating", "packaging"].includes(String(value.stage))) return false
    if (value.completed === undefined && value.total === undefined) return true
    return Number.isSafeInteger(value.completed) && Number.isSafeInteger(value.total)
      && Number(value.completed) >= 0 && Number(value.total) > 0 && Number(value.completed) <= Number(value.total)
  }
  if (value.kind !== "complete") return false
  if (value.operation === "pdf.inspect") {
    return Array.isArray(value.inspections) && value.inspections.every((item: unknown) => isRecord(item)
      && typeof item.id === "string" && (item.status === "ready"
        ? Number.isSafeInteger(item.pageCount) && Number(item.pageCount) > 0 && Number.isSafeInteger(item.signatures) && Number(item.signatures) >= 0
        : item.status === "error" && isDocumentError(item.error)))
  }
  if (value.operation === "pdf.read-metadata") {
    return isRecord(value.metadata) && Number.isSafeInteger(value.pageCount)
      && ["title", "author", "subject", "keywords", "creator", "producer"].every((key) => typeof (value.metadata as Record<string, unknown>)[key] === "string")
  }
  if (value.operation === "pdf.prepare-filing") {
    return Array.isArray(value.artifacts) && value.artifacts.length > 0 && Number.isSafeInteger(value.labelledPages) && Number(value.labelledPages) >= 0
      && isCompressionStats(value.compression)
      && value.artifacts.every((item: unknown) => isArtifact(item, false) && typeof item.withinLimit === "boolean" && Number.isSafeInteger(item.firstPage) && Number(item.firstPage) >= 1)
  }
  // Only split, ZIP packaging and image extraction may return several files.
  return operations.has(String(value.operation)) && isArtifact(value.artifact, value.operation === "pdf.split" || value.operation === "pdf.zip" || value.operation === "pdf.extract-images")
}

function isCompressionStats(value: unknown) {
  if (value === undefined) return true
  if (!isRecord(value) || !Number.isSafeInteger(value.images) || !Number.isSafeInteger(value.recompressed)) return false
  if (value.quality !== undefined && !(typeof value.quality === "number" && value.quality > 0 && value.quality <= 1)) return false
  if (value.maxDimension !== undefined && !(Number.isSafeInteger(value.maxDimension) && Number(value.maxDimension) > 0)) return false
  return value.target === undefined || (isRecord(value.target) && Number.isSafeInteger(value.target.maxBytes) && typeof value.target.fits === "boolean")
}

function isArtifact(value: unknown, allowZip: boolean): value is Record<string, unknown> {
  if (!isRecord(value) || !(value.blob instanceof Blob) || value.blob.size === 0 || typeof value.fileName !== "string"
    || !Array.isArray(value.sourceIds) || !value.sourceIds.every((id: unknown) => typeof id === "string") || !isCompressionStats(value.compression)) return false
  if (value.blob.type === "application/pdf") return Number.isSafeInteger(value.pageCount) && Number(value.pageCount) > 0
  return allowZip && value.blob.type === "application/zip" && Number.isSafeInteger(value.fileCount) && Number(value.fileCount) > 0
}

/**
 * Checks newly chosen files one at a time against the files already chosen, so one empty, wrong or oversized
 * file is reported by name instead of throwing away the rest. When a count or total-size limit is reached,
 * the earliest files that fit are kept. `rejected` holds each distinct reason once, or null.
 */
export function acceptSources<T extends PdfSource>(existing: readonly PdfSource[], incoming: readonly T[], validate: (sources: PdfSource[]) => void) {
  const accepted: T[] = []
  const reasons: string[] = []
  for (const source of incoming) {
    try {
      validate([...existing, ...accepted, source])
      accepted.push(source)
    } catch (error) {
      const { message } = documentError(error)
      if (!reasons.includes(message)) reasons.push(message)
    }
  }
  return { accepted, rejected: reasons.length ? reasons.join(" ") : null }
}

export function documentError(error: unknown): DocumentError {
  return error instanceof DocumentJobError
    ? { code: error.code, message: error.message }
    : { code: "WORKER_FAILED", message: "The local PDF processor stopped unexpectedly. Your files are still selected; please try again." }
}
