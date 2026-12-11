// The document's outline (parts, chapters, sections…) and the labels, citations and files it can refer to, read
// from the source for navigation and autocompletion. Plain data, so it is tested in Node.

export type OutlineItem = { level: number; title: string; line: number }

const LEVELS: Record<string, number> = { part: 0, chapter: 1, section: 2, subsection: 3, subsubsection: 4, paragraph: 5, frametitle: 3 }

/** Text with LaTeX comments removed (a % not escaped as \%), keeping line breaks so line numbers still match. */
export function withoutComments(source: string) {
  return source.replace(/(^|[^\\])%.*$/gm, "$1")
}

/** The headings in a file, in order, with their 1-based line numbers. */
export function outlineOf(source: string): OutlineItem[] {
  const items: OutlineItem[] = []
  withoutComments(source).split("\n").forEach((text, index) => {
    const pattern = /\\(part|chapter|section|subsection|subsubsection|paragraph|frametitle)\*?\s*(?:\[[^\]]*\])?\s*\{/g
    for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
      const title = balancedGroup(text, match.index + match[0].length - 1)
      if (title === null) continue
      items.push({ level: LEVELS[match[1]], title: plainTitle(title) || "(untitled)", line: index + 1 })
    }
  })
  return items
}

/** The text inside the {…} group that opens at `open`, or null if it isn't closed on this line. */
function balancedGroup(text: string, open: number) {
  let depth = 0
  for (let at = open; at < text.length; at++) {
    if (text[at] === "\\") { at++; continue }
    if (text[at] === "{") depth++
    if (text[at] === "}" && --depth === 0) return text.slice(open + 1, at)
  }
  return null
}

/** A heading as plain words: commands dropped, their arguments kept, maths left as written. */
function plainTitle(title: string) {
  return title
    .replace(/\\(?:textbf|textit|emph|texttt|textsc|underline|mbox)\s*\{([^{}]*)\}/g, "$1")
    .replace(/\\(?:label|footnote|index)\s*\{[^{}]*\}/g, "")
    .replace(/\\[a-zA-Z@]+\*?\s*/g, "")
    .replace(/[{}]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120)
}

/** Every \label{…} in the given sources. */
export function labelsOf(sources: string[]) {
  const labels = new Set<string>()
  for (const source of sources) for (const match of withoutComments(source).matchAll(/\\label\s*\{([^{}]+)\}/g)) labels.add(match[1].trim())
  return [...labels].sort()
}

/** Every entry key in the given .bib sources, with its title when it has one. */
export function bibEntriesOf(sources: string[]) {
  const entries = new Map<string, string>()
  for (const source of sources) {
    for (const match of source.matchAll(/@(?!comment\b|string\b|preamble\b)([a-zA-Z]+)\s*[({]\s*([^,\s]+)\s*,/gi)) {
      const rest = source.slice(match.index! + match[0].length, match.index! + match[0].length + 2000)
      const field = rest.match(/\btitle\s*=\s*(?:\{((?:[^{}]|\{[^{}]*\})*)\}|"([^"]*)")/i)
      const title = (field?.[1] ?? field?.[2])?.replace(/[{}]/g, "").replace(/\s+/g, " ").trim()
      if (!entries.has(match[2])) entries.set(match[2], title ?? match[1].toLowerCase())
    }
  }
  return [...entries].map(([key, detail]) => ({ key, detail })).sort((a, b) => a.key.localeCompare(b.key))
}

/** Environments the sources define with \newenvironment or \newtheorem. */
export function definedEnvironmentsOf(sources: string[]) {
  const names = new Set<string>()
  for (const source of sources) {
    for (const match of withoutComments(source).matchAll(/\\(?:re)?newenvironment\s*\{([^{}]+)\}|\\newtheorem\s*\{([^{}]+)\}|\\NewDocumentEnvironment\s*\{([^{}]+)\}|\\newtcolorbox\s*\{([^{}]+)\}/g)) {
      names.add((match[1] ?? match[2] ?? match[3] ?? match[4]).trim())
    }
  }
  return [...names].sort()
}

/** Commands the sources define, so autocompletion offers them too. */
export function definedCommandsOf(sources: string[]) {
  const names = new Set<string>()
  for (const source of sources) {
    for (const match of withoutComments(source).matchAll(/\\(?:re)?newcommand\*?\s*\{?\\([a-zA-Z@]+)\}?|\\(?:DeclareMathOperator|NewDocumentCommand|DeclareRobustCommand)\*?\s*\{?\\([a-zA-Z@]+)\}?|\\def\s*\\([a-zA-Z@]+)/g)) {
      names.add(match[1] ?? match[2] ?? match[3])
    }
  }
  return [...names].sort()
}

/** Rough word count of the text a reader sees: commands, maths, comments and the preamble left out. */
export function wordCountOf(source: string) {
  const body = withoutComments(source).split(/\\begin\s*\{document\}/)[1] ?? withoutComments(source)
  const text = body
    .split(/\\end\s*\{document\}/)[0]
    .replace(/\$\$[\s\S]*?\$\$|\$[^$]*\$|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)/g, " ")
    .replace(/\\begin\s*\{(equation|align|gather|multline|eqnarray|tikzpicture|figure|table)\*?\}[\s\S]*?\\end\s*\{\1\*?\}/g, " ")
    .replace(/\\(?:label|ref|eqref|cref|cite\w*|includegraphics|input|include|usepackage|bibliography\w*|addbibresource|vspace|hspace)\*?\s*(\[[^\]]*\])?\s*\{[^{}]*\}/g, " ")
    .replace(/\\[a-zA-Z@]+\*?/g, " ")
    .replace(/[{}[\]&~\\#^_]/g, " ")
  return (text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? []).length
}
