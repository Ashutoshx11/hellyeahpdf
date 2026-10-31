import assert from "node:assert/strict"
import { test } from "node:test"
import { readFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { dirname, join } from "node:path"
import fontkit from "@pdf-lib/fontkit"
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, decodePDFRawStream, degrees } from "pdf-lib"
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs"

import { NOTO_DEVANAGARI_VERSION, stampText } from "../../lib/document-runtime/engines/pdf-lib-annotate.ts"
import { textToPdf } from "../../lib/document-runtime/engines/pdf-lib-text.ts"
import { HARFBUZZ_VERSION, HarfBuzz } from "../../lib/document-runtime/shaping/harfbuzz.ts"
import type { TextStamp } from "../../lib/document-runtime/contracts.ts"
import { nodeFonts } from "./node-fonts.ts"

const require = createRequire(import.meta.url)
const report = () => {}
const stamp = (patch: Partial<TextStamp>): TextStamp => ({ text: "", position: "top-left", fontSize: 18, color: "#000000", opacity: 1, rotation: 0, font: "sans", bold: false, ...patch })

async function blank(pages = 1, rotation = 0) {
  const document = await PDFDocument.create()
  for (let index = 0; index < pages; index += 1) document.addPage([400, 300]).setRotation(degrees(rotation))
  return { id: "A", file: new File([new Uint8Array(await document.save())], "letter.pdf", { type: "application/pdf" }) }
}

/** What pdf.js reads from each page, joined in reading order. */
async function readBack(blob: Blob) {
  const loading = getDocument({ data: new Uint8Array(await blob.arrayBuffer()), standardFontDataUrl: `${dirname(require.resolve("pdfjs-dist/package.json"))}/standard_fonts/` })
  const document = await loading.promise
  const pages: string[] = []
  for (let number = 1; number <= document.numPages; number += 1) {
    const content = await (await document.getPage(number)).getTextContent()
    pages.push(content.items.map((item) => ("str" in item ? item.str : "")).filter((text) => text.trim()).join(" "))
  }
  await loading.destroy()
  return pages
}

function contentOf(document: PDFDocument, pageIndex = 0) {
  const contents = document.getPage(pageIndex).node.Contents()
  const streams = contents instanceof PDFArray ? contents.asArray() : [contents!]
  return streams.map((reference) => {
    const stream = document.context.lookup(reference)
    return stream instanceof PDFRawStream ? Buffer.from(decodePDFRawStream(stream).decode()).toString("latin1") : ""
  }).join("\n")
}

/** The page's Type0 font, its embedded subset (parsed) and its size. */
function embeddedFont(document: PDFDocument) {
  const fonts = document.getPage(0).node.Resources()!.lookup(PDFName.of("Font"), PDFDict)
  const type0 = fonts.values().map((ref) => document.context.lookup(ref, PDFDict)).find((font) => font.get(PDFName.of("Subtype")) === PDFName.of("Type0"))!
  const descendant = type0.lookup(PDFName.of("DescendantFonts"), PDFArray).lookup(0, PDFDict)
  const file = descendant.lookup(PDFName.of("FontDescriptor"), PDFDict).lookup(PDFName.of("FontFile2")) as PDFRawStream
  const bytes = decodePDFRawStream(file).decode()
  return { type0, descendant, name: String(type0.get(PDFName.of("BaseFont"))), parsed: fontkit.create(Buffer.from(bytes)), size: file.contents.length }
}

test("HarfBuzz reorders vowel signs and forms conjuncts and half letters", async () => {
  const harfbuzz = await HarfBuzz.load(await nodeFonts.harfbuzz())
  const font = harfbuzz.openFont(await nodeFonts.devanagari(false))
  const ids = (text: string) => font.shape(text).map((glyph) => glyph.id)
  const nominal = (character: string) => ids(character)[0]
  // कि: the vowel sign ि is drawn before क, though it is typed after it.
  const ki = ids("कि")
  assert.equal(ki.length, 2)
  assert.equal(ki[1], nominal("क"))
  assert.notEqual(ki[0], nominal("क"))
  // क्ष is one conjunct glyph, not क + ् + ष.
  assert.equal(ids("क्ष").length, 1)
  assert.notEqual(ids("क्ष")[0], nominal("क"))
  // स् before a consonant becomes a half form.
  assert.ok(!ids("स्त").includes(nominal("्")))
  font.close()
})

test("a Hindi stamp is shaped, embedded as a small subset, and reads back as the text typed", async () => {
  const text = "गोपनीय – किताब क्षत्रिय ₹ 500"
  const artifact = await stampText(await blank(2), [stamp({ text, bold: true })], "all", 1, report, nodeFonts)
  const document = await PDFDocument.load(await artifact.blob.arrayBuffer())
  const font = embeddedFont(document)
  assert.match(font.name, /^\/HYPDFB\+NotoSansDevanagari-Bold$/)
  assert.equal(String(font.type0.get(PDFName.of("Encoding"))), "/Identity-H")
  // Only the glyphs used: a few kilobytes out of the 217 KB font, and every one of them has an outline.
  assert.ok(font.size < 20_000, `subset is ${font.size} bytes`)
  const harfbuzz = await HarfBuzz.load(await nodeFonts.harfbuzz())
  const shaper = harfbuzz.openFont(await nodeFonts.devanagari(true))
  const drawnAll = shaper.shape(text).map((glyph) => glyph.id)
  const drawn = drawnAll.filter((id) => id !== shaper.shape(" ")[0].id)
  shaper.close()
  for (const id of drawn) assert.ok((font.parsed.getGlyph(id).path as unknown as { commands: unknown[] }).commands.length > 0, `glyph ${id} has no outline`)
  // Every shaped glyph is drawn: the page writes CIDs, which the font's CIDToGIDMap turns into glyphs.
  const map = decodePDFRawStream(font.descendant.lookup(PDFName.of("CIDToGIDMap")) as PDFRawStream).decode()
  const glyphOf = (cid: number) => (map[cid * 2] << 8) | map[cid * 2 + 1]
  const shown = [...contentOf(document).matchAll(/<([0-9A-F]{4})> Tj/g)].map((match) => glyphOf(parseInt(match[1], 16)))
  assert.deepEqual([...new Set(shown)].sort((x, y) => x - y), [...new Set(drawnAll)].sort((x, y) => x - y))
  // Search and copy give back exactly what was typed, on both pages.
  assert.deepEqual(await readBack(artifact.blob), [text, text])
})

test("a Hindi stamp on a page shown turned still runs along the visible top", async () => {
  const artifact = await stampText(await blank(1, 90), [stamp({ text: "पृष्ठ 1", position: "top-center" })], "all", 1, report, nodeFonts)
  assert.deepEqual(await readBack(artifact.blob), ["पृष्ठ 1"])
  // On a page turned 90°, text along the visible top is written turned 90° in the page's own space.
  assert.match(contentOf(await PDFDocument.load(await artifact.blob.arrayBuffer())), /\n0 1 -1 0 [\d.]+ [\d.]+ Tm/)
})

test("Text to PDF sets a document with any Hindi in Noto Sans Devanagari, Latin lines included", async () => {
  const text = "बैठक के नोट्स\nMeeting notes, Monday\nकुल राशि: ₹ 4,500"
  const artifact = await textToPdf({ text, fontSize: 12, pageSize: "a4", font: "sans", title: "Notes" }, report, nodeFonts)
  const document = await PDFDocument.load(await artifact.blob.arrayBuffer())
  const fonts = document.getPage(0).node.Resources()!.lookup(PDFName.of("Font"), PDFDict)
  assert.equal(fonts.keys().length, 1, "one typeface for the whole document")
  assert.deepEqual(await readBack(artifact.blob), [text.replaceAll("\n", " ")])
})

test("the pinned Noto Sans Devanagari and harfbuzzjs versions match the installed packages", async () => {
  const noto = JSON.parse(await readFile(join(dirname(require.resolve("@expo-google-fonts/noto-sans-devanagari/package.json")), "package.json"), "utf8")).version
  const harfbuzz = JSON.parse(await readFile(join(dirname(require.resolve("harfbuzzjs/dist/harfbuzz.wasm")), "..", "package.json"), "utf8")).version
  assert.equal(NOTO_DEVANAGARI_VERSION, noto)
  assert.equal(HARFBUZZ_VERSION, harfbuzz)
})

test("hard cases copy back exactly as typed: nukta, reph, conjuncts, marks, Devanagari digits and mixed Latin", async () => {
  const samples = [
    "किताब क्षत्रिय धर्म नमस्ते राशि",
    "श्रीमान् प्रधानमंत्री द्वारा हस्ताक्षरित",
    "ज़िंदगी कृपया ध्यान दें। क़ानून",
    "अनुच्छेद २१: प्राण और दैहिक स्वतंत्रता",
    "पृष्ठ 3 / 12 · दिनांक 01-11-2026",
  ]
  const artifact = await stampText(await blank(samples.length), samples.map((text, index) => stamp({ text, position: (["top-left", "top-right", "bottom-left", "bottom-right", "center"] as const)[index], fontSize: 9 })), "1", 1, report, nodeFonts)
  const loading = getDocument({ data: new Uint8Array(await artifact.blob.arrayBuffer()), standardFontDataUrl: `${dirname(require.resolve("pdfjs-dist/package.json"))}/standard_fonts/` })
  const document = await loading.promise
  // Joined without separators: pdf.js must not have split any word with a space.
  const items = (await (await document.getPage(1)).getTextContent()).items.map((item) => ("str" in item ? item.str : ""))
  await loading.destroy()
  const read = items.join("")
  for (const sample of samples) assert.ok(read.includes(sample), `“${sample}” read back as part of “${read}”`)
})

test("text starting in Latin still has its Hindi shaped: each script is shaped on its own", async () => {
  const { scriptRuns } = await import("../../lib/document-runtime/shaping/harfbuzz.ts")
  const runs = (text: string) => scriptRuns(text).map(({ start, end }) => text.slice(start, end))
  assert.deepEqual(runs("Total: किताब 12, Page 3"), ["Total: ", "किताब 12, ", "Page 3"])
  assert.deepEqual(runs("  १२ पृष्ठ"), ["  १२ पृष्ठ"])
  assert.deepEqual(runs("₹ 500"), ["₹ 500"])

  const harfbuzz = await HarfBuzz.load(await nodeFonts.harfbuzz())
  const font = harfbuzz.openFont(await nodeFonts.devanagari(false))
  const alone = font.shape("किताब क्षत्रिय").map((glyph) => glyph.id)
  const mixed = font.shape("Total: किताब क्षत्रिय")
  // The Hindi glyphs are the same as when the Hindi stands alone (ि before क, conjuncts formed)…
  assert.deepEqual(mixed.slice(-alone.length).map((glyph) => glyph.id), alone)
  // …and clusters still point into the whole text.
  assert.equal(mixed.at(-alone.length)!.cluster, "Total: ".length)
  font.close()
})
