import { PDFDict, PDFDocument, PDFHexString, PDFName, PDFRawStream, PDFStream, PDFString, decodePDFRawStream, rgb } from "pdf-lib"

import { DocumentJobError, type PdfArtifact, type PdfMetadata, type PdfProgress, type PdfSource, type StampFont } from "../contracts.ts"
import { browserFonts, fontPicker, type FontLoader } from "./pdf-lib-annotate.ts"
import { dropUnreachable, noPauses, openSource, outputBaseName, readOptions, saveVerified } from "./pdf-lib-adapter.ts"
import { buildXmp, decodeXmp, readXmp } from "./xmp-metadata.ts"

type Report = (stage: PdfProgress["stage"], completed?: number, total?: number) => void

const sizes = { a4: [595.28, 841.89], letter: [612, 792] } as const
const MARGIN = 56

export type TextToPdfOptions = { text: string; fontSize: number; pageSize: "a4" | "letter"; font: StampFont; title: string }

/**
 * Lays plain text out on pages: lines wrap at word boundaries (long words break where they must), blank
 * lines are kept, tabs become four spaces and a form feed starts a new page.
 */
export async function textToPdf(options: TextToPdfOptions, report: Report, loadFont: FontLoader = browserFonts): Promise<PdfArtifact> {
  const text = options.text.replace(/\r\n?/g, "\n").replace(/\t/g, "    ")
  if (!text.trim()) throw new DocumentJobError("INVALID_REQUEST", "Type or add some text first.")
  const document = await PDFDocument.create()
  const pick = fontPicker(document, loadFont)
  const style = { font: options.font, bold: false, fontSize: options.fontSize }
  const [width, height] = sizes[options.pageSize]
  const usable = width - MARGIN * 2
  const lineHeight = options.fontSize * 1.4
  // One typeface for the whole document where possible: with any Hindi, every line uses Noto Sans
  // Devanagari (which also has Latin, digits and ₹); otherwise, if any line needs DejaVu, every line uses it.
  const lines = text.split(/[\n\f]/).filter((line) => line.trim())
  const plainFace = (await pick(style, "a")).typeface
  let prefer: "standard" | "unicode" | "devanagari" = "standard"
  for (const line of lines) {
    const face = await pick(style, line)
    if (face.typeface === "devanagari") { prefer = "devanagari"; break }
    if (face.typeface !== plainFace) prefer = "unicode"
  }
  const measure = async (line: string) => (await pick(style, line, prefer)).width

  // Wrap each source line into lines that fit the usable width.
  const wrap = async (line: string) => {
    if (!line.trim()) return [""]
    const lines: string[] = []
    let current = ""
    for (const word of line.split(/(?<= )/)) {
      const candidate = current + word
      if (!current || await measure(candidate.trimEnd()) <= usable) { current = candidate; continue }
      lines.push(current.trimEnd())
      current = word
    }
    if (current) lines.push(current.trimEnd())
    // A word wider than the page is split by characters.
    const fitted: string[] = []
    for (const item of lines) {
      let rest = item
      while (rest && await measure(rest) > usable) {
        let cut = rest.length - 1
        while (cut > 1 && await measure(rest.slice(0, cut)) > usable) cut = Math.floor(cut * 0.9)
        fitted.push(rest.slice(0, cut))
        rest = rest.slice(cut)
      }
      fitted.push(rest)
    }
    return fitted
  }

  const sections = text.split("\f")
  let page = document.addPage([width, height])
  let y = height - MARGIN - options.fontSize
  let written = 0
  const total = text.split("\n").length
  for (const [sectionIndex, section] of sections.entries()) {
    if (sectionIndex > 0) { page = document.addPage([width, height]); y = height - MARGIN - options.fontSize }
    for (const line of section.split("\n")) {
      for (const piece of await wrap(line)) {
        if (y < MARGIN) { page = document.addPage([width, height]); y = height - MARGIN - options.fontSize }
        if (piece) {
          ;(await pick(style, piece, prefer)).draw(page, piece, { x: MARGIN, y, size: options.fontSize, color: rgb(0, 0, 0) })
        }
        y -= lineHeight
      }
      written += 1
      if (written % 200 === 0) report("transforming", written, total)
    }
  }
  const title = options.title.trim() || "Text"
  document.setTitle(title)
  document.setCreator("HellYeah")
  await pick.finish()
  report("saving")
  const bytes = await saveVerified(document, document.getPageCount(), "The PDF could not be verified. Please try again.")
  const fileName = `${title.replace(/[^a-z0-9-_]+/gi, "-").replace(/^-+|-+$/g, "").toLowerCase() || "text"}.pdf`
  return { blob: new Blob([new Uint8Array(bytes)], { type: "application/pdf" }), fileName, pageCount: document.getPageCount(), sourceIds: [] }
}

const metadataKeys: Array<[keyof PdfMetadata, string]> = [
  ["title", "Title"], ["author", "Author"], ["subject", "Subject"], ["keywords", "Keywords"], ["creator", "Creator"], ["producer", "Producer"],
]

function infoDictionary(document: PDFDocument) {
  const info = document.context.lookup(document.context.trailerInfo.Info)
  return info instanceof PDFDict ? info : null
}

/** The catalog's XMP packet as text, or "" when there is none or it can't be read. */
function xmpPacket(document: PDFDocument) {
  try {
    const stream = document.catalog.lookup(PDFName.of("Metadata"))
    if (stream instanceof PDFRawStream) return decodeXmp(decodePDFRawStream(stream).decode())
    if (stream instanceof PDFStream) return decodeXmp(stream.getContents())
  } catch {
    // A damaged or unsupported packet reads as none.
  }
  return ""
}

/**
 * The document information fields, as plain strings (empty when unset). A field the information dictionary
 * lacks is read from the XMP metadata, which is all some files (and PDF 2.0) carry.
 */
export async function readMetadata(source: PdfSource) {
  const document = await openSource(source)
  const info = infoDictionary(document)
  const xmp = readXmp(xmpPacket(document))
  const metadata = Object.fromEntries(metadataKeys.map(([key, name]) => {
    const value = info?.lookup(PDFName.of(name))
    const text = value instanceof PDFString || value instanceof PDFHexString ? value.decodeText() : ""
    return [key, text.trim() ? text : xmp[key]]
  })) as PdfMetadata
  return { metadata, pageCount: document.getPageCount() }
}

/**
 * Writes the information fields and a matching XMP packet, so every viewer shows the same values whichever
 * it reads, or with `clear` removes every field, date and the XMP metadata.
 */
export async function writeMetadata(source: PdfSource, metadata: PdfMetadata, clear: boolean, report: Report): Promise<PdfArtifact> {
  const document = await openSource(source)
  const previousXmp = xmpPacket(document)
  document.catalog.delete(PDFName.of("Metadata"))
  const info = infoDictionary(document)
  if (clear) {
    if (info) for (const key of info.keys()) info.delete(key)
    // Also from BentoPDF: the file's ID and the private data editing apps leave behind.
    delete document.context.trailerInfo.ID
    document.catalog.delete(PDFName.of("PieceInfo"))
    for (const page of document.getPages()) page.node.delete(PDFName.of("PieceInfo"))
  } else {
    // Setting the date makes sure there is an Info dictionary to write into.
    document.setModificationDate(new Date())
    const fields = infoDictionary(document)!
    for (const [key, name] of metadataKeys) {
      const value = metadata[key].trim()
      // Hex text strings are UTF-16 when needed, so any language survives; empty fields are removed.
      if (value) fields.set(PDFName.of(name), PDFHexString.fromText(value))
      else fields.delete(PDFName.of(name))
    }
    const trimmed = Object.fromEntries(metadataKeys.map(([key]) => [key, metadata[key].trim()])) as PdfMetadata
    const xmp = buildXmp(trimmed, { created: document.getCreationDate(), modified: document.getModificationDate() ?? new Date() }, previousXmp)
    // Uncompressed, as PDF/A asks, so tools that scan files for XMP find it too.
    const stream = document.context.stream(new TextEncoder().encode(xmp), { Type: "Metadata", Subtype: "XML" })
    document.catalog.set(PDFName.of("Metadata"), document.context.register(stream))
  }
  dropUnreachable(document)
  report("saving")
  // updateMetadata: false keeps pdf-lib from putting its own producer and dates back.
  const bytes = await document.save({ useObjectStreams: true, updateFieldAppearances: false, ...noPauses })
  const check = await PDFDocument.load(bytes, readOptions).catch(() => null)
  if (!check || check.getPageCount() !== document.getPageCount()) throw new DocumentJobError("INVALID_OUTPUT", "The updated PDF could not be verified. Your original is unchanged.")
  return {
    blob: new Blob([new Uint8Array(bytes)], { type: "application/pdf" }), fileName: `${outputBaseName(source.file.name)}${clear ? "-no-metadata" : ""}.pdf`,
    pageCount: document.getPageCount(), sourceIds: [source.id],
  }
}
