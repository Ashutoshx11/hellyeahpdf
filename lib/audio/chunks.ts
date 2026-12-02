/** Reading long audio in pieces: one minute at a time by default, so only one piece is decoded at once. */

/**
 * Back-to-back ranges from `start` to `end`, each starting on a whole sample at `rate`, so pieces decoded
 * separately join without a sample lost or doubled.
 */
export function alignedChunks(start: number, end: number, rate: number, chunk = 60) {
  const first = Math.floor(start * rate)
  const last = Math.ceil(end * rate)
  const step = Math.round(chunk * rate)
  const ranges: { start: number; end: number; frame: number }[] = []
  for (let frame = first; frame < last; frame += step) ranges.push({ start: frame / rate, end: Math.min(last, frame + step) / rate, frame })
  return ranges.length ? ranges : [{ start: first / rate, end: last / rate, frame: first }]
}
