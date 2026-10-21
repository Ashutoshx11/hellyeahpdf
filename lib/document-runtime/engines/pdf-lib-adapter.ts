import { EncryptedPDFError, PDFDocument, degrees } from "pdf-lib"

import { DocumentJobError, type PdfArtifact, type PdfSource, type RotationAngle } from "../contracts.ts"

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

function baseName(fileName: string) {
  return fileName.replace(/\.pdf$/i, "").replace(/[^a-z0-9-_]+/gi, "-").replace(/^-|-$/g, "") || "document"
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

export async function rotatePdfSource(
  source: PdfSource,
  angle: RotationAngle,
  onProgress: (stage: "rotating" | "saving" | "validating", completed?: number, total?: number) => void,
): Promise<PdfArtifact> {
  const document = await openSource(source)
  const pages = document.getPages()
  const expectedAngles = pages.map((page) => (page.getRotation().angle + angle) % 360)
  onProgress("rotating", 0, pages.length)
  pages.forEach((page, index) => {
    page.setRotation(degrees(expectedAngles[index]))
    onProgress("rotating", index + 1, pages.length)
  })
  onProgress("saving")
  const bytes = await document.save({ useObjectStreams: true, updateFieldAppearances: true })
  onProgress("validating")
  try {
    const reopened = await PDFDocument.load(bytes, { updateMetadata: false })
    if (reopened.getPageCount() !== pages.length) throw new Error("Unexpected page count")
    if (reopened.getPages().some((page, index) => page.getRotation().angle !== expectedAngles[index])) throw new Error("Unexpected rotation")
  } catch {
    throw new DocumentJobError("INVALID_OUTPUT", "The rotated PDF could not be verified. Your original file is unchanged; please try again.")
  }
  return {
    blob: new Blob([new Uint8Array(bytes)], { type: "application/pdf" }),
    fileName: `${baseName(source.file.name)}-rotated.pdf`,
    pageCount: pages.length,
    sourceIds: [source.id],
  }
}
