import { sameJob, type DocumentError, type JobIdentity, type PdfArtifact, type PdfJobRequest, type PdfJobResult, type PdfProgress, type PdfSource, type PdfRotation } from "../../../lib/document-runtime/contracts.ts"

export type RotateSource = PdfSource & { pageCount: number | null; error?: DocumentError }
export type RotateState = {
  source: RotateSource | null
  angle: PdfRotation
  revision: number
  job: PdfJobRequest | null
  progress: PdfProgress | null
  output: (PdfArtifact & JobIdentity) | null
  error: string | null
  notice: string | null
}

export type RotateAction =
  | { type: "select"; source: RotateSource }
  | { type: "clear" }
  | { type: "angle"; angle: PdfRotation }
  | { type: "start"; request: PdfJobRequest }
  | { type: "progress"; event: PdfProgress }
  | { type: "complete"; event: PdfJobResult }
  | { type: "failure"; job: JobIdentity; error: DocumentError }
  | { type: "cancel"; job: JobIdentity }
  | { type: "input-error"; message: string }
  | { type: "delivery-error"; message: string }
  | { type: "unlocked"; id: string; file: File; pageCount: number }

export function createRotateState(): RotateState {
  return { source: null, angle: 90, revision: 0, job: null, progress: null, output: null, error: null, notice: null }
}

function changedInput(state: RotateState, changes: Partial<Pick<RotateState, "source" | "angle">>): RotateState {
  return { ...state, ...changes, revision: state.revision + 1, output: null, progress: null, error: null, notice: null }
}

export function rotateSessionReducer(state: RotateState, action: RotateAction): RotateState {
  switch (action.type) {
    case "select":
      return state.job ? state : changedInput(state, { source: action.source })
    case "clear":
      return state.job || !state.source ? state : changedInput(state, { source: null })
    case "angle":
      return state.job || action.angle === state.angle ? state : changedInput(state, { angle: action.angle })
    case "start":
      return state.job || action.request.revision !== state.revision ? state
        : { ...state, job: action.request, progress: null, output: null, error: null, notice: null }
    case "progress":
      return !state.job || !sameJob(state.job, action.event) ? state : { ...state, progress: action.event }
    case "complete": {
      if (!state.job || !sameJob(state.job, action.event) || state.job.operation !== action.event.operation) return state
      if (action.event.operation === "pdf.rotate" && state.job.operation === "pdf.rotate") {
        const { pageCount } = action.event.artifact
        return {
          ...state, job: null, progress: null,
          output: { ...action.event.artifact, jobId: action.event.jobId, sessionId: action.event.sessionId, revision: action.event.revision },
          notice: `${pageCount} page${pageCount === 1 ? "" : "s"} rotated ${state.job.rotation}° clockwise.`,
        }
      }
      if (action.event.operation !== "pdf.inspect") return state
      const result = action.event.inspections.find((item) => item.id === state.source?.id)
      const source = !state.source || !result ? state.source
        : result.status === "ready" ? { ...state.source, pageCount: result.pageCount, error: undefined }
          : { ...state.source, pageCount: null, error: result.error }
      return {
        ...state, source, job: null, progress: null,
        error: source?.error ? "This PDF needs attention. Choose another file or retry reading." : null,
        notice: source?.error ? null : "PDF read locally. Choose an angle, then rotate.",
      }
    }
    case "failure":
      return !state.job || !sameJob(state.job, action.job) ? state
        : { ...state, job: null, progress: null, error: action.error.message, notice: null }
    case "cancel":
      return !state.job || !sameJob(state.job, action.job) ? state
        : { ...state, job: null, progress: null, output: null, error: null, notice: "Cancelled. Your file is still selected. Retry reading or rotate when ready." }
    case "input-error":
      return state.job ? state : { ...state, error: action.message, notice: null }
    case "delivery-error":
      return { ...state, error: action.message }
    case "unlocked":
      // Same selection, readable bytes; any earlier result is now stale.
      return state.job || state.source?.id !== action.id ? state
        : { ...changedInput(state, { source: { ...state.source, file: action.file, pageCount: action.pageCount, error: undefined } }), notice: "Unlocked locally. Choose an angle, then rotate." }
  }
}
