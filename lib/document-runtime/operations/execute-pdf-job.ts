import { documentError, validatePdfJobRequest, type PdfJobEvent, type PdfJobResult, type PdfInspection, type PdfProgress } from "../contracts.ts"
import { inspectPdf, mergePdfSources, rotatePdfSource } from "../engines/pdf-lib-adapter.ts"
import { prepareFiling } from "../engines/pdf-lib-filing.ts"
import { imagesToPdf } from "../engines/pdf-lib-images.ts"
import { runPageTool } from "../engines/pdf-lib-page-tools.ts"
import { protectPdf, repairPdf, unlockPdf } from "../engines/qpdf-security.ts"
import { scrubDocumentText } from "../engines/pdf-lib-scrub.ts"
import { extractImages } from "../engines/pdf-lib-extract-images.ts"
import { recolorPdf } from "../engines/pdf-lib-color.ts"
import { markChanges } from "../engines/pdf-lib-markup.ts"
import { placeImages } from "../engines/pdf-lib-sign.ts"
import { runPageExtras, type PageExtrasRequest } from "../engines/pdf-lib-page-extras.ts"

// These engines draw text, so they bring fontkit (~730 KB) and the HarfBuzz loader. Loaded on first use, a fresh
// worker that only counts pages or rearranges them doesn't download and compile them.
const annotate = () => import("../engines/pdf-lib-annotate.ts")
const textEngine = () => import("../engines/pdf-lib-text.ts")
const ocrEngine = () => import("../engines/pdf-lib-ocr.ts")

const pageExtras = new Set<string>(["pdf.background", "pdf.duplex-collate", "pdf.combine-one-page", "pdf.fit-page-size", "pdf.rotate-angle", "pdf.overlay", "pdf.posterize", "pdf.page-labels"] satisfies PageExtrasRequest["operation"][])

export async function executePdfJob(value: unknown, report: (event: PdfJobEvent) => void): Promise<PdfJobResult> {
  const request = validatePdfJobRequest(value)
  const identity = { jobId: request.jobId, sessionId: request.sessionId, revision: request.revision }
  if (request.operation === "pdf.inspect") {
    const inspections: PdfInspection[] = []
    report({ ...identity, kind: "progress", stage: "reading", completed: 0, total: request.sources.length })
    for (let index = 0; index < request.sources.length; index += 1) {
      const source = request.sources[index]
      try {
        inspections.push({ id: source.id, status: "ready", ...(await inspectPdf(source)) })
      } catch (error) {
        inspections.push({ id: source.id, status: "error", error: documentError(error) })
      }
      report({ ...identity, kind: "progress", stage: "reading", completed: index + 1, total: request.sources.length })
    }
    return { ...identity, kind: "complete", operation: "pdf.inspect", inspections }
  }
  const onProgress = (stage: PdfProgress["stage"], completed?: number, total?: number) => {
    report({ ...identity, kind: "progress", stage, completed, total })
  }
  if (request.operation === "pdf.rotate") {
    const artifact = await rotatePdfSource(request.sources[0], request.rotation, onProgress)
    return { ...identity, kind: "complete", operation: "pdf.rotate", artifact }
  }
  if (request.operation === "pdf.merge") {
    const artifact = await mergePdfSources(request.sources, onProgress)
    return { ...identity, kind: "complete", operation: "pdf.merge", artifact }
  }
  if (request.operation === "pdf.unlock") {
    return { ...identity, kind: "complete", operation: "pdf.unlock", artifact: await unlockPdf(request.sources[0], request.password) }
  }
  if (request.operation === "pdf.extract-images") {
    return { ...identity, kind: "complete", operation: "pdf.extract-images", artifact: await extractImages(request.sources[0], request.minimumSize, onProgress) }
  }
  if (request.operation === "pdf.scrub-text") {
    return { ...identity, kind: "complete", operation: "pdf.scrub-text", artifact: await scrubDocumentText(request.sources[0], request.terms, onProgress) }
  }
  if (request.operation === "pdf.protect") {
    const { password, ownerPassword, allowPrinting, allowCopying, allowEditing } = request
    return { ...identity, kind: "complete", operation: "pdf.protect", artifact: await protectPdf(request.sources[0], { password, ownerPassword, allowPrinting, allowCopying, allowEditing }) }
  }
  if (request.operation === "pdf.add-text-layer") {
    return { ...identity, kind: "complete", operation: "pdf.add-text-layer", artifact: await (await ocrEngine()).addTextLayer(request.sources[0], request.pages, onProgress) }
  }
  if (request.operation === "pdf.from-text") {
    const { text, fontSize, pageSize, font, title, markdown } = request
    return { ...identity, kind: "complete", operation: "pdf.from-text", artifact: await (await textEngine()).textToPdf({ text, fontSize, pageSize, font, title, markdown }, onProgress) }
  }
  if (request.operation === "pdf.read-metadata") {
    return { ...identity, kind: "complete", operation: "pdf.read-metadata", ...await (await textEngine()).readMetadata(request.sources[0]) }
  }
  if (request.operation === "pdf.set-metadata") {
    return { ...identity, kind: "complete", operation: "pdf.set-metadata", artifact: await (await textEngine()).writeMetadata(request.sources[0], request.metadata, request.clear, onProgress) }
  }
  if (request.operation === "pdf.repair") {
    return { ...identity, kind: "complete", operation: "pdf.repair", artifact: await repairPdf(request.sources[0]) }
  }
  if (request.operation === "pdf.stamp-text") {
    return { ...identity, kind: "complete", operation: "pdf.stamp-text", artifact: await (await annotate()).stampText(request.sources[0], request.stamps, request.pages, request.startNumber, onProgress) }
  }
  if (request.operation === "pdf.flatten") {
    return { ...identity, kind: "complete", operation: "pdf.flatten", artifact: await (await annotate()).flattenPdf(request.sources[0], onProgress) }
  }
  if (request.operation === "pdf.remove-annotations") {
    return { ...identity, kind: "complete", operation: "pdf.remove-annotations", artifact: await (await annotate()).removeAnnotations(request.sources[0], request.keepLinks, onProgress) }
  }
  if (request.operation === "pdf.place-images") {
    return { ...identity, kind: "complete", operation: "pdf.place-images", artifact: await placeImages(request.sources[0], request.images, onProgress) }
  }
  if (request.operation === "pdf.mark-changes") {
    return { ...identity, kind: "complete", operation: "pdf.mark-changes", artifact: await markChanges(request.sources[0], request.marks, onProgress) }
  }
  if (request.operation === "pdf.recolor") {
    return { ...identity, kind: "complete", operation: "pdf.recolor", artifact: await recolorPdf(request.sources[0], request.mode, onProgress) }
  }
  if (request.operation === "pdf.from-images") {
    return { ...identity, kind: "complete", operation: "pdf.from-images", artifact: await imagesToPdf(request, onProgress) }
  }
  if (request.operation === "pdf.prepare-filing") {
    return { ...identity, kind: "complete", operation: "pdf.prepare-filing", ...await prepareFiling(request, onProgress) }
  }
  if (pageExtras.has(request.operation)) {
    const extras = request as PageExtrasRequest
    return { ...identity, kind: "complete", operation: extras.operation, artifact: await runPageExtras(extras, onProgress) }
  }
  const artifact = await runPageTool(request as Exclude<typeof request, PageExtrasRequest>, onProgress)
  return { ...identity, kind: "complete", operation: request.operation, artifact }
}
