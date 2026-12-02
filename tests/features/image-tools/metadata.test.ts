import assert from "node:assert/strict"
import { test } from "node:test"

import { describeMetadata, inspectMetadata, MetadataError, readTiff, stripMetadata } from "../../../features/image-tools/model/metadata.ts"
import {
  commentSegment, concat, exifSegment, exifTiff, iccSegment, insertJpegSegments, PNG_SIGNATURE, pngChunk, pngMetadataChunks, riff, riffChunk,
  syntheticJpeg, vp8x, webpChunks, XMP,
} from "./fixtures.ts"

const text = (value: string) => new TextEncoder().encode(value)
const contains = (haystack: Uint8Array, needle: string) => Buffer.from(haystack).includes(Buffer.from(needle))

test("EXIF reveals GPS, camera, serial number, dates and orientation", () => {
  const info = readTiff(exifTiff({ orientation: 6, thumbnail: true }))
  assert.equal(info.orientation, 6)
  for (const kind of ["gps", "camera", "serial", "date", "exif", "thumbnail"] as const) assert.ok(info.kinds.has(kind), kind)
  const plain = readTiff(exifTiff({ gps: false, camera: false, serial: false }))
  assert.ok(!plain.kinds.has("gps") && !plain.kinds.has("camera") && !plain.kinds.has("serial"))
  assert.equal(plain.orientation, 1)
})

test("damaged EXIF doesn't throw and keeps what it could read", () => {
  const tiff = exifTiff()
  assert.doesNotThrow(() => readTiff(tiff.subarray(0, 30)))
  assert.equal(readTiff(text("not a tiff at all")).kinds.size, 0)
})

test("JPEG: EXIF, XMP, IPTC, comments and trailing data go; JFIF, ICC, Adobe and the image stay byte-identical", () => {
  const { bytes, image, jfif, icc, adobe } = syntheticJpeg()
  const before = inspectMetadata(bytes)
  assert.equal(before.format, "jpeg")
  assert.ok(before.colorProfile)
  for (const kind of ["gps", "camera", "serial", "date", "software", "comment", "exif", "xmp", "iptc", "extra"] as const) assert.ok(before.found.includes(kind), kind)
  assert.equal(before.found[0], "gps", "most revealing first")

  const { bytes: clean, before: reported } = stripMetadata(bytes)
  assert.deepEqual(reported, before)
  assert.deepEqual(clean, concat(new Uint8Array([0xff, 0xd8]), jfif, icc, adobe, image))
  assert.ok(!contains(clean, "Exif") && !contains(clean, "Phonemaker") && !contains(clean, "xap/1.0") && !contains(clean, "Photoshop") && !contains(clean, "Shot at home"))
  const after = inspectMetadata(clean)
  assert.deepEqual(after.found, [])
  assert.ok(after.colorProfile)
  // Already clean: stripping again changes nothing.
  assert.deepEqual(stripMetadata(clean).bytes, clean)
})

test("JPEG orientation is read so the caller can bake it in", () => {
  const { bytes } = syntheticJpeg(exifTiff({ orientation: 8 }))
  assert.equal(inspectMetadata(bytes).orientation, 8)
  assert.equal(inspectMetadata(syntheticJpeg(exifTiff({ orientation: 1 })).bytes).orientation, 1)
})

test("JPEG markers inside the scan don't end it early, and fill bytes before markers are handled", () => {
  const { bytes, image } = syntheticJpeg()
  const imageEnd = Buffer.from(bytes).indexOf(Buffer.from(image)) + image.length
  // FF FF FF D9: fill bytes before the end-of-image marker, and no trailing data.
  const padded = concat(bytes.subarray(0, imageEnd - 2), new Uint8Array([0xff, 0xff, 0xff, 0xd9]))
  const clean = stripMetadata(padded).bytes
  assert.ok(!contains(clean, "Exif") && !contains(clean, "Phonemaker"))
  assert.deepEqual(clean.subarray(-4), new Uint8Array([0xff, 0xff, 0xff, 0xd9]))
  assert.ok(!inspectMetadata(padded).found.includes("extra"))
})

test("a JPEG cut short is rejected rather than half-written", () => {
  const { bytes } = syntheticJpeg()
  assert.throws(() => stripMetadata(bytes.subarray(0, 40)), MetadataError)
})

test("metadata added to a JPEG after APP0 is found and removed", () => {
  const { bytes: base } = syntheticJpeg(exifTiff({ gps: false, camera: false, serial: false }))
  const clean = stripMetadata(base).bytes
  const tagged = insertJpegSegments(clean, [exifSegment(exifTiff()), commentSegment("secret")])
  assert.ok(inspectMetadata(tagged).found.includes("gps"))
  assert.deepEqual(stripMetadata(tagged).bytes, clean)
})

test("PNG: text, XMP, EXIF and time chunks go; image chunks and the colour profile stay", () => {
  const ihdr = pngChunk("IHDR", new Uint8Array([0, 0, 0, 4, 0, 0, 0, 3, 8, 6, 0, 0, 0]))
  const iccp = pngChunk("iCCP", concat(text("sRGB"), new Uint8Array([0, 0, 1, 2, 3])))
  const idat = pngChunk("IDAT", new Uint8Array([1, 2, 3, 4, 5]))
  const iend = pngChunk("IEND", new Uint8Array())
  const bytes = concat(PNG_SIGNATURE, ihdr, iccp, ...pngMetadataChunks(), idat, iend, text("trailing"))
  const before = inspectMetadata(bytes)
  assert.equal(before.format, "png")
  assert.ok(before.colorProfile)
  for (const kind of ["gps", "camera", "author", "software", "comment", "xmp", "exif", "time", "extra"] as const) assert.ok(before.found.includes(kind), kind)
  const clean = stripMetadata(bytes).bytes
  assert.deepEqual(clean, concat(PNG_SIGNATURE, ihdr, iccp, idat, iend))
  assert.deepEqual(inspectMetadata(clean).found, [])
})

test("PNG without IEND is rejected", () => {
  const bytes = concat(PNG_SIGNATURE, pngChunk("IHDR", new Uint8Array(13)), pngChunk("tEXt", text("a\0b")))
  assert.throws(() => stripMetadata(bytes), MetadataError)
})

test("WebP: EXIF and XMP chunks go, VP8X flags are cleared and the RIFF size is fixed", () => {
  const vp8 = riffChunk("VP8 ", new Uint8Array([9, 8, 7, 6, 5])) // odd size: padded
  const iccp = riffChunk("ICCP", new Uint8Array([1, 2, 3, 4]))
  const flags = 0x20 | 0x10 | 0x08 | 0x04 // ICC, alpha, EXIF, XMP
  const bytes = riff([vp8x(flags, 640, 480), iccp, vp8, riffChunk("EXIF", concat(text("Exif\0\0"), exifTiff({ orientation: 3 }))), riffChunk("XMP ", text(XMP))])
  const before = inspectMetadata(bytes)
  assert.equal(before.format, "webp")
  assert.equal(before.orientation, 3)
  assert.ok(before.found.includes("gps") && before.found.includes("xmp") && before.colorProfile)

  const clean = stripMetadata(bytes).bytes
  const view = new DataView(clean.buffer, clean.byteOffset)
  assert.equal(view.getUint32(4, true), clean.length - 8, "RIFF size")
  const chunks = webpChunks(clean)
  assert.deepEqual(chunks.map((chunk) => chunk.type), ["VP8X", "ICCP", "VP8 "])
  assert.equal(chunks[0].bytes[8], 0x20 | 0x10, "only the ICC and alpha flags are left")
  assert.deepEqual(chunks[2].bytes, vp8)
  assert.deepEqual(inspectMetadata(clean).found, [])
})

test("formats it can't edit are reported, not changed", () => {
  const gif = text("GIF89a\x01\x00\x01\x00")
  const result = stripMetadata(gif)
  assert.equal(result.before.supported, false)
  assert.equal(result.before.format, "gif")
  assert.deepEqual(result.bytes, gif)
})

test("found details read as a short sentence", () => {
  assert.equal(describeMetadata([]), "No hidden details")
  assert.equal(describeMetadata(["gps"]), "GPS location")
  assert.equal(describeMetadata(["gps", "camera"]), "GPS location and camera make and model")
  assert.equal(describeMetadata(["gps", "camera", "date", "xmp", "exif"]), "GPS location, camera make and model, date and time taken and 2 more")
  assert.equal(describeMetadata(["camera", "xmp"]), "Camera make and model and XMP data")
})

test("ICC segments are recognised but never reported as private", () => {
  const { bytes } = syntheticJpeg()
  const onlyIcc = concat(bytes.subarray(0, 2), iccSegment(), stripMetadata(bytes).bytes.subarray(2))
  assert.ok(!inspectMetadata(onlyIcc).found.includes("extra"))
})
