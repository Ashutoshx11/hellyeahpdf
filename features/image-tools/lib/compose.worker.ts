/** The compose worker: draws one passport photo set or one collage per run, then the page stops it. */

import { compose, type ComposeRequest, type ComposeResult } from "./compose.ts"
import { serveOneShot } from "./one-shot-worker.ts"
import { offscreenSurface } from "./process.ts"

serveOneShot<ComposeRequest, ComposeResult>(
  async (request, progress) => ({ result: await compose(request, offscreenSurface, progress) }),
  "Something went wrong making this image. Try again, or try another browser.",
)
