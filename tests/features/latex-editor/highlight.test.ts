import assert from "node:assert/strict"
import { test } from "node:test"

import { highlightLine } from "../../../features/latex-editor/model/highlight.ts"

const kinds = (line: string) => highlightLine(line).map(({ kind, text }) => `${kind}:${text}`)

test("commands, brackets and text are told apart, and nothing is lost", () => {
  const line = "\\section*{Intro} Hello \\\\ world"
  assert.deepEqual(kinds(line), ["command:\\section*", "bracket:{", "text:Intro", "bracket:}", "text: Hello ", "command:\\\\", "text: world"])
  assert.equal(highlightLine(line).map((token) => token.text).join(""), line)
})

test("a comment runs to the end of the line, but \\% is a percent sign", () => {
  assert.deepEqual(kinds("50\\% done % TODO {x}"), ["text:50", "command:\\%", "text: done ", "comment:% TODO {x}"])
})

test("inline and display maths are marked, including $$", () => {
  assert.deepEqual(kinds("a $x^2$ b"), ["text:a ", "math:$x^2$", "text: b"])
  assert.deepEqual(kinds("$$y$$ z"), ["math:$$y$$", "text: z"])
  assert.deepEqual(kinds("$\\alpha$"), ["math:$", "command:\\alpha", "math:$"])
})
