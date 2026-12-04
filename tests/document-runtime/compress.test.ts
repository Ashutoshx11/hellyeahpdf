import assert from "node:assert/strict"
import { randomBytes } from "node:crypto"
import { readFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { dirname } from "node:path"
import { deflateSync } from "node:zlib"
import { test } from "node:test"
import { PDFDocument, PDFName, PDFNumber, PDFRawStream, StandardFonts, type PDFRef } from "pdf-lib"

import { DocumentJobError, isPdfJobEvent, validatePdfJobRequest } from "../../lib/document-runtime/contracts.ts"
import { COMPRESSION_PRESETS, LADDER, compressPdf, fitToBytes, measureImages, stripExif, unpredictPng, type DecodedImage, type ImageCodec, type ImageLadder } from "../../lib/document-runtime/engines/pdf-lib-compress.ts"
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

/** What a fixed level does: one preset rung, applied. */
const recompressImages = async (document: PDFDocument, level: keyof typeof COMPRESSION_PRESETS, codec: ImageCodec) => (await measureImages(document, [COMPRESSION_PRESETS[level]], codec)).apply(1)
const dictNumber = (stream: PDFRawStream, key: string) => (stream.dict.lookup(PDFName.of(key)) as PDFNumber).asNumber()

test("Flate RGB images are decoded exactly and re-encoded as JPEG", async () => {
  const document = await PDFDocument.create()
  const pixels = noise(300 * 200 * 3)
  const ref = addImage(document, { Width: 300, Height: 200, BitsPerComponent: 8, ColorSpace: "DeviceRGB", Filter: "FlateDecode" }, deflateSync(pixels))
  const codec = await stubCodec()

  const stats = await recompressImages(document, "balanced", codec)
  assert.deepEqual(stats, { images: 1, recompressed: 1, ...COMPRESSION_PRESETS.balanced })
  const [call] = codec.calls
  assert.deepEqual([call.width, call.height, call.quality], [300, 200, COMPRESSION_PRESETS.balanced.quality])
  assert.deepEqual([...call.image.rgba.subarray(0, 8)], [pixels[0], pixels[1], pixels[2], 255, pixels[3], pixels[4], pixels[5], 255])
  const replaced = streamAt(document, ref)
  assert.equal(replaced.dict.lookup(PDFName.of("Filter")), PDFName.of("DCTDecode"))
  assert.equal(replaced.dict.lookup(PDFName.of("ColorSpace")), PDFName.of("DeviceRGB"))
  assert.equal(replaced.dict.has(PDFName.of("DecodeParms")), false)
})

test("levels cap the longest side and lower quality, like BentoPDF's presets", async () => {
  for (const level of ["balanced", "strong"] as const) {
    const { quality, maxDimension } = COMPRESSION_PRESETS[level]
    const document = await PDFDocument.create()
    addImage(document, { Width: 3000, Height: 1000, BitsPerComponent: 8, ColorSpace: "DeviceGray", Filter: "FlateDecode" }, deflateSync(noise(3000 * 1000)))
    const codec = await stubCodec()
    await recompressImages(document, level, codec)
    assert.deepEqual(codec.calls.map((call) => [call.width, call.height, call.quality]), [[maxDimension, Math.round(maxDimension / 3), quality]])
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
  assert.deepEqual(stats, { images: 6, recompressed: 1, ...COMPRESSION_PRESETS.strong })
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
  assert.deepEqual(result.compression, { images: 1, recompressed: 1, ...COMPRESSION_PRESETS.balanced })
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

/** Encoded size depends only on pixel count and quality, so every rung's bytes are predictable. */
function sizedCodec(bytesPerPixel = 0.1): ImageCodec & { calls: Calls } {
  const calls: Calls = []
  return {
    calls,
    async decodeJpeg() { throw new Error("no JPEGs here") },
    async encodeJpeg(image, width, height, quality) {
      calls.push({ image, width, height, quality })
      return new Uint8Array(Math.round(width * height * quality * bytesPerPixel))
    },
  }
}

async function scanDocument(width: number, height: number) {
  const document = await PDFDocument.create()
  // Random pixels don't compress, so the image stream is as big as a real scan's.
  const ref = addImage(document, { Width: width, Height: height, BitsPerComponent: 8, ColorSpace: "DeviceGray", Filter: "FlateDecode" }, deflateSync(randomBytes(width * height)))
  document.addPage().drawText("Invoice 0042")
  return { document, ref }
}

function fakeLadder(sizes: number[]) {
  const state = { step: -1, renders: [] as number[] }
  const ladder: ImageLadder = { steps: sizes.length - 1, apply(step) { state.step = step; return { images: 1, recompressed: step ? 1 : 0 } } }
  const render = async () => { state.renders.push(state.step); return new Uint8Array(sizes[state.step]) }
  return { ladder, render, state }
}

test("fitToBytes picks the mildest step that fits and leaves the ladder there", async () => {
  const { ladder, render, state } = fakeLadder([1000, 800, 600, 400, 200, 100])
  const fit = await fitToBytes(ladder, 500, render)
  assert.deepEqual([fit.step, fit.fits, fit.bytes.byteLength, state.step], [3, true, 400, 3])
  assert.deepEqual(state.renders, [0, 5, 2, 3])
})

test("fitToBytes returns the floor when nothing fits, and the original when it already fits", async () => {
  const tooSmall = fakeLadder([1000, 800, 600, 400, 200, 100])
  const floor = await fitToBytes(tooSmall.ladder, 50, tooSmall.render)
  assert.deepEqual([floor.step, floor.fits, floor.bytes.byteLength, tooSmall.state.step], [5, false, 100, 5])

  const roomy = fakeLadder([1000, 800, 600, 400, 200, 100])
  const original = await fitToBytes(roomy.ladder, 5000, roomy.render)
  assert.deepEqual([original.step, original.fits, original.bytes.byteLength, roomy.state.renders], [0, true, 1000, [0]])
})

test("fitToBytes on a real document: every milder step is over the target", async () => {
  const { document } = await scanDocument(2000, 1500)
  const ladder = await measureImages(document, LADDER, sizedCodec())
  const save = () => document.save({ useObjectStreams: true })
  const sizes: number[] = []
  for (let step = 0; step <= ladder.steps; step += 1) { ladder.apply(step); sizes.push((await save()).byteLength) }
  const maxBytes = Math.floor((sizes[2] + sizes[3]) / 2)

  const fit = await fitToBytes(ladder, maxBytes, save)
  assert.equal(fit.step, 3)
  assert.equal(fit.bytes.byteLength, sizes[3])
  assert.ok(sizes.slice(0, 3).every((size) => size > maxBytes), JSON.stringify(sizes))
  assert.equal((await save()).byteLength, sizes[3], "the document is left at the returned step")
})

test("measured bytes never increase from one step to the next", async () => {
  const { document, ref } = await scanDocument(2000, 1500)
  const codec = sizedCodec()
  // The third rung comes out bigger than the second; it must reuse the second rung's bytes instead.
  const bloated = { ...codec, async encodeJpeg(image: DecodedImage, width: number, height: number, quality: number) {
    return quality === LADDER[2].quality ? new Uint8Array(1_000_000) : codec.encodeJpeg(image, width, height, quality)
  } }
  const ladder = await measureImages(document, LADDER, bloated)
  const lengths = Array.from({ length: ladder.steps + 1 }, (_, step) => { ladder.apply(step); return streamAt(document, ref).contents.length })
  assert.equal(lengths[3], lengths[2])
  assert.ok(lengths.every((length, step) => step === 0 || length <= lengths[step - 1]), JSON.stringify(lengths))
  assert.ok(lengths[ladder.steps] < lengths[1])
})

test("apply is idempotent and order-free", async () => {
  const { document } = await scanDocument(1600, 1200)
  const ladder = await measureImages(document, LADDER, sizedCodec())
  const saveAt = async (step: number) => { ladder.apply(step); return document.save({ useObjectStreams: true }) }
  const first = await saveAt(3)
  await saveAt(1)
  assert.deepEqual(await saveAt(3), first)
  assert.notDeepEqual(await saveAt(1), first)
})

test("an image that fails to decode stays original at every step; nothing is upscaled", async () => {
  const document = await PDFDocument.create()
  const jpegBytes = noise(60_000)
  const jpeg = addImage(document, { Width: 400, Height: 300, BitsPerComponent: 8, ColorSpace: "DeviceRGB", Filter: "DCTDecode" }, jpegBytes)
  const small = addImage(document, { Width: 300, Height: 200, BitsPerComponent: 8, ColorSpace: "DeviceRGB", Filter: "FlateDecode" }, deflateSync(noise(300 * 200 * 3)))
  const codec = sizedCodec()
  const ladder = await measureImages(document, LADDER, codec)
  for (let step = 0; step <= ladder.steps; step += 1) {
    const stats = ladder.apply(step)
    assert.equal(streamAt(document, jpeg).contents, jpegBytes)
    assert.equal(stats.recompressed, step ? 1 : 0)
  }
  assert.deepEqual([...new Set(codec.calls.map((call) => `${call.width}x${call.height}`))], ["300x200"])
  ladder.apply(ladder.steps)
  assert.deepEqual([dictNumber(streamAt(document, small), "Width"), dictNumber(streamAt(document, small), "Height")], [300, 200])
})

test("a reachable target fits and says which rung was used", async () => {
  const { document } = await scanDocument(2000, 1500)
  const file = new File([new Uint8Array(await document.save())], "scan.pdf", { type: "application/pdf" })
  const maxBytes = 1_000_000

  const result = await compressPdf({ id: "A", file }, { maxBytes }, () => {}, sizedCodec())
  assert.ok(result.blob.size <= maxBytes, `${result.blob.size}`)
  assert.deepEqual(result.compression, { images: 1, recompressed: 1, ...LADDER[0], target: { maxBytes, fits: true } })
  assert.equal((await PDFDocument.load(await result.blob.arrayBuffer())).getPageCount(), 2)
})

test("an impossible target returns the smallest readable file and says it doesn't fit", async () => {
  const { document } = await scanDocument(2000, 1500)
  const file = new File([new Uint8Array(await document.save())], "scan.pdf", { type: "application/pdf" })

  const result = await compressPdf({ id: "A", file }, { maxBytes: 10_000 }, () => {}, sizedCodec())
  assert.ok(result.blob.size > 10_000 && result.blob.size < file.size / 10, `${result.blob.size}`)
  assert.deepEqual(result.compression, { images: 1, recompressed: 1, ...LADDER[LADDER.length - 1], target: { maxBytes: 10_000, fits: false } })

  const textOnly = await PDFDocument.create()
  textOnly.addPage().drawText("Nothing to shrink")
  const plain = new File([new Uint8Array(await textOnly.save({ useObjectStreams: true }))], "plain.pdf", { type: "application/pdf" })
  const unchanged = await compressPdf({ id: "B", file: plain }, { maxBytes: 10_000 }, () => {}, sizedCodec())
  assert.ok(unchanged.blob.size <= plain.size)
  assert.deepEqual(unchanged.compression, { images: 0, recompressed: 0, target: { maxBytes: 10_000, fits: unchanged.blob.size <= 10_000 } })
})

test("target progress and results satisfy the worker contract", async () => {
  const { document } = await scanDocument(1600, 1200)
  const file = new File([new Uint8Array(await document.save())], "scan.pdf", { type: "application/pdf" })
  const identity = { jobId: "J", sessionId: "S", revision: 0 }
  const events: unknown[] = []
  const progress = (stage: string, completed?: number, total?: number) => events.push({ ...identity, kind: "progress", stage, completed, total })
  const artifact = await compressPdf({ id: "A", file }, { maxBytes: 200_000 }, progress as never, sizedCodec())
  assert.ok(events.length > 0 && events.every(isPdfJobEvent), JSON.stringify(events))
  const complete = { ...identity, kind: "complete", operation: "pdf.optimize" }
  assert.equal(isPdfJobEvent({ ...complete, artifact }), true)
  assert.equal(isPdfJobEvent({ ...complete, artifact: { ...artifact, compression: { ...artifact.compression, target: { maxBytes: 200_000, fits: "yes" } } } }), false)
  assert.equal(isPdfJobEvent({ ...complete, artifact: { ...artifact, compression: { ...artifact.compression, quality: 85 } } }), false)
})

test("size targets are validated, and need a browser that can re-encode", async () => {
  const document = await PDFDocument.create()
  document.addPage()
  const file = new File([new Uint8Array(await document.save())], "plain.pdf", { type: "application/pdf" })
  const request = (level: unknown) => ({ version: 1, jobId: "J", sessionId: "S", revision: 0, operation: "pdf.optimize", level, sources: [{ id: "A", file }] })

  assert.doesNotThrow(() => validatePdfJobRequest(request({ maxBytes: 5 * 1024 * 1024 })))
  for (const level of [{ maxBytes: 5 }, {}, { maxBytes: -1 }, { maxBytes: Number.NaN }, { maxBytes: 1.5e6 + 0.5 }]) {
    assert.throws(() => validatePdfJobRequest(request(level)), /target size of at least 0\.01 MB/, JSON.stringify(level))
  }
  assert.throws(() => validatePdfJobRequest(request("small")), /compression level/)
  await assert.rejects(executePdfJob(request({ maxBytes: 1_000_000 }), () => {}),
    (error: unknown) => error instanceof DocumentJobError && error.code === "WORKER_UNAVAILABLE" && /target size/.test(error.message))
})

test("soft masks keep their exact bytes, so transparent pictures keep their see-through parts", async () => {
  const document = await PDFDocument.create()
  const mask = document.context.register(PDFRawStream.of(document.context.obj({ Type: "XObject", Subtype: "Image", Width: 300, Height: 200, BitsPerComponent: 8, ColorSpace: "DeviceGray", Filter: "FlateDecode" }), deflateSync(noise(300 * 200, 3))))
  const photo = addImage(document, { Width: 300, Height: 200, BitsPerComponent: 8, ColorSpace: "DeviceRGB", Filter: "FlateDecode", SMask: mask }, deflateSync(noise(300 * 200 * 3)))
  const before = streamAt(document, mask).contents
  const stats = await recompressImages(document, "strong", await stubCodec())
  assert.deepEqual([stats.images, stats.recompressed], [2, 1])
  assert.equal(streamAt(document, mask).contents, before)
  assert.equal(streamAt(document, mask).dict.lookup(PDFName.of("ColorSpace")), PDFName.of("DeviceGray"))
  assert.equal(streamAt(document, photo).dict.get(PDFName.of("SMask")), mask, "the re-encoded picture still points at its mask")
})

test("lossless drops unused objects, stores repeated streams once and compresses uncompressed ones", async () => {
  const document = await PDFDocument.create()
  const logo = deflateSync(noise(120 * 120 * 3, 11))
  const text = `BT /F1 12 Tf 10 200 Td (${"Quarterly figures ".repeat(40)}) Tj ET\n`.repeat(20)
  for (let index = 0; index < 4; index += 1) {
    // Each page has its own copy of the same logo, as merged files do.
    addImage(document, { Width: 120, Height: 120, BitsPerComponent: 8, ColorSpace: "DeviceRGB", Filter: "FlateDecode" }, logo)
  }
  const font = await document.embedFont(StandardFonts.Helvetica)
  document.getPages().forEach((page) => {
    page.node.setFontDictionary(PDFName.of("F1"), font.ref)
    const raw = document.context.register(PDFRawStream.of(document.context.obj({}), new TextEncoder().encode(`q 120 0 0 120 0 0 cm /Im0 Do Q\n${text}`)))
    page.node.set(PDFName.of("Contents"), raw)
  })
  document.context.register(PDFRawStream.of(document.context.obj({}), noise(50_000)))
  const file = new File([new Uint8Array(await document.save({ useObjectStreams: false }))], "merged.pdf", { type: "application/pdf" })

  const result = await compressPdf({ id: "A", file }, "lossless", () => {}, null)
  const output = await PDFDocument.load(await result.blob.arrayBuffer())
  const streams = output.context.enumerateIndirectObjects().filter(([, object]) => object instanceof PDFRawStream) as Array<[PDFRef, PDFRawStream]>
  assert.equal(streams.filter(([, stream]) => stream.dict.lookup(PDFName.of("Subtype")) === PDFName.of("Image")).length, 1, "one logo for four pages")
  assert.ok(streams.every(([, stream]) => stream.dict.has(PDFName.of("Filter"))), "every stream is compressed")
  assert.ok(result.blob.size < file.size * 0.3, `${result.blob.size} should be well under ${file.size}`)
  assert.equal(output.getPageCount(), 4)
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs")
  const fonts = `${dirname(createRequire(import.meta.url).resolve("pdfjs-dist/package.json"))}/standard_fonts/`
  const loading = getDocument({ data: new Uint8Array(await result.blob.arrayBuffer()), standardFontDataUrl: fonts })
  const pdf = await loading.promise
  for (let number = 1; number <= 4; number += 1) {
    const content = await (await pdf.getPage(number)).getTextContent()
    assert.match(content.items.map((item) => ("str" in item ? item.str : "")).join(""), /Quarterly figures/)
  }
  await loading.destroy()
})
