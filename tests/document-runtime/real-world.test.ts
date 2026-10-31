import assert from "node:assert/strict"
import { test } from "node:test"
import JSZip from "jszip"
import { PDFDocument, PDFName } from "pdf-lib"

import { DocumentJobError, type PdfJobRequest, type PdfOperationOptions } from "../../lib/document-runtime/contracts.ts"
import { protectPdf, unlockPdf } from "../../lib/document-runtime/engines/qpdf-security.ts"
import { executePdfJob } from "../../lib/document-runtime/operations/execute-pdf-job.ts"
import { pdfFixture } from "./fixtures.ts"
import { nodeQpdf } from "./qpdf-node.ts"
import { realWorldFixtures, truncatedPdf, type RealWorldFixture } from "./real-world-fixtures.ts"

const fixtures = await realWorldFixtures()

async function run(file: File, options: PdfOperationOptions, extra: File[] = []) {
  const sources = [file, ...extra].map((item, index) => ({ id: `S${index}`, file: item }))
  const result = await executePdfJob({ version: 1, jobId: "J", sessionId: "S", revision: 0, ...options, sources } as PdfJobRequest, () => {})
  if (!("artifact" in result)) throw new Error(`No artifact for ${options.operation}`)
  return result.artifact
}

const load = async (blob: Blob) => PDFDocument.load(new Uint8Array(await blob.arrayBuffer()))

for (const fixture of fixtures) {
  test(`${fixture.name} (${fixture.note}) survives every page operation`, async () => {
    const { file, pages } = fixture
    const inspected = await executePdfJob({ version: 1, jobId: "J", sessionId: "S", revision: 0, operation: "pdf.inspect", sources: [{ id: "A", file }] }, () => {})
    assert.ok(inspected.operation === "pdf.inspect")
    assert.deepEqual(inspected.inspections[0], { id: "A", status: "ready", pageCount: pages, signatures: 0 })
    const original = await load(file)
    const angles = original.getPages().map((page) => page.getRotation().angle)

    const rotated = await load((await run(file, { operation: "pdf.rotate", rotation: 90 })).blob)
    assert.deepEqual(rotated.getPages().map((page) => page.getRotation().angle), angles.map((angle) => (angle + 90) % 360))
    // Rotation must not touch page boxes (CropBox included).
    assert.deepEqual(rotated.getPages().map((page) => Object.values(page.getCropBox()).map(Math.round)), original.getPages().map((page) => Object.values(page.getCropBox()).map(Math.round)))

    const reversed = await load((await run(file, { operation: "pdf.organize", order: `${pages}-1` })).blob)
    assert.equal(reversed.getPageCount(), pages)
    assert.deepEqual(Math.round(reversed.getPage(0).getWidth()), Math.round(original.getPage(pages - 1).getWidth()))

    const first = await run(file, { operation: "pdf.split", mode: "ranges", ranges: "1" })
    assert.equal(first.blob.type, "application/pdf")
    assert.equal((await load(first.blob)).getPageCount(), 1)

    assert.equal((await load((await run(file, { operation: "pdf.flip", direction: "horizontal" })).blob)).getPageCount(), pages)
    assert.equal((await load((await run(file, { operation: "pdf.crop", marginMm: 5, pageSize: "a4" })).blob)).getPageCount(), pages)
    assert.equal((await load((await run(file, { operation: "pdf.pages-per-sheet", perSheet: 2 })).blob)).getPageCount(), Math.ceil(pages / 2))

    const optimized = await run(file, { operation: "pdf.optimize", level: "lossless" })
    assert.ok(optimized.blob.size <= file.size, `${fixture.name}: lossless output must not grow`)

    const plain = await pdfFixture("plain.pdf", ["X"])
    assert.equal((await load((await run(file, { operation: "pdf.merge" }, [plain])).blob)).getPageCount(), pages + 1)

    const filing = await executePdfJob({
      version: 1, jobId: "J", sessionId: "S", revision: 0, operation: "pdf.prepare-filing", mode: "single", pageRange: "all", maxBytes: 50 * 1024 * 1024,
      splitOversized: true, addPageNumbers: true, labelPosition: "top-right", labels: [], sources: [{ id: "A", file }],
    }, () => {})
    assert.ok(filing.operation === "pdf.prepare-filing" && filing.artifacts.length === 1 && filing.artifacts[0].pageCount === pages)

    const notLocked = await unlockPdf({ id: "A", file }, "", nodeQpdf)
    assert.equal(notLocked.wasLocked, false)
    const locked = await protectPdf({ id: "A", file }, { password: "pw", ownerPassword: "", allowPrinting: true, allowCopying: true, allowEditing: true }, nodeQpdf)
    const reopened = await unlockPdf({ id: "A", file: new File([locked.blob], fixture.name) }, "pw", nodeQpdf)
    assert.equal(reopened.pageCount, pages)
  })
}

test("splitting a scan into single pages keeps each image page", async () => {
  const scan = fixtures.find((fixture) => fixture.name === "scanned.pdf") as RealWorldFixture
  const zip = await run(scan.file, { operation: "pdf.split", mode: "every", ranges: "" })
  const files = (await JSZip.loadAsync(await zip.blob.arrayBuffer())).files
  assert.equal(Object.keys(files).length, 3)
  for (const entry of Object.values(files)) {
    const page = (await PDFDocument.load(await entry.async("uint8array"))).getPage(0)
    assert.ok(page.node.Resources()?.lookup(PDFName.of("XObject")), "image resources travel with the page")
  }
})

test("form pages keep their visible fields when rotated or merged", async () => {
  const form = fixtures.find((fixture) => fixture.name === "form.pdf") as RealWorldFixture
  for (const output of [await run(form.file, { operation: "pdf.rotate", rotation: 180 }), await run(form.file, { operation: "pdf.merge" }, [await pdfFixture("p.pdf", ["P"])])]) {
    const annotations = (await load(output.blob)).getPage(0).node.Annots()
    assert.ok(annotations && annotations.size() >= 2, "widget annotations (the visible field boxes) are kept")
  }
})

test("a truncated download fails clearly or recovers, never with a generic crash", async () => {
  const file = await truncatedPdf()
  try {
    const result = await executePdfJob({ version: 1, jobId: "J", sessionId: "S", revision: 0, operation: "pdf.inspect", sources: [{ id: "A", file }] }, () => {})
    assert.ok(result.operation === "pdf.inspect")
    const [inspection] = result.inspections
    if (inspection.status === "error") assert.equal(inspection.error.code, "INVALID_PDF")
    else assert.ok(inspection.pageCount >= 1)
  } catch (error) {
    assert.ok(error instanceof DocumentJobError && error.code === "INVALID_PDF", String(error))
  }
})
