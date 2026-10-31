import assert from "node:assert/strict"
import { test } from "node:test"
import JSZip from "jszip"

import type { PageTextItem } from "../../../lib/document-runtime/preview/contracts.ts"
import { writeDocx } from "../../../features/pdf-to-word/model/docx-writer.ts"
import { blocksOf, bodyFontSize, linesOf } from "../../../features/pdf-to-word/model/text-layout.ts"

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
