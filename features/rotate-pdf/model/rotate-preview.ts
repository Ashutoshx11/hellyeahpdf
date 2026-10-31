import type { PreviewSource } from "../../../lib/document-runtime/preview/contracts.ts"
import type { RotateState } from "./rotate-session.ts"

export type RotatePreviewChoice = { key: string; revision: number; outputJobId: string | null }
export type RotatePreviewSource = PreviewSource & { kind: "source" | "result" }

export function chooseRotatePreview(state: RotateState, key: string): RotatePreviewChoice {
  return { key, revision: state.revision, outputJobId: state.output?.jobId ?? null }
}

export function rotatePreviewSources(state: RotateState): RotatePreviewSource[] {
  const sources: RotatePreviewSource[] = state.source && state.source.pageCount !== null ? [{
    key: state.source.id, blob: state.source.file, title: state.source.file.name,
    expectedPageCount: state.source.pageCount, kind: "source",
  }] : []
  if (state.output && state.output.revision === state.revision) sources.unshift({
    key: state.output.jobId, blob: state.output.blob, title: "Rotated PDF", expectedPageCount: state.output.pageCount, kind: "result",
  })
  return sources
}

export function selectedRotatePreview(state: RotateState, choice: RotatePreviewChoice | null): RotatePreviewSource | null {
  const sources = rotatePreviewSources(state)
  const currentChoice = choice?.revision === state.revision && choice.outputJobId === (state.output?.jobId ?? null)
  return (currentChoice ? sources.find((source) => source.key === choice.key) : undefined) ?? sources[0] ?? null
}
