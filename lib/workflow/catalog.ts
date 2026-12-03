/**
 * What Workflow Studio offers, as plain data: the kinds of data that flow between nodes, the node
 * categories, every node with its typed inputs and output, and the starter templates. The builder adds
 * each node's settings and the engine it runs (features/workflows/model/nodes.ts); the sidebar and the
 * studio's home page read this file alone. No React, so it works in Node tests too.
 *
 * The categories, typed sockets and template idea follow BentoPDF's workflow builder
 * (© BentoPDF contributors, AGPL-3.0; src/js/workflow/nodes/registry.ts and sockets.ts).
 */

import type { IconName } from "../registry/types.ts"

/** What travels along a connection. Every connection carries one or more files of one type. */
export type DataType = "pdf" | "image" | "text" | "zip" | "file"

export const DATA_TYPES: DataType[] = ["pdf", "image", "text", "zip", "file"]
export const DATA_TYPE_LABEL: Record<DataType, string> = { pdf: "PDF", image: "Images", text: "Text", zip: "ZIP", file: "Files" }

/** One input socket. `many` sockets take several connections (Merge's "PDFs"); the rest take one. */
export type InputSocket = { id: string; label: string; accepts: DataType[] | "any"; many: boolean }

export type NodeCategoryId = "input" | "organize" | "edit" | "optimize" | "secure" | "convert" | "image" | "output"

export const NODE_CATEGORIES: Array<{ id: NodeCategoryId; name: string; description: string }> = [
  { id: "input", name: "Input", description: "The files a run starts from." },
  { id: "organize", name: "Organize & Manage", description: "Merge, split, reorder and reshape pages." },
  { id: "edit", name: "Edit & Annotate", description: "Stamp text, recolour and clean up pages." },
  { id: "optimize", name: "Optimize & Repair", description: "Smaller files, fixed files, searchable scans." },
  { id: "secure", name: "Secure PDF", description: "Passwords and document details." },
  { id: "convert", name: "Convert", description: "Between PDFs, images and text." },
  { id: "image", name: "Image", description: "Image Studio's batch tools." },
  { id: "output", name: "Output", description: "Where results are downloaded." },
]

export type NodeKind =
  | "input-pdf" | "input-images" | "input-files"
  | "merge" | "split" | "alternate" | "rotate" | "rotate-angle" | "organize" | "delete-pages" | "extract-pages" | "reverse" | "flip" | "crop"
  | "fix-page-size" | "pages-per-sheet" | "booklet" | "blank-pages" | "remove-blank-pages" | "split-halves" | "combine-one-page" | "posterize"
  | "duplex-collate" | "overlay"
  | "watermark" | "page-numbers" | "header-footer" | "bates" | "grayscale" | "invert" | "background" | "flatten" | "remove-annotations" | "page-labels"
  | "compress" | "repair" | "ocr"
  | "protect" | "unlock" | "edit-metadata" | "remove-metadata"
  | "images-to-pdf" | "pdf-to-images" | "pdf-to-text" | "extract-images" | "pdf-to-zip"
  | "image-compress" | "image-convert" | "image-resize" | "image-crop" | "image-strip"
  | "output" | "output-zip"

export type CatalogEntry = {
  name: string
  description: string
  category: NodeCategoryId
  icon: IconName
  inputs: InputSocket[]
  /** What the node passes on; null for downloads, which end a branch. */
  output: DataType | null
  /** The tool page whose engine this node runs, by registry id. */
  tool?: string
  /** Extra words for the palette search. */
  keywords?: string
}

const pdfIn: InputSocket[] = [{ id: "in", label: "PDF", accepts: ["pdf"], many: false }]
const imagesIn: InputSocket[] = [{ id: "in", label: "Images", accepts: ["image"], many: false }]
const anyIn: InputSocket[] = [{ id: "in", label: "Any", accepts: "any", many: true }]
const pdfNode = (category: NodeCategoryId, tool: string, icon: IconName, name: string, description: string, keywords?: string): CatalogEntry =>
  ({ name, description, category, icon, inputs: pdfIn, output: "pdf", tool, keywords })
const imageNode = (tool: string, icon: IconName, name: string, description: string, keywords?: string): CatalogEntry =>
  ({ name, description, category: "image", icon, inputs: imagesIn, output: "image", tool, keywords })

export const NODE_CATALOG: Record<NodeKind, CatalogEntry> = {
  "input-pdf": { name: "PDF input", description: "PDFs you add before each run. Locked ones are unlocked as you add them.", category: "input", icon: "PiFilePdf", inputs: [], output: "pdf", keywords: "files upload" },
  "input-images": { name: "Image input", description: "Photos and scans: JPG, PNG, WebP, GIF, BMP or AVIF.", category: "input", icon: "PiImages", inputs: [], output: "image", keywords: "photos pictures upload" },
  "input-files": { name: "File input", description: "Any files, passed on untouched, such as extras for a ZIP.", category: "input", icon: "PiFolders", inputs: [], output: "file", keywords: "any upload" },

  merge: { name: "Merge PDFs", description: "Joins every PDF connected, top to bottom.", category: "organize", icon: "PiCopySimple", inputs: [{ id: "in", label: "PDFs", accepts: ["pdf"], many: true }], output: "pdf", tool: "merge-pdfs", keywords: "combine join" },
  split: pdfNode("organize", "split-pdf", "PiScissors", "Split PDF", "One PDF per page, or per range you list.", "separate"),
  alternate: {
    name: "Alternate & mix", description: "Interleaves the pages of two PDFs: 1 from the first, 1 from the second…", category: "organize", icon: "PiStack",
    inputs: [{ id: "first", label: "First", accepts: ["pdf"], many: false }, { id: "second", label: "Second", accepts: ["pdf"], many: false }], output: "pdf", tool: "alternate-mix", keywords: "interleave",
  },
  rotate: pdfNode("organize", "rotate-pdf", "PiArrowClockwise", "Rotate", "Turns every page by 90°, 180° or 270°.", "turn"),
  "rotate-angle": pdfNode("organize", "rotate-custom", "PiArrowArcRight", "Rotate by any angle", "Straightens pages by a few degrees, or any angle.", "deskew tilt"),
  organize: pdfNode("organize", "organize-pages", "PiSquaresFour", "Choose page order", "Reorder, drop or repeat pages, such as 3, 1-2.", "reorder rearrange"),
  "delete-pages": pdfNode("organize", "delete-pages", "PiFileMinus", "Delete pages", "Removes the pages you list.", "remove"),
  "extract-pages": pdfNode("organize", "extract-pages", "PiExport", "Extract pages", "Keeps only the pages you list.", "select"),
  reverse: pdfNode("organize", "reverse-pages", "PiArrowsDownUp", "Reverse pages", "Puts the last page first."),
  flip: pdfNode("organize", "flip-mirror", "PiFlipHorizontal", "Flip / mirror", "Mirrors every page.", "mirror"),
  crop: pdfNode("organize", "crop-resize", "PiCrop", "Crop & resize", "Trims margins, or fits pages to a paper size.", "trim margins"),
  "fix-page-size": pdfNode("organize", "fix-page-size", "PiArrowsOutSimple", "Fix page size", "Puts every page on the same paper size.", "a4 letter normalize"),
  "pages-per-sheet": pdfNode("organize", "pages-per-sheet", "PiGridFour", "Pages per sheet", "Puts 2 to 16 pages on each sheet (N-up).", "n-up nup print"),
  booklet: pdfNode("organize", "booklet", "PiBookOpenText", "Make a booklet", "Booklet order, to print double-sided and fold.", "print fold"),
  "blank-pages": pdfNode("organize", "add-blank-pages", "PiFilePlus", "Add blank pages", "Inserts blank pages at the start, the end or every few pages.", "insert"),
  "remove-blank-pages": pdfNode("organize", "remove-blank-pages", "PiFileDashed", "Remove blank pages", "Finds empty pages by looking at them, and drops them.", "empty scan cleanup"),
  "split-halves": pdfNode("organize", "split-pages-in-half", "PiSquareSplitHorizontal", "Split pages in half", "Cuts every page in two, such as scanned spreads.", "spread"),
  "combine-one-page": pdfNode("organize", "combine-one-page", "PiArrowsInLineVertical", "Combine into one page", "Joins all pages into one long page.", "long stitch"),
  posterize: pdfNode("organize", "posterize-pdf", "PiSquaresFour", "Posterize", "Cuts each page into tiles to print large.", "poster tile"),
  "duplex-collate": pdfNode("organize", "duplex-collate", "PiCards", "Collate two-sided scan", "Fronts then backs, put back in page order.", "duplex scan"),
  overlay: {
    name: "Overlay PDFs", description: "Lays a PDF (a letterhead or stamp) over or under every page.", category: "organize", icon: "PiStackPlus",
    inputs: [{ id: "base", label: "Pages", accepts: ["pdf"], many: false }, { id: "layer", label: "Layer", accepts: ["pdf"], many: false }], output: "pdf", tool: "overlay-pdf", keywords: "letterhead underlay stamp",
  },

  watermark: pdfNode("edit", "add-watermark", "PiDrop", "Watermark", "Writes text such as DRAFT across every page.", "stamp confidential"),
  "page-numbers": pdfNode("edit", "page-numbers", "PiHash", "Page numbers", "Numbers every page.", "numbering"),
  "header-footer": pdfNode("edit", "header-footer", "PiRows", "Header & footer", "Text along the top and bottom of every page.", "running head"),
  bates: pdfNode("edit", "bates-numbering", "PiStamp", "Bates numbering", "Legal page stamps such as ABC000001.", "legal"),
  grayscale: pdfNode("edit", "grayscale-pdf", "PiCircleHalf", "Grayscale", "Turns colours into shades of grey; text stays text.", "black white greyscale"),
  invert: pdfNode("edit", "invert-colors", "PiSwap", "Invert colours", "Swaps light and dark; text stays text.", "dark mode negative"),
  background: pdfNode("edit", "background-color", "PiPaintBucket", "Background colour", "Paints a colour behind the pages.", "color"),
  flatten: pdfNode("edit", "flatten-pdf", "PiStackSimple", "Flatten", "Makes filled forms and comments permanent.", "forms"),
  "remove-annotations": pdfNode("edit", "remove-annotations", "PiEraser", "Remove annotations", "Strips comments, highlights and drawings.", "comments"),
  "page-labels": pdfNode("edit", "page-labels", "PiListNumbers", "Page labels", "Sets the page numbers viewers show, such as i, ii, iii.", "roman"),

  compress: pdfNode("optimize", "compress-pdf", "PiArrowsIn", "Compress", "Shrinks photos and scans inside the PDF.", "smaller size optimize"),
  repair: pdfNode("optimize", "repair-pdf", "PiWrench", "Repair", "Rebuilds a damaged PDF.", "fix broken"),
  ocr: pdfNode("optimize", "ocr-pdf", "PiTextT", "OCR", "Reads scanned pages so their text can be searched and copied.", "searchable text recognition tesseract"),

  protect: pdfNode("secure", "protect-pdf", "PiLock", "Protect", "Adds a password (AES-256). Connect it straight to a download.", "encrypt password"),
  unlock: pdfNode("secure", "unlock-pdf", "PiLockOpen", "Unlock", "Removes a password you know.", "decrypt password"),
  "edit-metadata": pdfNode("secure", "edit-metadata", "PiTag", "Edit metadata", "Sets the title, author, subject and keywords.", "properties info"),
  "remove-metadata": pdfNode("secure", "edit-metadata", "PiFingerprint", "Remove metadata", "Clears the title, author and other hidden details.", "privacy strip clean"),

  "images-to-pdf": { name: "Images to PDF", description: "Puts all the images into one PDF, one per page.", category: "convert", icon: "PiImage", inputs: imagesIn, output: "pdf", tool: "images-to-pdf", keywords: "jpg png photos" },
  "pdf-to-images": { name: "PDF to images", description: "Renders each page as a PNG or JPG.", category: "convert", icon: "PiImages", inputs: pdfIn, output: "image", tool: "pdf-to-images", keywords: "png jpg render" },
  "pdf-to-text": { name: "PDF to text", description: "Saves the text of each PDF as a .txt file.", category: "convert", icon: "PiFileTxt", inputs: pdfIn, output: "text", tool: "pdf-to-text", keywords: "txt extract" },
  "extract-images": { name: "Extract images", description: "Saves the pictures inside each PDF.", category: "convert", icon: "PiImageSquare", inputs: pdfIn, output: "image", tool: "extract-images", keywords: "export pictures" },
  "pdf-to-zip": { name: "PDF to ZIP", description: "Packs the PDFs, or every page as its own PDF, into one ZIP.", category: "convert", icon: "PiFileZip", inputs: [{ id: "in", label: "PDFs", accepts: ["pdf"], many: true }], output: "zip", tool: "pdf-to-zip", keywords: "archive pack" },

  "image-compress": imageNode("compress-image", "PiArrowsIn", "Compress images", "Smaller files at a quality you choose.", "smaller jpg webp"),
  "image-convert": imageNode("convert-image", "PiArrowsClockwise", "Convert images", "Saves as JPG, PNG or WebP.", "format jpg png webp"),
  "image-resize": imageNode("resize-image", "PiResize", "Resize images", "Scales to a longest side, a percentage or a width.", "scale smaller"),
  "image-crop": imageNode("crop-image", "PiCrop", "Crop images", "Centres a crop to an aspect ratio such as 1:1 or 16:9.", "square aspect"),
  "image-strip": imageNode("remove-image-metadata", "PiFingerprint", "Remove image metadata", "Strips EXIF, GPS location and camera details.", "exif gps privacy"),

  output: { name: "Download", description: "Saves the result: one file as it is, several as a ZIP.", category: "output", icon: "PiExport", inputs: anyIn, output: null, keywords: "save output file" },
  "output-zip": { name: "Download ZIP", description: "Saves everything connected in one ZIP.", category: "output", icon: "PiArchive", inputs: anyIn, output: null, keywords: "save output archive" },
}

export const NODE_KINDS = Object.keys(NODE_CATALOG) as NodeKind[]
export const isNodeKind = (value: unknown): value is NodeKind => typeof value === "string" && Object.hasOwn(NODE_CATALOG, value)

/** Node kinds by category, in catalog order, for the palette and the sidebar. */
export function nodesInCategory(category: NodeCategoryId) {
  return NODE_KINDS.filter((kind) => NODE_CATALOG[kind].category === category)
}

/* ------------------------------------------------------------- templates */

/** A template as data: nodes by id with only the settings that differ from the defaults. */
export type TemplateDefinition = {
  id: string
  name: string
  description: string
  nodes: Array<{ id: string; kind: NodeKind; x: number; y: number; options?: Record<string, unknown> }>
  edges: Array<{ source: string; target: string; targetHandle?: string }>
}

// Laid out in rows of two, so a template fits the canvas at a readable size beside the node list and settings.
export const TEMPLATES: TemplateDefinition[] = [
  {
    id: "merge-compress", name: "Merge → compress → download", description: "Joins your PDFs into one and makes it smaller.",
    nodes: [
      { id: "pdfs", kind: "input-pdf", x: 0, y: 0 }, { id: "merge", kind: "merge", x: 300, y: 0 },
      { id: "compress", kind: "compress", x: 0, y: 170 }, { id: "save", kind: "output", x: 300, y: 170, options: { fileName: "merged" } },
    ],
    edges: [{ source: "pdfs", target: "merge" }, { source: "merge", target: "compress" }, { source: "compress", target: "save" }],
  },
  {
    id: "scan-cleanup", name: "Scan cleanup", description: "Removes blank pages, makes the text searchable with OCR, then compresses.",
    nodes: [
      { id: "scans", kind: "input-pdf", x: 0, y: 0 }, { id: "blanks", kind: "remove-blank-pages", x: 300, y: 0, options: { sensitivity: "scans" } },
      { id: "ocr", kind: "ocr", x: 0, y: 170 }, { id: "compress", kind: "compress", x: 300, y: 170 },
      { id: "save", kind: "output", x: 0, y: 340, options: { fileName: "clean-scan" } },
    ],
    edges: [{ source: "scans", target: "blanks" }, { source: "blanks", target: "ocr" }, { source: "ocr", target: "compress" }, { source: "compress", target: "save" }],
  },
  {
    id: "number-watermark", name: "Number & watermark", description: "Adds page numbers and a DRAFT watermark to each PDF.",
    nodes: [
      { id: "pdfs", kind: "input-pdf", x: 0, y: 0 }, { id: "numbers", kind: "page-numbers", x: 300, y: 0 },
      { id: "mark", kind: "watermark", x: 0, y: 170, options: { text: "DRAFT" } }, { id: "save", kind: "output", x: 300, y: 170, options: { fileName: "numbered" } },
    ],
    edges: [{ source: "pdfs", target: "numbers" }, { source: "numbers", target: "mark" }, { source: "mark", target: "save" }],
  },
  {
    id: "photos-to-pdf", name: "Photos → resize → PDF", description: "Scales photos down, then puts them into one PDF.",
    nodes: [
      { id: "photos", kind: "input-images", x: 0, y: 0 }, { id: "resize", kind: "image-resize", x: 300, y: 0 },
      { id: "pdf", kind: "images-to-pdf", x: 0, y: 170 }, { id: "save", kind: "output", x: 300, y: 170, options: { fileName: "photos" } },
    ],
    edges: [{ source: "photos", target: "resize" }, { source: "resize", target: "pdf" }, { source: "pdf", target: "save" }],
  },
  {
    id: "protect-batch", name: "Protect a batch", description: "Locks every PDF with the same password, in one ZIP.",
    nodes: [
      { id: "pdfs", kind: "input-pdf", x: 0, y: 0 }, { id: "clean", kind: "remove-metadata", x: 300, y: 0 },
      { id: "lock", kind: "protect", x: 0, y: 170 }, { id: "save", kind: "output-zip", x: 300, y: 170, options: { fileName: "protected" } },
    ],
    edges: [{ source: "pdfs", target: "clean" }, { source: "clean", target: "lock" }, { source: "lock", target: "save" }],
  },
  {
    id: "share-photos", name: "Clean photos for sharing", description: "Strips location and camera details, then compresses each photo.",
    nodes: [
      { id: "photos", kind: "input-images", x: 0, y: 0 }, { id: "strip", kind: "image-strip", x: 300, y: 0 },
      { id: "compress", kind: "image-compress", x: 0, y: 170 }, { id: "save", kind: "output-zip", x: 300, y: 170, options: { fileName: "photos" } },
    ],
    edges: [{ source: "photos", target: "strip" }, { source: "strip", target: "compress" }, { source: "compress", target: "save" }],
  },
]

export const getTemplate = (id: string) => TEMPLATES.find((template) => template.id === id)

/* -------------------------------------------------------------- linking */

export const BUILDER_PATH = "/tools/workflow-builder"

/** Links into the builder. The hash is read once the builder opens, so these work from any page. */
export const builderLinks = {
  new: () => `${BUILDER_PATH}#new`,
  open: (id: string) => `${BUILDER_PATH}#open=${encodeURIComponent(id)}`,
  template: (id: string) => `${BUILDER_PATH}#template=${encodeURIComponent(id)}`,
  nodes: (category: NodeCategoryId) => `${BUILDER_PATH}#nodes=${category}`,
}

/** Sent after a link above is followed while the builder is already open (the hash alone changes then). */
export const BUILDER_INTENT_EVENT = "hell-yeah-pdf-workflow-intent"
export function announceBuilderIntent() {
  window.setTimeout(() => window.dispatchEvent(new Event(BUILDER_INTENT_EVENT)), 30)
}
