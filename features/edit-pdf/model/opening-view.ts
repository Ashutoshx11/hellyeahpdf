// How a newly opened PDF is first shown. EmbedPDF fits the widest page to the screen, but never below its
// 20% minimum zoom; one extremely wide page (say 14400 pt) then holds the zoom at 20% and widens the layout
// so much that the normal pages sit far off to the right, and the viewer looks blank.

/** EmbedPDF's default minimum zoom (plugin-zoom defaultConfig.minZoom). */
export const EDITOR_MIN_ZOOM = 0.2

/**
 * The zoom that fits a typical page (the median width) when even the minimum zoom can't fit the widest page;
 * otherwise null, which keeps the editor's own fit. Widths are in PDF points at 100% zoom.
 */
export function typicalPageZoom(pageWidths: readonly number[], availableWidth: number) {
  if (!pageWidths.length || availableWidth <= 0) return null
  const sorted = [...pageWidths].sort((first, second) => first - second)
  if (availableWidth / sorted[sorted.length - 1] >= EDITOR_MIN_ZOOM) return null
  const typical = sorted[Math.floor((sorted.length - 1) / 2)]
  return Math.max(EDITOR_MIN_ZOOM, Math.min(1, availableWidth / typical))
}
