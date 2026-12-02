import type { VideoProject } from "../model/document.ts"
import type { ExportSettings } from "../model/export.ts"

/** Page → export worker: the project, each media file's bytes (Blobs, not copied), and the settings. */
export type ExportRequest = { project: VideoProject; media: Record<string, Blob>; settings: ExportSettings }

/** Export worker → page. */
export type ExportReply =
  | { type: "progress"; value: number }
  | { type: "done"; blob: Blob; width: number; height: number; duration: number; frames: number; hasAudio: boolean }
  | { type: "error"; message: string }
