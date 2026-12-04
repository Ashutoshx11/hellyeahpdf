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

// A pixel carries ink when it is noticeably darker than the paper it is on (0-255 luminance). White paper
// keeps the long-standing 225 cut-off; scanned paper is often grey or yellowed, so the paper's own shade is
// measured first and ink is whatever is clearly darker than that.
const PAPER = 225
const INK_CONTRAST = 30
// Paper darker than this isn't paper: a dark slide, a photo or a coloured cover is never treated as blank.
const DARKEST_PAPER = 170
// Strongly coloured marks (a yellow highlighter, red stamp) count as ink even when they are light.
const INK_CHROMA = 64
// Scanners leave shadows and punch holes along the edges; this much of each edge is not looked at.
const EDGE = 0.03

const luminance = (pixels: Uint8ClampedArray, index: number) => 0.299 * pixels[index] + 0.587 * pixels[index + 1] + 0.114 * pixels[index + 2]

/**
 * The share of RGBA pixels that carry ink. Pass the image width to leave out a thin band along each edge,
 * where scans pick up shadows. On paper that isn't white, ink is measured against the paper's own shade.
 */
export function inkCoverage(pixels: Uint8ClampedArray, width?: number) {
  const total = pixels.length / 4
  if (!total) return 0
  const columns = width && width > 0 ? width : total
  const rows = Math.floor(total / columns)
  const [left, top] = width ? [Math.floor(columns * EDGE), Math.floor(rows * EDGE)] : [0, 0]
  const inside = (pixel: number) => {
    const x = pixel % columns
    const y = Math.floor(pixel / columns)
    return x >= left && x < columns - left && y >= top && y < rows - top
  }

  // The paper is the median shade: on a page that is mostly empty, that's the paper itself.
  const histogram = new Uint32Array(256)
  let counted = 0
  for (let pixel = 0; pixel < total; pixel += 1) {
    if (!inside(pixel)) continue
    histogram[Math.round(luminance(pixels, pixel * 4))] += 1
    counted += 1
  }
  if (!counted) return 0
  let paper = 255
  for (let shade = 255, seen = 0; shade >= 0; shade -= 1) {
    seen += histogram[shade]
    if (seen * 2 >= counted) { paper = shade; break }
  }
  const cutoff = paper < DARKEST_PAPER ? PAPER : Math.min(PAPER, paper - INK_CONTRAST)

  let ink = 0
  for (let pixel = 0; pixel < total; pixel += 1) {
    if (!inside(pixel)) continue
    const index = pixel * 4
    const shade = luminance(pixels, index)
    const chroma = Math.max(pixels[index], pixels[index + 1], pixels[index + 2]) - Math.min(pixels[index], pixels[index + 1], pixels[index + 2])
    if (shade < cutoff || (chroma > INK_CHROMA && shade < paper)) ink += 1
  }
  return ink / counted
}

/** The zero-based indexes of the pages whose coverage is within the limit. */
export function blankPages(coverage: number[], sensitivity: BlankSensitivity) {
  return coverage.flatMap((value, index) => value <= BLANK_SENSITIVITY[sensitivity].limit ? [index] : [])
}
