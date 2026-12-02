/** The trace worker: reads one image (unless the page already did) and traces it. The page stops it after. */

import { offscreenSurface } from "./process.ts"
import { serveOneShot } from "./one-shot-worker.ts"
import { traceToSvg, type TraceRequest, type TraceResult } from "./trace.ts"
import { readPixels } from "./trace-input.ts"

serveOneShot<TraceRequest, TraceResult>(async (request, progress) => {
  progress(0.02, "Reading the image")
  const pixels = request.pixels ?? await readPixels(request.file, offscreenSurface)
  return { result: traceToSvg(pixels, request.settings, progress) }
}, "Something went wrong tracing this image. Try fewer colours or a smaller image.")
