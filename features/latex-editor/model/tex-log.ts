// Turns a TeX log into the few things a person needs: each error, the line of their file it points at (when
// that can be told), and a plain hint for the common ones. Plain data, so it is tested in Node.

export type TexProblem = { message: string; line?: number; excerpt?: string; hint?: string }
export type TexReport = { errors: TexProblem[]; warnings: TexProblem[] }

const HINTS: Array<[RegExp, string]> = [
  [/^LaTeX Error: File `[^']+\.(sty|cls)' not found/, "That package isn’t in TeX Live here, or its name is misspelt (names are case-sensitive). If you have its .sty or .cls file, add it with Add files."],
  [/^LaTeX Error: File `([^']+)' not found/, "That file isn’t in the project. Add it with Add files, and check the name and folder match exactly."],
  [/^Package babel Error: Unknown option/, "babel doesn’t have that language’s usual file here. Load it from babel’s built-in data instead: \\usepackage[provide*=*,french]{babel} (with your language’s name)."],
  [/^Undefined control sequence/, "A command is misspelt, or it comes from a package that isn’t loaded with \\usepackage."],
  [/^Missing \$ inserted/, "Maths needs to be inside $…$ or \\[…\\]. Characters such as _ and ^ only work in maths; write \\_ for an underscore in text."],
  [/^LaTeX Error: Environment (\S+) undefined/, "That environment doesn’t exist. Check its spelling, or load the package that defines it."],
  [/^LaTeX Error: \\begin\{[^}]*\} on input line \d+ ended by \\end\{[^}]*\}/, "A \\begin{…} and its \\end{…} don’t match."],
  [/^Missing \\begin\{document\}/, "There is text or a command before \\begin{document}. Move it after, or into the preamble as a command."],
  [/^Too many \}'s/, "There is a } without a matching {."],
  [/^Extra alignment tab has been changed to \\cr/, "A table row has more & than the table has columns."],
  [/^Misplaced alignment tab character &/, "An & is outside a table. Write \\& for an ampersand in text."],
  [/^LaTeX Error: Unknown graphics extension/, "Pictures must be PNG, JPG or PDF here."],
  [/^(Package fontspec Error: The fontspec package requires|Fatal Package fontspec Error)/, "fontspec needs XeLaTeX. Switch Engine to XeLaTeX, or remove fontspec and use \\usepackage[T1]{fontenc}."],
  [/^Package fontspec Error: The font "([^"]+)" cannot be found/, "That font isn’t installed here. Add its .otf or .ttf file with Add files and load it by file name, or use a TeX font such as TeX Gyre Pagella or Latin Modern Roman."],
  [/^LaTeX Error: Unicode character/, "pdfLaTeX can’t print that character. Switch Engine to XeLaTeX (with fontspec), or write it as a LaTeX command."],
  [/^pdfTeX error.*Font \S+ at \d+ not found/, "That font has no outline version TeX can embed here. Pick another font package."],
  [/^LaTeX Error: Unknown option/, "That option isn’t one the package or class accepts."],
  [/^Emergency stop/, "TeX had to stop. The error above it is the cause."],
]

function hintFor(message: string) {
  return HINTS.find(([pattern]) => pattern.test(message))?.[1]
}

/** TeX's own wrap-up lines repeat the real error, so they are dropped. */
const NOISE = /^(==> Fatal error occurred|Emergency stop\.?$|Interruption\.?$|\s*$)/

/**
 * Errors start with "! " (or "!pdfTeX error") and, when TeX knows where it was, are followed by "l.<n> <text before the error>".
 * The line is kept only if that text is on line <n> of `source`: otherwise it points into a package file.
 */
export function parseTexLog(log: string, source?: string): TexReport {
  const lines = log.split(/\r?\n/)
  const sourceLines = source?.split(/\r?\n/)
  const errors: TexProblem[] = []
  const warnings: TexProblem[] = []
  for (let index = 0; index < lines.length; index++) {
    const text = lines[index]
    // pdfTeX's own errors start "!pdfTeX error: <program> (file …):" with no space after the "!".
    if (text.startsWith("! ") || text.startsWith("!pdfTeX error")) {
      let message = text.slice(1).trim().replace(/^pdfTeX error: \S+ \(file [^)]*\): /, "pdfTeX error: ")
      // A long message wraps onto following lines until a blank line or TeX's help.
      for (let next = index + 1; next < lines.length && next <= index + 3; next++) {
        const more = lines[next]
        if (!more.trim() || more.trimStart().startsWith("==>") || more.startsWith("l.") || more.startsWith("See the ") || more.startsWith("Type ") || more.startsWith("! ") || more.startsWith("<")) break
        if (/[.:)]$/.test(message)) break
        message = `${message} ${more.trim()}`
      }
      if (NOISE.test(message)) continue
      const problem: TexProblem = { message }
      for (let next = index + 1; next < lines.length && next <= index + 12; next++) {
        if (lines[next].startsWith("! ")) break
        const at = lines[next].match(/^l\.(\d+) ?(.*)$/)
        if (!at) continue
        const lineNumber = Number(at[1])
        const before = at[2].replace(/^\.\.\./, "").trim()
        const sourceLine = sourceLines?.[lineNumber - 1]
        if (sourceLine !== undefined && (!before || sourceLine.includes(before.slice(-30)))) {
          problem.line = lineNumber
          problem.excerpt = sourceLine.trim()
        }
        break
      }
      // A missing package is reported where TeX noticed (often \begin{document}); point at its \usepackage.
      const missing = message.match(/^LaTeX Error: File `([^']+?)(?:\.sty|\.cls)?' not found/)
      if (missing && sourceLines) {
        const name = missing[1].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
        const declared = sourceLines.findIndex((line) => new RegExp(`\\\\(?:usepackage|RequirePackage|documentclass|input|include)(?:\\[[^\\]]*\\])?\\{[^}]*\\b${name}\\b`).test(line.replace(/%.*$/, "")))
        if (declared >= 0) { problem.line = declared + 1; problem.excerpt = sourceLines[declared].trim() }
      }
      problem.hint = hintFor(message)
      if (!errors.some((seen) => seen.message === problem.message && seen.line === problem.line)) errors.push(problem)
      continue
    }
    const warning = text.match(/^(?:LaTeX|Package \S+|Class \S+) Warning: (.*)$/)
    if (warning) {
      let message = warning[1].trim()
      for (let next = index + 1; next < lines.length && lines[next].trim() && !/[.!]$/.test(message); next++) message = `${message} ${lines[next].replace(/^\(\S+\)\s*/, "").trim()}`
      const onLine = message.match(/on input line (\d+)\.?$/)
      if (!warnings.some((seen) => seen.message === message)) warnings.push({ message, line: onLine ? Number(onLine[1]) : undefined })
    }
  }
  return { errors, warnings }
}
