import { PDFArray, PDFDict, PDFName, type PDFDocument } from "pdf-lib"

export function isSignature(dict: PDFDict) {
  const type = dict.lookup(PDFName.of("Type"))
  const fieldType = dict.lookup(PDFName.of("FT"))
  return type === PDFName.of("Sig") || type === PDFName.of("DocTimeStamp") || fieldType === PDFName.of("Sig")
}

/** Field attributes such as /FT are inherited from the nearest ancestor that sets them. */
function inherited(field: PDFDict, key: PDFName) {
  const seen = new Set<PDFDict>()
  for (let node: PDFDict | undefined = field; node && !seen.has(node); node = node.lookupMaybe(PDFName.of("Parent"), PDFDict)) {
    seen.add(node)
    const value = node.lookup(key)
    if (value) return value
  }
  return undefined
}

/** Counts signature fields that hold a signature dictionary (document timestamps included); empty signature fields don't count. */
export function countSignatures(document: PDFDocument): number {
  const fields = document.catalog.lookupMaybe(PDFName.of("AcroForm"), PDFDict)?.lookupMaybe(PDFName.of("Fields"), PDFArray)
  if (!fields) return 0
  const seen = new Set<PDFDict>()
  let count = 0
  const visit = (list: PDFArray) => {
    for (let index = 0; index < list.size(); index += 1) {
      const field = list.lookupMaybe(index, PDFDict)
      if (!field || seen.has(field)) continue
      seen.add(field)
      if (field.lookup(PDFName.of("V")) instanceof PDFDict && inherited(field, PDFName.of("FT")) === PDFName.of("Sig")) count += 1
      const kids = field.lookupMaybe(PDFName.of("Kids"), PDFArray)
      if (kids) visit(kids)
    }
  }
  visit(fields)
  return count
}
