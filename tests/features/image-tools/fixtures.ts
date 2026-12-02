/**
 * Builds image files with metadata in them, for the unit tests (synthetic containers) and the browser tests
 * (real pictures from a canvas, with metadata added). Node only; no image libraries.
 */
import { crc32 } from "node:zlib"

const text = (value: string) => new TextEncoder().encode(value)

export function concat(...parts: Uint8Array[]) {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

/* ------------------------------------------------------------------ EXIF */

type Entry = { tag: number; type: number; count: number; data: Uint8Array; pointsTo?: "gps" | "exif" }

const le16 = (value: number) => new Uint8Array([value & 0xff, (value >> 8) & 0xff])
const le32 = (value: number) => new Uint8Array([value & 0xff, (value >> 8) & 0xff, (value >> 16) & 0xff, (value >>> 24) & 0xff])
const asciiEntry = (tag: number, value: string): Entry => ({ tag, type: 2, count: value.length + 1, data: concat(text(value), new Uint8Array([0])) })
const shortEntry = (tag: number, value: number): Entry => ({ tag, type: 3, count: 1, data: concat(le16(value), new Uint8Array(2)) })
const rationalEntry = (tag: number, values: [number, number][]): Entry => ({ tag, type: 5, count: values.length, data: concat(...values.flatMap(([a, b]) => [le32(a), le32(b)])) })
const pointer = (tag: number, to: "gps" | "exif"): Entry => ({ tag, type: 4, count: 1, data: new Uint8Array(4), pointsTo: to })

export type ExifOptions = { orientation?: number; gps?: boolean; camera?: boolean; serial?: boolean; thumbnail?: boolean }

/** A little-endian TIFF block like a phone writes: camera, date, orientation, GPS and serial number. */
export function exifTiff({ orientation = 1, gps = true, camera = true, serial = true, thumbnail = false }: ExifOptions = {}) {
  const ifd0: Entry[] = []
  if (camera) ifd0.push(asciiEntry(0x010f, "Phonemaker"), asciiEntry(0x0110, "Pocket Camera 12"))
  ifd0.push(shortEntry(0x0112, orientation), asciiEntry(0x0132, "2026:11:30 10:15:00"))
  if (serial) ifd0.push(pointer(0x8769, "exif"))
  if (gps) ifd0.push(pointer(0x8825, "gps"))
  const exif: Entry[] = [asciiEntry(0x9003, "2026:11:30 10:15:00"), asciiEntry(0xa431, "SN-0042-1337")]
  const gpsIfd: Entry[] = [asciiEntry(0x0001, "N"), rationalEntry(0x0002, [[28, 1], [36, 1], [5012, 100]]), asciiEntry(0x0003, "E"), rationalEntry(0x0004, [[77, 1], [12, 1], [3456, 100]])]

  const ifdSize = (entries: Entry[]) => 2 + entries.length * 12 + 4 + entries.reduce((sum, entry) => sum + (entry.data.length > 4 ? entry.data.length + (entry.data.length & 1) : 0), 0)
  const order: [string, Entry[]][] = [["ifd0", ifd0], ...(serial ? [["exif", exif] as [string, Entry[]]] : []), ...(gps ? [["gps", gpsIfd] as [string, Entry[]]] : [])]
  const offsets = new Map<string, number>()
  let cursor = 8
  for (const [name, entries] of order) {
    offsets.set(name, cursor)
    cursor += ifdSize(entries)
  }
  const thumbnailOffset = cursor
  const parts: Uint8Array[] = [text("II"), le16(42), le32(8)]
  for (const [name, entries] of order) {
    const start = offsets.get(name)!
    let data = start + 2 + entries.length * 12 + 4
    const body: Uint8Array[] = []
    const table: Uint8Array[] = [le16(entries.length)]
    for (const entry of entries) {
      let value = entry.data
      if (entry.pointsTo) value = le32(offsets.get(entry.pointsTo)!)
      else if (entry.data.length > 4) {
        value = le32(data)
        const padded = entry.data.length & 1 ? concat(entry.data, new Uint8Array(1)) : entry.data
        body.push(padded)
        data += padded.length
      }
      table.push(le16(entry.tag), le16(entry.type), le32(entry.count), value)
    }
    table.push(le32(name === "ifd0" && thumbnail ? thumbnailOffset : 0))
    parts.push(...table, ...body)
  }
  if (thumbnail) parts.push(le16(0), le32(0)) // an empty IFD1: a pointer to it is what marks a thumbnail
  return concat(...parts)
}

export const XMP = `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:exif="http://ns.adobe.com/exif/1.0/" xmlns:xmp="http://ns.adobe.com/xap/1.0/" exif:GPSLatitude="28,36.83N" xmp:CreatorTool="Photo Editor 9"/></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`

/* ------------------------------------------------------------------ JPEG */

export function jpegSegment(marker: number, payload: Uint8Array) {
  const length = payload.length + 2
  return concat(new Uint8Array([0xff, marker, length >> 8, length & 0xff]), payload)
}

export const exifSegment = (tiff: Uint8Array) => jpegSegment(0xe1, concat(text("Exif\0\0"), tiff))
export const xmpSegment = (xmp = XMP) => jpegSegment(0xe1, concat(text("http://ns.adobe.com/xap/1.0/\0"), text(xmp)))
export const iccSegment = () => jpegSegment(0xe2, concat(text("ICC_PROFILE\0"), new Uint8Array([1, 1]), new Uint8Array(64).fill(7)))
export const iptcSegment = () => jpegSegment(0xed, concat(text("Photoshop 3.0\0"), text("8BIM"), new Uint8Array([4, 4, 0, 0, 0, 0, 0, 8]), text("caption!")))
export const commentSegment = (value = "Shot at home") => jpegSegment(0xfe, text(value))

/** Inserts segments after SOI and APP0, where cameras put their metadata. */
export function insertJpegSegments(jpeg: Uint8Array, segments: Uint8Array[]) {
  let at = 2
  if (jpeg[2] === 0xff && jpeg[3] === 0xe0) at = 4 + ((jpeg[4] << 8) | jpeg[5])
  return concat(jpeg.subarray(0, at), ...segments, jpeg.subarray(at))
}

/**
 * A structurally complete JPEG (not decodable): JFIF, EXIF, XMP, ICC, IPTC, a comment, tables, a scan with
 * byte stuffing and restart markers, then data after the end of the image. `image` is SOF to EOI, which
 * stripping must leave byte-identical.
 */
export function syntheticJpeg(exif = exifTiff()) {
  const jfif = jpegSegment(0xe0, concat(text("JFIF\0"), new Uint8Array([1, 2, 0, 0, 1, 0, 1, 0, 0])))
  const adobe = jpegSegment(0xee, concat(text("Adobe"), new Uint8Array([0, 100, 0, 0, 0, 0, 1])))
  const dqt = jpegSegment(0xdb, concat(new Uint8Array([0]), new Uint8Array(64).fill(1)))
  const sof = jpegSegment(0xc0, new Uint8Array([8, 0, 16, 0, 16, 1, 1, 0x11, 0]))
  const dht = jpegSegment(0xc4, concat(new Uint8Array([0]), new Uint8Array(16).fill(0), new Uint8Array(0)))
  const sos = jpegSegment(0xda, new Uint8Array([1, 1, 0, 0, 63, 0]))
  const scan = new Uint8Array([0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56, 0xff, 0x00, 0xe1, 0x78])
  const image = concat(dqt, sof, dht, sos, scan, new Uint8Array([0xff, 0xd9]))
  const bytes = concat(new Uint8Array([0xff, 0xd8]), jfif, exifSegment(exif), xmpSegment(), iccSegment(), iptcSegment(), commentSegment(), adobe, image, text("MPF trailing second image with Exif"))
  return { bytes, image, jfif, icc: iccSegment(), adobe }
}

/* ------------------------------------------------------------------- PNG */

export function pngChunk(type: string, data: Uint8Array) {
  const body = concat(text(type), data)
  const length = new Uint8Array(4)
  new DataView(length.buffer).setUint32(0, data.length)
  const crc = new Uint8Array(4)
  new DataView(crc.buffer).setUint32(0, crc32(body))
  return concat(length, body, crc)
}

export const PNG_SIGNATURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

/** Text, XMP, EXIF and time chunks, as an editor or camera app writes them. */
export function pngMetadataChunks() {
  return [
    pngChunk("tEXt", concat(text("Author"), new Uint8Array([0]), text("Jane Example"))),
    pngChunk("tEXt", concat(text("Software"), new Uint8Array([0]), text("Paint 3000"))),
    pngChunk("iTXt", concat(text("XML:com.adobe.xmp"), new Uint8Array([0, 0, 0, 0, 0]), text(XMP))),
    pngChunk("zTXt", concat(text("Comment"), new Uint8Array([0, 0]), new Uint8Array([0x78, 0x9c, 3, 0, 0, 0, 0, 1]))),
    pngChunk("eXIf", exifTiff({ orientation: 1 })),
    pngChunk("tIME", new Uint8Array([0x07, 0xea, 11, 30, 10, 15, 0])),
  ]
}

/** Inserts chunks right after IHDR. */
export function insertPngChunks(png: Uint8Array, chunks: Uint8Array[]) {
  const ihdrEnd = 8 + 12 + new DataView(png.buffer, png.byteOffset).getUint32(8)
  return concat(png.subarray(0, ihdrEnd), ...chunks, png.subarray(ihdrEnd))
}

/* ------------------------------------------------------------------ WebP */

export function riffChunk(type: string, data: Uint8Array) {
  const padded = data.length & 1 ? concat(data, new Uint8Array(1)) : data
  return concat(text(type), le32(data.length), padded)
}

export function riff(chunks: Uint8Array[]) {
  const body = concat(text("WEBP"), ...chunks)
  return concat(text("RIFF"), le32(body.length), body)
}

export function vp8x(flags: number, width: number, height: number) {
  const data = new Uint8Array(10)
  data[0] = flags
  const w = width - 1
  const h = height - 1
  data.set([w & 0xff, (w >> 8) & 0xff, (w >> 16) & 0xff, h & 0xff, (h >> 8) & 0xff, (h >> 16) & 0xff], 4)
  return riffChunk("VP8X", data)
}

/** Splits a WebP into its chunks (fourcc and the whole chunk's bytes). */
export function webpChunks(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const chunks: { type: string; bytes: Uint8Array }[] = []
  for (let at = 12; at + 8 <= bytes.length;) {
    const size = view.getUint32(at + 4, true)
    const end = at + 8 + size + (size & 1)
    chunks.push({ type: new TextDecoder().decode(bytes.subarray(at, at + 4)), bytes: bytes.subarray(at, end) })
    at = end
  }
  return chunks
}

/** Adds EXIF and XMP to a WebP, turning a simple one into an extended (VP8X) one. */
export function webpWithMetadata(webp: Uint8Array, width: number, height: number, exif = exifTiff()) {
  const chunks = webpChunks(webp)
  const header = chunks.find((chunk) => chunk.type === "VP8X")
  const flags = (header ? header.bytes[8] : 0) | 0x08 | 0x04
  const rest = chunks.filter((chunk) => chunk.type !== "VP8X").map((chunk) => chunk.bytes)
  return riff([vp8x(flags, width, height), ...rest, riffChunk("EXIF", exif), riffChunk("XMP ", text(XMP))])
}
