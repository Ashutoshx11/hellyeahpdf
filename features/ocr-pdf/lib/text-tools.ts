// The text side of OCR PDF: the recognised pages as one editable text, literal search and replace, and a
// few clean-ups for OCR output. Each page starts with a `--- Page N ---` line; the clean-ups leave those
// lines alone so "Go to page" keeps working after them.

export type OcrPageText = { page: number; text: string }
export type Range = [start: number, end: number]

const MARKER = /^--- Page (\d+) ---$/

export function pageMarker(page: number) {
  return `--- Page ${page} ---`
}

/** All pages as one text, each after its marker. `page` is the PDF page number, so skipped pages leave gaps. */
export function joinPages(pages: OcrPageText[]) {
  return pages.map(({ page, text }) => `${pageMarker(page)}\n\n${text.trim()}`).join("\n\n") + "\n"
}

/** Where each page marker still in the text starts. */
export function pageOffsets(text: string): Array<{ page: number; at: number }> {
  const found: Array<{ page: number; at: number }> = []
  let at = 0
  for (const line of text.split("\n")) {
    const marker = MARKER.exec(line.trim())
    if (marker) found.push({ page: Number(marker[1]), at })
    at += line.length + 1
  }
  return found
}

/** Every place `query` appears, taken literally and without overlaps. */
export function findMatches(text: string, query: string, matchCase = false): Range[] {
  if (!query) return []
  const haystack = matchCase ? text : text.toLocaleLowerCase()
  const needle = matchCase ? query : query.toLocaleLowerCase()
  // Lower-casing can change a string's length (İ → i̇); then fall back to case-sensitive offsets.
  if (haystack.length !== text.length || needle.length !== query.length) return matchCase ? [] : findMatches(text, query, true)
  const found: Range[] = []
  for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, at + needle.length)) found.push([at, at + needle.length])
  return found
}

export function replaceRange(text: string, [start, end]: Range, replacement: string) {
  return text.slice(0, start) + replacement + text.slice(end)
}

/**
 * Replaces match `index` and says which match comes next: the first one after the replacement, so a
 * replacement that contains the search ("invoice" → "invoices") isn't matched again in the same place.
 * Wraps to the first match when none follow.
 */
export function replaceMatch(text: string, query: string, replacement: string, matchCase: boolean, index: number) {
  const range = findMatches(text, query, matchCase)[index]
  if (!range) return { text, current: 0 }
  const next = replaceRange(text, range, replacement)
  const after = findMatches(next, query, matchCase).findIndex(([at]) => at >= range[0] + replacement.length)
  return { text: next, current: Math.max(after, 0) }
}

export function replaceAll(text: string, query: string, replacement: string, matchCase = false) {
  return findMatches(text, query, matchCase).reduceRight((result, range) => replaceRange(result, range, replacement), text)
}

/** Words, characters and non-empty lines, not counting the page markers. */
export function textStats(text: string) {
  const lines = text.split("\n").filter((line) => line.trim() && !MARKER.test(line.trim()))
  const content = lines.join("\n")
  return { words: content.split(/\s+/).filter(Boolean).length, characters: content.length, lines: lines.length }
}

/** Applies `change` to the text between page markers, keeping the markers and the space around each run. */
function betweenMarkers(text: string, change: (run: string) => string) {
  const out: string[] = []
  let run: string[] = []
  const flush = () => {
    if (!run.length) return
    const joined = run.join("\n")
    const lead = /^\s*/.exec(joined)![0]
    const core = joined.slice(lead.length).trimEnd()
    const trail = joined.slice(lead.length + core.length)
    out.push(core ? lead + change(core) + trail : joined)
    run = []
  }
  for (const line of text.split("\n")) {
    if (MARKER.test(line.trim())) { flush(); out.push(line) } else run.push(line)
  }
  flush()
  return out.join("\n")
}

/** Rejoins lines a scan broke mid-paragraph; blank lines still separate paragraphs, and "exam-\nple" becomes "example". */
function joinLines(run: string) {
  return run.split(/\n[ \t]*\n/).map((paragraph) => paragraph.split("\n").map((line) => line.trim()).filter(Boolean).reduce((joined, line) => {
    if (!joined) return line
    return /\p{L}-$/u.test(joined) && /^\p{Ll}/u.test(line) ? joined.slice(0, -1) + line : `${joined} ${line}`
  }, "")).filter(Boolean).join("\n\n")
}

/** One space between words, no trailing spaces, at most one blank line in a row. */
function tidySpaces(run: string) {
  return run.split("\n").map((line) => line.replace(/[ \t ]+/g, " ").trim()).join("\n").replace(/\n{3,}/g, "\n\n")
}

function titleCase(run: string) {
  return run.replace(/\p{L}[\p{L}\p{M}'’]*/gu, (word) => word.charAt(0).toLocaleUpperCase() + word.slice(1).toLocaleLowerCase())
}

export type TextTool = "join-lines" | "tidy-spaces" | "upper" | "lower" | "title"

export const TEXT_TOOLS: Array<{ id: TextTool; label: string; hint: string }> = [
  { id: "join-lines", label: "Join lines", hint: "Rejoin lines broken mid-paragraph" },
  { id: "tidy-spaces", label: "Tidy spaces", hint: "Single spaces and at most one blank line" },
  { id: "upper", label: "UPPER", hint: "Upper case" },
  { id: "lower", label: "lower", hint: "Lower case" },
  { id: "title", label: "Title Case", hint: "Capitalise every word" },
]

const CHANGES: Record<TextTool, (run: string) => string> = {
  "join-lines": joinLines,
  "tidy-spaces": tidySpaces,
  upper: (run) => run.toLocaleUpperCase(),
  lower: (run) => run.toLocaleLowerCase(),
  title: titleCase,
}

export function applyTextTool(text: string, tool: TextTool) {
  return betweenMarkers(text, CHANGES[tool])
}
