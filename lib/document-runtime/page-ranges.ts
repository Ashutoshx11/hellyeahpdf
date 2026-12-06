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
  // "last" and "end" name the last page: "5-last", "last-1" (reversed), or just "last".
  const named = part.replace(/[\u2010-\u2015\u2212]/g, "-").replace(/\b(?:last|end)\b/gi, String(pageCount))
  const range = named.match(/^(\d*)\s*-\s*(\d*)$/)
  if (range && (range[1] || range[2])) return [range[1] ? Number(range[1]) : 1, range[2] ? Number(range[2]) : pageCount]
  return /^\d+$/.test(named) ? [Number(named), Number(named)] : null
}

/**
 * The parts of a page list, split on commas or semicolons. A trailing comma is fine; an empty part in the middle
 * ("1,,3") may be a page left out, so it's an error that says so.
 */
export function rangeParts(value: string) {
  const parts = value.split(/[,;]/).map((part) => part.trim())
  while (parts.length && !parts[parts.length - 1]) parts.pop()
  if (parts.some((part) => !part)) invalid("There’s an empty entry between two commas. Remove the extra comma or add the page.")
  return parts
}

/** Selections: empty or "all" keeps every page; repeated pages are kept once, in first-mentioned order. */
export function parsePageSelection(value: string, pageCount: number) {
  const input = value.trim()
  if (!input || input.toLowerCase() === "all") return Array.from({ length: pageCount }, (_, index) => index)

  const pages: number[] = []
  const seen = new Set<number>()
  for (const part of rangeParts(input)) {
    const bounds = parseRangePart(part, pageCount)
    if (!bounds) invalid(`“${part}” is not a valid page or range.`)
    const [start, end] = bounds
    const step = start <= end ? 1 : -1
    for (let page = start; step > 0 ? page <= end : page >= end; page += step) {
      if (page < 1 || page > pageCount) invalid(`Page selection must stay between 1 and ${pageCount}.`)
      if (!seen.has(page)) { seen.add(page); pages.push(page - 1) }
    }
  }
  if (!pages.length) invalid("Keep at least one page in the filing set.")
  return pages
}
