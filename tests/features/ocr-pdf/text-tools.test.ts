import assert from "node:assert/strict"
import { test } from "node:test"

import { applyTextTool, findMatches, joinPages, pageOffsets, replaceAll, replaceMatch, replaceRange, textStats } from "../../../features/ocr-pdf/lib/text-tools.ts"

const text = joinPages([
  { page: 1, text: "Quarterly invoice\nsummary for the board.\n\nPayment received." },
  { page: 3, text: "  An exam-\nple of a   broken line.  " },
])

test("pages are joined after markers that keep the PDF page number", () => {
  assert.equal(text, "--- Page 1 ---\n\nQuarterly invoice\nsummary for the board.\n\nPayment received.\n\n--- Page 3 ---\n\nAn exam-\nple of a   broken line.\n")
  assert.deepEqual(pageOffsets(text), [{ page: 1, at: 0 }, { page: 3, at: text.indexOf("--- Page 3") }])
  assert.deepEqual(pageOffsets(text.replace("--- Page 1 ---", "")), [{ page: 3, at: text.indexOf("--- Page 3") - 14 }])
})

test("search is literal and matches case only when asked", () => {
  assert.deepEqual(findMatches("Invoice, invoice, INVOICE", "invoice"), [[0, 7], [9, 16], [18, 25]])
  assert.deepEqual(findMatches("Invoice, invoice, INVOICE", "invoice", true), [[9, 16]])
  assert.deepEqual(findMatches("cost (a.b) $5 cost (a.b)", "(a.b)"), [[5, 10], [19, 24]])
  assert.deepEqual(findMatches("aaaa", "aa"), [[0, 2], [2, 4]])
  assert.deepEqual(findMatches("anything", ""), [])
})

test("replace changes one match or all of them", () => {
  assert.equal(replaceRange("one two one", [8, 11], "three"), "one two three")
  assert.equal(replaceAll("One two one", "one", "1"), "1 two 1")
  assert.equal(replaceAll("One two one", "one", "1", true), "One two 1")
  assert.equal(replaceAll("$1 and $1", "$1", "$&"), "$& and $&")
})

test("replacing one match moves on past it, even when the replacement contains the search", () => {
  let step = replaceMatch("invoice, invoice, invoice", "invoice", "invoices", false, 0)
  assert.deepEqual(step, { text: "invoices, invoice, invoice", current: 1 })
  step = replaceMatch(step.text, "invoice", "invoices", false, step.current)
  assert.deepEqual(step, { text: "invoices, invoices, invoice", current: 2 })
  step = replaceMatch(step.text, "invoice", "invoices", false, step.current)
  assert.deepEqual(step, { text: "invoices, invoices, invoices", current: 0 })
  assert.deepEqual(replaceMatch("a b a", "a", "c", false, 1), { text: "a b c", current: 0 })
  assert.deepEqual(replaceMatch("a b", "z", "c", false, 0), { text: "a b", current: 0 })
})

test("counts leave the page markers out", () => {
  assert.deepEqual(textStats(text), { words: 15, characters: "Quarterly invoice\nsummary for the board.\nPayment received.\nAn exam-\nple of a   broken line.".length, lines: 5 })
  assert.deepEqual(textStats(""), { words: 0, characters: 0, lines: 0 })
})

test("join lines rejoins paragraphs and hyphenated words but keeps markers and paragraph breaks", () => {
  assert.equal(applyTextTool(text, "join-lines"), "--- Page 1 ---\n\nQuarterly invoice summary for the board.\n\nPayment received.\n\n--- Page 3 ---\n\nAn example of a   broken line.\n")
  assert.equal(applyTextTool("well-\nKnown", "join-lines"), "well- Known")
})

test("tidy spaces collapses runs of spaces and blank lines", () => {
  assert.equal(applyTextTool("--- Page 2 ---\n\na   b\t c  \n\n\n\nd", "tidy-spaces"), "--- Page 2 ---\n\na b c\n\nd")
})

test("case tools change the text but not the markers", () => {
  assert.equal(applyTextTool(text, "upper").split("\n")[0], "--- Page 1 ---")
  assert.match(applyTextTool(text, "upper"), /QUARTERLY INVOICE/)
  assert.match(applyTextTool(text, "lower"), /^--- Page 1 ---\n\nquarterly invoice/)
  assert.equal(applyTextTool("the board’s NEW plan", "title"), "The Board’s New Plan")
  assert.deepEqual(pageOffsets(applyTextTool(text, "title")).map((marker) => marker.page), [1, 3])
})
