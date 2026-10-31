import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFRawStream, PDFString, decodePDFRawStream, type PDFObject, type PDFRef } from "pdf-lib"

import { type PdfArtifact, type PdfProgress, type PdfSource } from "../contracts.ts"
import { openSource, outputBaseName, saveVerified } from "./pdf-lib-adapter.ts"

type Report = (stage: PdfProgress["stage"], completed?: number, total?: number) => void

// Dates and IDs never hold document text. Signature dictionaries are skipped whole (see isSignature).
const SKIPPED_KEYS = new Set(["CreationDate", "ModDate", "M", "ID"])
export const REDACTED = "[redacted]"

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

/** Replaces every case-insensitive occurrence of any term; longest terms first so overlaps resolve fully. */
export function scrubText(text: string, terms: string[]) {
  const sorted = [...new Set(terms.map((term) => term.trim()).filter(Boolean))].sort((first, second) => second.length - first.length)
  if (!sorted.length) return text
  return text.replace(new RegExp(sorted.map(escapeRegExp).join("|"), "gi"), REDACTED)
}

function isSignature(dict: PDFDict) {
  const type = dict.lookup(PDFName.of("Type"))
  const fieldType = dict.lookup(PDFName.of("FT"))
  return type === PDFName.of("Sig") || type === PDFName.of("DocTimeStamp") || fieldType === PDFName.of("Sig")
}

/** Rewrites strings held in a dictionary (and in arrays inside it). Returns how many values changed. */
function scrubDict(dict: PDFDict, terms: string[]): number {
  if (isSignature(dict)) return 0
  let changed = 0
  const scrubValue = (value: PDFObject | undefined): PDFObject | null => {
    if (value instanceof PDFString || value instanceof PDFHexString) {
      const text = value.decodeText()
      const next = scrubText(text, terms)
      return next === text ? null : PDFHexString.fromText(next)
    }
    return null
  }
  for (const [key, value] of dict.entries()) {
    if (SKIPPED_KEYS.has(key.decodeText())) continue
    const replaced = scrubValue(value)
    if (replaced) { dict.set(key, replaced); changed += 1; continue }
    if (value instanceof PDFArray) {
      for (let index = 0; index < value.size(); index += 1) {
        const item = scrubValue(value.get(index))
        if (item) { value.set(index, item); changed += 1 }
      }
    }
  }
  return changed
}

/** Text in XMP metadata streams (titles, subjects, keywords) is plain XML, rewritten in place. */
function scrubXmp(document: PDFDocument, ref: PDFRef, stream: PDFRawStream, terms: string[]) {
  if (stream.dict.lookup(PDFName.of("Subtype")) !== PDFName.of("XML")) return 0
  let xml: string
  try { xml = new TextDecoder().decode(decodePDFRawStream(stream).decode()) } catch { return 0 }
  // XML-escape each term so encoded entities (e.g. &amp;) are matched too.
  const escaped = terms.map((term) => term.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"))
  const next = scrubText(scrubText(xml, terms), escaped)
  if (next === xml) return 0
  const dict = stream.dict.clone(document.context)
  dict.delete(PDFName.of("Filter"))
  dict.delete(PDFName.of("DecodeParms"))
  dict.delete(PDFName.of("Length"))
  document.context.assign(ref, PDFRawStream.of(dict, new TextEncoder().encode(next)))
  return 1
}

/**
 * Removes redacted words from everywhere they can survive outside the page drawing: annotation and form
 * text, document info, XMP metadata and bookmark titles. The page content itself is redacted by PDFium.
 */
export async function scrubDocumentText(source: PdfSource, terms: string[], report: Report): Promise<PdfArtifact & { scrubbed: number }> {
  const document = await openSource(source)
  const objects = document.context.enumerateIndirectObjects() as Array<[PDFRef, PDFObject]>
  let scrubbed = 0
  report("transforming", 0, objects.length)
  for (const [index, [ref, object]] of objects.entries()) {
    if (object instanceof PDFDict) scrubbed += scrubDict(object, terms)
    else if (object instanceof PDFRawStream) scrubbed += scrubDict(object.dict, terms) + scrubXmp(document, ref, object, terms)
    if ((index + 1) % 500 === 0 || index + 1 === objects.length) report("transforming", index + 1, objects.length)
  }
  const bytes = await saveVerified(document, document.getPageCount(), "The cleaned PDF could not be verified. Nothing was downloaded; please try again.", report)
  return {
    blob: new Blob([new Uint8Array(bytes)], { type: "application/pdf" }),
    fileName: `${outputBaseName(source.file.name)}-edited.pdf`,
    pageCount: document.getPageCount(),
    sourceIds: [source.id],
    scrubbed,
  }
}
