/**
 * Finds and removes the hidden details in photos (EXIF, GPS, XMP, IPTC, comments) by rewriting the file's
 * container, without decoding or re-encoding the picture: the pixels stay byte-for-byte the same.
 *
 * - JPEG: drops APP1 (EXIF, XMP), APP3–APP13 and APP15 (vendor data, IPTC), COM, non-ICC APP2 (MPF) and
 *   anything after the end of the image. Keeps APP0 (JFIF), the ICC colour profile and APP14 (Adobe colour).
 * - PNG: drops tEXt, iTXt, zTXt, eXIf and tIME chunks and anything after IEND.
 * - WebP: drops EXIF and XMP chunks, clears their VP8X flags and fixes the RIFF size.
 */

import { sniffFormat, type SniffedFormat } from "./formats.ts"

export type MetadataKind =
  | "gps" | "camera" | "lens" | "serial" | "date" | "software" | "author" | "comment"
  | "thumbnail" | "maker" | "exif" | "xmp" | "iptc" | "text" | "time" | "extra"

export const METADATA_LABEL: Record<MetadataKind, string> = {
  gps: "GPS location",
  camera: "Camera make and model",
  lens: "Lens details",
  serial: "Serial numbers",
  date: "Date and time taken",
  software: "Editing software",
  author: "Author and copyright",
  comment: "Comments and descriptions",
  thumbnail: "Embedded thumbnail",
  maker: "Maker notes",
  exif: "Camera settings (EXIF)",
  xmp: "XMP data",
  iptc: "IPTC / Photoshop data",
  text: "Text notes",
  time: "Last-modified time",
  extra: "Other embedded data",
}

/** Most revealing first, so a short summary leads with what matters. */
const ORDER: MetadataKind[] = ["gps", "camera", "serial", "lens", "date", "author", "software", "comment", "thumbnail", "maker", "exif", "xmp", "iptc", "text", "time", "extra"]

export type MetadataReport = {
  format: SniffedFormat
  /** Hidden details found, most revealing first. */
  found: MetadataKind[]
  /** EXIF orientation (1–8); 1 means the pixels are already upright. */
  orientation: number
  /** An ICC colour profile is present (kept: it's needed to show colours right, and says nothing about you). */
  colorProfile: boolean
  /** The container could be rewritten without re-encoding. */
  supported: boolean
}

export type StripResult = { bytes: Uint8Array; before: MetadataReport }

export class MetadataError extends Error {}

const ascii = (bytes: Uint8Array, start: number, length: number) => String.fromCharCode(...bytes.subarray(start, Math.min(bytes.length, start + length)))
const startsWith = (bytes: Uint8Array, at: number, text: string) => ascii(bytes, at, text.length) === text
const latin1 = (bytes: Uint8Array) => new TextDecoder("latin1").decode(bytes)

function sorted(kinds: Iterable<MetadataKind>) {
  const set = new Set(kinds)
  return ORDER.filter((kind) => set.has(kind))
}

/* ------------------------------------------------------------------ EXIF */

type TiffInfo = { kinds: Set<MetadataKind>; orientation: number }

const IFD0_TAGS: Record<number, MetadataKind> = {
  0x010f: "camera", 0x0110: "camera", 0x0131: "software", 0x0132: "date", 0x013b: "author", 0x8298: "author", 0x010e: "comment", 0x9c9b: "comment", 0x9c9c: "comment", 0x9c9d: "author",
}
const EXIF_TAGS: Record<number, MetadataKind> = {
  0x9003: "date", 0x9004: "date", 0xa432: "lens", 0xa433: "lens", 0xa434: "lens", 0xa431: "serial", 0xa435: "serial", 0x927c: "maker", 0xa430: "author", 0x9286: "comment",
}

/** Reads a TIFF structure (the body of EXIF) and says what it reveals. Damaged data yields what was readable. */
export function readTiff(bytes: Uint8Array): TiffInfo {
  const info: TiffInfo = { kinds: new Set(), orientation: 1 }
  if (bytes.length < 8) return info
  const little = startsWith(bytes, 0, "II")
  if (!little && !startsWith(bytes, 0, "MM")) return info
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const u16 = (at: number) => view.getUint16(at, little)
  const u32 = (at: number) => view.getUint32(at, little)
  const seen = new Set<number>()

  /** Calls `visit(tag, valueField, count)` for each entry; returns the next IFD's offset. */
  function walk(offset: number, visit: (tag: number, field: number, count: number) => void) {
    if (!offset || seen.has(offset) || offset + 2 > bytes.length) return 0
    seen.add(offset)
    const count = u16(offset)
    for (let index = 0; index < count; index++) {
      const entry = offset + 2 + index * 12
      if (entry + 12 > bytes.length) return 0
      visit(u16(entry), entry + 8, u32(entry + 4))
    }
    const next = offset + 2 + count * 12
    return next + 4 <= bytes.length ? u32(next) : 0
  }

  try {
    if (u16(2) !== 42) return info
    let entries = 0
    const next = walk(u32(4), (tag, field, count) => {
      entries++
      if (IFD0_TAGS[tag]) info.kinds.add(IFD0_TAGS[tag])
      if (tag === 0x0112) info.orientation = u16(field)
      if (tag === 0x8825) {
        let gpsEntries = 0
        walk(u32(field), () => { gpsEntries++ })
        if (gpsEntries || count) info.kinds.add("gps")
      }
      if (tag === 0x8769) walk(u32(field), (exifTag) => { entries++; if (EXIF_TAGS[exifTag]) info.kinds.add(EXIF_TAGS[exifTag]) })
    })
    if (next) info.kinds.add("thumbnail")
    if (entries) info.kinds.add("exif")
  } catch {
    // Truncated or corrupt: keep what was read before the damage.
    info.kinds.add("exif")
  }
  if (info.orientation < 1 || info.orientation > 8) info.orientation = 1
  return info
}

/** What an XMP packet reveals, beyond being XMP. */
function readXmp(text: string, kinds: Set<MetadataKind>) {
  kinds.add("xmp")
  if (/GPS(Latitude|Longitude)/.test(text)) kinds.add("gps")
  if (/tiff:(Make|Model)/.test(text)) kinds.add("camera")
  if (/exifEX:LensModel|aux:Lens\b/.test(text)) kinds.add("lens")
  if (/SerialNumber/.test(text)) kinds.add("serial")
  if (/(CreateDate|DateTimeOriginal|ModifyDate)/.test(text)) kinds.add("date")
  if (/CreatorTool|HistorySoftwareAgent/.test(text)) kinds.add("software")
  if (/dc:(creator|rights)/.test(text)) kinds.add("author")
  if (/dc:description/.test(text)) kinds.add("comment")
}

/* ------------------------------------------------------------------ JPEG */

type Segment = { marker: number; start: number; end: number }

/** Splits a JPEG into its marker segments, following entropy-coded scans to the end of the image. */
function jpegSegments(bytes: Uint8Array) {
  const segments: Segment[] = []
  let position = 2
  let end = bytes.length
  while (position < bytes.length) {
    if (bytes[position] !== 0xff) throw new MetadataError("This JPEG is damaged: a marker is missing.")
    let at = position
    while (at + 1 < bytes.length && bytes[at + 1] === 0xff) at++
    if (at + 1 >= bytes.length) break
    const marker = bytes[at + 1]
    if (marker === 0xd9) {
      segments.push({ marker, start: position, end: at + 2 })
      end = at + 2
      return { segments, end }
    }
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      segments.push({ marker, start: position, end: at + 2 })
      position = at + 2
      continue
    }
    if (at + 4 > bytes.length) throw new MetadataError("This JPEG is cut short.")
    const length = (bytes[at + 2] << 8) | bytes[at + 3]
    let segmentEnd = at + 2 + length
    if (length < 2 || segmentEnd > bytes.length) throw new MetadataError("This JPEG is cut short.")
    if (marker === 0xda) {
      // Entropy-coded data runs until a marker that isn't byte stuffing (FF00) or a restart (FFD0–FFD7).
      let scan = segmentEnd
      while (scan + 1 < bytes.length) {
        if (bytes[scan] === 0xff && bytes[scan + 1] !== 0 && !(bytes[scan + 1] >= 0xd0 && bytes[scan + 1] <= 0xd7) && bytes[scan + 1] !== 0xff) break
        scan++
      }
      segmentEnd = scan + 1 >= bytes.length ? bytes.length : scan
    }
    segments.push({ marker, start: position, end: segmentEnd })
    position = segmentEnd
  }
  // No end-of-image marker: a truncated file most viewers still show. Keep all of it.
  return { segments, end }
}

/** Decides a JPEG segment's fate and notes what it reveals. */
function classifyJpeg(bytes: Uint8Array, segment: Segment, kinds: Set<MetadataKind>, report: { orientation: number; colorProfile: boolean }): boolean {
  const { marker } = segment
  // The payload starts after FF, the marker and the 2-byte length (skipping any FF fill bytes first).
  let at = segment.start
  while (bytes[at + 1] === 0xff) at++
  const body = at + 4
  if (marker === 0xe1) {
    if (startsWith(bytes, body, "Exif\0")) {
      const tiff = readTiff(bytes.subarray(body + 6, segment.end))
      tiff.kinds.forEach((kind) => kinds.add(kind))
      kinds.add("exif")
      if (report.orientation === 1) report.orientation = tiff.orientation
    } else if (startsWith(bytes, body, "http://ns.adobe.com/")) {
      readXmp(latin1(bytes.subarray(body, segment.end)), kinds)
    } else kinds.add("extra")
    return false
  }
  if (marker === 0xed) { kinds.add("iptc"); return false }
  if (marker === 0xfe) { kinds.add("comment"); return false }
  if (marker === 0xe2) {
    if (startsWith(bytes, body, "ICC_PROFILE\0")) { report.colorProfile = true; return true }
    kinds.add("extra")
    return false
  }
  if ((marker >= 0xe3 && marker <= 0xec) || marker === 0xef) { kinds.add("extra"); return false }
  return true
}

function jpeg(bytes: Uint8Array, strip: boolean): StripResult {
  const kinds = new Set<MetadataKind>()
  const report = { orientation: 1, colorProfile: false }
  const { segments, end } = jpegSegments(bytes)
  const kept: Segment[] = []
  for (const segment of segments) if (classifyJpeg(bytes, segment, kinds, report)) kept.push(segment)
  // Data after the end of the image: extra pictures (MPF, depth maps), editing history, sometimes whole files.
  if (bytes.subarray(end).some((byte) => byte !== 0)) kinds.add("extra")
  const before: MetadataReport = { format: "jpeg", found: sorted(kinds), ...report, supported: true }
  if (!strip) return { bytes, before }
  const size = 2 + kept.reduce((sum, segment) => sum + segment.end - segment.start, 0)
  const out = new Uint8Array(size)
  out[0] = 0xff
  out[1] = 0xd8
  let offset = 2
  for (const segment of kept) {
    out.set(bytes.subarray(segment.start, segment.end), offset)
    offset += segment.end - segment.start
  }
  return { bytes: out, before }
}

/* ------------------------------------------------------------------- PNG */

const PNG_DROP = new Set(["tEXt", "iTXt", "zTXt", "eXIf", "tIME"])

function pngTextKinds(type: string, data: Uint8Array, kinds: Set<MetadataKind>) {
  const nul = data.indexOf(0)
  const keyword = latin1(data.subarray(0, nul < 0 ? Math.min(80, data.length) : nul))
  const lower = keyword.toLowerCase()
  if (keyword === "XML:com.adobe.xmp" || lower === "raw profile type xmp") {
    // iTXt: keyword, NUL, compression flag, method, language NUL, translated keyword NUL, text.
    if (type === "iTXt" && nul >= 0 && data[nul + 1] === 0) {
      let at = nul + 3
      for (let skip = 0; skip < 2 && at < data.length; skip++) at = data.indexOf(0, at) + 1 || data.length
      readXmp(new TextDecoder().decode(data.subarray(at)), kinds)
    } else kinds.add("xmp")
  } else if (lower === "raw profile type exif" || lower === "raw profile type app1") kinds.add("exif")
  else if (lower === "raw profile type iptc" || lower === "raw profile type 8bim") kinds.add("iptc")
  else if (lower === "author" || lower === "copyright" || lower === "disclaimer") kinds.add("author")
  else if (lower === "software") kinds.add("software")
  else if (lower === "creation time" || lower.startsWith("date:")) kinds.add("date")
  else if (lower === "comment" || lower === "description" || lower === "title") kinds.add("comment")
  else kinds.add("text")
}

function png(bytes: Uint8Array, strip: boolean): StripResult {
  const kinds = new Set<MetadataKind>()
  let orientation = 1
  let colorProfile = false
  const kept: [number, number][] = [[0, 8]]
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let position = 8
  let ended = false
  while (position + 12 <= bytes.length) {
    const length = view.getUint32(position)
    const type = ascii(bytes, position + 4, 4)
    const end = position + 12 + length
    if (end > bytes.length) throw new MetadataError("This PNG is cut short.")
    const data = bytes.subarray(position + 8, position + 8 + length)
    if (type === "iCCP") colorProfile = true
    if (PNG_DROP.has(type)) {
      if (type === "eXIf") {
        const tiff = readTiff(data)
        tiff.kinds.forEach((kind) => kinds.add(kind))
        kinds.add("exif")
        orientation = tiff.orientation
      } else if (type === "tIME") kinds.add("time")
      else pngTextKinds(type, data, kinds)
    } else kept.push([position, end])
    position = end
    if (type === "IEND") { ended = true; break }
  }
  if (!ended) throw new MetadataError("This PNG is cut short.")
  if (bytes.subarray(position).some((byte) => byte !== 0)) kinds.add("extra")
  const before: MetadataReport = { format: "png", found: sorted(kinds), orientation, colorProfile, supported: true }
  if (!strip) return { bytes, before }
  return { bytes: join(bytes, kept), before }
}

/* ------------------------------------------------------------------ WebP */

function webp(bytes: Uint8Array, strip: boolean): StripResult {
  const kinds = new Set<MetadataKind>()
  let orientation = 1
  let colorProfile = false
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const riffEnd = Math.min(bytes.length, 8 + view.getUint32(4, true))
  const kept: [number, number][] = [[0, 12]]
  let vp8x = -1
  let position = 12
  while (position + 8 <= riffEnd) {
    const type = ascii(bytes, position, 4)
    const size = view.getUint32(position + 4, true)
    const end = Math.min(riffEnd, position + 8 + size + (size & 1))
    if (position + 8 + size > riffEnd) throw new MetadataError("This WebP is cut short.")
    const data = bytes.subarray(position + 8, position + 8 + size)
    if (type === "EXIF") {
      const tiff = readTiff(startsWith(data, 0, "Exif\0\0") ? data.subarray(6) : data)
      tiff.kinds.forEach((kind) => kinds.add(kind))
      kinds.add("exif")
      orientation = tiff.orientation
    } else if (type === "XMP ") {
      readXmp(new TextDecoder().decode(data), kinds)
    } else {
      if (type === "VP8X") vp8x = position
      if (type === "ICCP") colorProfile = true
      kept.push([position, end])
    }
    position = end
  }
  if (bytes.subarray(riffEnd).some((byte) => byte !== 0)) kinds.add("extra")
  const before: MetadataReport = { format: "webp", found: sorted(kinds), orientation, colorProfile, supported: true }
  if (!strip) return { bytes, before }
  const out = join(bytes, kept)
  new DataView(out.buffer).setUint32(4, out.length - 8, true)
  if (vp8x >= 0) {
    // VP8X flags: bit 3 says there's EXIF, bit 2 XMP. Both chunks are gone.
    let at = 12
    for (const [start, end] of kept.slice(1)) {
      if (start === vp8x) { out[at + 8] &= ~(0x08 | 0x04); break }
      at += end - start
    }
  }
  return { bytes: out, before }
}

function join(bytes: Uint8Array, ranges: [number, number][]) {
  const out = new Uint8Array(ranges.reduce((sum, [start, end]) => sum + end - start, 0))
  let offset = 0
  for (const [start, end] of ranges) {
    out.set(bytes.subarray(start, end), offset)
    offset += end - start
  }
  return out
}

/* ------------------------------------------------------------------- API */

function run(bytes: Uint8Array, strip: boolean): StripResult {
  const format = sniffFormat(bytes)
  if (format === "jpeg") return jpeg(bytes, strip)
  if (format === "png") return png(bytes, strip)
  if (format === "webp") return webp(bytes, strip)
  return { bytes, before: { format, found: [], orientation: 1, colorProfile: false, supported: false } }
}

/** What hidden details a file carries. Formats it can't read report `supported: false` and nothing found. */
export function inspectMetadata(bytes: Uint8Array): MetadataReport {
  return run(bytes, false).before
}

/** The same file with its hidden details removed, and what was there before. Unsupported formats come back unchanged. */
export function stripMetadata(bytes: Uint8Array): StripResult {
  return run(bytes, true)
}

/** "GPS location, camera make and model and 2 more". */
export function describeMetadata(found: MetadataKind[], limit = 3) {
  if (!found.length) return "No hidden details"
  // "Camera make" becomes "camera make" mid-sentence; acronyms such as "GPS" and "XMP" stay as they are.
  const lower = (label: string) => (/^[A-Z][a-z]/.test(label) ? label.charAt(0).toLowerCase() + label.slice(1) : label)
  const labels = found.map((kind, index) => (index ? lower(METADATA_LABEL[kind]) : METADATA_LABEL[kind]))
  if (labels.length <= limit) return labels.length === 1 ? labels[0] : `${labels.slice(0, -1).join(", ")} and ${labels.at(-1)}`
  return `${labels.slice(0, limit).join(", ")} and ${labels.length - limit} more`
}
