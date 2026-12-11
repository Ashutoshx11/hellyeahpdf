import assert from "node:assert/strict"
import { test } from "node:test"

import { bibEntriesOf, definedCommandsOf, definedEnvironmentsOf, labelsOf, outlineOf, wordCountOf } from "../../../features/latex-editor/model/outline.ts"
import { addProjectFiles, bytesOf, mainFileOf, projectFromFiles, usageOf } from "../../../features/latex-editor/model/project.ts"

test("the outline lists headings with their lines, as plain words, skipping comments", () => {
  const source = "\\documentclass{book}\n\\chapter{Intro}\n% \\section{Hidden}\n\\section*{The \\textbf{Big} Idea}\\label{s:big}\n\\subsection[short]{Long {nested} title}\n\\begin{frame}\\frametitle{Slide}\\end{frame}\n"
  assert.deepEqual(outlineOf(source), [
    { level: 1, title: "Intro", line: 2 },
    { level: 2, title: "The Big Idea", line: 4 },
    { level: 3, title: "Long nested title", line: 5 },
    { level: 3, title: "Slide", line: 6 },
  ])
})

test("labels, bibliography keys and the user's own commands and environments are found for completion", () => {
  assert.deepEqual(labelsOf(["\\label{fig:a} \\label{ eq:1 }", "% \\label{gone}\n\\label{fig:a}"]), ["eq:1", "fig:a"])
  assert.deepEqual(bibEntriesOf(["@article{knuth84,\n  title = {The {TeX}book},\n}\n@comment{x,}\n@Book{lamport, author={L}}"]), [
    { key: "knuth84", detail: "The TeXbook" },
    { key: "lamport", detail: "book" },
  ])
  assert.equal(bibEntriesOf(["@article{knuth84,\n  title = {Literate Programming},\n}"])[0].detail, "Literate Programming")
  assert.deepEqual(definedEnvironmentsOf(["\\newtheorem{lemma}{Lemma}\\newenvironment{note}{}{}"]), ["lemma", "note"])
  assert.deepEqual(definedCommandsOf(["\\newcommand{\\R}{\\mathbb{R}}\\DeclareMathOperator{\\rank}{rank}\\def\\eps{\\varepsilon}"]), ["R", "eps", "rank"])
})

test("word count counts the words a reader sees", () => {
  const source = "\\documentclass{article}\n\\title{Not counted}\n\\begin{document}\n\\section{Two words}\nThis has five words here. % not these\n$x + y$ and \\cite{k}.\n\\begin{equation} a = b \\end{equation}\n\\end{document}\n"
  assert.equal(wordCountOf(source), 8)
})

test("a ZIP's files become a project: the main file is found and its folder becomes the top", () => {
  const files = [
    { name: "paper/main-paper.tex", bytes: bytesOf("\\documentclass{article}\\begin{document}\\input{sections/a}\\end{document}") },
    { name: "paper/sections/a.tex", bytes: bytesOf("Hello") },
    { name: "paper/figs/plot.png", bytes: new Uint8Array([137, 80, 78, 71]) },
    { name: "__MACOSX/paper/._main-paper.tex", bytes: new Uint8Array([0, 1]) },
    { name: "paper/.DS_Store", bytes: new Uint8Array([0]) },
    { name: "paper/notes.docx", bytes: new Uint8Array([80, 75]) },
  ]
  const project = projectFromFiles(files)
  assert.ok(project)
  assert.equal(project.name, "main-paper")
  assert.match(project.source, /\\input\{sections\/a\}/)
  assert.deepEqual(project.files.map((file) => file.name), ["figs/plot.png", "sections/a.tex"])
  assert.deepEqual(project.rejected.map((item) => item.name), ["notes.docx"])
  assert.equal(projectFromFiles([{ name: "a.tex", bytes: bytesOf("no class here") }]), null)
  assert.equal(mainFileOf([{ name: "sub/x.tex", text: "\\documentclass{article}" }, { name: "main.tex", text: "\\documentclass{article}" }]), "main.tex")
})

test("added files are checked: paths cleaned, main.tex and unusable files refused, size limits kept", () => {
  const { files, rejected } = addProjectFiles([], [
    { name: "../evil/../fig.png", bytes: new Uint8Array(10) },
    { name: "main.tex", bytes: bytesOf("x") },
    { name: "virus.exe", bytes: new Uint8Array(1) },
    { name: "refs.bib", bytes: new Uint8Array([0, 0, 0]) },
  ])
  assert.deepEqual(files.map((file) => file.name), ["evil/fig.png"])
  assert.deepEqual(rejected.map((item) => item.reason), ["main.tex is the editor", "not a file TeX uses", "not a text file"])
  const big = addProjectFiles([], [{ name: "a.pdf", bytes: new Uint8Array(11 * 1024 * 1024) }])
  assert.equal(big.rejected[0].reason, "over 10 MB")
  assert.equal(usageOf("figs/plot.png"), "\\includegraphics{figs/plot.png}")
  assert.equal(usageOf("refs.bib"), "\\bibliography{refs} or \\addbibresource{refs.bib}")
})
