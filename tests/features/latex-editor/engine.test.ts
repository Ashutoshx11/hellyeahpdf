import assert from "node:assert/strict"
import { test } from "node:test"

import { engineFor } from "../../../features/latex-editor/model/engine.ts"
import { safeProjectPath, usesBiber } from "../../../lib/document-runtime/convert/latex.ts"

test("Automatic picks XeLaTeX only for documents written for it", () => {
  assert.equal(engineFor("\\documentclass{article}\\usepackage{amsmath}", "auto"), "pdflatex")
  assert.equal(engineFor("\\documentclass{article}\n\\usepackage{fontspec}\n\\setmainfont{TeX Gyre Pagella}", "auto"), "xelatex")
  assert.equal(engineFor("\\usepackage[english]{polyglossia}", "auto"), "xelatex")
  assert.equal(engineFor("\\usepackage{amsmath,unicode-math}", "auto"), "xelatex")
  // Commented out, or a different package that merely contains the word, doesn't count.
  assert.equal(engineFor("% \\usepackage{fontspec}\n\\usepackage{fontspecx}", "auto"), "pdflatex")
  assert.equal(engineFor("\\usepackage{fontspec}", "pdflatex"), "pdflatex")
  assert.equal(engineFor("\\usepackage{amsmath}", "xelatex"), "xelatex")
})

test("biblatex documents use Biber unless they ask for BibTeX", () => {
  const file = (contents: string) => [{ path: "main.tex", contents }]
  assert.equal(usesBiber(file("\\usepackage{biblatex}\\addbibresource{refs.bib}")), true)
  assert.equal(usesBiber(file("\\usepackage[style=apa]{biblatex}")), true)
  assert.equal(usesBiber(file("\\usepackage[backend=bibtex,style=ieee]{biblatex}")), false)
  assert.equal(usesBiber(file("\\usepackage{natbib}\\bibliography{refs}")), false)
  assert.equal(usesBiber(file("% \\usepackage{biblatex}")), false)
  assert.equal(usesBiber([{ path: "main.tex", contents: "\\input{preamble}" }, { path: "preamble.tex", contents: "\\usepackage{biblatex}" }]), true)
})

test("project paths stay inside the project", () => {
  assert.equal(safeProjectPath("../../etc/passwd"), "etc/passwd")
  assert.equal(safeProjectPath("/abs/figure.png"), "abs/figure.png")
  assert.equal(safeProjectPath("chapters\\one.tex"), "chapters/one.tex")
})
