import { plural } from "../../../lib/text/count.ts"
import { sameJob, type DocumentError, type JobIdentity, type PdfArtifact, type PdfJobRequest, type PdfJobResult, type PdfProgress, type PdfSource } from "../../../lib/document-runtime/contracts.ts"

export type MergeSource = PdfSource & { pageCount: number | null; error?: DocumentError }
export type MergeState = {
  sources: MergeSource[]
  revision: number
  job: PdfJobRequest | null
  progress: PdfProgress | null
  output: (PdfArtifact & JobIdentity) | null
  error: string | null
  notice: string | null
  /** Why files in the last selection were left out (empty, not a PDF, over a limit); the rest were added. */
  rejected?: string | null
}

export type MergeAction =
  | { type: "add"; sources: MergeSource[]; rejected?: string | null }
  | { type: "remove"; id: string }
  | { type: "move"; id: string; direction: -1 | 1 }
  | { type: "start"; request: PdfJobRequest }
  | { type: "progress"; event: PdfProgress }
  | { type: "complete"; event: PdfJobResult }
  | { type: "failure"; job: JobIdentity; error: DocumentError }
  | { type: "cancel"; job: JobIdentity }
  | { type: "input-error"; message: string }
  | { type: "delivery-error"; message: string }
  | { type: "unlocked"; id: string; file: File; pageCount: number }

export function createMergeState(): MergeState {
  return { sources: [], revision: 0, job: null, progress: null, output: null, error: null, notice: null, rejected: null }
}

function changedSources(state: MergeState, sources: MergeSource[]): MergeState {
  return { ...state, sources, revision: state.revision + 1, output: null, progress: null, error: null, notice: null, rejected: null }
}

export function mergeSessionReducer(state: MergeState, action: MergeAction): MergeState {
  switch (action.type) {
    case "add":
      return state.job ? state : { ...changedSources(state, [...state.sources, ...action.sources]), rejected: action.rejected ?? null }
    case "remove":
      return state.job || !state.sources.some((source) => source.id === action.id)
        ? state : changedSources(state, state.sources.filter((source) => source.id !== action.id))
    case "move": {
      if (state.job) return state
      const index = state.sources.findIndex((source) => source.id === action.id)
      const target = index + action.direction
      if (index < 0 || target < 0 || target >= state.sources.length) return state
      const sources = [...state.sources]
      ;[sources[index], sources[target]] = [sources[target], sources[index]]
      return changedSources(state, sources)
    }
    case "start":
      return state.job || action.request.revision !== state.revision ? state
        : { ...state, job: action.request, progress: null, output: null, error: null, notice: null, rejected: action.request.operation === "pdf.merge" ? null : state.rejected }
    case "progress":
      return !state.job || !sameJob(state.job, action.event) ? state : { ...state, progress: action.event }
    case "complete": {
      if (!state.job || !sameJob(state.job, action.event) || state.job.operation !== action.event.operation) return state
      if (action.event.operation === "pdf.merge") {
        return {
          ...state, job: null, progress: null,
          output: { ...action.event.artifact, jobId: action.event.jobId, sessionId: action.event.sessionId, revision: action.event.revision },
          notice: `${plural(action.event.artifact.pageCount, "page")} merged in the displayed order.`,
        }
      }
      if (action.event.operation !== "pdf.inspect") return state
      const results = new Map(action.event.inspections.map((item) => [item.id, item]))
      const sources = state.sources.map((source) => {
        const result = results.get(source.id)
        if (!result) return source
        return result.status === "ready"
          ? { ...source, pageCount: result.pageCount, error: undefined }
          : { ...source, pageCount: null, error: result.error }
      })
      const errors = sources.filter((source) => source.error).length
      return {
        ...state, sources, job: null, progress: null,
        error: errors ? `${errors} PDF${errors === 1 ? " needs" : "s need"} attention. Remove the highlighted file${errors === 1 ? "" : "s"} or retry reading.` : null,
        notice: errors ? null : sources.length < 2 ? "PDF read locally. Add one more PDF to merge." : "PDFs read locally. Arrange the files, then merge.",
      }
    }
    case "failure":
      return !state.job || !sameJob(state.job, action.job) ? state
        : { ...state, job: null, progress: null, error: action.error.message, notice: null }
    case "cancel":
      return !state.job || !sameJob(state.job, action.job) ? state
        : { ...state, job: null, progress: null, output: null, error: null, notice: "Cancelled. Your files are still selected. Retry reading or merge when ready." }
    case "input-error":
      return state.job ? state : { ...state, error: action.message, notice: null }
    case "delivery-error":
      return { ...state, error: action.message }
    case "unlocked": {
      // Same identity, readable bytes: order and selection survive, and any earlier output is now stale.
      if (state.job || !state.sources.some((source) => source.id === action.id)) return state
      const sources = state.sources.map((source) => source.id === action.id ? { ...source, file: action.file, pageCount: action.pageCount, error: undefined } : source)
      const next = changedSources(state, sources)
      const remaining = sources.filter((source) => source.error).length
      return remaining ? next : { ...next, notice: "Unlocked locally. Arrange the files, then merge." }
    }
  }
}
