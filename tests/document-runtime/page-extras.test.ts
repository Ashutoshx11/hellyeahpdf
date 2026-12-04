import assert from "node:assert/strict"
import { createRequire } from "node:module"
import { join } from "node:path"
import { test } from "node:test"
import { pathToFileURL } from "node:url"
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, decodePDFRawStream } from "pdf-lib"

import { DocumentJobError, isPdfJobEvent, type PdfOperationOptions, type PdfSource } from "../../lib/document-runtime/contracts.ts"
import { duplexOrder, labelRanges, overlayPlan } from "../../lib/document-runtime/engines/pdf-lib-page-extras.ts"
import { executePdfJob } from "../../lib/document-runtime/operations/execute-pdf-job.ts"
import { pdfFixture } from "./fixtures.ts"

async function run(sources: PdfSource[], options: PdfOperationOptions) {
  const events: unknown[] = []
  const result = await executePdfJob({ version: 1, jobId: "job-1", sessionId: "session-1", revision: 1, sources, ...options }, (event) => events.push(event))
  assert.ok(isPdfJobEvent(result), "result must satisfy the worker contract")
  assert.ok(events.every(isPdfJobEvent), "progress must satisfy the worker contract")
  if (!("artifact" in result) || !("pageCount" in result.artifact)) throw new Error("Expected a PDF")
  return result.artifact
}

async function rejects(sources: PdfSource[], options: Record<string, unknown>, message: RegExp) {
  await assert.rejects(executePdfJob({ version: 1, jobId: "j", sessionId: "s", revision: 1, sources, ...options }, () => {}), (error: unknown) => error instanceof DocumentJobError && message.test(error.message))
}

const source = async (name: string, labels: string[], width = 240, rotation: number | number[] = 0) => ({ id: name, file: await pdfFixture(`${name}.pdf`, labels, width, rotation) })

const load = createRequire(join(process.cwd(), "package.json"))
const pdfjsPromise = import(pathToFileURL(load.resolve("pdfjs-dist/legacy/build/pdf.mjs")).href)

/** Each page as a viewer shows it: its size, and every piece of text with its position (y down) and whether it reads upright. */
type TextItem = { text: string; x: number; y: number; upright: boolean; angle: number }
type ShownPage = { width: number; height: number; items: TextItem[] }

async function layout(blob: Blob) {
  const pdfjs = await pdfjsPromise
  const document = await pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), useWorkerFetch: false, isEvalSupported: false }).promise
  const pages: ShownPage[] = []
  for (let number = 1; number <= document.numPages; number += 1) {
    const page = await document.getPage(number)
    const viewport = page.getViewport({ scale: 1 })
    const content = await page.getTextContent()
    const items = content.items.filter((item: { str?: string }) => item.str?.trim()).map((item: { str: string; transform: number[] }): TextItem => {
      const [a, b, , , x, y] = pdfjs.Util.transform(viewport.transform, item.transform)
      return { text: item.str, x, y, upright: a > 0 && Math.abs(b) < 0.01 * Math.abs(a), angle: Math.round((Math.atan2(b, a) * 180) / Math.PI) }
    })
    pages.push({ width: Math.round(viewport.width), height: Math.round(viewport.height), items })
  }
  return { pages, labels: await document.getPageLabels() as string[] | null }
}

const texts = (page: { items: { text: string }[] }) => page.items.map((item) => item.text)

function firstStream(document: PDFDocument, pageIndex: number) {
  const contents = document.getPage(pageIndex).node.Contents()
  const first = contents instanceof PDFArray ? contents.get(0) : contents
  const stream = document.context.lookup(first!)
  return stream instanceof PDFRawStream ? Buffer.from(decodePDFRawStream(stream).decode()).toString("latin1") : ""
}

test("background colour is painted behind the content of the chosen pages only", async () => {
  const artifact = await run([await source("memo", ["P1", "P2", "P3"])], { operation: "pdf.background", color: "#ff0000", pages: "1, 3" })
  assert.equal(artifact.fileName, "memo-background.pdf")
  const document = await PDFDocument.load(await artifact.blob.arrayBuffer())
  assert.match(firstStream(document, 0), /1 0 0 rg/, "page 1 starts by painting red")
  assert.doesNotMatch(firstStream(document, 1), /1 0 0 rg/, "page 2 is left alone")
  assert.match(firstStream(document, 2), /1 0 0 rg/)
  assert.deepEqual((await layout(artifact.blob)).pages.map(texts), [["P1"], ["P2"], ["P3"]], "the text is still there, on top")
})

test("duplex collate interleaves fronts with backs, reversed or not", async () => {
  assert.deepEqual(duplexOrder(6, true), [0, 5, 1, 4, 2, 3])
  assert.deepEqual(duplexOrder(6, false), [0, 3, 1, 4, 2, 5])
  assert.throws(() => duplexOrder(5, true), /even number of pages/)
  const scan = await source("scan", ["F1", "F2", "F3", "B3", "B2", "B1"])
  const artifact = await run([scan], { operation: "pdf.duplex-collate", backsReversed: true })
  assert.equal(artifact.fileName, "scan-collated.pdf")
  assert.deepEqual((await layout(artifact.blob)).pages.map(texts).flat(), ["F1", "B1", "F2", "B2", "F3", "B3"])
  await rejects([await source("odd", ["A", "B", "C"])], { operation: "pdf.duplex-collate", backsReversed: true }, /even number/)
})

test("combine into one page stacks every page top to bottom, upright, with gaps", async () => {
  // The second page is stored with /Rotate 90; on the long page it must look exactly as a viewer shows it.
  const pages = await source("deck", ["ONE", "TWO", "THREE"], 240, [0, 90, 0])
  const shown = (await layout(pages.file)).pages.map((page) => page.items[0].angle)
  const artifact = await run([pages], { operation: "pdf.combine-one-page", direction: "vertical", gapMm: 10, separator: true })
  assert.equal(artifact.pageCount, 1)
  const [sheet] = (await layout(artifact.blob)).pages
  const gap = 10 * 72 / 25.4
  // Displayed sizes: 240×400, 400×250 (turned), 260×400.
  assert.equal(sheet.width, 400)
  assert.equal(sheet.height, Math.round(400 + 250 + 400 + gap * 2))
  assert.deepEqual(texts(sheet), ["ONE", "TWO", "THREE"])
  assert.deepEqual(sheet.items.map((item) => item.angle), shown, "each page keeps the orientation it is displayed with")
  const ys = sheet.items.map((item) => item.y)
  assert.ok(ys[0] < ys[1] && ys[1] < ys[2], "pages run top to bottom in order")
})

test("combine side by side shrinks evenly to stay within the 200-inch page limit", async () => {
  const labels = Array.from({ length: 70 }, (_, index) => `N${index + 1}`)
  const artifact = await run([await source("wide", labels, 240)], { operation: "pdf.combine-one-page", direction: "horizontal", gapMm: 0, separator: false })
  const [sheet] = (await layout(artifact.blob)).pages
  assert.ok(sheet.width <= 14_400 && sheet.width > 14_000, `width ${sheet.width}`)
  assert.equal(sheet.items.length, 70)
})

test("fix page size puts every page on A4, turning the paper to match and keeping rotated pages upright", async () => {
  const mixed = await source("mixed", ["TALL", "SIDEWAYS"], 240, [0, 90])
  const artifact = await run([mixed], { operation: "pdf.fit-page-size", size: "a4", orientation: "auto", fit: "fit", background: "#ffffff" })
  assert.equal(artifact.fileName, "mixed-a4.pdf")
  const { pages } = await layout(artifact.blob)
  assert.deepEqual(pages.map((page) => [page.width, page.height]), [[595, 842], [842, 595]])
  assert.deepEqual(pages.map(texts), [["TALL"], ["SIDEWAYS"]])
  const shown = (await layout(mixed.file)).pages.map((page) => page.items[0].angle)
  assert.deepEqual(pages.map((page) => page.items[0].angle), shown, "pages look the way a viewer showed them")

  const forced = await run([mixed], { operation: "pdf.fit-page-size", size: "letter", orientation: "portrait", fit: "fill", background: "#eeeeee" })
  assert.deepEqual((await layout(forced.blob)).pages.map((page) => [page.width, page.height]), [[612, 792], [612, 792]])
})

test("rotate by any angle: right angles turn the page, other angles tilt it on a bigger page", async () => {
  const doc = await source("tilt", ["A", "B", "C"], 300)
  const right = await run([doc], { operation: "pdf.rotate-angle", angle: 90, pages: "2" })
  const rightPdf = await PDFDocument.load(await right.blob.arrayBuffer())
  assert.deepEqual(rightPdf.getPages().map((page) => page.getRotation().angle), [0, 90, 0])

  const tilted = await run([doc], { operation: "pdf.rotate-angle", angle: 30, pages: "all" })
  const { pages } = await layout(tilted.blob)
  const [w, h] = [300, 400]
  const radians = (30 * Math.PI) / 180
  assert.equal(pages[0].width, Math.round(w * Math.cos(radians) + h * Math.sin(radians)))
  assert.equal(pages[0].height, Math.round(w * Math.sin(radians) + h * Math.cos(radians)))
  assert.equal(pages[0].items[0].text, "A")
  // Clockwise on screen: text baseline turns downwards, -30° in a y-down viewport is +30°.
  assert.equal(pages[0].items[0].angle, 30)
  await rejects([doc], { operation: "pdf.rotate-angle", angle: 400, pages: "all" }, /angle/)
})

test("overlay lays the second PDF over each page, repeating it when asked, and underlay puts it behind", async () => {
  assert.deepEqual(overlayPlan(5, 2, false), [0, 1, -1, -1, -1])
  assert.deepEqual(overlayPlan(5, 2, true), [0, 1, 0, 1, 0])
  const base = await source("letter", ["BODY1", "BODY2", "BODY3"], 400)
  const head = await source("letterhead", ["LETTERHEAD"], 400)

  const once = await run([base, head], { operation: "pdf.overlay", mode: "overlay", repeat: false })
  assert.equal(once.fileName, "letter-overlay.pdf")
  assert.deepEqual((await layout(once.blob)).pages.map(texts), [["BODY1", "LETTERHEAD"], ["BODY2"], ["BODY3"]])

  const every = await run([base, head], { operation: "pdf.overlay", mode: "underlay", repeat: true })
  const { pages } = await layout(every.blob)
  assert.deepEqual(pages.map(texts), [["LETTERHEAD", "BODY1"], ["LETTERHEAD", "BODY2"], ["LETTERHEAD", "BODY3"]], "underlay is drawn first")

  // On a base page stored with /Rotate, the layer still reads upright on screen.
  for (const turn of [90, 180, 270]) {
    const turned = await run([await source("turned", ["SIDE"], 400, turn), head], { operation: "pdf.overlay", mode: "overlay", repeat: false })
    const layer = (await layout(turned.blob)).pages[0].items.find((item) => item.text === "LETTERHEAD")
    assert.ok(layer?.upright, `upright on a page turned ${turn}°: ${JSON.stringify(layer)}`)
  }
  await rejects([base], { operation: "pdf.overlay", mode: "overlay", repeat: false }, /at least 2|main PDF/)
})

test("posterize cuts each page into tiles the size of the original page, top row first", async () => {
  const artifact = await run([await source("poster", ["BIG"], 300)], { operation: "pdf.posterize", rows: 2, columns: 3, overlapMm: 5 })
  assert.equal(artifact.pageCount, 6)
  assert.equal(artifact.fileName, "poster-poster-2x3.pdf")
  const document = await PDFDocument.load(await artifact.blob.arrayBuffer())
  assert.ok(document.getPages().every((page) => Math.round(page.getWidth()) === 300 && Math.round(page.getHeight()) === 400))
  // Each tile draws a clipped piece: the first is the top-left third, plus the overlap.
  const xobjects = document.getPage(0).node.Resources()!.lookup(PDFName.of("XObject"), PDFDict)
  const tile = document.context.lookup(xobjects.values()[0]) as PDFRawStream
  const bbox = (tile.dict.lookup(PDFName.of("BBox"), PDFArray)).asArray().map((value) => Math.round(Number(value.toString())))
  const overlap = Math.round((5 * 72 / 25.4) / 3)
  assert.deepEqual(bbox, [0, Math.round(200 - overlap), Math.round(100 + overlap), 400])
  // "BIG" sits near the top-left of the page, so it is drawn on the first tile (pdf.js reads through the clip).
  const tiles = (await layout(artifact.blob)).pages
  assert.equal(tiles[0].items[0]?.text, "BIG", "the drawing really is inside the tiles")
  await rejects([await source("p", ["X"])], { operation: "pdf.posterize", rows: 1, columns: 1, overlapMm: 0 }, /at least 2 tiles/)
})

test("page labels: roman numerals for the front matter, then numbers from 1, as viewers show them", async () => {
  assert.equal(labelRanges([{ fromPage: 3, style: "decimal", prefix: "", start: 1 }], 5)[0].fromPage, 1, "page 1 always has a range")
  assert.throws(() => labelRanges([{ fromPage: 9, style: "decimal", prefix: "", start: 1 }], 5), /has 5 pages/)
  const book = await source("book", ["c", "i", "ii", "1", "2", "A-1"])
  const artifact = await run([book], { operation: "pdf.page-labels", rules: [
    { fromPage: 1, style: "none", prefix: "Cover", start: 1 },
    { fromPage: 2, style: "roman-lower", prefix: "", start: 1 },
    { fromPage: 4, style: "decimal", prefix: "", start: 1 },
    { fromPage: 6, style: "decimal", prefix: "A-", start: 1 },
  ] })
  assert.deepEqual((await layout(artifact.blob)).labels, ["Cover", "i", "ii", "1", "2", "A-1"])
  await rejects([book], { operation: "pdf.page-labels", rules: [{ fromPage: 2, style: "decimal", prefix: "", start: 1 }, { fromPage: 2, style: "roman-upper", prefix: "", start: 1 }] }, /same page/)
})

test("page label prefixes in any language read back as typed", async () => {
  const report = await source("report", ["a", "b", "c"])
  const artifact = await run([report], { operation: "pdf.page-labels", rules: [
    { fromPage: 1, style: "roman-upper", prefix: "Приложение ", start: 1 },
    { fromPage: 3, style: "decimal", prefix: "परिशिष्ट-", start: 7 },
  ] })
  assert.deepEqual((await layout(artifact.blob)).labels, ["Приложение I", "Приложение II", "परिशिष्ट-7"])
})

test("new tools reject bad options before touching the file", async () => {
  const doc = await source("x", ["X", "Y"])
  await rejects([doc], { operation: "pdf.background", color: "red", pages: "all" }, /colour/)
  await rejects([doc], { operation: "pdf.fit-page-size", size: "b5", orientation: "auto", fit: "fit", background: "#ffffff" }, /paper size/)
  await rejects([doc], { operation: "pdf.combine-one-page", direction: "diagonal", gapMm: 0, separator: false }, /direction/)
  await rejects([doc], { operation: "pdf.page-labels", rules: [] }, /labelling rule/)
})

