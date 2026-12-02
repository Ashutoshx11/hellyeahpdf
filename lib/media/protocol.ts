import type { MediaJob, MediaProgress, MediaResult } from "./model/types.ts"

/** Page → media worker: one file (absent for encode-audio) and one job. */
export type MediaRequest = { id: string; file: (Blob & { name?: string }) | null; job: MediaJob }

/** Media worker → page. */
export type MediaReply =
  | ({ id: string; type: "progress" } & MediaProgress)
  | { id: string; type: "done"; result: MediaResult }
  | { id: string; type: "error"; message: string; read: boolean }
