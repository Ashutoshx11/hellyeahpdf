import type { PreviewSource } from "../../../lib/document-runtime/preview/contracts.ts"
import type { MergeState } from "./merge-session.ts"

export type MergePreviewChoice = { key: string; revision: number; outputJobId: string | null }
export type MergePreviewSource = PreviewSource & { kind: "source" | "result" }

export function chooseMergePreview(state: MergeState, key: string): MergePreviewChoice {
  return { key, revision: state.revision, outputJobId: state.output?.jobId ?? null }
}

export function mergePreviewSources(state: MergeState): MergePreviewSource[] {
  const sources: MergePreviewSource[] = state.sources.flatMap((source, index) => source.pageCount === null ? [] : [{
    key: source.id, blob: source.file, title: `${index + 1}. ${source.file.name}`,
    expectedPageCount: source.pageCount, kind: "source" as const,
  }])
  if (state.output && state.output.revision === state.revision) sources.unshift({
    key: state.output.jobId, blob: state.output.blob, title: "Merged PDF", expectedPageCount: state.output.pageCount, kind: "result",
  })
  return sources
}

export function selectedMergePreview(state: MergeState, choice: MergePreviewChoice | null): MergePreviewSource | null {
  const sources = mergePreviewSources(state)
  const currentChoice = choice?.revision === state.revision && choice.outputJobId === (state.output?.jobId ?? null)
  return (currentChoice ? sources.find((source) => source.key === choice.key) : undefined) ?? sources[0] ?? null
}
