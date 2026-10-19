import { EncryptedPDFError, PDFDocument } from "pdf-lib"

import { DocumentJobError, type PdfArtifact, type PdfSource } from "../contracts.ts"

async function openSource(source: PdfSource) {
  try {
    const document = await PDFDocument.load(await source.file.arrayBuffer(), { updateMetadata: false })
    if (!document.getPageCount()) throw new Error("Empty document")
    return document
  } catch (error) {
    if (error instanceof EncryptedPDFError) {
      throw new DocumentJobError("PASSWORD_PROTECTED", `“${source.file.name}” is password-protected. Choose an unlocked copy; passwords are not supported here yet.`)
    }
    throw new DocumentJobError("INVALID_PDF", `“${source.file.name}” could not be opened as a PDF. Choose a valid, unlocked copy.`)
  }
}

export async function inspectPdf(source: PdfSource) {
  const document = await openSource(source)
  return document.getPageCount()
}

export async function mergePdfSources(
  sources: PdfSource[],
  onProgress: (stage: "merging" | "saving" | "validating", completed?: number, total?: number) => void,
): Promise<PdfArtifact> {
  const output = await PDFDocument.create()
  let expectedPages = 0
  onProgress("merging", 0, sources.length)
  for (let index = 0; index < sources.length; index += 1) {
    const source = await openSource(sources[index])
    const pages = await output.copyPages(source, source.getPageIndices())
    for (const page of pages) output.addPage(page)
    expectedPages += source.getPageCount()
    onProgress("merging", index + 1, sources.length)
  }
  onProgress("saving")
  const bytes = await output.save({ useObjectStreams: true, updateFieldAppearances: true })
  onProgress("validating")
  try {
    const reopened = await PDFDocument.load(bytes, { updateMetadata: false })
    if (reopened.getPageCount() !== expectedPages) throw new Error("Unexpected page count")
  } catch {
    throw new DocumentJobError("INVALID_OUTPUT", "The merged PDF could not be verified. Your source files are unchanged; please try again.")
  }
  return {
    blob: new Blob([new Uint8Array(bytes)], { type: "application/pdf" }),
    fileName: "merged.pdf",
    pageCount: expectedPages,
    sourceIds: sources.map((source) => source.id),
  }
}
