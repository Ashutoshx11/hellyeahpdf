import assert from "node:assert/strict"
import { test } from "node:test"
import JSZip from "jszip"

import type { PageTextItem } from "../../../lib/document-runtime/preview/contracts.ts"
import { writeDocx } from "../../../features/pdf-to-word/model/docx-writer.ts"
import { blocksOf, bodyFontSize, hasSelectableText, linesOf } from "../../../lib/document-runtime/text/layout.ts"

const run = (text: string, x: number, y: number, fontSize = 11, width = text.length * fontSize * 0.5): PageTextItem => ({ text, x, y, width, fontSize, endsLine: false })
const page = (items: PageTextItem[]) => ({ width: 595, height: 842, items })

test("runs on the same baseline become one line, with spaces only at visible gaps", () => {
  const lines = linesOf([run("World", 120, 700), run("Hello", 60, 700.5), run("Next", 60, 686), run("part", 60 + 22 + 3, 686)])
  assert.deepEqual(lines.map((line) => line.text), ["Hello World", "Next part"])
  // Two runs that touch (kerning splits) join without a space.
  assert.deepEqual(linesOf([run("Inv", 60, 500, 11, 16.5), run("oice", 76.5, 500)]).map((line) => line.text), ["Invoice"])
})

test("lines join into paragraphs; gaps, size changes and list markers start new blocks", () => {
  const blocks = blocksOf(page([
    run("Annual Report", 220, 780, 24),
    run("This is the first", 60, 740), run("paragraph of text.", 60, 726),
    run("A new paragraph after", 60, 690), run("a bigger gap.", 60, 676),
    run("• first point", 60, 662), run("• second point", 60, 648),
    run("Section heading", 60, 620, 15),
    run("Hyphen-", 60, 600), run("ated word.", 60, 586),
  ]))
  assert.deepEqual(blocks.map((block) => [block.kind, block.level ?? null, block.text, block.align]), [
    ["heading", 1, "Annual Report", "center"],
    ["paragraph", null, "This is the first paragraph of text.", "left"],
    ["paragraph", null, "A new paragraph after a bigger gap.", "left"],
    ["paragraph", null, "• first point", "left"],
    ["paragraph", null, "• second point", "left"],
    ["heading", 2, "Section heading", "left"],
    ["paragraph", null, "Hyphenated word.", "left"],
  ])
})

test("body size is judged across the whole document", () => {
  const pages = [page([run("Body", 60, 700), run("Body", 60, 686)]), page([run("Only big text", 60, 700, 18)])]
  assert.equal(bodyFontSize(pages), 11)
  assert.equal(blocksOf(pages[1], bodyFontSize(pages))[0].kind, "heading")
  assert.equal(blocksOf(pages[1])[0].kind, "paragraph", "without the document's body size, a page of large text looks like body text")
  assert.deepEqual(blocksOf(page([])), [])
})

test("the Word file has headings, centred text, sizes and a break before each new page", async () => {
  const blob = await writeDocx([
    [{ kind: "heading", level: 1, text: "Title", fontSize: 24, align: "center" }, { kind: "paragraph", text: "Body & <more>", fontSize: 11, align: "left" }],
    [{ kind: "paragraph", text: "Second page", fontSize: 11, align: "left" }],
  ], "Report")
  const xml = await (await JSZip.loadAsync(await blob.arrayBuffer())).file("word/document.xml")!.async("string")
  assert.match(xml, /<w:pStyle w:val="Heading1"\/>/)
  assert.match(xml, /<w:jc w:val="center"\/>/)
  assert.match(xml, /<w:sz w:val="48"\/>/)
  assert.match(xml, /Body &amp; &lt;more&gt;/)
  assert.equal(xml.split("<w:pageBreakBefore/>").length - 1, 1)
  assert.ok(xml.indexOf("<w:pageBreakBefore/>") > xml.indexOf("Body") && xml.indexOf("<w:pageBreakBefore/>") < xml.indexOf("Second page"))
})

test("two columns are read one after the other, with a full-width title and footer in place", () => {
  const left = ["Left column starts here with", "some words that wrap across", "several lines of the page."]
  const right = ["Right column follows after it", "and also wraps over a few", "lines before it ends here."]
  const items = [
    run("A Two Column Article Title", 180, 780, 20),
    ...left.flatMap((text, index) => [run(text, 60, 740 - index * 14, 10, 230)]),
    ...right.flatMap((text, index) => [run(text, 320, 740 - index * 14, 10, 230)]),
    run("Footer note that spans across the whole page width", 60, 60, 10, 470),
  ]
  const blocks = blocksOf(page(items))
  assert.deepEqual(blocks.map((block) => block.text), [
    "A Two Column Article Title",
    "Left column starts here with some words that wrap across several lines of the page.",
    "Right column follows after it and also wraps over a few lines before it ends here.",
    "Footer note that spans across the whole page width",
  ])
})

test("a column break mid-sentence carries the paragraph on; after a full stop it starts a new one", () => {
  const columns = (leftEnd: string) => [
    ...["The first column of a story", "keeps going for a while and", leftEnd].map((text, index) => run(text, 60, 740 - index * 14, 10, 230)),
    ...["end, where it flows into the", "next column and finishes."].map((text, index) => run(text, 320, 740 - index * 14, 10, 230)),
  ]
  assert.deepEqual(blocksOf(page(columns("stops at the very"))).map((block) => block.text), [
    "The first column of a story keeps going for a while and stops at the very end, where it flows into the next column and finishes.",
  ])
  assert.equal(blocksOf(page(columns("stops at a full stop."))).length, 2)
})

test("aligned rows become a table, row by row, with cells kept apart", () => {
  const blocks = blocksOf(page([
    run("Item", 60, 700), run("Qty", 260, 700), run("Price", 400, 700),
    run("Pens", 60, 686), run("10", 262, 686), run("50.00", 398, 686),
    run("Paper", 60, 672), run("2", 264, 672), run("250.00", 396, 672),
    run("Totals are shown after the table.", 60, 640),
  ]))
  assert.equal(blocks[0].kind, "table")
  assert.deepEqual(blocks[0].rows, [["Item", "Qty", "Price"], ["Pens", "10", "50.00"], ["Paper", "2", "250.00"]])
  assert.equal(blocks[0].text.split("\n")[1], "Pens\t10\t50.00")
  assert.deepEqual([blocks[1].kind, blocks[1].text], ["paragraph", "Totals are shown after the table."])
})

test("an indented first line after a full stop starts a new paragraph", () => {
  const texts = blocksOf(page([
    run("First paragraph ends here.", 60, 700), run("Second one is indented", 76, 686), run("and wraps back.", 60, 672),
  ])).map((block) => block.text)
  assert.deepEqual(texts, ["First paragraph ends here.", "Second one is indented and wraps back."])
})

test("the Word file keeps tables and bullets as real Word structure", async () => {
  const blob = await writeDocx([[
    { kind: "table", text: "A\tB\n1\t2", rows: [["A", "B"], ["1", "2"]], fontSize: 11, align: "left" },
    { kind: "paragraph", text: "• point one", fontSize: 11, align: "left" },
  ], [{ kind: "table", text: "C\tD", rows: [["C", "D"]], fontSize: 11, align: "left" }]], "Report")
  const xml = await (await JSZip.loadAsync(await blob.arrayBuffer())).file("word/document.xml")!.async("string")
  assert.equal(xml.split("<w:tbl>").length - 1, 2)
  assert.equal(xml.split("<w:tc>").length - 1, 6)
  assert.match(xml, /<w:numPr>/)
  assert.ok(xml.includes(">point one<") && !xml.includes("• point one"))
  assert.equal(xml.split("<w:pageBreakBefore/>").length - 1, 1)
})

test("a table below two columns doesn't hide the gutter: each part of the page is read on its own", () => {
  const left = ["The left column opens the story and", "keeps on going for a few more lines", "until it reaches the very bottom."]
  const right = ["Then the right column carries on with", "its own paragraph of plain words that", "end the article on this first page."]
  const blocks = blocksOf(page([
    run("Two Column Newsletter", 190, 790, 22),
    ...left.map((text, index) => run(text, 50, 740 - index * 14, 10, 170)),
    ...right.map((text, index) => run(text, 320, 740 - index * 14, 10, 175)),
    ...[["Item", "Qty", "Price"], ["Pens", "10", "50.00"], ["Paper", "2", "250.00"]].flatMap((cells, row) => cells.map((cell, column) => run(cell, 50 + column * 160, 600 - row * 16, 10))),
    run("Footer text that runs across the whole width of the page.", 50, 60, 10, 280),
  ]))
  assert.deepEqual(blocks.map((block) => block.kind === "table" ? block.rows : block.text), [
    "Two Column Newsletter", left.join(" "), right.join(" "),
    [["Item", "Qty", "Price"], ["Pens", "10", "50.00"], ["Paper", "2", "250.00"]],
    "Footer text that runs across the whole width of the page.",
  ])
})

test("pdf.js space runs that fill a gap don't glue table cells together", () => {
  const space = (x: number, y: number, width: number) => run(" ", x, y, 10, width)
  const blocks = blocksOf(page([
    run("Item", 50, 600, 10, 19.5), space(69.5, 600, 140.6), run("Qty", 210, 600, 10, 15.6), space(225.6, 600, 144.4), run("Price", 370, 600, 10, 22.8),
    run("Pens", 50, 584, 10, 22.8), space(72.8, 584, 137.2), run("10", 210, 584, 10, 11.1), space(221.1, 584, 148.9), run("50.00", 370, 584, 10, 25),
  ]))
  assert.deepEqual(blocks.map((block) => block.rows), [[["Item", "Qty", "Price"], ["Pens", "10", "50.00"]]])
})

test("a PDF with only a word or two of real text isn't treated as scanned", () => {
  assert.equal(hasSelectableText([page([]), page([run("OK", 72, 700)])]), true)
  assert.equal(hasSelectableText([page([]), page([run("  ", 72, 700)])]), false)
  assert.equal(hasSelectableText([]), false)
})
