/**
 * The page's side of the compose and trace workers. Browsers without OffscreenCanvas in workers draw on the
 * page instead; tracing still runs in its worker, from pixels read on the page.
 */

import { compose, type ComposeRequest, type ComposeResult } from "./compose.ts"
import { CancelledError, canUseWorker } from "./engine.ts"
import { OneShotWorker, type Progress } from "./one-shot-worker.ts"
import { pageSurface } from "./process.ts"
import type { TraceRequest, TraceResult } from "./trace.ts"
import { readPixels } from "./trace-input.ts"

export { CancelledError }

/** Error messages written for people pass through; anything else gets the fallback. */
export function messageFor(error: unknown, fallback: string) {
  if (error instanceof Error && (error.name === "UserFacingError" || error.name === "ImageJobError")) return error.message
  return fallback
}

export class Composer {
  private readonly worker = new OneShotWorker<ComposeRequest, ComposeResult>(() => new Worker(new URL("./compose.worker.ts", import.meta.url), { type: "module", name: "hellyeah-compose" }))
  private cancelled = false

  async run<R extends ComposeResult>(request: ComposeRequest, progress: Progress): Promise<R> {
    this.cancelled = false
    if (canUseWorker()) return await this.worker.run(request, progress) as R
    // On the page there's no stopping halfway; a cancelled job finishes and its result is dropped.
    const result = await compose(request, pageSurface, progress)
    if (this.cancelled) throw new CancelledError()
    return result as R
  }

  cancel() {
    this.cancelled = true
    this.worker.cancel()
  }
}

export class Tracer {
  private readonly worker = new OneShotWorker<TraceRequest, TraceResult>(() => new Worker(new URL("./trace.worker.ts", import.meta.url), { type: "module", name: "hellyeah-trace" }))
  private cancelled = false

  async run(request: Omit<TraceRequest, "pixels">, progress: Progress): Promise<TraceResult> {
    this.cancelled = false
    if (canUseWorker()) return this.worker.run(request, progress)
    // No OffscreenCanvas in the worker: decode and scale here, then trace the pixels there.
    progress(0.02, "Reading the image")
    const pixels = await readPixels(request.file, pageSurface)
    if (this.cancelled) throw new CancelledError()
    return this.worker.run({ ...request, pixels }, progress, [pixels.data.buffer])
  }

  cancel() {
    this.cancelled = true
    this.worker.cancel()
  }
}
