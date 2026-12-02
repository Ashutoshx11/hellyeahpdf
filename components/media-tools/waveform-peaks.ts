/** Waveform peaks: the lowest and highest sample in each bucket, across channels. */
export type WaveformPeaks = { min: Float32Array | number[]; max: Float32Array | number[] }

/**
 * Peaks re-bucketed to `columns` (one per pixel), for drawing. Taking the extremes of each group keeps short
 * spikes visible however far the view is zoomed out.
 */
export function peaksForWidth(peaks: WaveformPeaks, columns: number): { min: Float32Array; max: Float32Array } {
  const source = peaks.min.length
  const count = Math.max(1, Math.floor(columns))
  const min = new Float32Array(count)
  const max = new Float32Array(count)
  for (let column = 0; column < count; column++) {
    const from = Math.floor((column * source) / count)
    const to = Math.max(from + 1, Math.floor(((column + 1) * source) / count))
    let low = 0
    let high = 0
    for (let index = from; index < Math.min(to, source); index++) {
      if (peaks.min[index] < low) low = peaks.min[index]
      if (peaks.max[index] > high) high = peaks.max[index]
    }
    min[column] = low
    max[column] = high
  }
  return { min, max }
}

/** Seconds to a fraction of the width, clamped. */
export const fractionOf = (seconds: number, duration: number) => (duration > 0 ? Math.min(1, Math.max(0, seconds / duration)) : 0)

/**
 * The lowest and highest sample between `from` and `to` seconds, from peaks taken `perSecond` times a second (the
 * Podcast Editor's timeline draws one pixel column at a time this way, at any zoom and scroll).
 */
export function peakSpan(peaks: WaveformPeaks, perSecond: number, from: number, to: number): [number, number] {
  const count = peaks.min.length
  const first = Math.max(0, Math.floor(from * perSecond))
  const last = Math.min(count, Math.max(first + 1, Math.ceil(to * perSecond)))
  let low = 0
  let high = 0
  for (let index = first; index < last; index++) {
    if (peaks.min[index] < low) low = peaks.min[index]
    if (peaks.max[index] > high) high = peaks.max[index]
  }
  return [low, high]
}
