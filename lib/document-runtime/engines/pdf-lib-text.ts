import { PDFDict, PDFDocument, PDFHexString, PDFName, PDFRawStream, PDFStream, PDFString, decodePDFRawStream, rgb } from "pdf-lib"

import { DocumentJobError, type PdfArtifact, type PdfMetadata, type PdfProgress, type PdfSource, type StampFont } from "../contracts.ts"
import { browserFonts, fontPicker, type FontLoader } from "./pdf-lib-annotate.ts"
import { dropUnreachable, noPauses, openSource, outputBaseName, readOptions, saveVerified } from "./pdf-lib-adapter.ts"
import { buildXmp, decodeXmp, readXmp } from "./xmp-metadata.ts"

type Report = (stage: PdfProgress["stage"], completed?: number, total?: number) => void

const sizes = { a4: [595.28, 841.89], letter: [612, 792] } as const
const MARGIN = 56

export type TextToPdfOptions = { text: string; fontSize: number; pageSize: "a4" | "letter"; font: StampFont; title: string; markdown?: boolean }

/** One source line ready to lay out: its text (markup removed) and how it is set. */
type Row = { text: string; font: StampFont; bold: boolean; size: number; indent: number; hang: number; spaceBefore: number; rule?: boolean; continuation?: boolean }

/** Inline Markdown removed: emphasis, code ticks, links (kept as their text) and images (their alt text). */
export function stripInline(text: string) {
  return text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\(([^)]*)\)/g, "$1")
    .replace(/(\*\*|__)(?=\S)(.+?)(?<=\S)\1/g, "$2")
    .replace(/(^|[\s(])[*_](?=\S)(.+?)(?<=\S)[*_](?=[\s).,;:!?]|$)/g, "$1$2")
    .replace(/~~(.+?)~~/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\\([\\`*_{}\[\]()#+\-.!>])/g, "$1")
}

/** Reads the common Markdown blocks: headings, bullet and numbered lists, quotes, code fences and rules. */
export function markdownRows(source: string, base: { font: StampFont; size: number }): Row[] {
  const rows: Row[] = []
  let code = false
  const plain = { font: base.font, bold: false, size: base.size, indent: 0, hang: 0, spaceBefore: 0 }
  for (const line of source.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) { code = !code; continue }
    if (code) { rows.push({ ...plain, text: line, font: "mono", size: base.size * 0.92, continuation: true }); continue }
    const heading = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line)
    if (heading) {
      const level = heading[1].length
      rows.push({ ...plain, text: stripInline(heading[2]), bold: true, size: base.size * ([2, 1.6, 1.3, 1.15, 1.05, 1][level - 1]), spaceBefore: base.size * (level <= 2 ? 0.8 : 0.5) })
      continue
    }
    if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) { rows.push({ ...plain, text: "", rule: true }); continue }
    const item = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/.exec(line)
    if (item) {
      const depth = Math.floor(item[1].replace(/\t/g, "    ").length / 2)
      const marker = /\d/.test(item[2]) ? item[2] : "•"
      const task = /^\[( |x)\]\s+/i.exec(item[3])
      const text = `${marker} ${task ? (task[1] === " " ? "☐ " : "☑ ") : ""}${stripInline(task ? item[3].slice(task[0].length) : item[3])}`
      rows.push({ ...plain, text, indent: base.size * 1.4 * depth, hang: base.size * 1.4 })
      continue
    }
    const quote = /^\s*>\s?(.*)$/.exec(line)
    if (quote) { rows.push({ ...plain, text: stripInline(quote[1]), indent: base.size * 1.6 }); continue }
    rows.push({ ...plain, text: stripInline(line), continuation: true })
  }
  return rows
}

/**
 * Lays plain text out on pages: lines wrap at word boundaries (long words break where they must), blank
 * lines are kept, tabs become four spaces and a form feed starts a new page. With `markdown`, headings,
 * lists, quotes, code and rules are set as such instead of printing their markup.
 */
export async function textToPdf(options: TextToPdfOptions, report: Report, loadFont: FontLoader = browserFonts): Promise<PdfArtifact> {
  const text = options.text.replace(/\r\n?/g, "\n").replace(/\t/g, "    ")
  if (!text.trim()) throw new DocumentJobError("INVALID_REQUEST", "Type or add some text first.")
  const document = await PDFDocument.create()
  const pick = fontPicker(document, loadFont)
  const [width, height] = sizes[options.pageSize]
  const usable = width - MARGIN * 2
  const base = { font: options.font, size: options.fontSize }
  const sections = text.split("\f").map((section) => options.markdown
    ? markdownRows(section, base)
    : section.split("\n").map((line): Row => ({ text: line, font: options.font, bold: false, size: options.fontSize, indent: 0, hang: 0, spaceBefore: 0 })))
  // One typeface for the whole document where possible: with any Hindi, every line uses Noto Sans
  // Devanagari (which also has Latin, digits and ₹); otherwise, if any line needs DejaVu, every line uses it.
  const style = (row: Row) => ({ font: row.font, bold: row.bold, fontSize: row.size })
  const rows = sections.flat().filter((row) => row.text.trim())
  const plainFace = (await pick({ font: options.font, bold: false, fontSize: options.fontSize }, "a")).typeface
  let prefer: "standard" | "unicode" | "devanagari" = "standard"
  for (const row of rows) {
    const face = await pick(style(row), row.text)
    if (face.typeface === "devanagari") { prefer = "devanagari"; break }
    if (face.typeface !== plainFace) prefer = "unicode"
  }
  const measure = async (row: Row, line: string) => (await pick(style(row), line, prefer)).width

  // Wrap each row into lines that fit its width; wrapped lines of a list item hang under its text.
  const wrap = async (row: Row) => {
    if (!row.text.trim()) return [""]
    const room = (first: boolean) => usable - row.indent - (first ? 0 : row.hang)
    const lines: string[] = []
    let current = ""
    for (const word of row.text.split(/(?<= )/)) {
      const candidate = current + word
      if (!current || await measure(row, candidate.trimEnd()) <= room(!lines.length)) { current = candidate; continue }
      lines.push(current.trimEnd())
      current = word
    }
    if (current) lines.push(current.trimEnd())
    // A word wider than the page is split by characters.
    const fitted: string[] = []
    for (const item of lines) {
      let rest = item
      while (rest && await measure(row, rest) > room(!fitted.length)) {
        let cut = rest.length - 1
        while (cut > 1 && await measure(row, rest.slice(0, cut)) > room(!fitted.length)) cut = Math.floor(cut * 0.9)
        fitted.push(rest.slice(0, cut))
        rest = rest.slice(cut)
      }
      fitted.push(rest)
    }
    return fitted
  }

  let page = document.addPage([width, height])
  let y = height - MARGIN
  let first = true
  let written = 0
  const total = sections.reduce((count, section) => count + section.length, 0)
  const newPage = () => { page = document.addPage([width, height]); y = height - MARGIN; first = true }
  for (const [sectionIndex, section] of sections.entries()) {
    if (sectionIndex > 0) newPage()
    for (const row of section) {
      const lineHeight = row.size * 1.4
      if (row.rule) {
        if (y - lineHeight < MARGIN) newPage()
        page.drawLine({ start: { x: MARGIN, y: y - lineHeight / 2 }, end: { x: width - MARGIN, y: y - lineHeight / 2 }, thickness: 0.75, color: rgb(0.6, 0.6, 0.6) })
        y -= lineHeight
        first = false
      } else {
        // Space above a heading isn't added at the top of a page.
        if (!first) y -= row.spaceBefore
        for (const [index, piece] of (await wrap(row)).entries()) {
          if (y - row.size < MARGIN) newPage()
          const baseline = y - row.size
          if (piece) (await pick(style(row), piece, prefer)).draw(page, piece, { x: MARGIN + row.indent + (index ? row.hang : 0), y: baseline, size: row.size, color: rgb(0, 0, 0) })
          y -= lineHeight
          first = false
        }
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
