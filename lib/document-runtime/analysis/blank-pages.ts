// Finds blank pages by looking at them: each page is rendered small and the share of its pixels that
// carry ink is measured. Text, drawings and scanned specks all count, so a scanned blank page needs a
// little tolerance while a digital one is perfectly white.

/** How much ink a page may carry, as a share of its area, and still count as blank. */
export const BLANK_SENSITIVITY = {
  strict: { label: "Strict", limit: 0.0002, hint: "Only pages with nothing at all on them, or a lone page number." },
  normal: { label: "Normal", limit: 0.003, hint: "Also pages with a stray mark or a faint line." },
  scans: { label: "Scans", limit: 0.015, hint: "For scanned paper: allows dust, specks and a shadow along the edge." },
} as const
export type BlankSensitivity = keyof typeof BLANK_SENSITIVITY

// A pixel carries ink when it is noticeably darker than paper (0-255 luminance).
const PAPER = 225

/** The share of RGBA pixels darker than paper. */
export function inkCoverage(pixels: Uint8ClampedArray) {
  let ink = 0
  for (let index = 0; index < pixels.length; index += 4) {
    if (0.299 * pixels[index] + 0.587 * pixels[index + 1] + 0.114 * pixels[index + 2] < PAPER) ink += 1
  }
  return pixels.length ? ink / (pixels.length / 4) : 0
}

/** The zero-based indexes of the pages whose coverage is within the limit. */
export function blankPages(coverage: number[], sensitivity: BlankSensitivity) {
  return coverage.flatMap((value, index) => value <= BLANK_SENSITIVITY[sensitivity].limit ? [index] : [])
}
