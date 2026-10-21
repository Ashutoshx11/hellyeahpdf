export const PDF_LIMITS = {
  maximumFiles: 30,
  maximumFileBytes: 250 * 1024 * 1024,
  maximumTotalBytes: 500 * 1024 * 1024,
} as const

export type DocumentErrorCode =
  | "INVALID_REQUEST" | "INVALID_PDF" | "PASSWORD_PROTECTED" | "LIMIT_EXCEEDED"
  | "INVALID_OUTPUT" | "WORKER_UNAVAILABLE" | "WORKER_FAILED" | "TIMEOUT" | "CANCELLED" | "BUSY"

export type DocumentError = { code: DocumentErrorCode; message: string }

export class DocumentJobError extends Error {
  readonly code: DocumentErrorCode

  constructor(code: DocumentErrorCode, message: string) {
    super(message)
    this.name = "DocumentJobError"
    this.code = code
  }
}

export type PdfSource = { id: string; file: File }
export type JobIdentity = { jobId: string; sessionId: string; revision: number }
export type RotationAngle = 90 | 180 | 270
export type PdfOperation = "pdf.inspect" | "pdf.merge" | "pdf.rotate"
type PdfRequestBase = JobIdentity & { version: 1; sources: PdfSource[] }
export type PdfJobRequest = PdfRequestBase & (
  | { operation: "pdf.inspect" | "pdf.merge" }
  | { operation: "pdf.rotate"; angle: RotationAngle }
)
export type PdfInspection =
  | { id: string; status: "ready"; pageCount: number }
  | { id: string; status: "error"; error: DocumentError }

export type PdfArtifact = {
  blob: Blob
  fileName: string
  pageCount: number
  sourceIds: string[]
}

export type PdfProgress = JobIdentity & {
  kind: "progress"
  stage: "reading" | "merging" | "rotating" | "saving" | "validating"
  completed?: number
  total?: number
}
export type PdfJobResult = JobIdentity & (
  | { kind: "complete"; operation: "pdf.inspect"; inspections: PdfInspection[] }
  | { kind: "complete"; operation: "pdf.merge"; artifact: PdfArtifact }
  | { kind: "complete"; operation: "pdf.rotate"; artifact: PdfArtifact }
)
export type PdfJobFailure = JobIdentity & { kind: "error"; error: DocumentError }
export type PdfJobEvent = PdfProgress | PdfJobResult | PdfJobFailure

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null
}

export function hasJobIdentity(value: unknown): value is JobIdentity & Record<string, unknown> {
  return isRecord(value)
    && typeof value.jobId === "string" && value.jobId.length > 0 && value.jobId.length <= 100
    && typeof value.sessionId === "string" && value.sessionId.length > 0 && value.sessionId.length <= 100
    && Number.isSafeInteger(value.revision) && Number(value.revision) >= 0
}

export function sameJob(first: JobIdentity, second: JobIdentity) {
  return first.jobId === second.jobId && first.sessionId === second.sessionId && first.revision === second.revision
}

export function validatePdfSources(sources: PdfSource[], minimumFiles = 1) {
  if (sources.length < minimumFiles) throw new DocumentJobError("INVALID_REQUEST", `Add at least ${minimumFiles} PDF${minimumFiles === 1 ? "" : "s"} to continue.`)
  if (sources.length > PDF_LIMITS.maximumFiles) throw new DocumentJobError("LIMIT_EXCEEDED", "Choose no more than 30 PDFs.")
  const ids = new Set<string>()
  let total = 0
  for (const source of sources) {
    if (!isRecord(source) || typeof source.id !== "string" || !source.id || ids.has(source.id)
      || !(source.file instanceof Blob) || typeof source.file.name !== "string") {
      throw new DocumentJobError("INVALID_REQUEST", "The selected files could not be read. Please select them again.")
    }
    ids.add(source.id)
    const file = source.file
    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
      throw new DocumentJobError("INVALID_PDF", "Only PDF files can be added here.")
    }
    if (file.size === 0) throw new DocumentJobError("INVALID_PDF", `“${file.name}” is empty. Choose a PDF containing at least one page.`)
    if (file.size > PDF_LIMITS.maximumFileBytes) throw new DocumentJobError("LIMIT_EXCEEDED", "Keep each PDF at or below 250 MB.")
    total += file.size
  }
  if (total > PDF_LIMITS.maximumTotalBytes) throw new DocumentJobError("LIMIT_EXCEEDED", "Keep the combined selection at or below 500 MB.")
}

export function validatePdfJobRequest(value: unknown): PdfJobRequest {
  if (!hasJobIdentity(value) || !isRecord(value) || value.version !== 1
    || (value.operation !== "pdf.inspect" && value.operation !== "pdf.merge" && value.operation !== "pdf.rotate") || !Array.isArray(value.sources)) {
    throw new DocumentJobError("INVALID_REQUEST", "This document request is not supported. Reload the tool and try again.")
  }
  validatePdfSources(value.sources, value.operation === "pdf.merge" ? 2 : 1)
  if (value.operation === "pdf.rotate") {
    if (value.sources.length > 1) throw new DocumentJobError("INVALID_REQUEST", "Rotate one PDF at a time.")
    if (value.angle !== 90 && value.angle !== 180 && value.angle !== 270) throw new DocumentJobError("INVALID_REQUEST", "Choose a rotation of 90°, 180° or 270°.")
  }
  return value as PdfJobRequest
}

const errorCodes = new Set<DocumentErrorCode>([
  "INVALID_REQUEST", "INVALID_PDF", "PASSWORD_PROTECTED", "LIMIT_EXCEEDED", "INVALID_OUTPUT",
  "WORKER_UNAVAILABLE", "WORKER_FAILED", "TIMEOUT", "CANCELLED", "BUSY",
])

function isDocumentError(value: unknown): value is DocumentError {
  return isRecord(value) && errorCodes.has(value.code as DocumentErrorCode) && typeof value.message === "string"
}

function isPdfArtifact(value: unknown): value is PdfArtifact {
  return isRecord(value) && value.blob instanceof Blob && value.blob.size > 0 && value.blob.type === "application/pdf"
    && typeof value.fileName === "string" && Number.isSafeInteger(value.pageCount) && Number(value.pageCount) > 0
    && Array.isArray(value.sourceIds) && value.sourceIds.every((id: unknown) => typeof id === "string")
}

export function isPdfJobEvent(value: unknown): value is PdfJobEvent {
  if (!hasJobIdentity(value) || !isRecord(value)) return false
  if (value.kind === "error") return isDocumentError(value.error)
  if (value.kind === "progress") {
    if (!["reading", "merging", "rotating", "saving", "validating"].includes(String(value.stage))) return false
    if (value.completed === undefined && value.total === undefined) return true
    return Number.isSafeInteger(value.completed) && Number.isSafeInteger(value.total)
      && Number(value.completed) >= 0 && Number(value.total) > 0 && Number(value.completed) <= Number(value.total)
  }
  if (value.kind !== "complete") return false
  if (value.operation === "pdf.inspect") {
    return Array.isArray(value.inspections) && value.inspections.every((item: unknown) => isRecord(item)
      && typeof item.id === "string" && (item.status === "ready"
        ? Number.isSafeInteger(item.pageCount) && Number(item.pageCount) > 0
        : item.status === "error" && isDocumentError(item.error)))
  }
  if (value.operation === "pdf.merge" || value.operation === "pdf.rotate") return isPdfArtifact(value.artifact)
  return false
}

export function documentError(error: unknown): DocumentError {
  return error instanceof DocumentJobError
    ? { code: error.code, message: error.message }
    : { code: "WORKER_FAILED", message: "The local PDF processor stopped unexpectedly. Your files are still selected; please try again." }
}
