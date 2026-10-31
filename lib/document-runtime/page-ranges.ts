import { DocumentJobError } from "./contracts.ts"

// No engine imports, so screens can check page selections without loading pdf-lib.
function invalid(message: string): never {
  throw new DocumentJobError("INVALID_REQUEST", message)
}

/** Selections: empty or "all" keeps every page; repeated pages are kept once, in first-mentioned order. */
export function parsePageSelection(value: string, pageCount: number) {
  const input = value.trim()
  if (!input || input.toLowerCase() === "all") return Array.from({ length: pageCount }, (_, index) => index)

  const pages: number[] = []
  for (const rawPart of input.split(",")) {
    const part = rawPart.trim()
    const range = part.match(/^(\d+)\s*-\s*(\d+)$/)
    const single = part.match(/^\d+$/)
    if (!range && !single) invalid(`“${part}” is not a valid page or range.`)
    const start = range ? Number(range[1]) : Number(part)
    const end = range ? Number(range[2]) : start
    const step = start <= end ? 1 : -1
    for (let page = start; step > 0 ? page <= end : page >= end; page += step) {
      if (page < 1 || page > pageCount) invalid(`Page selection must stay between 1 and ${pageCount}.`)
      if (!pages.includes(page - 1)) pages.push(page - 1)
    }
  }
  if (!pages.length) invalid("Keep at least one page in the filing set.")
  return pages
}
