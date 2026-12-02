import type { OutputFormat } from "../model/formats.ts"
import type { ImageJob, JobResult, Stage } from "../model/jobs.ts"

/** Page → image worker: one file and what to do with it. */
export type WorkerRequest = { id: string; file: Blob; job: ImageJob; encodable: OutputFormat[] }

/** Image worker → page. */
export type WorkerReply =
  | { id: string; type: "progress"; stage: Stage }
  | { id: string; type: "done"; result: JobResult }
  | { id: string; type: "error"; message: string }
