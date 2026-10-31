// Text for scripts that need shaping (Hindi and other Devanagari text), written into a PDF. HarfBuzz turns
// the text into positioned glyphs; they are drawn by glyph id from a CID-keyed TrueType font (Identity-H),
// embedded with only the glyphs used. pdf-lib's own text drawing lays glyphs out one character at a time,
// which puts vowel signs on the wrong side and leaves conjuncts and half forms unjoined.
//
// So the text can still be searched and copied in the order it was typed, each piece of text gets its own
// CID: a glyph id paired with the letters it should copy as (with a CIDToGIDMap from CIDs to glyphs, and a
// ToUnicode map from CIDs to letters). The glyphs are drawn in the order HarfBuzz laid them out; a
// cluster's letters (a letter with its vowel signs, or a conjunct) are handed out over its glyphs in typed
// order, so कि copies as "कि" even though ि is drawn first. pdf.js treats any text containing a
// non-spacing mark (such as the virama ्) as zero-width, which would put spaces into words, so such marks
// ride on an invisible, zero-width CID straight after their glyph. Each run is also marked with its real
// text (ActualText, ISO 32000-1 §14.9.4) for readers that use that.

import {
  PDFHexString, PDFName, PDFNumber, PDFOperator, PDFOperatorNames, PDFString, beginText, endMarkedContent, endText,
  popGraphicsState, pushGraphicsState, rgb, setFillingColor, setFontAndSize, setGraphicsState, setTextMatrix, showText,
  type Color, type Degrees, type PDFDocument, type PDFPage, type PDFRef,
} from "pdf-lib"

import type { HarfBuzz, ShapedGlyph } from "./harfbuzz.ts"

export type DrawOptions = { x: number; y: number; size: number; color?: Color; opacity?: number; rotate?: Degrees }

/** The font's overall box, from its head table, in font units. */
function fontBox(font: Uint8Array): [number, number, number, number] {
  const view = new DataView(font.buffer, font.byteOffset, font.byteLength)
  const tables = view.getUint16(4)
  for (let index = 0; index < tables; index += 1) {
    const record = 12 + index * 16
    if (String.fromCharCode(...font.subarray(record, record + 4)) !== "head") continue
    const head = view.getUint32(record + 8)
    return [view.getInt16(head + 36), view.getInt16(head + 38), view.getInt16(head + 40), view.getInt16(head + 42)]
  }
  return [-1000, -1000, 2000, 2000]
}

const hex = (value: number, digits: number) => value.toString(16).toUpperCase().padStart(digits, "0")
const utf16 = (text: string) => [...text].map((character) => {
  const code = character.codePointAt(0)!
  if (code <= 0xffff) return hex(code, 4)
  const offset = code - 0x10000
  return hex(0xd800 + (offset >> 10), 4) + hex(0xdc00 + (offset & 0x3ff), 4)
}).join("")

export class ShapedFont {
  private document: PDFDocument
  private harfbuzz: HarfBuzz
  private bytes: Uint8Array
  private baseName: string
  private font: ReturnType<HarfBuzz["openFont"]>
  private shapes = new Map<string, ShapedGlyph[]>()
  /** CID n is drawn with glyph cidGlyph[n], copies as cidText[n] and advances cidWidth[n] (1000ths). */
  private cids = new Map<string, number>()
  private cidGlyph = [0]
  private cidText = [""]
  private cidWidth = [0]
  private blank: number
  private ref: PDFRef | null = null
  private names = new WeakMap<object, PDFName>()

  /** `baseName` is the PostScript name; a six-letter subset tag is added in front of it. */
  constructor(document: PDFDocument, harfbuzz: HarfBuzz, bytes: Uint8Array, baseName: string) {
    this.document = document
    this.harfbuzz = harfbuzz
    this.bytes = bytes
    this.baseName = baseName
    this.font = harfbuzz.openFont(bytes)
    // The space glyph draws nothing; the invisible CIDs use it.
    this.blank = this.font.shape(" ")[0]?.id ?? 0
  }

  private shape(text: string) {
    let glyphs = this.shapes.get(text)
    if (!glyphs) {
      glyphs = this.font.shape(text)
      if (this.shapes.size > 5_000) this.shapes.clear()
      this.shapes.set(text, glyphs)
    }
    return glyphs
  }

  /** Whether the font has a glyph for every character (glyph 0 is the "missing" box). */
  covers(text: string) {
    return this.shape(text).every((glyph) => glyph.id !== 0)
  }

  width(text: string, size: number) {
    return (this.shape(text).reduce((sum, glyph) => sum + glyph.advance, 0) * size) / this.font.upem
  }

  private cid(glyph: number, text: string, width: number) {
    const key = `${glyph}:${width}:${text}`
    let cid = this.cids.get(key)
    if (cid === undefined) {
      cid = this.cidGlyph.length
      if (cid > 0xffff) throw new Error("This text uses more distinct glyphs than one PDF font can hold.")
      this.cids.set(key, cid)
      this.cidGlyph.push(glyph)
      this.cidText.push(text)
      this.cidWidth.push(width)
    }
    return cid
  }

  /**
   * The CIDs to draw, in drawing order, each with where it goes (in font units along the line). Each
   * cluster's letters are handed out over its glyphs in typed order, the last glyph taking any left over.
   */
  private pieces(text: string, glyphs: ShapedGlyph[]) {
    const starts = [...new Set(glyphs.map((glyph) => glyph.cluster))].sort((a, b) => a - b)
    const ends = new Map(starts.map((start, index) => [start, starts[index + 1] ?? text.length]))
    const toThousandths = 1000 / this.font.upem
    const pieces: Array<{ cid: number; x: number; y: number }> = []
    let pen = 0
    for (let index = 0; index < glyphs.length;) {
      const cluster = glyphs[index].cluster
      let last = index
      while (last + 1 < glyphs.length && glyphs[last + 1].cluster === cluster) last += 1
      // Letters are handed out with their marks (ज़ is ज with a nukta), so a mark stays with its letter.
      const units = text.slice(cluster, ends.get(cluster)).match(/\P{Mn}\p{Mn}*|\p{Mn}+/gu) ?? []
      for (let member = index; member <= last; member += 1) {
        const glyph = glyphs[member]
        const share = member < last ? units[member - index] ?? "" : units.slice(member - index).join("")
        // A glyph with no letters of its own (more glyphs than letters) copies as nothing visible.
        const own = share || "\u200D"
        const advance = this.font.advance(glyph.id)
        // A glyph that takes up room copies as its letters up to the first non-spacing mark; marks and what
        // follows them ride on invisible, zero-width CIDs just before and after it. A zero-width glyph (a
        // mark itself) keeps its letters.
        const leading = advance > 0 ? own.match(/^\p{Mn}+/u)?.[0] ?? "" : ""
        const body = own.slice(leading.length) || own
        const mark = advance > 0 ? body.slice(1).search(/\p{Mn}/u) : -1
        const [main, rest] = mark < 0 ? [body, ""] : [body.slice(0, mark + 1), body.slice(mark + 1)]
        const x = pen + glyph.dx
        if (leading && body !== own) pieces.push({ cid: this.cid(this.blank, leading, 0), x, y: glyph.dy })
        pieces.push({ cid: this.cid(glyph.id, main, Math.round(advance * toThousandths)), x, y: glyph.dy })
        if (rest) pieces.push({ cid: this.cid(this.blank, rest, 0), x: x + advance, y: glyph.dy })
        pen += glyph.advance
      }
      index = last + 1
    }
    return pieces
  }

  private resourceName(page: PDFPage) {
    let name = this.names.get(page.node)
    if (!name) {
      this.ref ??= this.document.context.nextRef()
      name = page.node.newFontDictionary("HB", this.ref)
      this.names.set(page.node, name)
    }
    return name
  }

  /** Draws the text with its baseline starting at (x, y), turned about that point by `rotate`. */
  draw(page: PDFPage, text: string, options: DrawOptions) {
    const pieces = this.pieces(text, this.shape(text))
    const scale = options.size / this.font.upem
    const radians = options.rotate ? (options.rotate.type === "degrees" ? (options.rotate.angle * Math.PI) / 180 : options.rotate.angle) : 0
    // Rounded, so a quarter turn writes 0 rather than 6.1e-17.
    const [cos, sin] = [Math.cos(radians), Math.sin(radians)].map((value) => Math.round(value * 1e9) / 1e9)
    const operators: PDFOperator[] = [pushGraphicsState()]
    if (options.opacity !== undefined && options.opacity < 1) {
      const state = this.document.context.obj({ Type: "ExtGState", ca: options.opacity, CA: options.opacity })
      operators.push(setGraphicsState(page.node.newExtGState("GS", this.document.context.register(state))))
    }
    operators.push(
      setFillingColor(options.color ?? rgb(0, 0, 0)),
      // pdf-lib's operator types don't list dictionaries, but a direct one is written out inline, as BDC needs.
      PDFOperator.of(PDFOperatorNames.BeginMarkedContentSequence, [PDFName.of("Span"), this.document.context.obj({ ActualText: PDFHexString.fromText(text) }) as unknown as PDFName]),
      beginText(),
      setFontAndSize(this.resourceName(page), options.size),
    )
    for (const piece of pieces) {
      const [gx, gy] = [piece.x * scale, piece.y * scale]
      operators.push(
        setTextMatrix(cos, sin, -sin, cos, options.x + gx * cos - gy * sin, options.y + gx * sin + gy * cos),
        showText(PDFHexString.of(hex(piece.cid, 4))),
      )
    }
    operators.push(endText(), endMarkedContent(), popGraphicsState())
    page.pushOperators(...operators)
  }

  /** Writes the font into the document with just the glyphs drawn. Call once, before saving. */
  finish() {
    if (!this.ref) return this.font.close()
    const { context } = this.document
    const toFont = 1000 / this.font.upem
    const subset = this.harfbuzz.subset(this.bytes, [0, ...new Set(this.cidGlyph)])
    const name = `HYPDF${this.baseName.includes("Bold") ? "B" : "R"}+${this.baseName}`
    const { ascender, descender } = this.font.extents()
    const [xMin, yMin, xMax, yMax] = fontBox(this.bytes).map((value) => Math.round(value * toFont))
    const fontFile = context.register(context.flateStream(subset, { Length1: subset.byteLength }))
    const descriptor = context.register(context.obj({
      Type: "FontDescriptor", FontName: name, Flags: 4, FontBBox: [xMin, yMin, xMax, yMax], ItalicAngle: 0,
      Ascent: Math.round(ascender * toFont), Descent: Math.round(descender * toFont), CapHeight: Math.round(ascender * toFont), StemV: 80,
      FontFile2: fontFile,
    }))
    // Two bytes per CID: the glyph it draws.
    const map = new Uint8Array(this.cidGlyph.length * 2)
    this.cidGlyph.forEach((glyph, cid) => { map[cid * 2] = glyph >> 8; map[cid * 2 + 1] = glyph & 0xff })
    const descendant = context.register(context.obj({
      Type: "Font", Subtype: "CIDFontType2", BaseFont: name,
      CIDSystemInfo: { Registry: PDFString.of("Adobe"), Ordering: PDFString.of("Identity"), Supplement: PDFNumber.of(0) },
      FontDescriptor: descriptor, DW: 0, W: [1, this.cidWidth.slice(1)], CIDToGIDMap: context.register(context.flateStream(map)),
    }))
    const blocks: string[] = []
    for (let start = 1; start < this.cidText.length; start += 100) {
      const chunk = this.cidText.slice(start, start + 100)
      blocks.push(`${chunk.length} beginbfchar\n${chunk.map((text, offset) => `<${hex(start + offset, 4)}> <${utf16(text)}>`).join("\n")}\nendbfchar`)
    }
    const cmap = [
      "/CIDInit /ProcSet findresource begin", "12 dict begin", "begincmap",
      "/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def", "/CMapName /Adobe-Identity-UCS def", "/CMapType 2 def",
      "1 begincodespacerange", "<0000> <FFFF>", "endcodespacerange", ...blocks,
      "endcmap", "CMapName currentdict /CMap defineresource pop", "end", "end",
    ].join("\n")
    context.assign(this.ref, context.obj({
      Type: "Font", Subtype: "Type0", BaseFont: name, Encoding: "Identity-H",
      DescendantFonts: [descendant], ToUnicode: context.register(context.flateStream(cmap)),
    }))
    this.font.close()
  }
}
