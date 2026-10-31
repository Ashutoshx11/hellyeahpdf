import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { deflateSync } from "node:zlib"
import { test } from "node:test"
import { PDFDocument, PDFName, PDFNumber, PDFRawStream, type PDFRef } from "pdf-lib"

import { DocumentJobError, isPdfJobEvent, validatePdfJobRequest } from "../../lib/document-runtime/contracts.ts"
import { compressPdf, recompressImages, stripExif, unpredictPng, type DecodedImage, type ImageCodec } from "../../lib/document-runtime/engines/pdf-lib-compress.ts"
import { jpegOrientation } from "../../lib/document-runtime/engines/pdf-lib-images.ts"
import { executePdfJob } from "../../lib/document-runtime/operations/execute-pdf-job.ts"

const smallJpeg = () => readFile(new URL("../fixtures/images/photo.jpg", import.meta.url)).then((buffer) => new Uint8Array(buffer))

type Calls = Array<{ image: DecodedImage; width: number; height: number; quality: number }>

async function stubCodec(output?: Uint8Array): Promise<ImageCodec & { calls: Calls }> {
  const jpeg = output ?? await smallJpeg()
  const calls: Calls = []
  return {
    calls,
    async decodeJpeg() { return { width: 400, height: 300, rgba: new Uint8ClampedArray(400 * 300 * 4) } },
    async encodeJpeg(image, width, height, quality) { calls.push({ image, width, height, quality }); return jpeg },
  }
}

function noise(length: number, seed = 7) {
  const data = new Uint8Array(length)
  for (let index = 0; index < length; index += 1) { seed = (seed * 1103515245 + 12345) & 0x7fffffff; data[index] = seed >> 16 }
  return data
}

/** Adds an image XObject with exactly the given dictionary and stream bytes, drawn on its own page. */
function addImage(document: PDFDocument, entries: Record<string, unknown>, contents: Uint8Array): PDFRef {
  const dict = document.context.obj({ Type: "XObject", Subtype: "Image", ...entries })
  const ref = document.context.register(PDFRawStream.of(dict, contents))
  const page = document.addPage([300, 300])
  page.node.setXObject(PDFName.of("Im0"), ref)
  return ref
}

const streamAt = (document: PDFDocument, ref: PDFRef) => document.context.lookup(ref) as PDFRawStream
const dictNumber = (stream: PDFRawStream, key: string) => (stream.dict.lookup(PDFName.of(key)) as PDFNumber).asNumber()

test("Flate RGB images are decoded exactly and re-encoded as JPEG", async () => {
  const document = await PDFDocument.create()
  const pixels = noise(300 * 200 * 3)
  const ref = addImage(document, { Width: 300, Height: 200, BitsPerComponent: 8, ColorSpace: "DeviceRGB", Filter: "FlateDecode" }, deflateSync(pixels))
  const codec = await stubCodec()

  const stats = await recompressImages(document, "balanced", codec)
  assert.deepEqual(stats, { images: 1, recompressed: 1 })
  const [call] = codec.calls
  assert.deepEqual([call.width, call.height, call.quality], [300, 200, 0.75])
  assert.deepEqual([...call.image.rgba.subarray(0, 8)], [pixels[0], pixels[1], pixels[2], 255, pixels[3], pixels[4], pixels[5], 255])
  const replaced = streamAt(document, ref)
  assert.equal(replaced.dict.lookup(PDFName.of("Filter")), PDFName.of("DCTDecode"))
  assert.equal(replaced.dict.lookup(PDFName.of("ColorSpace")), PDFName.of("DeviceRGB"))
  assert.equal(replaced.dict.has(PDFName.of("DecodeParms")), false)
})

test("levels cap the longest side and lower quality, like BentoPDF's presets", async () => {
  for (const [level, expected] of [["balanced", [2500, 833, 0.75]], ["strong", [1500, 500, 0.5]]] as const) {
    const document = await PDFDocument.create()
    addImage(document, { Width: 3000, Height: 1000, BitsPerComponent: 8, ColorSpace: "DeviceGray", Filter: "FlateDecode" }, deflateSync(noise(3000 * 1000)))
    const codec = await stubCodec()
    await recompressImages(document, level, codec)
    assert.deepEqual([codec.calls[0].width, codec.calls[0].height, codec.calls[0].quality], expected)
  }
})

test("PNG predictors are reversed, including Sub, Up, Average and Paeth rows", () => {
  const width = 5, height = 4, colors = 3
  const original = noise(width * height * colors, 3)
  const rowBytes = width * colors
  const encoded = new Uint8Array((rowBytes + 1) * height)
  for (let row = 0; row < height; row += 1) {
    const filter = row + 1
    encoded[row * (rowBytes + 1)] = filter
    for (let index = 0; index < rowBytes; index += 1) {
      const at = row * rowBytes + index
      const left = index >= colors ? original[at - colors] : 0
      const up = row ? original[at - rowBytes] : 0
      const upLeft = row && index >= colors ? original[at - rowBytes - colors] : 0
      const estimate = left + up - upLeft
      const paeth = Math.abs(estimate - left) <= Math.abs(estimate - up) && Math.abs(estimate - left) <= Math.abs(estimate - upLeft) ? left
        : Math.abs(estimate - up) <= Math.abs(estimate - upLeft) ? up : upLeft
      const predicted = [0, left, up, (left + up) >> 1, paeth][filter]
      encoded[row * (rowBytes + 1) + 1 + index] = (original[at] - predicted) & 0xff
    }
  }
  assert.deepEqual(unpredictPng(encoded, width, height, colors), original)
  assert.equal(unpredictPng(encoded.subarray(0, 10), width, height, colors), null)
})

test("predicted Flate images go through the same exact decode", async () => {
  const document = await PDFDocument.create()
  const width = 100, height = 100
  const pixels = noise(width * height)
  const predicted = new Uint8Array((width + 1) * height)
  for (let row = 0; row < height; row += 1) predicted.set(pixels.subarray(row * width, (row + 1) * width), row * (width + 1) + 1)
  addImage(document, { Width: width, Height: height, BitsPerComponent: 8, ColorSpace: "DeviceGray", Filter: "FlateDecode", DecodeParms: { Predictor: 15, Colors: 1, Columns: width } }, deflateSync(predicted))
  const codec = await stubCodec()
  assert.equal((await recompressImages(document, "balanced", codec)).recompressed, 1)
  assert.deepEqual([...codec.calls[0].image.rgba.subarray(0, 4)], [pixels[0], pixels[0], pixels[0], 255])
})

test("JPEGs, masks, odd colour models and tiny images are handled conservatively", async () => {
  const document = await PDFDocument.create()
  const big = deflateSync(noise(200 * 200 * 4))
  const jpeg = addImage(document, { Width: 400, Height: 300, BitsPerComponent: 8, ColorSpace: "DeviceRGB", Filter: "DCTDecode" }, noise(60_000))
  const untouched = [
    addImage(document, { Width: 200, Height: 200, BitsPerComponent: 8, ColorSpace: "DeviceCMYK", Filter: "FlateDecode" }, big),
    addImage(document, { Width: 200, Height: 200, BitsPerComponent: 16, ColorSpace: "DeviceRGB", Filter: "FlateDecode" }, big),
    addImage(document, { Width: 200, Height: 200, BitsPerComponent: 1, ImageMask: true, Filter: "FlateDecode" }, big),
    addImage(document, { Width: 200, Height: 200, BitsPerComponent: 8, ColorSpace: "DeviceRGB", Filter: "FlateDecode", Decode: [1, 0, 1, 0, 1, 0] }, big),
    addImage(document, { Width: 40, Height: 40, BitsPerComponent: 8, ColorSpace: "DeviceRGB", Filter: "FlateDecode" }, deflateSync(noise(40 * 40 * 3))),
  ]
  const before = untouched.map((ref) => streamAt(document, ref).contents)
  const stats = await recompressImages(document, "strong", await stubCodec())
  assert.deepEqual(stats, { images: 6, recompressed: 1 })
  // Within the 1500 px cap, so the JPEG keeps its 400 × 300 size; only quality changes.
  assert.equal(streamAt(document, jpeg).dict.lookup(PDFName.of("Filter")), PDFName.of("DCTDecode"))
  assert.deepEqual([dictNumber(streamAt(document, jpeg), "Width"), dictNumber(streamAt(document, jpeg), "Height")], [400, 300])
  untouched.forEach((ref, index) => assert.equal(streamAt(document, ref).contents, before[index]))
})

test("a re-encode that isn't clearly smaller keeps the original image", async () => {
  const document = await PDFDocument.create()
  const contents = deflateSync(noise(200 * 200 * 3))
  const ref = addImage(document, { Width: 200, Height: 200, BitsPerComponent: 8, ColorSpace: "DeviceRGB", Filter: "FlateDecode" }, contents)
  const stats = await recompressImages(document, "balanced", await stubCodec(noise(contents.length)))
  assert.equal(stats.recompressed, 0)
  assert.equal(streamAt(document, ref).contents, contents)
})

test("the compressed PDF is never larger than the original and keeps every page", async () => {
  const document = await PDFDocument.create()
  addImage(document, { Width: 600, Height: 400, BitsPerComponent: 8, ColorSpace: "DeviceRGB", Filter: "FlateDecode" }, deflateSync(noise(600 * 400 * 3)))
  document.addPage()
  const file = new File([new Uint8Array(await document.save())], "scan.pdf", { type: "application/pdf" })

  const result = await compressPdf({ id: "A", file }, "balanced", () => {}, await stubCodec())
  assert.equal(result.fileName, "scan-compressed.pdf")
  assert.deepEqual(result.compression, { images: 1, recompressed: 1 })
  assert.ok(result.blob.size < file.size / 10)
  assert.equal((await PDFDocument.load(await result.blob.arrayBuffer())).getPageCount(), 2)

  // With nothing to gain, the original bytes come back rather than a re-saved, larger copy.
  const original = await compressPdf({ id: "B", file: result.blob instanceof File ? result.blob : new File([result.blob], "again.pdf") }, "lossless", () => {}, null)
  assert.ok(original.blob.size <= result.blob.size)
})

test("lossless needs no image codec; image levels report when the browser can't re-encode", async () => {
  const document = await PDFDocument.create()
  document.addPage()
  const file = new File([new Uint8Array(await document.save())], "plain.pdf", { type: "application/pdf" })
  const request = (level?: string) => ({ version: 1, jobId: "J", sessionId: "S", revision: 0, operation: "pdf.optimize", ...(level ? { level } : {}), sources: [{ id: "A", file }] })

  const lossless = await executePdfJob(request(), () => {})
  assert.ok("artifact" in lossless && lossless.artifact.blob.size <= file.size)
  await assert.rejects(executePdfJob(request("balanced"), () => {}), (error: unknown) => error instanceof DocumentJobError && error.code === "WORKER_UNAVAILABLE")
  assert.throws(() => validatePdfJobRequest(request("extreme")), /compression level/)
})

test("EXIF is stripped before decoding so PDF JPEGs aren't rotated by the browser", async () => {
  const rotated = new Uint8Array(await readFile(new URL("../fixtures/images/rotated-6.jpg", import.meta.url)))
  assert.equal(jpegOrientation(rotated), 6)
  const stripped = stripExif(rotated)
  assert.equal(jpegOrientation(stripped), 1)
  assert.ok(stripped.length < rotated.length)
  assert.deepEqual(stripped.subarray(-2), rotated.subarray(-2))
})

test("every progress event is valid, including for a PDF with no images", async () => {
  const document = await PDFDocument.create()
  document.addPage().drawText("Text only")
  const file = new File([new Uint8Array(await document.save())], "text.pdf", { type: "application/pdf" })
  const events: unknown[] = []
  const progress = (stage: string, completed?: number, total?: number) => events.push({ jobId: "J", sessionId: "S", revision: 0, kind: "progress", stage, completed, total })
  const result = await compressPdf({ id: "A", file }, "balanced", progress as never, await stubCodec())
  assert.deepEqual(result.compression, { images: 0, recompressed: 0 })
  assert.ok(events.length > 0 && events.every(isPdfJobEvent), JSON.stringify(events))
})
