import assert from "node:assert/strict"
import { test } from "node:test"

import { changesBetween, compareKey, diffSequences, pixelDifference, type Edit } from "../../lib/document-runtime/compare/diff.ts"
import { runWords, type PageWord } from "../../lib/document-runtime/compare/words.ts"

const words = (text: string, page = 1): PageWord[] => text.split(" ").map((word) => ({ text: word, page, box: [0, 0, 1, 1], pdf: [0, 0, 1, 1] }))
const apply = (a: string[], b: string[], edits: Edit[]) => edits.flatMap((edit) => edit.kind === "removed" ? [] : edit.kind === "added" ? b.slice(edit.from, edit.to) : a.slice(edit.from, edit.to))

test("the edit script turns the original into the revision with as few changes as possible", () => {
  const cases: Array<[string, string, number]> = [
    ["a b c a b b a", "c b a b a c", 5],
    ["the cat sat", "the cat sat", 0],
    ["", "new words here", 3],
    ["old words", "", 2],
    ["pay within 30 days of invoice", "pay within 45 days of the invoice", 3],
  ]
  for (const [before, after, size] of cases) {
    const [a, b] = [before ? before.split(" ") : [], after ? after.split(" ") : []]
    const edits = diffSequences(a, b)!
    assert.deepEqual(apply(a, b, edits), b, `${before} → ${after}`)
    assert.equal(edits.filter((edit) => edit.kind !== "equal").reduce((sum, edit) => sum + edit.to - edit.from, 0), size, `${before} → ${after}`)
  }
  // Random edits still reproduce the revision.
  let seed = 7
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647
  for (let round = 0; round < 50; round += 1) {
    const a = Array.from({ length: 40 }, () => String.fromCharCode(97 + Math.floor(random() * 6)))
    const b = a.flatMap((word) => random() < 0.15 ? [] : random() < 0.15 ? [word, "x"] : [word])
    assert.deepEqual(apply(a, b, diffSequences(a, b)!), b)
  }
})

test("documents too different to compare word by word are reported, not ground through", () => {
  const a = Array.from({ length: 300 }, (_, index) => `a${index}`)
  const b = Array.from({ length: 300 }, (_, index) => `b${index}`)
  assert.equal(diffSequences(a, b, 100), null)
  assert.ok(diffSequences(a, b))
})

test("changes group a removal and an addition at the same place into one replacement", () => {
  const changes = changesBetween(words("Payment is due within 30 days. Late fees apply."), words("Payment is due within 45 days. Fees apply. Monthly."))!
  assert.deepEqual(changes.map((change) => [change.removed.map((word) => word.text).join(" "), change.added.map((word) => word.text).join(" "), change.after?.text ?? null]), [
    ["30", "45", "within"],
    ["Late fees", "Fees", "days."],
    ["", "Monthly.", "apply."],
  ])
  // Curly quotes, long dashes and ligatures are not changes.
  assert.equal(compareKey("“ﬁnal”—draft"), compareKey("\"final\"-draft"))
  assert.deepEqual(changesBetween(words("the “final” draft"), words("the \"final\" draft")), [])
})

test("words in a run get boxes along the text, on the page as shown", () => {
  // "Total due" at 10 pt, 45 pt wide, starting at (100, 700) on a 792 pt tall page.
  const shown = (x: number, y: number): [number, number] => [x, 792 - y]
  const [total, due] = runWords({ str: "Total due", transform: [10, 0, 0, 10, 100, 700], width: 45, height: 10 }, 1, shown)
  assert.equal(total.text, "Total")
  assert.deepEqual(total.pdf.map((value) => Math.round(value * 10) / 10), [100, 697.8, 125, 709])
  assert.deepEqual(total.box.map((value) => Math.round(value * 10) / 10), [100, 83, 125, 94.2])
  assert.deepEqual(due.pdf.slice(0, 1).concat(due.pdf.slice(2, 3)).map(Math.round), [130, 145])
  // Text running up the page.
  const [up] = runWords({ str: "Side", transform: [0, 10, -10, 0, 50, 100], width: 20, height: 10 }, 1, shown)
  assert.deepEqual(up.pdf.map(Math.round), [41, 100, 52, 120])
  assert.deepEqual(runWords({ str: "   ", transform: [10, 0, 0, 10, 0, 0], width: 5, height: 10 }, 1, shown), [])
})

test("pixel difference counts pixels that changed noticeably", () => {
  const image = (values: number[]) => new Uint8ClampedArray(values.flatMap((value) => [value, value, value, 255]))
  assert.equal(pixelDifference(image([255, 255, 0, 0]), image([250, 255, 0, 255])), 0.25)
  assert.equal(pixelDifference(image([1]), image([1, 2])), 1)
})

test("changes become highlights on new words, joined per line, and notes where words were removed", async () => {
  const { changeMarks, lineRects } = await import("../../lib/document-runtime/compare/marks.ts")
  const at = (text: string, page: number, x: number, y: number): PageWord => ({ text, page, box: [x, 800 - y - 10, x + 20, 800 - y], pdf: [x, y, x + 20, y + 10] })
  const original = [at("Pay", 1, 0, 700), at("in", 1, 25, 700), at("30", 1, 50, 700), at("days", 1, 75, 700), at("now.", 1, 100, 700)]
  const revised = [at("Pay", 1, 0, 700), at("in", 1, 25, 700), at("45", 1, 50, 700), at("working", 1, 75, 700), at("days", 1, 100, 700), at("Signed", 2, 0, 700)]
  assert.deepEqual(changeMarks(changesBetween(original, revised)!), [
    // The two new words on one line become one highlight.
    { pageIndex: 0, kind: "added", rects: [[50, 700, 95, 710]], note: "Changed “30” to “45 working”" },
    { pageIndex: 1, kind: "added", rects: [[0, 700, 20, 710]], note: "Changed “now.” to “Signed”" },
  ])
  // A removal is noted at the word just before it in the revision.
  assert.deepEqual(changeMarks(changesBetween(original, original.filter((word) => word.text !== "days"))!), [
    { pageIndex: 0, kind: "removed", rects: [[50, 700, 70, 710]], note: "Removed “days”" },
  ])
  // Words on different lines stay separate rectangles.
  assert.equal([...lineRects([at("a", 1, 0, 700), at("b", 1, 0, 680)]).values()][0].length, 2)
})

test("measured text places words by their real widths", () => {
  // "WW ii": wide letters first, so by character count "ii" would start at the middle.
  const widths: Record<string, number> = { W: 10, i: 2, " ": 3 }
  const measure = (text: string) => [...text].reduce((sum, letter) => sum + widths[letter], 0)
  const [, narrow] = runWords({ str: "WW ii", transform: [10, 0, 0, 10, 0, 0], width: 27, height: 10 }, 1, (x, y) => [x, y], measure)
  assert.deepEqual([narrow.pdf[0], narrow.pdf[2]], [23, 27])
})
