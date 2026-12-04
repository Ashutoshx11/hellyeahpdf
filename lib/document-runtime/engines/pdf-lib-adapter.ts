import { EncryptedPDFError, PDFArray, PDFDict, PDFDocument, PDFRef, PDFStream, ParseSpeeds, degrees, type PDFObject, type PDFPage } from "pdf-lib"

import { DocumentJobError, type PdfArtifact, type PdfRotation, type PdfSource } from "../contracts.ts"
import { countSignatures } from "./pdf-lib-signatures.ts"
import { detachStructure, restoreStructure, type CopiedPart } from "./pdf-lib-structure.ts"

// The engines run in the PDF worker, where nothing else waits for the thread. By default pdf-lib pauses on a
// timer every 100 objects it reads and every 50 it writes (at least 4 ms each in a browser), which only adds waiting.
/** PDFDocument.load options for the worker: keep the file's own metadata, read without pauses. */
export const readOptions = { updateMetadata: false, parseSpeed: ParseSpeeds.Fastest } as const
/** Spread into PDFDocument.save options in the worker: write without pauses. */
export const noPauses = { objectsPerTick: Infinity } as const

export type OutputStage = "merging" | "transforming" | "saving" | "validating"

export function outputBaseName(fileName: string) {
  return fileName.replace(/\.pdf$/i, "").replace(/[^a-z0-9-_]+/gi, "-").replace(/^-|-$/g, "") || "document"
}

const encryptKey = new TextEncoder().encode("/Encrypt")

/**
 * True when the file declares encryption. pdf-lib often fails on encrypted object streams before it can
 * say "encrypted", but the /Encrypt key itself is never encrypted (same check BentoPDF uses).
 */
export function declaresEncryption(bytes: Uint8Array) {
  for (let index = bytes.indexOf(encryptKey[0]); index !== -1; index = bytes.indexOf(encryptKey[0], index + 1)) {
    if (encryptKey.every((byte, offset) => bytes[index + offset] === byte)) return true
  }
  return false
}

export async function openSource(source: PdfSource) {
  const bytes = new Uint8Array(await source.file.arrayBuffer())
  try {
    const document = await PDFDocument.load(bytes, readOptions)
    if (!document.getPageCount()) throw new Error("Empty document")
    return document
  } catch (error) {
    if (error instanceof EncryptedPDFError || declaresEncryption(bytes)) {
      throw new DocumentJobError("PASSWORD_PROTECTED", `“${source.file.name}” is locked. Unlock it first; you’ll be asked for its password if it has one.`)
    }
    throw new DocumentJobError("INVALID_PDF", `“${source.file.name}” could not be opened as a PDF. Choose a valid, unlocked copy.`)
  }
}

export async function inspectPdf(source: PdfSource) {
  const document = await openSource(source)
  return { pageCount: document.getPageCount(), signatures: countSignatures(document) }
}

/** Saves, then re-reads the bytes to prove the page count (and `check`, given the re-read copy) before anything is returned. */
export async function saveVerified(
  output: PDFDocument,
  expectedPages: number,
  failure: string,
  onProgress: (stage: OutputStage) => void = () => {},
  check: (reopened: PDFDocument) => boolean = () => true,
) {
  onProgress("saving")
  const bytes = await output.save({ useObjectStreams: true, updateFieldAppearances: true, ...noPauses })
  onProgress("validating")
  try {
    const reopened = await PDFDocument.load(bytes, readOptions)
    if (reopened.getPageCount() !== expectedPages) throw new Error("Unexpected page count")
    if (!check(reopened)) throw new Error("Unexpected output")
  } catch {
    throw new DocumentJobError("INVALID_OUTPUT", failure)
  }
  return bytes
}

export async function mergePdfSources(
  sources: PdfSource[],
  onProgress: (stage: OutputStage, completed?: number, total?: number) => void,
): Promise<PdfArtifact> {
  const output = await PDFDocument.create()
  let expectedPages = 0
  const parts: CopiedPart[] = []
  onProgress("merging", 0, sources.length)
  for (let index = 0; index < sources.length; index += 1) {
    const source = await openSource(sources[index])
    // Bookmarks, links and form fields of every file follow their pages into the merged file.
    const structure = detachStructure(source)
    const indices = source.getPageIndices()
    const pages = await output.copyPages(source, indices)
    for (const page of pages) output.addPage(page)
    parts.push({ structure, indices, pages })
    expectedPages += source.getPageCount()
    onProgress("merging", index + 1, sources.length)
  }
  restoreStructure(output, parts)
  dropUnreachable(output)
  const bytes = await saveVerified(output, expectedPages, "The merged PDF could not be verified. Your source files are unchanged; please try again.", onProgress)
  return {
    blob: new Blob([new Uint8Array(bytes)], { type: "application/pdf" }),
    fileName: "merged.pdf",
    pageCount: expectedPages,
    sourceIds: sources.map((source) => source.id),
  }
}

/**
 * How far a page is turned for display: 0, 90, 180 or 270, whatever form its /Rotate takes (inherited,
 * negative, or past 360). A value that isn't a multiple of 90 is ignored, as PDF viewers ignore it.
 */
export function pageTurn(page: PDFPage) {
  const angle = page.getRotation().angle
  return Number.isFinite(angle) && angle % 90 === 0 ? ((angle % 360) + 360) % 360 : 0
}

export async function rotatePdfSource(
  source: PdfSource,
  rotation: PdfRotation,
  onProgress: (stage: OutputStage, completed?: number, total?: number) => void,
): Promise<PdfArtifact> {
  const document = await openSource(source)
  const pages = document.getPages()
  // Add to the existing rotation so already-rotated scans turn by the requested amount.
  const expectedAngles = pages.map((page) => (pageTurn(page) + rotation) % 360)
  onProgress("transforming", 0, pages.length)
  pages.forEach((page, index) => {
    page.setRotation(degrees(expectedAngles[index]))
    onProgress("transforming", index + 1, pages.length)
  })
  const failure = "The rotated PDF could not be verified. Your original file is unchanged; please try again."
  // Beyond the page count, check every page really ended up at its expected angle (on the same re-read copy).
  const bytes = await saveVerified(document, pages.length, failure, onProgress,
    (reopened) => reopened.getPages().every((page, index) => page.getRotation().angle === expectedAngles[index]))
  return {
    blob: new Blob([new Uint8Array(bytes)], { type: "application/pdf" }),
    fileName: `${outputBaseName(source.file.name)}-rotated.pdf`,
    pageCount: pages.length,
    sourceIds: [source.id],
  }
}

type Box = { x: number; y: number; width: number; height: number }

/** A box with its corners in either order (some files write [0 792 612 0]), as lower-left plus size. */
function normalizedBox({ x, y, width, height }: Box): Box {
  return { x: Math.min(x, x + width), y: Math.min(y, y + height), width: Math.abs(width), height: Math.abs(height) }
}

/**
 * The part of the page a viewer shows: the crop box clipped to the media box, with either corner order
 * accepted. This is what pdf.js and PDFium draw, so placements measured on a preview land in the same place.
 */
export function visibleBox(page: PDFPage): Box {
  const media = normalizedBox(page.getMediaBox())
  const crop = normalizedBox(page.getCropBox())
  const left = Math.max(media.x, crop.x)
  const bottom = Math.max(media.y, crop.y)
  const right = Math.min(media.x + media.width, crop.x + crop.width)
  const top = Math.min(media.y + media.height, crop.y + crop.height)
  // A crop box outside the media box is ignored, as viewers do.
  return right > left && top > bottom ? { x: left, y: bottom, width: right - left, height: top - bottom } : media
}

/** The page's /Rotate as 0, 90, 180 or 270; viewers ignore a value that isn't a multiple of 90. */
export function displayedTurn(page: PDFPage) {
  return pageTurn(page)
}

/**
 * The page as it is displayed (after /Rotate, within the crop box): its size, and a function that maps a
 * point and angle on that displayed page back into the page's own coordinates.
 */
export function displayedPage(page: PDFPage) {
  const box = visibleBox(page)
  const turn = pageTurn(page)
  const [width, height] = turn === 90 || turn === 270 ? [box.height, box.width] : [box.width, box.height]
  const toPage = (vx: number, vy: number, angle = 0) => {
    const [x, y] = turn === 90 ? [box.width - vy, vx] : turn === 180 ? [box.width - vx, box.height - vy] : turn === 270 ? [vy, box.height - vx] : [vx, vy]
    return { x: box.x + x, y: box.y + y, angle: angle + turn }
  }
  return { width, height, toPage }
}

/**
 * Deletes every object nothing in the document points to any more, the way BentoPDF does with a qpdf
 * rewrite. pdf-lib otherwise saves everything it loaded, so an unlinked XMP stream or an older Info
 * dictionary would still be readable inside the file.
 */
export function dropUnreachable(document: PDFDocument) {
  const reached = new Set<string>()
  const pending: PDFObject[] = [document.context.trailerInfo.Root, document.context.trailerInfo.Info, document.context.trailerInfo.Encrypt].filter(Boolean) as PDFObject[]
  while (pending.length) {
    const value = pending.pop()!
    if (value instanceof PDFRef) {
      if (reached.has(value.tag)) continue
      reached.add(value.tag)
      const target = document.context.lookup(value)
      if (target) pending.push(target)
    } else if (value instanceof PDFDict) {
      pending.push(...value.values())
    } else if (value instanceof PDFStream) {
      pending.push(...value.dict.values())
    } else if (value instanceof PDFArray) {
      pending.push(...value.asArray())
    }
  }
  for (const [ref] of document.context.enumerateIndirectObjects()) if (!reached.has(ref.tag)) document.context.delete(ref)
}
