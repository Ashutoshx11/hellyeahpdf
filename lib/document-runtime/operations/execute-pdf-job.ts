import { documentError, validatePdfJobRequest, type PdfJobEvent, type PdfJobResult, type PdfInspection } from "../contracts.ts"
import { inspectPdf, mergePdfSources, rotatePdfSource } from "../engines/pdf-lib-adapter.ts"

export async function executePdfJob(value: unknown, report: (event: PdfJobEvent) => void): Promise<PdfJobResult> {
  const request = validatePdfJobRequest(value)
  const identity = { jobId: request.jobId, sessionId: request.sessionId, revision: request.revision }
  if (request.operation === "pdf.inspect") {
    const inspections: PdfInspection[] = []
    report({ ...identity, kind: "progress", stage: "reading", completed: 0, total: request.sources.length })
    for (let index = 0; index < request.sources.length; index += 1) {
      const source = request.sources[index]
      try {
        inspections.push({ id: source.id, status: "ready", pageCount: await inspectPdf(source) })
      } catch (error) {
        inspections.push({ id: source.id, status: "error", error: documentError(error) })
      }
      report({ ...identity, kind: "progress", stage: "reading", completed: index + 1, total: request.sources.length })
    }
    return { ...identity, kind: "complete", operation: "pdf.inspect", inspections }
  }
  if (request.operation === "pdf.rotate") {
    const artifact = await rotatePdfSource(request.sources[0], request.angle, (stage, completed, total) => {
      report({ ...identity, kind: "progress", stage, completed, total })
    })
    return { ...identity, kind: "complete", operation: "pdf.rotate", artifact }
  }
  const artifact = await mergePdfSources(request.sources, (stage, completed, total) => {
    report({ ...identity, kind: "progress", stage, completed, total })
  })
  return { ...identity, kind: "complete", operation: "pdf.merge", artifact }
}
