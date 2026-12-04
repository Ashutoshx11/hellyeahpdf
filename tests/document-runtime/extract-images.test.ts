import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { test } from "node:test"
import { deflateSync, inflateSync } from "node:zlib"
import JSZip from "jszip"
import { PDFDocument, PDFHexString, PDFName, PDFRawStream } from "pdf-lib"

import { DocumentJobError, validatePdfJobRequest } from "../../lib/document-runtime/contracts.ts"
import { encodePng } from "../../lib/document-runtime/engines/png-encoder.ts"
import { executePdfJob } from "../../lib/document-runtime/operations/execute-pdf-job.ts"

const fixture = (name: string) => readFile(new URL(`../fixtures/images/${name}`, import.meta.url))

/** Width, height, colour type and the decompressed scanlines of a PNG. */
function readPng(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  assert.deepEqual([...bytes.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  let offset = 8
  const idat: Uint8Array[] = []
  let header = { width: 0, height: 0, colorType: -1 }
  while (offset < bytes.length) {
    const length = view.getUint32(offset)
    const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8))
    const data = bytes.subarray(offset + 8, offset + 8 + length)
    if (type === "IHDR") header = { width: view.getUint32(offset + 8), height: view.getUint32(offset + 12), colorType: bytes[offset + 17] }
    if (type === "IDAT") idat.push(data)
    offset += 12 + length
  }
  return { ...header, scanlines: new Uint8Array(inflateSync(Buffer.concat(idat))) }
}

test("the PNG encoder writes exact pixels for every channel layout", async () => {
  const rgba = new Uint8Array([255, 0, 0, 255, 0, 255, 0, 128, 0, 0, 255, 0, 9, 9, 9, 9])
  const png = readPng(await encodePng(2, 2, 4, rgba))
  assert.deepEqual([png.width, png.height, png.colorType], [2, 2, 6])
  assert.deepEqual([...png.scanlines], [0, ...rgba.subarray(0, 8), 0, ...rgba.subarray(8)])
  assert.equal(readPng(await encodePng(3, 1, 1, new Uint8Array([1, 2, 3]))).colorType, 0)
  assert.equal(readPng(await encodePng(1, 1, 3, new Uint8Array([1, 2, 3]))).colorType, 2)
  await assert.rejects(encodePng(4, 4, 3, new Uint8Array(3)), /Not enough pixel data/)
})

async function picturesPdf() {
  const document = await PDFDocument.create()
  const photo = await document.embedJpg(await fixture("photo.jpg"))
  const logo = await document.embedPng(await fixture("logo.png"))
  const { context } = document
  const raw = (entries: Record<string, unknown>, data: Uint8Array) => context.register(PDFRawStream.of(context.obj({ Type: "XObject", Subtype: "Image", BitsPerComponent: 8, Filter: "FlateDecode", ...entries }), deflateSync(data)))

  const first = document.addPage([300, 300])
  first.drawImage(photo, { x: 0, y: 0, width: 60, height: 40 })
  first.node.setXObject(PDFName.of("Icon"), raw({ Width: 10, Height: 10, ColorSpace: "DeviceGray" }, new Uint8Array(100)))
  first.node.setXObject(PDFName.of("Cmyk"), raw({ Width: 40, Height: 40, ColorSpace: "DeviceCMYK" }, new Uint8Array(40 * 40 * 4)))

  const second = document.addPage([300, 300])
  second.drawImage(photo, { x: 0, y: 0, width: 60, height: 40 })
  second.drawImage(logo, { x: 100, y: 0, width: 30, height: 50 })
  // A 40×40 palette image: index 0 = red, 1 = blue, alternating.
  const indices = new Uint8Array(40 * 40).map((_, index) => index % 2)
  second.node.setXObject(PDFName.of("Pal"), raw({ Width: 40, Height: 40, ColorSpace: [PDFName.of("Indexed"), PDFName.of("DeviceRGB"), 1, PDFHexString.of("FF00000000FF")] }, indices))
  // A 40×40 RGB image with a real soft mask (alpha 128 everywhere).
  const mask = raw({ Width: 40, Height: 40, ColorSpace: "DeviceGray" }, new Uint8Array(40 * 40).fill(128))
  second.node.setXObject(PDFName.of("Faded"), raw({ Width: 40, Height: 40, ColorSpace: "DeviceRGB", SMask: mask }, new Uint8Array(40 * 40 * 3).fill(60)))
  // An image wrapped inside a form XObject.
  const nested = raw({ Width: 40, Height: 40, ColorSpace: "DeviceGray" }, new Uint8Array(40 * 40).fill(200))
  const form = context.register(PDFRawStream.of(context.obj({ Type: "XObject", Subtype: "Form", BBox: [0, 0, 10, 10], Resources: { XObject: { Inner: nested } } }), new Uint8Array()))
  second.node.setXObject(PDFName.of("Form"), form)
  return new File([new Uint8Array(await document.save())], "brochure.pdf", { type: "application/pdf" })
}

test("pictures are saved once each, JPEGs byte-for-byte, others as exact PNGs", async () => {
  const file = await picturesPdf()
  const result = await executePdfJob({ version: 1, jobId: "J", sessionId: "S", revision: 0, operation: "pdf.extract-images", minimumSize: 20, sources: [{ id: "A", file }] }, () => {})
  assert.ok(result.operation === "pdf.extract-images" && "fileCount" in result.artifact)
  assert.equal(result.artifact.fileName, "brochure-images.zip")
  assert.equal(result.artifact.skipped, 1, "the CMYK image is reported, not converted lossily")

  const zip = await JSZip.loadAsync(await result.artifact.blob.arrayBuffer())
  const names = Object.keys(zip.files)
  assert.deepEqual(names.sort(), ["brochure-page-1-image-1.jpg", "brochure-page-2-image-1.png", "brochure-page-2-image-2.png", "brochure-page-2-image-3.png", "brochure-page-2-image-4.png"])
  assert.equal(result.artifact.fileCount, 5)

  const jpg = await zip.files["brochure-page-1-image-1.jpg"].async("uint8array")
  assert.deepEqual(Buffer.from(jpg), await fixture("photo.jpg"))

  const pngs = await Promise.all(names.filter((name) => name.endsWith(".png")).sort().map(async (name) => readPng(await zip.files[name].async("uint8array"))))
  // The logo PNG is fully opaque, so pdf-lib stored it without a mask and it comes back as plain RGB.
  assert.equal(pngs.find((png) => png.width === 30)!.colorType, 2)
  const faded = pngs.find((png) => png.colorType === 6)!
  assert.deepEqual([...faded.scanlines.subarray(0, 5)], [0, 60, 60, 60, 128], "the soft mask becomes the alpha channel")
  const palette = pngs.find((png) => png.width === 40 && png.colorType === 2)!
  assert.deepEqual([...palette.scanlines.subarray(0, 7)], [0, 255, 0, 0, 0, 0, 255], "palette indices become real colours")
  const nested = pngs.find((png) => png.colorType === 0)!
  assert.equal(nested.scanlines[1], 200, "images inside form XObjects are found too")
})

test("a PDF with no pictures explains what to use instead", async () => {
  const document = await PDFDocument.create()
  document.addPage()
  const file = new File([new Uint8Array(await document.save())], "text.pdf", { type: "application/pdf" })
  await assert.rejects(executePdfJob({ version: 1, jobId: "J", sessionId: "S", revision: 0, operation: "pdf.extract-images", minimumSize: 0, sources: [{ id: "A", file }] }, () => {}),
    (error: unknown) => error instanceof DocumentJobError && /No pictures were found.*PDF to Images/.test(error.message))
  assert.throws(() => validatePdfJobRequest({ version: 1, jobId: "J", sessionId: "S", revision: 0, operation: "pdf.extract-images", minimumSize: -1, sources: [{ id: "A", file }] }), /minimum image size/)
})

test("1-bit scans and 4-bit palette images are saved as exact PNGs, honouring an inverted Decode", async () => {
  const document = await PDFDocument.create()
  const { context } = document
  const raw = (entries: Record<string, unknown>, data: Uint8Array) => context.register(PDFRawStream.of(context.obj({ Type: "XObject", Subtype: "Image", Filter: "FlateDecode", ...entries }), deflateSync(data)))
  const page = document.addPage([300, 300])
  // 1-bit, 20 wide: rows padded to 3 bytes. Pattern 1010… → white, black, white…
  page.node.setXObject(PDFName.of("Bits"), raw({ Width: 20, Height: 20, ColorSpace: "DeviceGray", BitsPerComponent: 1 }, new Uint8Array(3 * 20).fill(0xaa)))
  page.node.setXObject(PDFName.of("Inverted"), raw({ Width: 24, Height: 24, ColorSpace: "DeviceGray", BitsPerComponent: 1, Decode: [1, 0] }, new Uint8Array(3 * 24).fill(0xf0)))
  // 4-bit palette: index 1 = green, 2 = blue.
  page.node.setXObject(PDFName.of("Pal4"), raw({ Width: 22, Height: 22, BitsPerComponent: 4, ColorSpace: [PDFName.of("Indexed"), PDFName.of("DeviceRGB"), 2, PDFHexString.of("00000000FF000000FF")] }, new Uint8Array(11 * 22).fill(0x12)))
  const file = new File([new Uint8Array(await document.save())], "scan.pdf", { type: "application/pdf" })
  const result = await executePdfJob({ version: 1, jobId: "J", sessionId: "S", revision: 0, operation: "pdf.extract-images", minimumSize: 10, sources: [{ id: "A", file }] }, () => {})
  assert.ok(result.operation === "pdf.extract-images" && "fileCount" in result.artifact)
  assert.equal(result.artifact.skipped, 0)
  const zip = await JSZip.loadAsync(await result.artifact.blob.arrayBuffer())
  const pngs = await Promise.all(Object.keys(zip.files).sort().map(async (name) => readPng(await zip.files[name].async("uint8array"))))
  const bits = pngs.find((png) => png.width === 20)!
  assert.deepEqual([bits.colorType, ...bits.scanlines.subarray(1, 5)], [0, 255, 0, 255, 0])
  const inverted = pngs.find((png) => png.width === 24)!
  assert.deepEqual([...inverted.scanlines.subarray(1, 9)], [0, 0, 0, 0, 255, 255, 255, 255], "Decode [1 0] turns set bits black")
  const pal = pngs.find((png) => png.width === 22)!
  assert.deepEqual([pal.colorType, ...pal.scanlines.subarray(1, 7)], [2, 0, 255, 0, 0, 0, 255])
})
