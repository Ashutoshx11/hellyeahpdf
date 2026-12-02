import type { ExportStage } from "../hooks/use-audio-clips"

/** What an export is doing, in words. */
export function exportStageLabel(stage: ExportStage) {
  if (stage === "loading-engine") return "Loading compatibility engine"
  if (stage === "encoding" || stage === "finishing") return "Encoding"
  if (stage === "mixing" || stage === "processing") return "Reading and mixing"
  return "Reading"
}
