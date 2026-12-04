import assert from "node:assert/strict"
import { test } from "node:test"
import { PDFArray, PDFDocument, PDFName, PDFRawStream, decodePDFRawStream, degrees } from "pdf-lib"

import { isPdfJobEvent, validatePdfJobRequest, type PdfOperationOptions, type PdfSource } from "../../lib/document-runtime/contracts.ts"
import { executePdfJob } from "../../lib/document-runtime/operations/execute-pdf-job.ts"
import { inkBounds, liftFromPaper } from "../../lib/document-runtime/sign/signature-pixels.ts"

function request(sources: PdfSource[], options: Record<string, unknown>) {
  return { version: 1, jobId: "job-1", sessionId: "session-1", revision: 1, sources, ...options }
}

// A 4×2 PNG (red), made with pdf-lib's own decoder-compatible bytes.
const png = new Blob([Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAQAAAACCAYAAAB/qH1jAAAAEUlEQVR4nGP4z8DwHxkzEC0AAN4M+wXbP2oVAAAAAElFTkSuQmCC", "base64")], { type: "image/png" })

async function pdf(size: [number, number], rotation = 0, pages = 1) {
  const document = await PDFDocument.create()
  for (let index = 0; index < pages; index += 1) document.addPage(size).setRotation(degrees(rotation))
  return { id: "A", file: new File([new Uint8Array(await document.save())], "contract.pdf", { type: "application/pdf" }) }
}

async function run(source: PdfSource, options: PdfOperationOptions) {
  const result = await executePdfJob(request([source], options), () => {})
  assert.ok(isPdfJobEvent(result))
  if (!("artifact" in result) || !("pageCount" in result.artifact)) throw new Error("Wrong result")
  return result.artifact
}

type Matrix = [number, number, number, number, number, number]
const multiply = ([a, b, c, d, e, f]: Matrix, [g, h, i, j, k, l]: Matrix): Matrix => [a * g + b * i, a * h + b * j, c * g + d * i, c * h + d * j, e * g + f * i + k, e * h + f * j + l]

/** Where the image's corners land on the page, from the cm operators drawn around it. */
async function imageCorners(blob: Blob, pageIndex: number) {
  const document = await PDFDocument.load(await blob.arrayBuffer())
  const contents = document.getPage(pageIndex).node.Contents()
  const streams = contents instanceof PDFArray ? contents.asArray() : [contents!]
  const last = document.context.lookup(streams.at(-1)!) as PDFRawStream
  const text = Buffer.from(decodePDFRawStream(last).decode()).toString("latin1")
  const drawing = text.slice(text.lastIndexOf("q\n"), text.indexOf(" Do"))
  let matrix: Matrix = [1, 0, 0, 1, 0, 0]
  for (const match of drawing.matchAll(/([-\d.e]+) ([-\d.e]+) ([-\d.e]+) ([-\d.e]+) ([-\d.e]+) ([-\d.e]+) cm/g)) matrix = multiply(match.slice(1).map(Number) as Matrix, matrix)
  const at = (u: number, v: number) => [u * matrix[0] + v * matrix[2] + matrix[4], u * matrix[1] + v * matrix[3] + matrix[5]].map((value) => Math.round(value * 10) / 10)
  return { bottomLeft: at(0, 0), topRight: at(1, 1), upRight: at(0, 1) }
}

test("a signature lands where it was placed, measured from the top-left of the page", async () => {
  const signed = await run(await pdf([600, 800]), { operation: "pdf.place-images", images: [{ png, placements: [{ pageIndex: 0, box: [0.5, 0.75, 0.25, 0.1] }] }] })
  assert.equal(signed.fileName, "contract-signed.pdf")
  // 50% across, 75% down, 150 × 80 pt: its bottom edge is 15% of 800 pt above the bottom.
  assert.deepEqual(await imageCorners(signed.blob, 0), { bottomLeft: [300, 120], topRight: [450, 200], upRight: [300, 200] })
})

test("on a page shown turned, the signature is turned with it so it reads upright", async () => {
  // Stored 600 × 800 with /Rotate 90: shown 800 wide and 600 tall.
  const signed = await run(await pdf([600, 800], 90), { operation: "pdf.place-images", images: [{ png, placements: [{ pageIndex: 0, box: [0, 0, 0.5, 0.2] }] }] })
  const { bottomLeft, upRight } = await imageCorners(signed.blob, 0)
  // Shown top-left corner (0, 0) is the stored page's bottom-left; the picture's "up" points along +x
  // in the stored page, which the 90° turn shows as up.
  assert.deepEqual(bottomLeft, [120, 0])
  assert.deepEqual(upRight, [0, 0])
})

test("one picture is embedded once however many pages it's placed on; bad requests are refused", async () => {
  const source = await pdf([300, 400], 0, 3)
  const placements = [0, 1, 2].map((pageIndex) => ({ pageIndex, box: [0.1, 0.1, 0.3, 0.1] as [number, number, number, number] }))
  const imageCount = async (blob: Blob) => (await PDFDocument.load(await blob.arrayBuffer())).context.enumerateIndirectObjects()
    .filter(([, object]) => object instanceof PDFRawStream && object.dict.get(PDFName.of("Subtype")) === PDFName.of("Image")).length
  const signed = await run(source, { operation: "pdf.place-images", images: [{ png, placements }] })
  const once = await run(source, { operation: "pdf.place-images", images: [{ png, placements: placements.slice(0, 1) }] })
  assert.equal(await imageCount(signed.blob), await imageCount(once.blob), "three pages share one embedded picture")
  assert.equal(signed.changed, 3)
  await assert.rejects(run(source, { operation: "pdf.place-images", images: [{ png, placements: [{ pageIndex: 7, box: [0, 0, 0.1, 0.1] }] }] }), /no page 8/)
  await assert.rejects(run(source, { operation: "pdf.place-images", images: [{ png: new Blob(["not a png"]), placements }] }), /couldn’t be read/)
  assert.throws(() => validatePdfJobRequest(request([source], { operation: "pdf.place-images", images: [] })), /Place your signature/)
  assert.throws(() => validatePdfJobRequest(request([source], { operation: "pdf.place-images", images: [{ png, placements: [{ pageIndex: 0, box: [0, 0, 2, 0.1] }] }] })), /Place your signature/)
})

test("ink bounds find the signature; lifting it off paper keeps ink and clears white", () => {
  const pixels = new Uint8ClampedArray(5 * 4 * 4)
  for (const [x, y] of [[1, 1], [3, 2]]) pixels[(y * 5 + x) * 4 + 3] = 255
  assert.deepEqual(inkBounds(pixels, 5, 4), { x: 1, y: 1, width: 3, height: 2 })
  assert.equal(inkBounds(new Uint8ClampedArray(16), 2, 2), null)
  const photo = new Uint8ClampedArray([250, 250, 245, 255, 20, 20, 60, 255, 160, 160, 160, 255])
  liftFromPaper(photo)
  assert.deepEqual([photo[3], photo[7], photo[11]], [0, 255, 128])
  assert.deepEqual([...photo.slice(4, 7)], [20, 20, 60], "ink keeps its colour")
})

test("pages with a reversed media box or a crop box past the media box get the signature where the preview showed it", async () => {
  const { PDFName: Name } = await import("pdf-lib")
  const { getDocument, OPS, Util } = await import("pdfjs-dist/legacy/build/pdf.mjs")
  const document = await PDFDocument.create()
  // [0 792 612 0] is a valid rectangle with its corners swapped; viewers show it like [0 0 612 792].
  document.addPage([612, 792]).node.set(Name.of("MediaBox"), document.context.obj([0, 792, 612, 0]))
  // Viewers clip the crop box to the media box.
  document.addPage([612, 792]).node.set(Name.of("CropBox"), document.context.obj([-50, -50, 700, 900]))
  document.addPage([612, 792]).setRotation(degrees(270))
  const source = { id: "A", file: new File([new Uint8Array(await document.save())], "odd.pdf", { type: "application/pdf" }) }
  const box: [number, number, number, number] = [0.1, 0.2, 0.3, 0.1]
  const signed = await run(source, { operation: "pdf.place-images", images: [{ png, placements: [0, 1, 2].map((pageIndex) => ({ pageIndex, box })) }] })
  const loading = getDocument({ data: new Uint8Array(await signed.blob.arrayBuffer()) })
  const shown = await loading.promise
  for (let number = 1; number <= 3; number += 1) {
    const page = await shown.getPage(number)
    const viewport = page.getViewport({ scale: 1 })
    const list = await page.getOperatorList()
    let matrix = [1, 0, 0, 1, 0, 0]
    const stack: number[][] = []
    let drawn: number[] | null = null
    list.fnArray.forEach((fn, index) => {
      if (fn === OPS.save) stack.push(matrix)
      else if (fn === OPS.restore) matrix = stack.pop() ?? matrix
      else if (fn === OPS.transform) matrix = Util.transform(matrix, list.argsArray[index])
      else if (fn === OPS.paintImageXObject) drawn = Util.transform(viewport.transform, matrix)
    })
    assert.ok(drawn, `page ${number} has the picture`)
    const [a, b, c, d, e, f] = drawn as number[]
    // In the viewport (y down) an upright picture runs +x along its width and −y up its height.
    assert.ok(a > 0 && d < 0 && Math.abs(b) < 1e-6 && Math.abs(c) < 1e-6, `page ${number} picture is upright, not mirrored: ${drawn}`)
    const got = [e / viewport.width, (f + d) / viewport.height, a / viewport.width, -d / viewport.height]
    got.forEach((value, index) => assert.ok(Math.abs(value - box[index]) < 0.002, `page ${number}: expected ${box}, got ${got}`))
  }
  await loading.destroy()
})
