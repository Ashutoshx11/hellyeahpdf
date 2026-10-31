import assert from "node:assert/strict"
import { test } from "node:test"
import { PDFDocument, degrees } from "pdf-lib"
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs"

import { readFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { dirname, join } from "node:path"

import { validatePdfJobRequest, type OcrPage } from "../../lib/document-runtime/contracts.ts"
import type { FontLoader } from "../../lib/document-runtime/engines/pdf-lib-annotate.ts"
import { addTextLayer } from "../../lib/document-runtime/engines/pdf-lib-ocr.ts"
import { hasText, ocrPageText } from "../../lib/document-runtime/ocr/ocr-text.ts"
import { blocksOf } from "../../lib/document-runtime/text/layout.ts"

// A "scan": a 612×792 page with nothing selectable on it, recognised at 200 DPI (1700×2200 px).
const DPI = 200
const line = (words: Array<[string, number]>, top: number, height = 40) => ({
  baseline: top + height,
  words: words.map(([text, x]) => ({ text, box: [x, top, x + text.length * 22, top + height] as [number, number, number, number] })),
})
const ocr: OcrPage = { pageIndex: 0, imageWidth: 1700, imageHeight: 2200, lines: [line([["Invoice", 200], ["204", 380]], 300), line([["Total", 200], ["due", 330], ["₹4,500", 430]], 400)] }

async function scan(rotate = 0) {
  const document = await PDFDocument.create()
  const page = document.addPage([612, 792])
  if (rotate) page.setRotation(degrees(rotate))
  return new File([new Uint8Array(await document.save())], "scan.pdf", { type: "application/pdf" })
}

const require = createRequire(import.meta.url)
const dejavu = dirname(require.resolve("dejavu-fonts-ttf/package.json"))
const nodeFonts: FontLoader = async (bold) => new Uint8Array(await readFile(join(dejavu, "ttf", bold ? "DejaVuSans-Bold.ttf" : "DejaVuSans.ttf")))

async function layer(file: File, pages: OcrPage[]) {
  // The request is validated exactly as the worker would, then run with fonts read from disk.
  validatePdfJobRequest({ version: 1, jobId: "j", sessionId: "s", revision: 0, operation: "pdf.add-text-layer", pages, sources: [{ id: "A", file }] })
  return addTextLayer({ id: "A", file }, pages, () => {}, nodeFonts)
}

/** What pdf.js finds on page 1: each run's text and where it sits on the page as displayed. */
async function extracted(blob: Blob) {
  const loading = getDocument({ data: new Uint8Array(await blob.arrayBuffer()), standardFontDataUrl: `${dirname(require.resolve("pdfjs-dist/package.json"))}/standard_fonts/` })
  const document = await loading.promise
  const page = await document.getPage(1)
  const viewport = page.getViewport({ scale: 1 })
  const content = await page.getTextContent()
  const runs = content.items.flatMap((item) => "str" in item && item.str.trim() ? [{ text: item.str, at: viewport.convertToViewportPoint(item.transform[4], item.transform[5]) as [number, number] }] : [])
  await loading.destroy()
  return { runs, width: viewport.width, height: viewport.height }
}

test("recognised words become invisible, searchable text where they appear in the scan", async () => {
  const artifact = await layer(await scan(), [ocr])
  assert.equal(artifact.fileName, "scan-searchable.pdf")
  assert.equal(artifact.changed, 5)
  const { runs } = await extracted(artifact.blob)
  assert.deepEqual(runs.map((run) => run.text), ["Invoice", "204", "Total", "due", "₹4,500"])
  // "Invoice" starts at x=200 px and sits on the 340 px baseline: 72 / 200 DPI = 0.36 pt per pixel.
  const [x, y] = runs[0].at
  assert.ok(Math.abs(x - 72) < 1 && Math.abs(y - 122.4) < 1, `Invoice at ${x}, ${y}`)
})

test("on a page shown rotated, the words still land where they appear", async () => {
  // Rotated 90°: shown 792 wide and 612 tall, so the image is 2200×1700 px.
  const rotated: OcrPage = { ...ocr, imageWidth: 2200, imageHeight: 1700 }
  const { runs, width } = await extracted(await layer(await scan(90), [rotated]).then((artifact) => artifact.blob))
  assert.equal(width, 792)
  const [x, y] = runs[0].at
  assert.ok(Math.abs(x - 72) < 1 && Math.abs(y - 122.4) < 1, `Invoice at ${x}, ${y}`)
})

test("Hindi words are left out of the layer instead of being written wrongly; nothing at all is an error", async () => {
  const mixed: OcrPage = { ...ocr, lines: [line([["नमस्ते", 200], ["Hello", 400]], 300)] }
  const artifact = await layer(await scan(), [mixed])
  assert.equal(artifact.changed, 1)
  await assert.rejects(layer(await scan(), [{ ...ocr, lines: [line([["नमस्ते", 200]], 300)] }]), /No text was recognised/)
})

test("OCR lines become paragraphs for PDF to Word and Text; pages with real text are recognised", () => {
  const text = ocrPageText(ocr, DPI)
  assert.deepEqual([text.width, text.height], [612, 792])
  assert.deepEqual(text.items.map((item) => item.text), ["Invoice 204", "Total due ₹4,500"])
  assert.deepEqual(blocksOf(text).map((block) => block.text), ["Invoice 204 Total due ₹4,500"])
  assert.equal(hasText(text), true)
  assert.equal(hasText({ width: 1, height: 1, items: [{ text: "p. 1", x: 0, y: 0, width: 1, fontSize: 1, endsLine: true }] }), false)
})
