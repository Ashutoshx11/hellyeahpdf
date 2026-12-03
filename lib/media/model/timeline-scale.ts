/**
 * Time ↔ pixel maths shared by the media timelines (Video Editor, Podcast Editor): ruler ticks and labels, zooming
 * around a point, and the zoom slider's logarithmic scale. `zoom` is pixels per second of timeline.
 *
 * Plain TypeScript with no path aliases, so the editors' models (and their node tests) can import it.
 */

export type ZoomRange = { min: number; max: number }

export const clampTo = (zoom: number, range: ZoomRange, fallback: number) =>
  Math.min(range.max, Math.max(range.min, Number.isFinite(zoom) ? zoom : fallback))

export const timeToPx = (time: number, zoom: number) => time * zoom
export const pxToTime = (px: number, zoom: number) => Math.max(0, px / zoom)

/** Zooming in or out around a point: the time under `anchorPx` (from the lanes' left edge) stays where it is. */
export function zoomAroundPoint(zoom: number, nextZoom: number, scrollLeft: number, anchorPx: number) {
  const time = (scrollLeft + anchorPx) / zoom
  return { zoom: nextZoom, scrollLeft: Math.max(0, time * nextZoom - anchorPx) }
}

/** Where `zoom` sits on a 0–1000 slider that moves in equal ratios (each step zooms by the same factor). */
export function zoomToSlider(zoom: number, range: ZoomRange) {
  const value = Math.log(zoom / range.min) / Math.log(range.max / range.min)
  return Math.round(Math.min(1, Math.max(0, value)) * 1000)
}

export function sliderToZoom(value: number, range: ZoomRange) {
  return range.min * Math.pow(range.max / range.min, Math.min(1000, Math.max(0, value)) / 1000)
}

/** "Nice" ruler steps, from a frame up to half an hour. */
export const TICK_STEPS = [1 / 30, 0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800]

/** Labelled ticks at least `minGap` pixels apart, with unlabelled ones between, for times from `from` to `to`. */
export function rulerTicks(from: number, to: number, zoom: number, minGap = 72, steps = TICK_STEPS) {
  const major = steps.find((step) => step * zoom >= minGap) ?? steps[steps.length - 1]
  const minorCount = major * zoom >= 160 ? 10 : major * zoom >= 80 ? 5 : 2
  const minor = major / minorCount
  const ticks: { time: number; major: boolean }[] = []
  const first = Math.max(0, Math.floor(from / minor))
  const last = Math.ceil(to / minor)
  for (let index = first; index <= last && ticks.length < 2000; index++) {
    const time = Math.round(index * minor * 1e6) / 1e6
    ticks.push({ time, major: index % minorCount === 0 })
  }
  return { major, ticks }
}

/** A ruler label: "1:30", or "0:02.5" when ticks are closer than a second. */
export function rulerLabel(time: number, step: number) {
  const minutes = Math.floor(time / 60)
  const seconds = time - minutes * 60
  if (step >= 1) return `${minutes}:${String(Math.round(seconds)).padStart(2, "0")}`
  const decimals = step >= 0.1 ? 1 : 2
  return `${minutes}:${seconds.toFixed(decimals).padStart(3 + decimals, "0")}`
}
