import type { AiJob, AiResult } from "../model/ai-jobs.ts"
import type { AiTool, Backend } from "../model/ai-models.ts"

/** Page → AI worker. The model and runtime bytes are transferred, not copied. */
export type AiRequest =
  | { type: "load"; tool: AiTool; model: ArrayBuffer; runtime: { script: ArrayBuffer; glue: ArrayBuffer; wasm: ArrayBuffer }; backend: Backend }
  | { type: "run"; id: string; file: Blob; job: AiJob }

/** AI worker → page. */
export type AiReply =
  | { type: "loaded"; backend: Backend }
  | { type: "load-error"; message: string }
  | { id: string; type: "progress"; value: number }
  | { id: string; type: "done"; result: AiResult }
  | { id: string; type: "error"; message: string }
