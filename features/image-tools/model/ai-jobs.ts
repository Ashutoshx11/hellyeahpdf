/** What the AI image tools ask their worker to do with one image. Plain data, sent with postMessage. */

import type { Backend } from "./ai-models.ts"
import type { Stroke } from "./ai-mask.ts"
import type { UpscaleFactor } from "./ai-tiling.ts"
import type { OutputFormat } from "./formats.ts"
import type { JobResult } from "./jobs.ts"

export type AiJob =
  /** `background` null keeps it transparent; otherwise a "#rrggbb" colour. `feather` softens the edge, in px. */
  | { kind: "remove-background"; background: string | null; feather: number; format: OutputFormat; quality: number }
  | { kind: "upscale"; factor: UpscaleFactor; format: OutputFormat; quality: number }
  | { kind: "inpaint"; strokes: Stroke[]; format: OutputFormat; quality: number }

export type AiResult = JobResult & { backend: Backend }

/** Transparent cut-outs need PNG or WebP; JPG has no transparency. */
export function cutoutFormatAllowed(format: OutputFormat, background: string | null) {
  return background !== null || format === "png" || format === "webp"
}
