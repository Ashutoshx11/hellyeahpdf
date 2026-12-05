import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { test } from "node:test"
import { PDFDocument } from "pdf-lib"

import { DocumentJobError, isPdfJobEvent, validatePdfJobRequest, type PdfSource } from "../../lib/document-runtime/contracts.ts"
import { declaredDpi, jpegOrientation, sniffImage } from "../../lib/document-runtime/engines/pdf-lib-images.ts"
import { executePdfJob } from "../../lib/document-runtime/operations/execute-pdf-job.ts"

async function image(name: string, type = "") {
  return new File([await readFile(new URL(`../fixtures/images/${name}`, import.meta.url))], name, { type })
}

function request(sources: PdfSource[], options: Record<string, unknown> = {}) {
  return { version: 1, jobId: "job-1", sessionId: "session-1", revision: 1, operation: "pdf.from-images", pageSize: "image", margin: "none", sources, ...options }
}

async function convert(sources: PdfSource[], options: Record<string, unknown> = {}) {
  const events: unknown[] = []
  const result = await executePdfJob(request(sources, options), (event) => events.push(event))
  assert.ok(isPdfJobEvent(result) && events.every(isPdfJobEvent), "results must satisfy the worker contract")
  if (result.operation !== "pdf.from-images") throw new Error("Wrong result")
  return { artifact: result.artifact, document: await PDFDocument.load(await result.artifact.blob.arrayBuffer()) }
}

const size = (document: PDFDocument, index: number) => {
  const page = document.getPage(index)
  return [Math.round(page.getWidth()), Math.round(page.getHeight()), page.getRotation().angle]
}

test("JPG and PNG become one page each, in order, at 96 DPI", async () => {
  const { artifact, document } = await convert([{ id: "A", file: await image("photo.jpg") }, { id: "B", file: await image("logo.png") }])
  assert.equal(artifact.fileName, "images.pdf")
  assert.equal(artifact.pageCount, 2)
  assert.deepEqual(artifact.sourceIds, ["A", "B"])
  assert.deepEqual([size(document, 0), size(document, 1)], [[45, 30, 0], [23, 38, 0]])
})

test("the original JPEG bytes are embedded without re-compression", async () => {
  const file = await image("photo.jpg")
  const { artifact } = await convert([{ id: "A", file }])
  const original = Buffer.from(await file.arrayBuffer())
  assert.ok(Buffer.from(await artifact.blob.arrayBuffer()).includes(original.subarray(0, 200)))
})

test("EXIF rotation turns the page so phone photos are upright", async () => {
  const { artifact, document } = await convert([{ id: "A", file: await image("rotated-6.jpg") }, { id: "B", file: await image("rotated-3.jpg") }])
  assert.equal(artifact.pageCount, 2)
  // Laid out in the image's stored orientation, then shown turned by /Rotate.
  assert.deepEqual(size(document, 0), [45, 30, 90])
  assert.deepEqual(size(document, 1), [45, 30, 180])
})

test("A4 pages follow the upright orientation and respect margins", async () => {
  const { document } = await convert([
    { id: "A", file: await image("photo.jpg") },
    { id: "B", file: await image("rotated-6.jpg") },
    { id: "C", file: await image("logo.png") },
  ], { pageSize: "a4", margin: "large" })
  // Landscape photo → landscape A4; a rotated landscape (upright portrait) → portrait once /Rotate applies.
  assert.deepEqual(size(document, 0), [842, 595, 0])
  assert.deepEqual(size(document, 1), [842, 595, 90])
  assert.deepEqual(size(document, 2), [595, 842, 0])
  const single = await convert([{ id: "A", file: await image("photo.jpg") }], { pageSize: "letter" })
  assert.equal(single.artifact.fileName, "photo.pdf")
  assert.deepEqual(size(single.document, 0), [792, 612, 0])
})

test("formats needing a browser decoder fail clearly where none exists", async () => {
  for (const name of ["photo.webp", "mirrored-2.jpg"]) {
    await assert.rejects(convert([{ id: "A", file: await image(name) }]),
      (error: unknown) => error instanceof DocumentJobError && error.code === "INVALID_IMAGE" && error.message.includes(name))
  }
})

test("HEIC, unsupported and broken files are rejected with their names", async () => {
  await assert.rejects(convert([{ id: "A", file: await image("photo.heic") }]), /HEIC photo/)
  const disguised = new File([await readFile(new URL("../fixtures/images/photo.heic", import.meta.url))], "holiday.jpg", { type: "image/jpeg" })
  await assert.rejects(convert([{ id: "A", file: disguised }]), /“holiday.jpg” is a HEIC photo/)
  await assert.rejects(convert([{ id: "A", file: new File(["not an image"], "broken.png", { type: "image/png" }) }]), /“broken.png” could not be read/)
  assert.throws(() => validatePdfJobRequest(request([{ id: "A", file: new File(["x"], "notes.txt", { type: "text/plain" }) }])), /Only JPG, PNG/)
  assert.throws(() => validatePdfJobRequest(request([{ id: "A", file: new File(["x"], "a.jpg") }], { pageSize: "a3" })), /page size/)
})

test("EXIF parsing handles both byte orders and ignores junk", () => {
  function jpegWithOrientation(little: boolean, orientation: number) {
    const tiff = Buffer.alloc(26)
    tiff.write(little ? "II" : "MM", 0, "latin1")
    const u16 = (value: number, at: number) => little ? tiff.writeUInt16LE(value, at) : tiff.writeUInt16BE(value, at)
    const u32 = (value: number, at: number) => little ? tiff.writeUInt32LE(value, at) : tiff.writeUInt32BE(value, at)
    u16(42, 2); u32(8, 4); u16(1, 8); u16(0x0112, 10); u16(3, 12); u32(1, 14); u16(orientation, 18)
    const exif = Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiff])
    const length = Buffer.alloc(2)
    length.writeUInt16BE(exif.length + 2)
    return new Uint8Array(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1]), length, exif, Buffer.from([0xff, 0xda, 0, 2])]))
  }
  assert.equal(jpegOrientation(jpegWithOrientation(true, 6)), 6)
  assert.equal(jpegOrientation(jpegWithOrientation(false, 8)), 8)
  assert.equal(jpegOrientation(jpegWithOrientation(false, 42)), 1)
  assert.equal(jpegOrientation(new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0, 1])), 1)
  assert.equal(sniffImage(new Uint8Array([1, 2, 3])), "other")
})

test("a scan that declares 300 DPI keeps its paper size; 72 DPI camera files stay at 96 DPI", async () => {
  const { encodePng } = await import("../../lib/document-runtime/engines/png-encoder.ts")
  const { withDpi } = await import("../../lib/document-runtime/convert/image-dpi.ts")
  // An A4 sheet scanned at 300 DPI is 2480 × 3508 px; a 300 × 300 sample stands in, so 1 inch = 72 pt.
  const png = await encodePng(300, 300, 1, new Uint8Array(300 * 300).fill(255))
  const scan = new File([withDpi(png, 300)], "scan.png", { type: "image/png" })
  const camera = new File([withDpi(png, 72)], "camera.png", { type: "image/png" })
  const { document } = await convert([{ id: "a", file: scan }, { id: "b", file: camera }])
  assert.deepEqual(size(document, 0), [72, 72, 0])
  assert.deepEqual(size(document, 1), [225, 225, 0], "72 DPI isn't a real paper size, so 96 DPI applies")
  assert.equal(declaredDpi(withDpi(png, 600)), 600)
  assert.equal(declaredDpi(withDpi(await image("photo.jpg").then(async (file) => new Uint8Array(await file.arrayBuffer())), 200)), 200)
  assert.equal(declaredDpi(png), null)
})

test("rendered page images record their DPI for PNG and JPEG, replacing any old value", async () => {
  const { encodePng } = await import("../../lib/document-runtime/engines/png-encoder.ts")
  const { withDpi } = await import("../../lib/document-runtime/convert/image-dpi.ts")
  const png = withDpi(withDpi(await encodePng(2, 2, 3, new Uint8Array(12)), 72), 150)
  assert.equal(Buffer.from(png).toString("latin1").split("pHYs").length - 1, 1, "one pHYs chunk")
  assert.equal(declaredDpi(png), 150)
  const jpeg = new Uint8Array(await (await image("photo.jpg")).arrayBuffer())
  const marked = withDpi(jpeg, 300)
  assert.equal(declaredDpi(marked), 300)
  // A JPEG without JFIF gets one added right after the start marker.
  const bare = new Uint8Array([0xff, 0xd8, 0xff, 0xd9])
  assert.equal(declaredDpi(withDpi(bare, 220)), 220)
})
