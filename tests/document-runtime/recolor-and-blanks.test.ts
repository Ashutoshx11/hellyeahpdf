import assert from "node:assert/strict"
import { test } from "node:test"
import { createRequire } from "node:module"
import { dirname } from "node:path"
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, decodePDFRawStream } from "pdf-lib"
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs"

import { isPdfJobEvent, validatePdfJobRequest, type PdfOperationOptions, type PdfSource } from "../../lib/document-runtime/contracts.ts"
import { BLANK_SENSITIVITY, blankPages, inkCoverage } from "../../lib/document-runtime/analysis/blank-pages.ts"
import { executePdfJob } from "../../lib/document-runtime/operations/execute-pdf-job.ts"
import { pdfFixture } from "./fixtures.ts"

const require = createRequire(import.meta.url)

function request(sources: PdfSource[], options: Record<string, unknown>) {
  return { version: 1, jobId: "job-1", sessionId: "session-1", revision: 1, sources, ...options }
}

async function run(source: PdfSource, options: PdfOperationOptions) {
  const result = await executePdfJob(request([source], options), () => {})
  assert.ok(isPdfJobEvent(result))
  if (!("artifact" in result) || !("pageCount" in result.artifact)) throw new Error("Wrong result")
  return result.artifact
}

function streams(document: PDFDocument, pageIndex: number) {
  const contents = document.getPage(pageIndex).node.Contents()
  assert.ok(contents instanceof PDFArray)
  return contents.asArray().map((reference) => {
    const stream = document.context.lookup(reference)
    return stream instanceof PDFRawStream ? Buffer.from(decodePDFRawStream(stream).decode()).toString("latin1") : ""
  })
}

async function text(blob: Blob) {
  const loading = getDocument({ data: new Uint8Array(await blob.arrayBuffer()), standardFontDataUrl: `${dirname(require.resolve("pdfjs-dist/package.json"))}/standard_fonts/` })
  const document = await loading.promise
  const content = await (await document.getPage(1)).getTextContent()
  await loading.destroy()
  return content.items.map((item) => ("str" in item ? item.str : "")).join(" ")
}

for (const [mode, blend, suffix] of [["grayscale", "Saturation", "grayscale"], ["invert", "Difference", "inverted"]] as const) {
  test(`${mode}: white paper underneath, a ${blend} layer on top, and the text still selectable`, async () => {
    const source = { id: "A", file: await pdfFixture("brochure.pdf", ["Spring sale", "Page two"]) }
    const artifact = await run(source, { operation: "pdf.recolor", mode })
    assert.equal(artifact.fileName, `brochure-${suffix}.pdf`)
    assert.equal(artifact.pageCount, 2)
    const document = await PDFDocument.load(await artifact.blob.arrayBuffer())
    for (const pageIndex of [0, 1]) {
      const parts = streams(document, pageIndex)
      // The paper first, then the page's own content kept in its own graphics state, then the blend.
      assert.match(parts[0], /^q 1 g 0 0 2[45]0 400 re f Q/)
      assert.equal(parts[1].trim(), "q")
      assert.match(parts.at(-1)!, /^q \/Recolor-\d+ gs 1 g 0 0 2[45]0 400 re f Q/)
      const states = document.getPage(pageIndex).node.Resources()!.lookup(PDFName.of("ExtGState"), PDFDict)
      const state = states.lookup(states.keys()[0], PDFDict)
      assert.equal(state.get(PDFName.of("BM")), PDFName.of(blend))
    }
    assert.equal(await text(artifact.blob), "Spring sale")
  })
}

test("a page with no content at all still gets recoloured", async () => {
  const document = await PDFDocument.create()
  document.addPage([200, 200])
  const file = new File([new Uint8Array(await document.save())], "empty.pdf", { type: "application/pdf" })
  const output = await PDFDocument.load(await (await run({ id: "A", file }, { operation: "pdf.recolor", mode: "invert" })).blob.arrayBuffer())
  assert.equal(streams(output, 0).length, 2)
  assert.throws(() => validatePdfJobRequest(request([{ id: "A", file }], { operation: "pdf.recolor", mode: "sepia" })), /greyscale or invert/)
})

test("ink coverage counts pixels darker than paper, and each sensitivity sets how much a blank page may hold", () => {
  const pixels = (colours: number[][]) => new Uint8ClampedArray(colours.flatMap(([r, g, b]) => [r, g, b, 255]))
  assert.equal(inkCoverage(pixels([[255, 255, 255], [250, 248, 245], [0, 0, 0], [200, 30, 30]])), 0.5)
  assert.equal(inkCoverage(new Uint8ClampedArray()), 0)
  const coverage = [0, 0.0001, 0.001, 0.01, 0.2]
  assert.deepEqual(blankPages(coverage, "strict"), [0, 1])
  assert.deepEqual(blankPages(coverage, "normal"), [0, 1, 2])
  assert.deepEqual(blankPages(coverage, "scans"), [0, 1, 2, 3])
  assert.ok(BLANK_SENSITIVITY.strict.limit < BLANK_SENSITIVITY.normal.limit && BLANK_SENSITIVITY.normal.limit < BLANK_SENSITIVITY.scans.limit)
})

test("pages that share one content array each get one layer, not one per page", async () => {
  const document = await PDFDocument.load(await (await pdfFixture("shared.pdf", ["A", "B", "C"])).arrayBuffer())
  const first = document.getPage(0).node.Contents()!
  const shared = document.context.register(document.context.obj(first instanceof PDFArray ? first.asArray() : [document.getPage(0).node.get(PDFName.of("Contents"))!]))
  document.getPages().forEach((page) => page.node.set(PDFName.of("Contents"), shared))
  const file = new File([new Uint8Array(await document.save())], "shared.pdf", { type: "application/pdf" })
  const output = await PDFDocument.load(await (await run({ id: "A", file }, { operation: "pdf.recolor", mode: "invert" })).blob.arrayBuffer())
  for (const pageIndex of [0, 1, 2]) {
    const parts = streams(output, pageIndex)
    assert.equal(parts.filter((part) => / gs 1 g /.test(part)).length, 1, `page ${pageIndex + 1} has exactly one blend layer`)
    assert.equal(parts.filter((part) => part.startsWith("q 1 g ")).length, 1)
  }
})

/** A 300 × 400 page of paper `shade` with scanner noise, a shadow down the left edge and a few specks of dust. */
function scannedPage(shade: number, draw: (x: number, y: number) => number[] | undefined = () => undefined) {
  const width = 300, height = 400
  const pixels = new Uint8ClampedArray(width * height * 4)
  let seed = 9
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff
      const noise = ((seed >> 16) % 25) - 12
      const speck = (x * 7 + y * 13) % 997 === 0
      const value = x < 7 ? 60 : speck ? 90 : shade + noise
      const [r, g, b] = draw(x, y) ?? [value, value, value - 12]
      pixels.set([r, g, b, 255], (y * width + x) * 4)
    }
  }
  return { pixels, width }
}

test("a near-blank scan on grey, yellowed paper counts as blank; a page of faint text or a highlight does not", () => {
  const blank = scannedPage(205)
  let belowWhite = 0
  for (let index = 0; index < blank.pixels.length; index += 4) if (0.299 * blank.pixels[index] + 0.587 * blank.pixels[index + 1] + 0.114 * blank.pixels[index + 2] < 225) belowWhite += 1
  assert.ok(belowWhite / (blank.pixels.length / 4) > 0.9, "measured against white paper, all of the grey paper would look like ink")
  const coverage = inkCoverage(blank.pixels, blank.width)
  assert.ok(coverage <= BLANK_SENSITIVITY.normal.limit, `coverage ${coverage}`)

  const text = scannedPage(205, (x, y) => y % 40 < 6 && x > 30 && x < 270 && x % 4 < 2 ? [120, 120, 110] : undefined)
  assert.ok(inkCoverage(text.pixels, text.width) > BLANK_SENSITIVITY.scans.limit, "lines of grey pencil-like text are ink")

  const highlight = scannedPage(250, (x, y) => y > 100 && y < 112 && x > 40 && x < 200 ? [255, 250, 70] : undefined)
  assert.ok(inkCoverage(highlight.pixels, highlight.width) > BLANK_SENSITIVITY.normal.limit, "a yellow highlight is ink")

  const dark = scannedPage(20)
  assert.ok(inkCoverage(dark.pixels, dark.width) > 0.9, "a dark page (a slide or photo) is never blank")
  assert.deepEqual(blankPages([inkCoverage(blank.pixels, blank.width), inkCoverage(text.pixels, text.width)], "scans"), [0])
})
