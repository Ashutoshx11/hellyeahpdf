/**
 * What each workflow node does: its settings (shown on the node and in the inspector) and the engine it runs.
 * PDF nodes build the same worker operation as their tool page (page tools through `toolOperation`), image
 * nodes the same image job as Image Studio, so nothing is processed differently here.
 *
 * Node behaviour follows BentoPDF's workflow nodes (© BentoPDF contributors, AGPL-3.0; src/js/workflow/nodes/*).
 */

import {
  documentError,
  PAGES_PER_SHEET,
  validateImageSources,
  validatePdfJobRequest,
  type PageLabelStyle,
  type PdfOperationOptions,
  type PdfSource,
} from "../../../lib/document-runtime/contracts.ts"
import type { BlankSensitivity } from "../../../lib/document-runtime/analysis/blank-pages.ts"
import { NODE_CATALOG, type NodeKind } from "../../../lib/workflow/catalog.ts"
import type { ImageJob } from "../../image-tools/model/jobs.ts"
import type { OutputFormat } from "../../image-tools/model/formats.ts"
import { DEFAULT_PAGE_TOOL_OPTIONS, toolOperation, type PageToolOptions, type PageToolSlug } from "../../page-management/model/page-tool-request.ts"

export type NodeOptions = Record<string, unknown>

export type FieldInput = "select" | "text" | "number" | "toggle" | "color" | "password"
export type Field = {
  /** Option key; one level of nesting is written "headerFooter.top-left". */
  key: string
  label: string
  input: FieldInput
  options?: Array<[string | number | boolean, string]>
  min?: number
  max?: number
  step?: number
  suffix?: string
  placeholder?: string
  hint?: string
  /** Shown on the node card as well as in the inspector. */
  inline?: true
  /** Only shown when the other settings make it matter. */
  show?: (options: NodeOptions) => boolean
}

export type Runner =
  | { kind: "input" }
  | { kind: "download"; zip: boolean }
  /** Worker job per PDF ("each"), one for all ("combine"), or per pair of PDFs from two inputs ("pair"). */
  | { kind: "pdf"; mode: "each" | "combine" | "pair"; operation: (options: NodeOptions) => PdfOperationOptions }
  | { kind: "images-to-pdf"; operation: (options: NodeOptions) => PdfOperationOptions }
  | { kind: "image"; job: (options: NodeOptions) => ImageJob }
  | { kind: "remove-blank-pages" | "ocr" | "pdf-to-images" | "pdf-to-text" | "edit-metadata" }

export type NodeSpec = { defaults: NodeOptions; fields: Field[]; run: Runner }

/* ------------------------------------------------------------ options */

export function getOption(options: NodeOptions, key: string): unknown {
  const [head, tail] = key.split(".", 2)
  if (tail === undefined) return options[head]
  const inner = options[head]
  return inner && typeof inner === "object" ? (inner as Record<string, unknown>)[tail] : undefined
}

export function withOption(options: NodeOptions, key: string, value: unknown): NodeOptions {
  const [head, tail] = key.split(".", 2)
  if (tail === undefined) return { ...options, [head]: value }
  const inner = options[head] && typeof options[head] === "object" ? options[head] as Record<string, unknown> : {}
  return { ...options, [head]: { ...inner, [tail]: value } }
}

/* -------------------------------------------------------- shared lists */

const SHEETS: Field["options"] = [["a4", "A4"], ["letter", "Letter"]]
const POSITIONS: Field["options"] = [["top-left", "Top left"], ["top-center", "Top centre"], ["top-right", "Top right"], ["bottom-left", "Bottom left"], ["bottom-center", "Bottom centre"], ["bottom-right", "Bottom right"]]
const PAPERS: Field["options"] = [["a4", "A4"], ["a3", "A3"], ["a5", "A5"], ["letter", "US Letter"], ["legal", "US Legal"]]
const pagesField = (hint = "“all”, or pages such as 2-5, 8."): Field => ({ key: "stampPages", label: "Pages", input: "text", placeholder: "all", hint })
const colorField: Field = { key: "textColor", label: "Text colour", input: "color" }
const sizeField: Field = { key: "fontSize", label: "Text size", input: "number", min: 4, max: 200, suffix: "pt" }
const startField: Field = { key: "startNumber", label: "First number", input: "number", min: 0, max: 999_999_999 }

const IMAGE_FORMATS: Field["options"] = [["keep", "Same as original"], ["jpeg", "JPG"], ["webp", "WebP"], ["png", "PNG"]]
const imageQuality: Field = { key: "quality", label: "Quality", input: "number", min: 1, max: 100, suffix: "%", inline: true }
type FormatChoice = OutputFormat | "keep"
const formatOf = (options: NodeOptions) => String(options.format) as FormatChoice
const quality = (options: NodeOptions) => Math.min(100, Math.max(1, Number(options.quality) || 0)) / 100

/* ------------------------------------------------------------- helpers */

function pick(keys: Array<keyof PageToolOptions>): NodeOptions {
  return Object.fromEntries(keys.map((key) => [key, structuredClone(DEFAULT_PAGE_TOOL_OPTIONS[key])]))
}

/** A node that runs one of the page tools, with that tool's own option names and translation. */
function page(slug: PageToolSlug, keys: Array<keyof PageToolOptions>, fields: Field[], mode: "each" | "pair" | "combine" = "each", overrides: NodeOptions = {}): NodeSpec {
  return {
    defaults: { ...pick(keys), ...overrides },
    fields,
    run: { kind: "pdf", mode, operation: (options) => toolOperation(slug, { ...DEFAULT_PAGE_TOOL_OPTIONS, ...options } as PageToolOptions) },
  }
}

const op = (mode: "each" | "combine" | "pair", operation: (options: NodeOptions) => PdfOperationOptions): Runner => ({ kind: "pdf", mode, operation })

export const LABEL_STYLES: Field["options"] = [["decimal", "1, 2, 3"], ["roman-lower", "i, ii, iii"], ["roman-upper", "I, II, III"], ["letters-lower", "a, b, c"], ["letters-upper", "A, B, C"], ["none", "Prefix only"]]
export const OCR_LANGUAGE_CHOICES: Field["options"] = [["eng", "English"], ["eng+hin", "English + Hindi"]]
export const BLANK_CHOICES: Array<[BlankSensitivity, string]> = [["strict", "Strict"], ["normal", "Normal"], ["scans", "Scans"]]

/* ---------------------------------------------------------------- specs */

export const NODE_SPECS: Record<NodeKind, NodeSpec> = {
  "input-pdf": { defaults: {}, fields: [], run: { kind: "input" } },
  "input-images": { defaults: {}, fields: [], run: { kind: "input" } },
  "input-files": { defaults: {}, fields: [], run: { kind: "input" } },

  merge: { defaults: {}, fields: [], run: op("combine", () => ({ operation: "pdf.merge" })) },
  split: page("split-pdf", ["splitMode", "pageRange"], [
    { key: "splitMode", label: "Split", input: "select", options: [["every", "Every page"], ["custom", "Ranges"]], inline: true },
    { key: "pageRange", label: "Ranges", input: "text", placeholder: "1-3, 4, 5-7", inline: true, show: (o) => o.splitMode === "custom" },
  ]),
  alternate: page("alternate-mix", ["reverseSecond"], [{ key: "reverseSecond", label: "Reverse the second PDF", input: "toggle", inline: true, hint: "For backs scanned last page first." }], "pair"),
  rotate: {
    defaults: { rotation: 90 },
    fields: [{ key: "rotation", label: "Clockwise", input: "select", options: [[90, "90°"], [180, "180°"], [270, "270°"]], inline: true }],
    run: op("each", (o) => ({ operation: "pdf.rotate", rotation: o.rotation }) as PdfOperationOptions),
  },
  "rotate-angle": page("rotate-custom", ["rotateAngle", "stampPages"], [{ key: "rotateAngle", label: "Angle", input: "number", min: -360, max: 360, suffix: "°", inline: true }, pagesField()]),
  organize: page("organize-pages", ["pageOrder"], [{ key: "pageOrder", label: "Page order", input: "text", placeholder: "3, 1-2", inline: true, hint: "Pages in the order you want them; repeat a page to copy it." }], "each", { pageOrder: "1" }),
  "delete-pages": page("delete-pages", ["removePages"], [{ key: "removePages", label: "Pages to remove", input: "text", placeholder: "2, 4-6", inline: true }], "each", { removePages: "1" }),
  "extract-pages": page("extract-pages", ["extractPages"], [{ key: "extractPages", label: "Pages to keep", input: "text", placeholder: "1-3", inline: true }], "each", { extractPages: "1" }),
  reverse: page("reverse-pages", [], []),
  flip: page("flip-mirror", ["flipDirection"], [{ key: "flipDirection", label: "Direction", input: "select", options: [["horizontal", "Horizontal"], ["vertical", "Vertical"]], inline: true }]),
  crop: page("crop-resize", ["cropMargin", "pageSize"], [
    { key: "cropMargin", label: "Trim each edge", input: "number", min: 0, max: 500, suffix: "mm", inline: true },
    { key: "pageSize", label: "Page size", input: "select", options: [["original", "Keep"], ["a4", "A4"], ["letter", "Letter"]], inline: true },
  ]),
  "fix-page-size": page("fix-page-size", ["fitSize", "fitOrientation", "fitMode", "fitBackground"], [
    { key: "fitSize", label: "Paper", input: "select", options: PAPERS, inline: true },
    { key: "fitOrientation", label: "Orientation", input: "select", options: [["auto", "Match each page"], ["portrait", "Portrait"], ["landscape", "Landscape"]] },
    { key: "fitMode", label: "Fit", input: "select", options: [["fit", "Fit inside"], ["fill", "Fill and crop"]], inline: true },
    { key: "fitBackground", label: "Background", input: "color" },
  ]),
  "pages-per-sheet": page("pages-per-sheet", ["pagesPerSheet", "sheetSize", "sheetBorder"], [
    { key: "pagesPerSheet", label: "Per sheet", input: "select", options: PAGES_PER_SHEET.map((count) => [count, String(count)]), inline: true },
    { key: "sheetSize", label: "Paper", input: "select", options: SHEETS, inline: true },
    { key: "sheetBorder", label: "Border around each page", input: "toggle" },
  ]),
  booklet: page("booklet", ["sheetSize", "bookletBinding"], [
    { key: "sheetSize", label: "Paper", input: "select", options: SHEETS, inline: true },
    { key: "bookletBinding", label: "Binding", input: "select", options: [["left", "Left"], ["right", "Right"]], inline: true },
  ]),
  "blank-pages": page("add-blank-pages", ["blankWhere", "blankAfter", "blankEvery", "blankCount"], [
    { key: "blankWhere", label: "Where", input: "select", options: [["start", "At the start"], ["end", "At the end"], ["after", "After pages"], ["every", "Every few pages"]], inline: true },
    { key: "blankAfter", label: "After pages", input: "text", placeholder: "1, 4", inline: true, show: (o) => o.blankWhere === "after" },
    { key: "blankEvery", label: "Every", input: "number", min: 1, max: 10_000, suffix: "pages", inline: true, show: (o) => o.blankWhere === "every" },
    { key: "blankCount", label: "Blank pages each time", input: "number", min: 1, max: 50 },
  ]),
  "remove-blank-pages": {
    defaults: { sensitivity: "normal" },
    fields: [{ key: "sensitivity", label: "Sensitivity", input: "select", options: BLANK_CHOICES, inline: true, hint: "Scans allows dust, specks and a shadow along the edge." }],
    run: { kind: "remove-blank-pages" },
  },
  "split-halves": page("split-pages-in-half", ["halvesCut"], [{ key: "halvesCut", label: "Cut", input: "select", options: [["vertical", "Left | right"], ["horizontal", "Top / bottom"]], inline: true }]),
  "combine-one-page": page("combine-one-page", ["combineDirection", "combineGapMm", "combineSeparator"], [
    { key: "combineDirection", label: "Direction", input: "select", options: [["vertical", "Top to bottom"], ["horizontal", "Side by side"]], inline: true },
    { key: "combineGapMm", label: "Gap", input: "number", min: 0, max: 100, suffix: "mm" },
    { key: "combineSeparator", label: "Line between pages", input: "toggle" },
  ]),
  posterize: page("posterize-pdf", ["posterRows", "posterColumns", "posterOverlapMm"], [
    { key: "posterRows", label: "Rows", input: "number", min: 1, max: 8, inline: true },
    { key: "posterColumns", label: "Columns", input: "number", min: 1, max: 8, inline: true },
    { key: "posterOverlapMm", label: "Overlap", input: "number", min: 0, max: 50, suffix: "mm" },
  ]),
  "duplex-collate": page("duplex-collate", ["backsReversed"], [{ key: "backsReversed", label: "Backs scanned last page first", input: "toggle", inline: true }]),
  overlay: page("overlay-pdf", ["overlayMode", "overlayRepeat"], [
    { key: "overlayMode", label: "Layer goes", input: "select", options: [["overlay", "On top"], ["underlay", "Underneath"]], inline: true },
    { key: "overlayRepeat", label: "Repeat the layer’s pages", input: "toggle" },
  ], "pair"),

  watermark: page("add-watermark", ["watermarkText", "watermarkLayout", "watermarkSize", "watermarkOpacity", "watermarkAngle", "textColor", "stampPages"], [
    { key: "watermarkText", label: "Text", input: "text", placeholder: "CONFIDENTIAL", inline: true },
    { key: "watermarkLayout", label: "Layout", input: "select", options: [["center", "Centred"], ["tile", "Tiled"]], inline: true },
    { key: "watermarkOpacity", label: "Strength", input: "select", options: [[0.1, "Faint"], [0.2, "Light"], [0.4, "Strong"]] },
    { key: "watermarkSize", label: "Text size", input: "number", min: 4, max: 200, suffix: "pt" },
    { key: "watermarkAngle", label: "Angle", input: "number", min: -360, max: 360, suffix: "°" },
    colorField, pagesField(),
  ]),
  "page-numbers": page("page-numbers", ["numberFormat", "numberPosition", "startNumber", "fontSize", "textColor", "stampPages"], [
    { key: "numberFormat", label: "Format", input: "select", options: [["n", "1"], ["n-of-total", "1 / N"], ["page-n", "Page 1"], ["page-n-of-total", "Page 1 of N"]], inline: true },
    { key: "numberPosition", label: "Position", input: "select", options: POSITIONS, inline: true },
    startField, sizeField, colorField, pagesField(),
  ]),
  "header-footer": page("header-footer", ["headerFooter", "startNumber", "fontSize", "textColor", "stampPages"], [
    ...POSITIONS!.map(([position, label]): Field => ({ key: `headerFooter.${position}`, label: String(label), input: "text", placeholder: position === "bottom-right" ? "Page {n} of {total}" : "", ...(position === "top-center" || position === "bottom-right" ? { inline: true as const } : {}) })),
    sizeField, colorField, pagesField("{n} is the page number, {total} the page count, {file} the file name."),
  ]),
  bates: page("bates-numbering", ["batesPrefix", "batesDigits", "batesPosition", "startNumber", "fontSize", "textColor", "stampPages"], [
    { key: "batesPrefix", label: "Prefix", input: "text", placeholder: "ABC", inline: true },
    { key: "batesDigits", label: "Digits", input: "number", min: 1, max: 12, inline: true },
    { key: "batesPosition", label: "Position", input: "select", options: POSITIONS },
    startField, sizeField, colorField, pagesField(),
  ]),
  grayscale: page("grayscale-pdf", [], []),
  invert: page("invert-colors", [], []),
  background: page("background-color", ["backgroundColor", "stampPages"], [{ key: "backgroundColor", label: "Colour", input: "color", inline: true }, pagesField()]),
  flatten: page("flatten-pdf", [], []),
  "remove-annotations": page("remove-annotations", ["keepLinks"], [{ key: "keepLinks", label: "Keep links", input: "toggle", inline: true }]),
  "page-labels": {
    defaults: { labelStyle: "roman-lower", labelPrefix: "", labelStart: 1 },
    fields: [
      { key: "labelStyle", label: "Style", input: "select", options: LABEL_STYLES, inline: true },
      { key: "labelPrefix", label: "Prefix", input: "text", placeholder: "A-" },
      { key: "labelStart", label: "First number", input: "number", min: 1, max: 1_000_000 },
    ],
    run: op("each", (o) => toolOperation("page-labels", { ...DEFAULT_PAGE_TOOL_OPTIONS, labelRules: [{ fromPage: 1, style: o.labelStyle as PageLabelStyle, prefix: String(o.labelPrefix ?? ""), start: Math.floor(Number(o.labelStart)) || 1 }] })),
  },

  compress: page("compress-pdf", ["compression", "compressionTargetMb"], [
    { key: "compression", label: "Level", input: "select", options: [["lossless", "Lossless"], ["balanced", "Balanced"], ["strong", "Strong"], ["target", "Target size"]], inline: true },
    { key: "compressionTargetMb", label: "Target", input: "number", min: 0.01, max: 1000, step: 0.1, suffix: "MB", inline: true, show: (o) => o.compression === "target" },
  ]),
  repair: page("repair-pdf", [], []),
  ocr: {
    defaults: { language: "eng", dpi: 200, skipText: true },
    fields: [
      { key: "language", label: "Language", input: "select", options: OCR_LANGUAGE_CHOICES, inline: true },
      { key: "dpi", label: "Detail", input: "select", options: [[200, "Standard"], [300, "Small print"]] },
      { key: "skipText", label: "Skip pages that already have text", input: "toggle" },
    ],
    run: { kind: "ocr" },
  },

  protect: {
    defaults: { password: "", ownerPassword: "", allowPrinting: true, allowCopying: true, allowEditing: true },
    fields: [
      { key: "password", label: "Password to open", input: "password", inline: true },
      { key: "allowPrinting", label: "Allow printing", input: "toggle" },
      { key: "allowCopying", label: "Allow copying text", input: "toggle" },
      { key: "allowEditing", label: "Allow editing", input: "toggle" },
      { key: "ownerPassword", label: "Owner password (to change limits)", input: "password", show: (o) => !o.allowPrinting || !o.allowCopying || !o.allowEditing },
    ],
    run: op("each", (o) => ({ operation: "pdf.protect", password: o.password, ownerPassword: o.ownerPassword, allowPrinting: o.allowPrinting, allowCopying: o.allowCopying, allowEditing: o.allowEditing }) as PdfOperationOptions),
  },
  unlock: {
    defaults: { password: "" },
    fields: [{ key: "password", label: "Password", input: "password", inline: true, hint: "Leave empty for PDFs that only limit printing or copying." }],
    run: op("each", (o) => ({ operation: "pdf.unlock", password: String(o.password ?? "") })),
  },
  "edit-metadata": {
    defaults: { title: "", author: "", subject: "", keywords: "" },
    fields: [
      { key: "title", label: "Title", input: "text", inline: true },
      { key: "author", label: "Author", input: "text", inline: true },
      { key: "subject", label: "Subject", input: "text" },
      { key: "keywords", label: "Keywords", input: "text", hint: "Fields left empty keep what each PDF already has." },
    ],
    run: { kind: "edit-metadata" },
  },
  "remove-metadata": {
    defaults: {}, fields: [],
    run: op("each", () => ({ operation: "pdf.set-metadata", clear: true, metadata: { title: "", author: "", subject: "", keywords: "", creator: "", producer: "" } })),
  },

  "images-to-pdf": {
    defaults: { pageSize: "a4", margin: "small" },
    fields: [
      { key: "pageSize", label: "Page size", input: "select", options: [["a4", "A4"], ["letter", "Letter"], ["image", "Fit each image"]], inline: true },
      { key: "margin", label: "Margin", input: "select", options: [["none", "None"], ["small", "Small"], ["large", "Large"]], inline: true },
    ],
    run: { kind: "images-to-pdf", operation: (o) => ({ operation: "pdf.from-images", pageSize: o.pageSize, margin: o.margin }) as PdfOperationOptions },
  },
  "pdf-to-images": {
    defaults: { format: "png", dpi: 150 },
    fields: [
      { key: "format", label: "Format", input: "select", options: [["png", "PNG"], ["jpeg", "JPG"]], inline: true },
      { key: "dpi", label: "Resolution", input: "select", options: [[72, "72 DPI"], [150, "150 DPI"], [300, "300 DPI"]], inline: true },
    ],
    run: { kind: "pdf-to-images" },
  },
  "pdf-to-text": { defaults: {}, fields: [], run: { kind: "pdf-to-text" } },
  "extract-images": page("extract-images", ["minimumImageSize"], [{ key: "minimumImageSize", label: "Skip images smaller than", input: "number", min: 0, max: 2000, suffix: "px", inline: true }]),
  "pdf-to-zip": page("pdf-to-zip", ["zipMode"], [{ key: "zipMode", label: "Pack", input: "select", options: [["originals", "Each PDF"], ["pages", "Each page as a PDF"]], inline: true }], "combine"),

  "image-compress": {
    defaults: { quality: 80, format: "keep" },
    fields: [imageQuality, { key: "format", label: "Save as", input: "select", options: IMAGE_FORMATS, inline: true }],
    run: { kind: "image", job: (o) => ({ kind: "compress", quality: quality(o), format: formatOf(o) }) },
  },
  "image-convert": {
    defaults: { format: "jpeg", quality: 92, background: "#ffffff" },
    fields: [
      { key: "format", label: "Convert to", input: "select", options: [["jpeg", "JPG"], ["png", "PNG"], ["webp", "WebP"]], inline: true },
      { ...imageQuality, show: (o) => o.format !== "png" },
      { key: "background", label: "Background for JPG", input: "color", show: (o) => o.format === "jpeg" },
    ],
    run: { kind: "image", job: (o) => ({ kind: "convert", format: String(o.format) as OutputFormat, quality: quality(o), background: String(o.background) }) },
  },
  "image-resize": {
    defaults: { mode: "longest", size: 1600, percent: 50, width: 1200, format: "keep" },
    fields: [
      { key: "mode", label: "Resize by", input: "select", options: [["longest", "Longest side"], ["percent", "Percentage"], ["width", "Width"]], inline: true },
      { key: "size", label: "Longest side", input: "number", min: 1, max: 32_767, suffix: "px", inline: true, show: (o) => o.mode === "longest" },
      { key: "percent", label: "Scale", input: "number", min: 1, max: 100, suffix: "%", inline: true, show: (o) => o.mode === "percent" },
      { key: "width", label: "Width", input: "number", min: 1, max: 32_767, suffix: "px", inline: true, show: (o) => o.mode === "width" },
      { key: "format", label: "Save as", input: "select", options: IMAGE_FORMATS },
    ],
    run: {
      kind: "image",
      job: (o) => ({
        kind: "resize", format: formatOf(o), quality: 0.92,
        resize: o.mode === "percent" ? { mode: "percent", percent: Number(o.percent), allowUpscale: false }
          : o.mode === "width" ? { mode: "exact", width: Number(o.width), fit: "inside", allowUpscale: false }
            : { mode: "longest", size: Number(o.size), allowUpscale: false },
      }),
    },
  },
  "image-crop": {
    defaults: { aspect: "1:1", format: "keep" },
    fields: [
      { key: "aspect", label: "Aspect ratio", input: "select", options: [["1:1", "1:1 square"], ["4:5", "4:5"], ["3:2", "3:2"], ["16:9", "16:9"], ["9:16", "9:16"]], inline: true },
      { key: "format", label: "Save as", input: "select", options: IMAGE_FORMATS },
    ],
    run: { kind: "image", job: (o) => ({ kind: "crop", crop: { aspect: ratio(String(o.aspect)) }, format: formatOf(o), quality: 0.92 }) },
  },
  "image-strip": { defaults: {}, fields: [], run: { kind: "image", job: () => ({ kind: "strip" }) } },

  output: { defaults: { fileName: "output" }, fields: [{ key: "fileName", label: "File name", input: "text", placeholder: "output", inline: true }], run: { kind: "download", zip: false } },
  "output-zip": { defaults: { fileName: "output" }, fields: [{ key: "fileName", label: "ZIP name", input: "text", placeholder: "output", inline: true }], run: { kind: "download", zip: true } },
}

function ratio(aspect: string) {
  const [width, height] = aspect.split(":").map(Number)
  return width > 0 && height > 0 ? width / height : 1
}

/** Settings that are never saved or exported (BentoPDF blanks them too). */
export const SECRET_OPTIONS = new Set(["password", "ownerPassword"])

export function defaultsFor(kind: NodeKind): NodeOptions {
  return structuredClone(NODE_SPECS[kind].defaults)
}

export function visibleFields(kind: NodeKind, options: NodeOptions) {
  return NODE_SPECS[kind].fields.filter((field) => !field.show || field.show(options))
}

/* ----------------------------------------------------------- validation */

const placeholderPdf = (id: string): PdfSource => ({ id, file: new File(["%PDF"], `${id}.pdf`, { type: "application/pdf" }) })
const placeholderImage = (): PdfSource => ({ id: "image", file: new File(["image"], "check.png", { type: "image/png" }) })
const identity = { version: 1, jobId: "check", sessionId: "check", revision: 0 } as const

function numberBetween(options: NodeOptions, key: string, min: number, max: number) {
  const value = Number(options[key])
  return Number.isFinite(value) && value >= min && value <= max
}

/** What's wrong with a node's settings, checked with the same rules the engines use; null when fine. */
export function optionProblem(kind: NodeKind, options: NodeOptions): string | null {
  const spec = NODE_SPECS[kind]
  for (const field of visibleFields(kind, options)) {
    const value = getOption(options, field.key)
    if (field.input === "select" && !field.options!.some(([choice]) => choice === value)) return `Choose a ${field.label.toLowerCase()}.`
    if (field.input === "number" && (!numberBetween({ value }, "value", field.min ?? -Infinity, field.max ?? Infinity))) return `${field.label} must be between ${field.min} and ${field.max}.`
    if (field.input === "toggle" && typeof value !== "boolean") return `Choose whether to ${field.label.toLowerCase()}.`
    if ((field.input === "text" || field.input === "password") && typeof value !== "string") return `Enter the ${field.label.toLowerCase()}.`
    if (field.input === "color" && !/^#[0-9a-f]{6}$/i.test(String(value))) return `Choose a colour for ${field.label.toLowerCase()}.`
  }
  const run = spec.run
  try {
    if (run.kind === "pdf" && kind !== "merge") {
      const sources = run.mode === "pair" ? [placeholderPdf("a"), placeholderPdf("b")] : [placeholderPdf("a")]
      validatePdfJobRequest({ ...identity, ...run.operation(options), sources })
    } else if (run.kind === "images-to-pdf") {
      validateImageSources([placeholderImage()])
      validatePdfJobRequest({ ...identity, ...run.operation(options), sources: [placeholderImage()] })
    }
  } catch (error) {
    return documentError(error).message
  }
  if (kind === "edit-metadata" && ["title", "author", "subject", "keywords"].some((key) => String(options[key]).length > 2000)) return "Keep each detail under 2,000 characters."
  if ((kind === "output" || kind === "output-zip") && String(options.fileName ?? "").length > 150) return "Keep the file name under 150 characters."
  return null
}

/** The human name for a node kind, from the catalog. */
export const nodeName = (kind: NodeKind) => NODE_CATALOG[kind].name
