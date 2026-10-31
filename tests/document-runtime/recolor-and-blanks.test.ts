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
