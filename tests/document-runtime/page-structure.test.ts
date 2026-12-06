import assert from "node:assert/strict"
import { test } from "node:test"
import JSZip from "jszip"
import { PDFDict, PDFDocument, PDFName, PDFRawStream, decodePDFRawStream } from "pdf-lib"

import { isPdfJobEvent, type PdfOperationOptions, type PdfSource } from "../../lib/document-runtime/contracts.ts"
import { parsePageGroups } from "../../lib/document-runtime/engines/pdf-lib-page-tools.ts"
import { executePdfJob } from "../../lib/document-runtime/operations/execute-pdf-job.ts"
import { parsePageSelection } from "../../lib/document-runtime/page-ranges.ts"
import { pageOperators } from "./fixtures.ts"
import { RICH_TITLE, bookmarks, fieldNames, links, richPdf } from "./rich-fixtures.ts"

// Page tools that build a new document must carry over what readers rely on (bookmarks, links between pages,
// form fields, title and author) and nothing they were asked to leave out.

const labels = ["P1", "P2", "P3", "P4", "P5"]

async function run(sources: PdfSource[], options: PdfOperationOptions) {
  const result = await executePdfJob({ version: 1, jobId: "job", sessionId: "s", revision: 1, sources, ...options }, () => {})
  assert.ok(isPdfJobEvent(result))
  if (!("artifact" in result)) throw new Error("Wrong result")
  return result.artifact
}

const source = async (name = "report.pdf", pages = labels, rotations: number[] = []) => ({ id: name, file: await richPdf(name, pages, rotations) })
const load = async (blob: Blob) => PDFDocument.load(await blob.arrayBuffer())

/** Which labels are drawn on each page. */
function pageLabels(document: PDFDocument, candidates: string[]) {
  return document.getPages().map((page) => {
    const operators = pageOperators(page)
    return candidates.find((label) => operators.includes(Buffer.from(label).toString("hex").toUpperCase())) ?? "?"
  })
}

/** Page objects anywhere in the file, in the page tree or not. */
function pageObjects(document: PDFDocument) {
  return document.context.enumerateIndirectObjects().filter(([, object]) => object instanceof PDFDict && object.lookup(PDFName.of("Type")) === PDFName.of("Page")).length
}

const outline = (document: PDFDocument) => bookmarks(document).map((item) => [item.title, item.page, item.children.map((child) => [child.title, child.page])])

test("merge keeps every file's bookmarks, internal links, form fields and the first file's title", async () => {
  const merged = await load((await run([await source("a.pdf"), await source("b.pdf", ["X1", "X2"])], { operation: "pdf.merge" })).blob)
  assert.equal(merged.getPageCount(), 7)
  assert.deepEqual(outline(merged), [
    ["Go P1", 0, [["Go back", 4]]], ["Go P2", 1, []], ["Go P3", 2, []], ["Go P4", 3, []], ["Go P5", 4, []],
    ["Go X1", 5, [["Go back", 6]]], ["Go X2", 6, []],
  ])
  assert.deepEqual(links(merged)[0], [4, "https://example.com/"])
  assert.deepEqual(links(merged)[5], [6, "https://example.com/"], "the second file's link goes to its own last page")
  assert.deepEqual(fieldNames(merged), ["name", "name_2"], "same-named fields stay separate")
  assert.equal(merged.getTitle(), RICH_TITLE)
  assert.equal(pageObjects(merged), 7)
})

test("split, extract and organize keep bookmarks and links that land inside the result, and leave out other pages", async () => {
  const extracted = await load((await run([await source()], { operation: "pdf.extract-pages", pages: "1, 5" })).blob)
  assert.deepEqual(pageLabels(extracted, labels), ["P1", "P5"])
  assert.deepEqual(outline(extracted), [["Go P1", 0, [["Go back", 1]]], ["Go P5", 1, []]])
  assert.deepEqual(links(extracted)[0], [1, "https://example.com/"])
  assert.deepEqual(fieldNames(extracted), ["name"])
  assert.equal(extracted.getAuthor(), "Finance")

  const first = await load((await run([await source()], { operation: "pdf.extract-pages", pages: "1" })).blob)
  assert.deepEqual(links(first)[0], ["https://example.com/"], "a link to a page that was left out is dropped")
  assert.equal(pageObjects(first), 1, "the linked-to page doesn't ride along inside the file")

  const zip = await JSZip.loadAsync(await (await run([await source()], { operation: "pdf.split", mode: "ranges", ranges: "1-2, 4-" })).blob.arrayBuffer())
  const tail = await PDFDocument.load(await zip.files["report-pages-4-5.pdf"].async("uint8array"))
  assert.deepEqual(outline(tail), [["Go back", 1, []], ["Go P4", 0, []], ["Go P5", 1, []]], "a child bookmark moves up when its parent's page is left out")
  assert.deepEqual(fieldNames(tail), [])

  const organized = await load((await run([await source()], { operation: "pdf.organize", order: "5, 1, 3" })).blob)
  assert.deepEqual(pageLabels(organized, labels), ["P5", "P1", "P3"])
  assert.deepEqual(outline(organized), [["Go P1", 1, [["Go back", 0]]], ["Go P3", 2, []], ["Go P5", 0, []]])
  assert.deepEqual(links(organized)[1], [0, "https://example.com/"])
})

test("reverse, duplex collate, alternate and ZIP pages keep bookmarks and links", async () => {
  const reversed = await load((await run([await source()], { operation: "pdf.reverse" })).blob)
  assert.deepEqual(links(reversed)[4], [0, "https://example.com/"])
  assert.equal(outline(reversed)[0][1], 4)

  const collated = await load((await run([await source("scan.pdf", ["F1", "F2", "B2", "B1"])], { operation: "pdf.duplex-collate", backsReversed: true })).blob)
  assert.deepEqual(pageLabels(collated, ["F1", "F2", "B1", "B2"]), ["F1", "B1", "F2", "B2"])
  assert.deepEqual(links(collated)[0], [1, "https://example.com/"], "page 1 still links to the old last page (B1), now second")

  const mixed = await load((await run([await source("a.pdf", ["A1", "A2"]), await source("b.pdf", ["B1", "B2"])], { operation: "pdf.alternate", reverseSecond: false })).blob)
  assert.deepEqual(links(mixed).map((list) => list[0]), [2, 3, undefined, undefined])
  assert.deepEqual(fieldNames(mixed), ["name", "name_2"])

  const zip = await JSZip.loadAsync(await (await run([await source()], { operation: "pdf.zip", mode: "pages" })).blob.arrayBuffer())
  const single = await PDFDocument.load(await zip.files["report-page-2.pdf"].async("uint8array"))
  assert.deepEqual(outline(single), [["Go P2", 0, []]])
  assert.equal(pageObjects(single), 1)
})

test("delete pages drops the bookmarks, links and fields for removed pages, and their contents leave the file", async () => {
  const trimmed = await load((await run([await source()], { operation: "pdf.delete-pages", pages: "1, 5" })).blob)
  assert.deepEqual(pageLabels(trimmed, labels), ["P2", "P3", "P4"])
  assert.deepEqual(outline(trimmed), [["Go P2", 0, []], ["Go P3", 1, []], ["Go P4", 2, []]])
  assert.deepEqual(fieldNames(trimmed), [], "the field lived on page 1")
  assert.equal(pageObjects(trimmed), 3)
  const kept = await load((await run([await source()], { operation: "pdf.delete-pages", pages: "2-5" })).blob)
  const streams = kept.context.enumerateIndirectObjects().flatMap(([, object]) => object instanceof PDFRawStream ? [Buffer.from(decodePDFRawStream(object).decode()).toString("latin1")] : [])
  for (const label of labels) {
    const drawn = streams.some((text) => text.includes(Buffer.from(label).toString("hex").toUpperCase()))
    assert.equal(drawn, label === "P1", `${label} is ${label === "P1" ? "kept" : "gone from the file"}`)
  }
})

test("redrawn pages (flip, fit to paper, crop to A4, n-up) keep bookmarks to the page showing them, and the title", async () => {
  for (const options of [
    { operation: "pdf.flip", direction: "horizontal" },
    { operation: "pdf.fit-page-size", size: "a4", orientation: "auto", fit: "fit", background: "#ffffff" },
    { operation: "pdf.crop", marginMm: 5, pageSize: "a4" },
  ] as PdfOperationOptions[]) {
    const output = await load((await run([await source()], options)).blob)
    assert.deepEqual(bookmarks(output).map((item) => item.page), [0, 1, 2, 3, 4], options.operation)
    assert.equal(output.getTitle(), RICH_TITLE, options.operation)
  }
  const sheets = await load((await run([await source()], { operation: "pdf.pages-per-sheet", perSheet: 2 })).blob)
  assert.deepEqual(bookmarks(sheets).map((item) => item.page), [0, 0, 1, 1, 2])
})

test("rotation adds to the existing /Rotate, including inherited, negative and invalid values", async () => {
  const rotated = await load((await run([await source("r.pdf", labels, [90, 0, 270, -90, 180])], { operation: "pdf.rotate", rotation: 90 })).blob)
  assert.deepEqual(rotated.getPages().map((page) => page.getRotation().angle), [180, 90, 0, 0, 270])
  assert.deepEqual(outline(rotated)[0], ["Go P1", 0, [["Go back", 4]]], "rotating in place keeps bookmarks")

  const document = await PDFDocument.create()
  document.addPage([200, 300])
  document.addPage([200, 300]).node.set(PDFName.of("Rotate"), document.context.obj(45))
  document.catalog.Pages().set(PDFName.of("Rotate"), document.context.obj(-90))
  const file = new File([new Uint8Array(await document.save())], "odd.pdf", { type: "application/pdf" })
  const turned = await load((await run([{ id: "o", file }], { operation: "pdf.rotate", rotation: 180 })).blob)
  assert.deepEqual(turned.getPages().map((page) => page.getRotation().angle), [90, 180], "inherited -90 plus 180 is 90; a 45° /Rotate counts as none")

  const custom = await load((await run([await source("r.pdf", labels, [90])], { operation: "pdf.rotate-angle", angle: -90, pages: "1-2" })).blob)
  assert.deepEqual(custom.getPages().map((page) => page.getRotation().angle), [0, 270, 0, 0, 0])
  assert.deepEqual(links(custom)[0], [4, "https://example.com/"])
})

test("page lists accept open ends, dashes from other apps and a trailing comma", () => {
  assert.deepEqual(parsePageGroups("1-2, 4-", 6), [[0, 1], [3, 4, 5]])
  assert.deepEqual(parsePageGroups("-2,5", 6), [[0, 1], [4]])
  assert.deepEqual(parsePageGroups("3–1,", 6), [[2, 1, 0]])
  assert.deepEqual(parsePageSelection("5-, 1", 6), [4, 5, 0])
  assert.throws(() => parsePageGroups("-", 6), /not a valid page/)
  assert.throws(() => parsePageGroups("0-2", 6), /between 1 and 6/)
  assert.throws(() => parsePageGroups("1,,2", 6), /empty entry between two commas/)
})

test("page lists accept last/end, semicolons and a trailing comma in every tool", () => {
  assert.deepEqual(parsePageGroups("2-last; 1", 5), [[1, 2, 3, 4], [0]])
  assert.deepEqual(parsePageGroups("end-3", 5), [[4, 3, 2]])
  assert.deepEqual(parsePageSelection("last, 1, 2,", 4), [3, 0, 1])
  assert.deepEqual(parsePageSelection("1-3, 2-4", 4), [0, 1, 2, 3])
  assert.throws(() => parsePageGroups(" , ", 5), /Enter a page range/)
})
