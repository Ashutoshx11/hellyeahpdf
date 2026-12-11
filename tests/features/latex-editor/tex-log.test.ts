import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

import { parseTexLog } from "../../../features/latex-editor/model/tex-log.ts"
import { safeProjectPath } from "../../../lib/document-runtime/convert/latex.ts"

// The fixtures are real pdfLaTeX logs from the bundled engine for the sources below.
const log = (name: string) => readFileSync(new URL(`./fixtures/${name}.log`, import.meta.url), "utf8")

test("an undefined command points at its line in the source, with a hint", () => {
  const source = "\\documentclass{article}\n\\begin{document}\nHello\n\\textbff{bold} world\n\\end{document}\n"
  const { errors } = parseTexLog(log("undefined"), source)
  assert.equal(errors.length, 1)
  assert.equal(errors[0].message, "Undefined control sequence.")
  assert.equal(errors[0].line, 4)
  assert.equal(errors[0].excerpt, "\\textbff{bold} world")
  assert.match(errors[0].hint ?? "", /misspelt/)
})

test("a missing package points at its \\usepackage, not where TeX noticed, and Emergency stop is dropped", () => {
  const source = "\\documentclass{article}\n\\usepackage{physics}\n\\begin{document}\nHi\n\\end{document}\n"
  const { errors } = parseTexLog(log("missing"), source)
  assert.deepEqual(errors.map((error) => error.message), ["LaTeX Error: File `physics.sty' not found."])
  assert.equal(errors[0].line, 2)
  assert.match(errors[0].hint ?? "", /Add files/)
})

test("a missing $ and a mismatched environment are explained", () => {
  const dollar = parseTexLog(log("dollar"), "\\documentclass{article}\n\\begin{document}\nSome text with x_1 here.\n\\end{document}\n")
  assert.equal(dollar.errors[0].message, "Missing $ inserted.")
  assert.equal(dollar.errors[0].line, 3)
  assert.match(dollar.errors[0].hint ?? "", /underscore/)

  const env = parseTexLog(log("env"), "\\documentclass{article}\n\\begin{document}\n\\begin{itemize}\n\\item one\n\\end{enumerate}\n\\end{document}\n")
  assert.equal(env.errors[0].message, "LaTeX Error: \\begin{itemize} on input line 3 ended by \\end{enumerate}.")
  assert.match(env.errors[0].hint ?? "", /don’t match/)
})

test("warnings are listed once with their line; a clean log has no errors", () => {
  const { errors, warnings } = parseTexLog(log("warn"), "\\documentclass{article}\n\\begin{document}\nSee \\ref{nowhere} and \\cite{nobody}.\n\\end{document}\n")
  assert.deepEqual(errors, [])
  assert.deepEqual(warnings.map((warning) => [warning.message, warning.line]), [
    ["Reference `nowhere' on page 1 undefined on input line 3.", 3],
    ["Citation `nobody' on page 1 undefined on input line 3.", 3],
    ["There were undefined references.", undefined],
  ])
})

test("a line number is kept only when the quoted text is on that line of the user's file", () => {
  const fromPackage = "! Undefined control sequence.\n\\@foo ->\\bar\nl.88 \\some@internal\n"
  assert.equal(parseTexLog(fromPackage, "\\documentclass{article}\n").errors[0].line, undefined)
})

test("project paths can't climb out of the project or start at the root", () => {
  assert.equal(safeProjectPath("../../texlive/texmf.cnf"), "texlive/texmf.cnf")
  assert.equal(safeProjectPath("/etc/passwd"), "etc/passwd")
  assert.equal(safeProjectPath("images\\logo.png"), "images/logo.png")
  assert.equal(safeProjectPath("./a/./b.tex"), "a/b.tex")
  assert.equal(safeProjectPath(".."), "")
})

test("pdfTeX's own errors and missing languages get a plain hint", () => {
  const font = parseTexLog("!pdfTeX error: /bin/busytex (file bbm10): Font bbm10 at 600 not found\n ==> Fatal error occurred, no output PDF file produced!\n")
  assert.equal(font.errors.length, 1)
  assert.equal(font.errors[0].message, "pdfTeX error: Font bbm10 at 600 not found")
  assert.match(font.errors[0].hint ?? "", /no outline version/)
  const babel = parseTexLog("! Package babel Error: Unknown option 'klingon'. Either you misspelled it\n(babel)                or the language definition file klingon.ldf\n")
  assert.match(babel.errors[0].hint ?? "", /provide\*=\*/)
  const unicode = parseTexLog("! LaTeX Error: Unicode character ₹ (U+20B9)\n               not set up for use with LaTeX.\n")
  assert.match(unicode.errors[0].hint ?? "", /XeLaTeX/)
})

test("errors and warnings in an \\input file point at that file; after it closes, back to main.tex", () => {
  const main = "\\documentclass{article}\n\\usepackage{amsmath}\n\\begin{document}\nIntro (with a parenthesis) text.\n\\input{chapters/two}\nBack in main \\badmain{x}.\n\\end{document}\n"
  const inside = parseTexLog(log("two-files"), { "main.tex": main, "chapters/two.tex": "\\section{Second (part)}\nDelta \\undefinedthing{y} here.\nSee \\ref{nowhere}.\n" })
  assert.equal(inside.errors.length, 1)
  assert.deepEqual({ file: inside.errors[0].file, line: inside.errors[0].line }, { file: "chapters/two.tex", line: 2 })

  const after = parseTexLog(log("after-input"), { "main.tex": main, "chapters/two.tex": "\\section{Second (part)}\nDelta here.\nSee \\ref{nowhere}.\n" })
  assert.deepEqual(after.errors.map(({ file, line }) => ({ file, line })), [{ file: "main.tex", line: 6 }])
  const undefinedRef = after.warnings.find((warning) => warning.message.includes("nowhere"))
  assert.deepEqual({ file: undefinedRef?.file, line: undefinedRef?.line }, { file: "chapters/two.tex", line: 3 })
})

test("a missing package is found in whichever file loads it", () => {
  const { errors } = parseTexLog(log("missing"), { "main.tex": "\\documentclass{article}\n\\input{preamble}\n\\begin{document}\nHi\n\\end{document}\n", "preamble.tex": "\\usepackage{amsmath}\n\\usepackage{physics}\n" })
  assert.deepEqual({ file: errors[0].file, line: errors[0].line }, { file: "preamble.tex", line: 2 })
})
