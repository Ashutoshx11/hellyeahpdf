import assert from "node:assert/strict"
import { test } from "node:test"

import { changesBetween, compareKey, diffSequences, pixelDifference, type Edit } from "../../lib/document-runtime/compare/diff.ts"
import { pageWordsFromRuns, runWords, type PageRun, type PageWord } from "../../lib/document-runtime/compare/words.ts"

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

/** The words pdf.js reads from page 1 of a PDF, as Compare PDFs reads them. */
async function pdfWords(build: (page: import("pdf-lib").PDFPage, fonts: { regular: import("pdf-lib").PDFFont; bold: import("pdf-lib").PDFFont }) => void) {
  const { PDFDocument, StandardFonts } = await import("pdf-lib")
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs")
  const { createRequire } = await import("node:module")
  const { dirname } = await import("node:path")
  const document = await PDFDocument.create()
  const fonts = { regular: await document.embedFont(StandardFonts.Helvetica), bold: await document.embedFont(StandardFonts.HelveticaBold) }
  build(document.addPage([500, 300]), fonts)
  const standardFontDataUrl = `${dirname(createRequire(import.meta.url).resolve("pdfjs-dist/package.json"))}/standard_fonts/`
  const loading = getDocument({ data: await document.save(), standardFontDataUrl })
  const page = await (await loading.promise).getPage(1)
  const viewport = page.getViewport({ scale: 1 })
  const runs = (await page.getTextContent()).items.flatMap((item) => "str" in item ? [item as PageRun] : [])
  const words = pageWordsFromRuns(runs, 1, (x, y) => viewport.convertToViewportPoint(x, y) as [number, number])
  await loading.destroy()
  return words
}

/** Draws pieces of text one after another on a line, each in its own font. */
function line(page: import("pdf-lib").PDFPage, pieces: Array<[string, import("pdf-lib").PDFFont]>, y = 200) {
  let x = 20
  for (const [text, font] of pieces) {
    page.drawText(text, { x, y, size: 14, font })
    x += font.widthOfTextAtSize(text, 14)
  }
}

test("a word set partly in bold is one word, so formatting alone isn't reported as a change", async () => {
  const plain = await pdfWords((page, { regular }) => line(page, [["The quick brown fox jumps.", regular]]))
  const styled = await pdfWords((page, { regular, bold }) => line(page, [["The qu", regular], ["ick", bold], [" brown ", regular], ["fox", bold], [" leaps.", regular]]))
  assert.deepEqual(styled.map((word) => word.text), ["The", "quick", "brown", "fox", "leaps."])
  // The joined word's box covers both parts.
  const quick = styled[1]
  assert.ok(quick.box[2] - quick.box[0] > 30, `"quick" spans both runs: ${quick.box}`)
  const changes = changesBetween(plain, styled)!
  assert.deepEqual(changes.map((change) => [change.removed.map((word) => word.text), change.added.map((word) => word.text)]), [[["jumps."], ["leaps."]]])
})

test("runs apart on a line, or on separate lines, stay separate words", async () => {
  const columns = await pdfWords((page, { regular, bold }) => {
    page.drawText("Name", { x: 20, y: 200, size: 14, font: bold })
    page.drawText("Total", { x: 300, y: 200, size: 14, font: regular })
    page.drawText("next", { x: 20, y: 180, size: 14, font: bold })
    page.drawText("line", { x: 20 + bold.widthOfTextAtSize("next", 14), y: 160, size: 14, font: regular })
  })
  assert.deepEqual(columns.map((word) => word.text), ["Name", "Total", "next", "line"])
})

test("on a page whose words changed, masking the words leaves only pictures and drawings to compare", async () => {
  const { maskWords } = await import("../../lib/document-runtime/compare/diff.ts")
  // 100 × 100 px renderings of a 200 × 200 pt page: a word at (20–80, 20–40) pt, a picture at (120–180, 120–180) pt.
  const blank = () => ({ pixels: new Uint8ClampedArray(100 * 100 * 4).fill(255), width: 100, height: 100 })
  const paint = (rendering: ReturnType<typeof blank>, [x0, y0, x1, y1]: number[], value: number) => {
    for (let y = y0; y < y1; y += 1) for (let x = x0; x < x1; x += 1) rendering.pixels.fill(value, (y * 100 + x) * 4, (y * 100 + x) * 4 + 3)
  }
  const word = (text: string): PageWord => ({ text, page: 1, box: [20, 20, 80, 40], pdf: [0, 0, 0, 0] })
  const [before, after] = [blank(), blank()]
  paint(before, [10, 10, 40, 20], 0)
  paint(after, [10, 10, 35, 20], 0)
  maskWords([before, after], [word("30"), word("45")], 200)
  assert.equal(pixelDifference(before.pixels, after.pixels), 0, "a changed word alone doesn't count")
  paint(after, [60, 60, 90, 90], 40)
  assert.ok(pixelDifference(before.pixels, after.pixels) > 0.05, "a changed picture does")
})
