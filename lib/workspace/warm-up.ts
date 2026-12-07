/**
 * Engine warm-ups. A tool's heavy code (the PDF worker, PDF.js, PDFium…) is downloaded before the person picks a
 * file, so opening the file doesn't wait for it. Each warm-up runs once: soon after the page settles, or straight
 * away when the person shows they're about to add a file (pointer over, focus on, or a file dragged onto a drop
 * zone). Picking a file takes a few seconds in the system dialog, which is enough to finish most downloads.
 *
 * Warm-ups only fill the browser's cache and must never throw; a failure is left to the real load to report.
 */

type WarmUp = () => void

const waiting = new Set<WarmUp>()
const started = new WeakSet<WarmUp>()

/** How long a warm-up waits for an idle moment before it starts anyway. Short: people often drop a file at once. */
const IDLE_TIMEOUT = 800

function run(warmUp: WarmUp) {
  if (started.has(warmUp)) return
  started.add(warmUp)
  waiting.delete(warmUp)
  try { warmUp() } catch { /* the real load reports problems */ }
}

/** Registers a warm-up and schedules it for the next idle moment. Safe to call during server rendering. */
export function warmUpSoon(warmUp: WarmUp) {
  if (typeof window === "undefined" || started.has(warmUp)) return
  waiting.add(warmUp)
  const start = () => run(warmUp)
  if (typeof requestIdleCallback === "function") requestIdleCallback(start, { timeout: IDLE_TIMEOUT })
  else setTimeout(start, 200)
}

/** Starts every registered warm-up now. Drop zones call this when a file is about to arrive. */
export function warmUpNow() {
  for (const warmUp of [...waiting]) run(warmUp)
}

// A file dragged in from the desktop is about to be dropped somewhere on this page.
if (typeof window !== "undefined") window.addEventListener("dragenter", warmUpNow, { passive: true })
