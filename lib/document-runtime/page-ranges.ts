import { DocumentJobError } from "./contracts.ts"

// No engine imports, so screens can check page selections without loading pdf-lib.
function invalid(message: string): never {
  throw new DocumentJobError("INVALID_REQUEST", message)
}

/**
 * One part of a page list as [first, last] page numbers (1-based, last may be lower to count down), or null.
 * "8-" runs to the last page and "-3" from the first; en and em dashes count as hyphens.
 */
export function parseRangePart(part: string, pageCount: number): [number, number] | null {
  const range = part.replace(/[\u2010-\u2015\u2212]/g, "-").match(/^(\d*)\s*-\s*(\d*)$/)
  if (range && (range[1] || range[2])) return [range[1] ? Number(range[1]) : 1, range[2] ? Number(range[2]) : pageCount]
  return /^\d+$/.test(part) ? [Number(part), Number(part)] : null
}

/** Selections: empty or "all" keeps every page; repeated pages are kept once, in first-mentioned order. */
export function parsePageSelection(value: string, pageCount: number) {
  const input = value.trim()
  if (!input || input.toLowerCase() === "all") return Array.from({ length: pageCount }, (_, index) => index)

  const pages: number[] = []
  for (const rawPart of input.split(",")) {
    const part = rawPart.trim()
    const bounds = parseRangePart(part, pageCount)
    if (!bounds) invalid(`“${part}” is not a valid page or range.`)
    const [start, end] = bounds
    const step = start <= end ? 1 : -1
    for (let page = start; step > 0 ? page <= end : page >= end; page += step) {
      if (page < 1 || page > pageCount) invalid(`Page selection must stay between 1 and ${pageCount}.`)
      if (!pages.includes(page - 1)) pages.push(page - 1)
    }
  }
  if (!pages.length) invalid("Keep at least one page in the filing set.")
  return pages
}
