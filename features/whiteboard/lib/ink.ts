import { strokePath } from "drawesome"

/**
 * A pen stroke as real ink: a filled outline that swells and thins with the speed it was drawn at, from the same
 * engine as the signature pad. It depends only on the points, so every screen (and every export) draws a stroke the
 * same way. Points arrays are never changed in place, so each outline is worked out once per array.
 */
const outlines = new WeakMap<readonly number[], Map<number, string>>()

export function inkPath(points: readonly number[], width: number): string {
  let byWidth = outlines.get(points)
  const cached = byWidth?.get(width)
  if (cached !== undefined) return cached
  const samples: [number, number, number][] = []
  for (let index = 0; index + 1 < points.length; index += 2) samples.push([points[index], points[index + 1], 0.5])
  const path = strokePath("pen", width * 1.6, samples, true)
  if (!byWidth) outlines.set(points, (byWidth = new Map()))
  byWidth.set(width, path)
  return path
}
