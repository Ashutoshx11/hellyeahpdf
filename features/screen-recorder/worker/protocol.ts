import type { FoundClick } from "../model/click-finder.ts"
import type { ActivitySample } from "../model/suggest.ts"
import type { ScreenProject } from "../model/project.ts"

/** GIFs longer than this many frames are refused (they’d be huge). */
export const MAX_GIF_FRAMES = 900

export type ExportFormat = "mp4" | "webm" | "gif"
export type ExportSettings = { format: ExportFormat; fps: number; /** Short side for video; width for a GIF. */ size: number }

/** Page → worker. One job per worker; the page cancels by terminating it. */
export type WorkerRequest =
  | { kind: "prepare"; blob: Blob; remux: boolean }
  | { kind: "peaks"; blob: Blob; perSecond: number }
  | { kind: "activity"; blob: Blob; start: number; end: number }
  | { kind: "clicks"; blob: Blob; start: number; end: number }
  | { kind: "export"; project: ScreenProject; media: Record<string, Blob>; settings: ExportSettings }

export type Prepared = { blob: Blob; duration: number; width: number; height: number; hasAudio: boolean; hasVideo: boolean }
export type Peaks = { min: Float32Array; max: Float32Array; perSecond: number }
export type Exported = { blob: Blob; width: number; height: number; duration: number; frames: number; hasAudio: boolean }

/** Worker → page. */
export type WorkerReply =
  | { type: "progress"; value: number }
  | { type: "prepared"; result: Prepared }
  | { type: "peaks"; result: Peaks }
  | { type: "activity"; result: ActivitySample[] }
  | { type: "clicks"; result: FoundClick[] }
  | { type: "exported"; result: Exported }
  | { type: "error"; message: string }
