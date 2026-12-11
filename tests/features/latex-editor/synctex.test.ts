import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

import { parseSyncTex, pdfAt, projectPathOf, sourceAt } from "../../../features/latex-editor/model/synctex.ts"

// From BusyTeX: main.tex (sections, two paragraphs, \input{chapters/two}, a page break) and chapters/two.tex.
const text = readFileSync(new URL("./fixtures/two-files.synctex", import.meta.url), "utf8")
const sync = parseSyncTex(text, (path) => {
  const project = projectPathOf(path)
  return project && project.endsWith(".tex") ? project : null
})

test("engine paths become project paths; TeX Live's own files are left out", () => {
  assert.equal(projectPathOf("/home/web_user/project_dir/./main.tex"), "main.tex")
  assert.equal(projectPathOf("/home/web_user/project_dir/./chapters/two.tex"), "chapters/two.tex")
  assert.equal(projectPathOf("/texlive/texmf-dist/tex/latex/base/article.cls"), null)
  assert.deepEqual([...new Set(sync.files.values())].sort(), ["chapters/two.tex", "main.tex"])
})

test("a source line finds where it is in the PDF, and that place leads back to the line", () => {
  for (const [file, line, page] of [["main.tex", 4, 1], ["main.tex", 6, 1], ["chapters/two.tex", 2, 1], ["main.tex", 9, 2]] as const) {
    const boxes = pdfAt(sync, file, line)
    assert.ok(boxes && boxes.length, `${file}:${line} is on a page`)
    assert.equal(boxes[0].page, page, `${file}:${line} is on page ${page}`)
    const box = boxes[0]
    // A4 portrait in points, with the text inside the margins.
    assert.ok(box.x > 50 && box.x < 200 && box.y > 50 && box.y < 800 && box.width > 100, `${file}:${line} box ${JSON.stringify(box)}`)
    const back = sourceAt(sync, box.page, box.x + 20, box.y + box.height / 2)
    assert.deepEqual(back, { file, line }, `${file}:${line} round trip`)
  }
})

test("lines in order land in order down the page", () => {
  const alpha = pdfAt(sync, "main.tex", 4)![0]
  const beta = pdfAt(sync, "main.tex", 6)![0]
  const delta = pdfAt(sync, "chapters/two.tex", 2)![0]
  assert.ok(alpha.y < beta.y && beta.y < delta.y)
  assert.equal(pdfAt(sync, "missing.tex", 1), null)
  assert.equal(sourceAt(sync, 9, 100, 100), null)
})
