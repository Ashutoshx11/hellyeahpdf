import assert from "node:assert/strict"
import { test } from "node:test"
import { createRequire } from "node:module"
import { dirname } from "node:path"
import { PDFDict, PDFDocument, PDFName, degrees } from "pdf-lib"
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs"

import { isPdfJobEvent, validatePdfJobRequest, type PdfOperationOptions, type PdfSource } from "../../lib/document-runtime/contracts.ts"
import { bookletOrder } from "../../lib/document-runtime/engines/pdf-lib-page-tools.ts"
import { executePdfJob } from "../../lib/document-runtime/operations/execute-pdf-job.ts"
import { pdfFixture } from "./fixtures.ts"

const require = createRequire(import.meta.url)
const fonts = `${dirname(require.resolve("pdfjs-dist/package.json"))}/standard_fonts/`

function request(sources: PdfSource[], options: Record<string, unknown>) {
  return { version: 1, jobId: "job-1", sessionId: "session-1", revision: 1, sources, ...options }
}

async function run(source: PdfSource, options: PdfOperationOptions) {
  const result = await executePdfJob(request([source], options), () => {})
  assert.ok(isPdfJobEvent(result))
  if (!("artifact" in result) || !("pageCount" in result.artifact)) throw new Error("Wrong result")
  return result.artifact
}

/**
 * Each output page as a viewer shows it: its size, and the labels on it with where they sit
 * (from the top-left) and whether they read the right way up.
 */
async function shown(blob: Blob) {
  const loading = getDocument({ data: new Uint8Array(await blob.arrayBuffer()), standardFontDataUrl: fonts })
  const document = await loading.promise
  const pages = []
  for (let number = 1; number <= document.numPages; number += 1) {
    const page = await document.getPage(number)
    const viewport = page.getViewport({ scale: 1 })
    const items = (await page.getTextContent()).items.flatMap((item) => "str" in item && item.str.trim() ? [item] : [])
    pages.push({
      width: Math.round(viewport.width),
      height: Math.round(viewport.height),
      labels: items.map((item) => {
        const [x, y] = viewport.convertToViewportPoint(item.transform[4], item.transform[5]) as [number, number]
        return { text: item.str, x, y, upright: isUpright(viewport.rotation, item.transform[0], item.transform[1]) }
      }),
    })
  }
  await loading.destroy()
  return pages
}

/** Text reads the right way up when its direction, turned clockwise by the page's /Rotate, is level. */
function isUpright(rotation: number, a: number, b: number) {
  const angle = ((((Math.atan2(b, a) * 180) / Math.PI - rotation) % 360) + 360) % 360
  return angle < 1e-3 || angle > 360 - 1e-3
}

const labels = (pages: Awaited<ReturnType<typeof shown>>) => pages.map((page) => page.labels.map((label) => label.text))
const eight = Array.from({ length: 8 }, (_, index) => `P${index + 1}`)

test("booklet sides follow the fold: last and first page together, then second and second-to-last", () => {
  assert.deepEqual(bookletOrder(8, "left"), [[7, 0], [1, 6], [5, 2], [3, 4]])
  // 5 pages are padded to 8; indexes 5-7 are blank.
  assert.deepEqual(bookletOrder(5, "left"), [[7, 0], [1, 6], [5, 2], [3, 4]])
  assert.deepEqual(bookletOrder(4, "right"), [[0, 3], [2, 1]])
})

test("a booklet puts two pages side by side on landscape sheets, in folding order", async () => {
  const source = { id: "A", file: await pdfFixture("zine.pdf", eight.slice(0, 6)) }
  const artifact = await run(source, { operation: "pdf.booklet", sheet: "a4", binding: "left" })
  assert.equal(artifact.fileName, "zine-booklet.pdf")
  assert.equal(artifact.pageCount, 4)
  const pages = await shown(artifact.blob)
  assert.deepEqual(pages.map((page) => [page.width, page.height]), Array(4).fill([842, 595]))
  // Pages 7 and 8 are blank, so the first side has only page 1 (on the right) and the second only page 2.
  assert.deepEqual(labels(pages), [["P1"], ["P2"], ["P6", "P3"], ["P4", "P5"]])
  assert.ok(pages[0].labels[0].x > 421, "page 1 is on the right half")
  assert.ok(pages[2].labels.find((label) => label.text === "P6")!.x < 421, "page 6 is on the left half")
})

test("pages per sheet fits up to 16 pages, picks the orientation that shows them largest, and keeps rotated pages upright", async () => {
  const source = { id: "A", file: await pdfFixture("notes.pdf", eight) }
  const two = await shown((await run(source, { operation: "pdf.pages-per-sheet", perSheet: 2 })).blob)
  assert.equal(two.length, 4)
  // Tall pages two to a sheet sit side by side on a landscape A4.
  assert.deepEqual([two[0].width, two[0].height], [842, 595])

  // A landscape page stored portrait with /Rotate 90, its text written so it reads upright when shown.
  const stored = await PDFDocument.create()
  const font = await stored.embedFont("Helvetica")
  const sideways = stored.addPage([400, 600])
  sideways.setRotation(degrees(90))
  sideways.drawText("WIDE", { x: 200, y: 40, size: 20, font, rotate: degrees(90) })
  const turned = new File([new Uint8Array(await stored.save())], "turned.pdf", { type: "application/pdf" })
  const [sheet] = await shown((await run({ id: "A", file: turned }, { operation: "pdf.pages-per-sheet", perSheet: 2 })).blob)
  assert.deepEqual(sheet.labels.map((label) => [label.text, label.upright]), [["WIDE", true]], "a rotated page is drawn the way it is shown")
  assert.ok(sheet.labels.every((label) => label.x > 18 && label.x < sheet.width / 2 && label.y > 18 && label.y < sheet.height - 18), "and inside its cell")

  const nine = await shown((await run(source, { operation: "pdf.pages-per-sheet", perSheet: 9, sheet: "letter", border: true })).blob)
  assert.equal(nine.length, 1)
  assert.deepEqual([nine[0].width, nine[0].height], [612, 792])
  const order = [...nine[0].labels].sort((first, second) => Math.round(first.y / 50) - Math.round(second.y / 50) || first.x - second.x)
  assert.deepEqual(order.map((label) => label.text), eight, "pages fill rows left to right, top to bottom")

  assert.equal((await run(source, { operation: "pdf.pages-per-sheet", perSheet: 16 })).pageCount, 1)
  assert.equal((await run(source, { operation: "pdf.pages-per-sheet", perSheet: 6 })).pageCount, 2)
})

test("blank pages go at the start, the end, after listed pages, or after every N pages, sized like their neighbour", async () => {
  const source = { id: "A", file: await pdfFixture("form.pdf", eight.slice(0, 5)) }
  const texts = async (options: PdfOperationOptions) => {
    const artifact = await run(source, options)
    return { names: labels(await shown(artifact.blob)).map((page) => page[0] ?? "-"), artifact }
  }
  const base = { operation: "pdf.insert-blank", pages: "", every: 1, count: 1 } as const
  assert.deepEqual((await texts({ ...base, where: "start" })).names, ["-", "P1", "P2", "P3", "P4", "P5"])
  assert.deepEqual((await texts({ ...base, where: "end", count: 2 })).names, ["P1", "P2", "P3", "P4", "P5", "-", "-"])
  assert.deepEqual((await texts({ ...base, where: "after", pages: "1, 3" })).names, ["P1", "-", "P2", "P3", "-", "P4", "P5"])
  const every = await texts({ ...base, where: "every", every: 2 })
  assert.deepEqual(every.names, ["P1", "P2", "-", "P3", "P4", "-", "P5"])
  assert.equal(every.artifact.fileName, "form-with-blanks.pdf")
  // Fixture pages grow 10 pt wider each time; a blank matches the page before it.
  const document = await PDFDocument.load(await every.artifact.blob.arrayBuffer())
  assert.deepEqual(document.getPages().map((page) => page.getWidth()), [240, 250, 250, 260, 270, 270, 280])
  await assert.rejects(run(source, { ...base, where: "every", every: 9 }), /fewer than 9 pages/)
})

test("split in half keeps the drawing and cuts along the middle of the page as shown", async () => {
  // A two-page spread: "LEFT" on the left half, "RIGHT" on the right half.
  const spread = await PDFDocument.create()
  const font = await spread.embedFont("Helvetica")
  const page = spread.addPage([600, 400])
  page.drawText("LEFT", { x: 40, y: 200, size: 20, font })
  page.drawText("RIGHT", { x: 340, y: 200, size: 20, font })
  const file = new File([new Uint8Array(await spread.save())], "spread.pdf", { type: "application/pdf" })

  const halves = await run({ id: "A", file }, { operation: "pdf.split-halves", cut: "vertical" })
  assert.equal(halves.fileName, "spread-halves.pdf")
  const pages = await shown(halves.blob)
  assert.deepEqual(pages.map((half) => [half.width, half.height]), [[300, 400], [300, 400]])
  assert.deepEqual(pages.map((half) => half.labels.filter((label) => label.x >= 0 && label.x < half.width).map((label) => label.text)), [["LEFT"], ["RIGHT"]])

  // The same spread stored upright with /Rotate 90: the cut still follows what the viewer sees.
  const rotated = await PDFDocument.create()
  const turned = rotated.addPage([400, 600])
  turned.setRotation(degrees(90))
  const rotatedFile = new File([new Uint8Array(await rotated.save())], "turned.pdf", { type: "application/pdf" })
  const turnedHalves = await shown((await run({ id: "A", file: rotatedFile }, { operation: "pdf.split-halves", cut: "vertical" })).blob)
  assert.deepEqual(turnedHalves.map((half) => [half.width, half.height]), [[300, 400], [300, 400]])

  const topBottom = await shown((await run({ id: "A", file }, { operation: "pdf.split-halves", cut: "horizontal" })).blob)
  assert.deepEqual(topBottom.map((half) => [half.width, half.height]), [[600, 200], [600, 200]])
})

test("layout requests with bad options are rejected before any work", async () => {
  const one = [{ id: "A", file: await pdfFixture("a.pdf", ["A"]) }]
  assert.throws(() => validatePdfJobRequest(request(one, { operation: "pdf.pages-per-sheet", perSheet: 3 })), /2, 4, 6, 9 or 16/)
  assert.throws(() => validatePdfJobRequest(request(one, { operation: "pdf.booklet", sheet: "a3", binding: "left" })), /sheet size/)
  assert.throws(() => validatePdfJobRequest(request(one, { operation: "pdf.insert-blank", where: "after", pages: " ", every: 1, count: 1 })), /pages to add blanks after/)
  assert.throws(() => validatePdfJobRequest(request(one, { operation: "pdf.insert-blank", where: "end", pages: "", every: 1, count: 99 })), /between 1 and 50/)
  assert.throws(() => validatePdfJobRequest(request(one, { operation: "pdf.split-halves", cut: "diagonal" })), /where to cut/)
})

test("fonts and images that pages share are copied into the output once, not once per page", async () => {
  const fontCount = async (blob: Blob) => {
    const document = await PDFDocument.load(await blob.arrayBuffer())
    return document.context.enumerateIndirectObjects().filter(([, object]) => object instanceof PDFDict && object.get(PDFName.of("Type")) === PDFName.of("Font")).length
  }
  // Every fixture page uses the same Helvetica font object.
  const source = { id: "A", file: await pdfFixture("shared.pdf", eight) }
  assert.equal(await fontCount((await run(source, { operation: "pdf.pages-per-sheet", perSheet: 2 })).blob), 1)
  assert.equal(await fontCount((await run(source, { operation: "pdf.booklet", sheet: "a4", binding: "left" })).blob), 1)
  assert.equal(await fontCount((await run(source, { operation: "pdf.split-halves", cut: "vertical" })).blob), 1)
  const mixed = await executePdfJob(request([source, { id: "B", file: await pdfFixture("other.pdf", eight) }], { operation: "pdf.alternate", reverseSecond: false }), () => {})
  assert.ok("artifact" in mixed)
  assert.equal(await fontCount(mixed.artifact.blob), 2)
})

test("odd page counts: n-up leaves the last cells empty, a booklet pads to whole sheets with blanks at the back", async () => {
  const five = { id: "A", file: await pdfFixture("five.pdf", eight.slice(0, 5)) }
  const sheets = await shown((await run(five, { operation: "pdf.pages-per-sheet", perSheet: 2 })).blob)
  assert.deepEqual(labels(sheets).map((list) => [...list].sort()), [["P1", "P2"], ["P3", "P4"], ["P5"]])
  assert.ok(sheets[0].labels.find((label) => label.text === "P1")!.x < sheets[0].labels.find((label) => label.text === "P2")!.x)
  assert.ok(sheets[2].labels[0].x < sheets[2].width / 2, "the last page sits in the first cell")

  // 1 page pads to 4 (P1 alone on the front's right half); 3 pages: P1 on the front, P2 | P3 inside; 5 pages
  // pad to 8, so pages 6-8 are blank and P4 | P5 share the last inside side.
  for (const [count, expected] of [[1, [["P1"], []]], [3, [["P1"], ["P2", "P3"]]], [5, [["P1"], ["P2"], ["P3"], ["P4", "P5"]]]] as Array<[number, string[][]]>) {
    const booklet = await shown((await run({ id: "B", file: await pdfFixture("zine.pdf", eight.slice(0, count)) }, { operation: "pdf.booklet", sheet: "a4", binding: "left" })).blob)
    assert.deepEqual(labels(booklet), expected, `${count} pages`)
    assert.ok(booklet[0].labels[0].x > booklet[0].width / 2, `${count} pages: the cover is on the right half`)
  }
})
