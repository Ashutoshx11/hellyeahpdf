/**
 * A small ID3v2.3 writer (and the reader its tests and the browser tests use) for chapters in MP3 files: the
 * episode title (TIT2), a table of contents (CTOC) and one CHAP frame per chapter with its own TIT2, after the
 * "ID3v2 Chapter Frame Addendum" 1.0 (id3.org). v2.3 because more players read it than v2.4.
 *
 * Text is ISO-8859-1 when every character fits, UTF-16 with a byte-order mark otherwise. No unsynchronisation,
 * no padding. A CTOC lists at most 255 entries, so at most 255 chapters are written.
 */

export const MAX_ID3_CHAPTERS = 255

export type Id3Chapter = { start: number; end: number; title: string }

const encoder = (text: string) => {
  const latin = [...text].every((char) => char.charCodeAt(0) <= 0xff && char.length === 1)
  if (latin) return Uint8Array.from([0, ...[...text].map((char) => char.charCodeAt(0))])
  const out = [1, 0xff, 0xfe]
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index)
    out.push(code & 0xff, code >> 8)
  }
  return Uint8Array.from(out)
}

const concat = (parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

const u32 = (value: number) => Uint8Array.from([(value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff])
const latin1 = (text: string) => Uint8Array.from([...text].map((char) => char.charCodeAt(0) & 0xff))
const terminated = (text: string) => concat([latin1(text), Uint8Array.of(0)])

/** A v2.3 frame: id, a plain 32-bit size, no flags. */
function frame(id: string, body: Uint8Array) {
  return concat([latin1(id), u32(body.length), Uint8Array.of(0, 0), body])
}

const syncsafe = (value: number) => Uint8Array.from([(value >> 21) & 0x7f, (value >> 14) & 0x7f, (value >> 7) & 0x7f, value & 0x7f])

const ms = (seconds: number) => Math.max(0, Math.min(0xffff_ffff, Math.round(seconds * 1000)))

/** The tag: title and chapters (times in seconds). */
export function id3Tag({ title, chapters }: { title?: string; chapters: Id3Chapter[] }): Uint8Array {
  const frames: Uint8Array[] = []
  if (title) frames.push(frame("TIT2", encoder(title)))
  const written = chapters.slice(0, MAX_ID3_CHAPTERS)
  if (written.length) {
    const ids = written.map((_, index) => `ch${index}`)
    frames.push(frame("CTOC", concat([terminated("toc"), Uint8Array.of(0x03, ids.length), ...ids.map(terminated)])))
    written.forEach((chapter, index) => {
      // Byte offsets aren't given (0xFFFFFFFF): players use the times.
      const body = concat([terminated(ids[index]), u32(ms(chapter.start)), u32(ms(chapter.end)), u32(0xffff_ffff), u32(0xffff_ffff), frame("TIT2", encoder(chapter.title))])
      frames.push(frame("CHAP", body))
    })
  }
  const content = concat(frames)
  return concat([latin1("ID3"), Uint8Array.of(3, 0, 0), syncsafe(content.length), content])
}

/** Bytes an ID3v2 tag at the start of `bytes` takes (0 when there's none). */
export function id3Length(bytes: Uint8Array) {
  if (bytes.length < 10 || bytes[0] !== 0x49 || bytes[1] !== 0x44 || bytes[2] !== 0x33) return 0
  const size = ((bytes[6] & 0x7f) << 21) | ((bytes[7] & 0x7f) << 14) | ((bytes[8] & 0x7f) << 7) | (bytes[9] & 0x7f)
  const footer = bytes[3] === 4 && bytes[5] & 0x10 ? 10 : 0
  return Math.min(bytes.length, 10 + size + footer)
}

/** An MP3 with `tag` in place of whatever ID3v2 tag it started with. */
export function withId3(mp3: Uint8Array, tag: Uint8Array): Uint8Array<ArrayBuffer> {
  const rest = mp3.subarray(id3Length(mp3))
  const out = new Uint8Array(tag.length + rest.length)
  out.set(tag, 0)
  out.set(rest, tag.length)
  return out
}

/* ------------------------------------------------------------ reading (tests) */

export type Id3Frame = { id: string; body: Uint8Array }

function decodeText(body: Uint8Array) {
  if (body[0] === 1) {
    let text = ""
    const littleEndian = body[1] === 0xff
    for (let index = 3; index + 1 < body.length; index += 2) {
      const code = littleEndian ? body[index] | (body[index + 1] << 8) : (body[index] << 8) | body[index + 1]
      if (!code) break
      text += String.fromCharCode(code)
    }
    return text
  }
  let text = ""
  for (let index = 1; index < body.length && body[index]; index++) text += String.fromCharCode(body[index])
  return text
}

function readFrames(bytes: Uint8Array, from: number, to: number): Id3Frame[] {
  const frames: Id3Frame[] = []
  let offset = from
  while (offset + 10 <= to) {
    const id = String.fromCharCode(...bytes.subarray(offset, offset + 4))
    if (!/^[A-Z0-9]{4}$/.test(id)) break
    const size = ((bytes[offset + 4] << 24) | (bytes[offset + 5] << 16) | (bytes[offset + 6] << 8) | bytes[offset + 7]) >>> 0
    frames.push({ id, body: bytes.subarray(offset + 10, Math.min(to, offset + 10 + size)) })
    offset += 10 + size
  }
  return frames
}

/** The title and chapters of a v2.3 tag this writer made; null when there's no tag. */
export function readId3(bytes: Uint8Array): { title: string | null; toc: string[]; chapters: (Id3Chapter & { id: string })[] } | null {
  const length = id3Length(bytes)
  if (!length || bytes[3] !== 3) return null
  const frames = readFrames(bytes, 10, length)
  const title = frames.find((item) => item.id === "TIT2")
  const toc: string[] = []
  const ctoc = frames.find((item) => item.id === "CTOC")
  if (ctoc) {
    let offset = ctoc.body.indexOf(0) + 1
    const count = ctoc.body[offset + 1]
    offset += 2
    for (let index = 0; index < count; index++) {
      const end = ctoc.body.indexOf(0, offset)
      toc.push(String.fromCharCode(...ctoc.body.subarray(offset, end)))
      offset = end + 1
    }
  }
  const chapters = frames.filter((item) => item.id === "CHAP").map((item) => {
    const body = item.body
    const end = body.indexOf(0)
    const id = String.fromCharCode(...body.subarray(0, end))
    const view = new DataView(body.buffer, body.byteOffset, body.byteLength)
    const start = view.getUint32(end + 1) / 1000
    const finish = view.getUint32(end + 5) / 1000
    const inner = readFrames(body, end + 17, body.length).find((sub) => sub.id === "TIT2")
    return { id, start, end: finish, title: inner ? decodeText(inner.body) : "" }
  })
  return { title: title ? decodeText(title.body) : null, toc, chapters }
}
