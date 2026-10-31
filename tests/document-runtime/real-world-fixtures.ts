import { randomBytes } from "node:crypto"
import { deflateSync } from "node:zlib"
import { PDFDocument, PDFName, PDFRawStream, StandardFonts, degrees, rgb } from "pdf-lib"

import { nodeQpdf } from "./qpdf-node.ts"

export type RealWorldFixture = { name: string; file: File; pages: number; note: string }

const pdfFile = (name: string, bytes: Uint8Array) => new File([new Uint8Array(bytes)], name, { type: "application/pdf" })

/** Re-writes a PDF with qpdf, the way other producers lay files out (object streams, linearization…). */
async function viaQpdf(bytes: Uint8Array, args: string[]) {
  const qpdf = await nodeQpdf()
  qpdf.FS.writeFile("/in.pdf", bytes)
  try { qpdf.callMain([...args, "/in.pdf", "/out.pdf"]) } catch { /* exit status */ }
  return qpdf.FS.readFile("/out.pdf")
}

async function textDocument(pages: number, label: string) {
  const document = await PDFDocument.create()
  const font = await document.embedFont(StandardFonts.TimesRoman)
  for (let index = 0; index < pages; index += 1) {
    const page = document.addPage([595, 842])
    for (let line = 0; line < 40; line += 1) page.drawText(`${label} ${index + 1} · line ${line + 1} · GSTIN 27ABCDE1234F1Z5 · ₹ amounts`.replace("₹", "Rs."), { x: 40, y: 800 - line * 19, size: 10, font })
  }
  return document
}

/** Synthetic stand-ins for the document shapes real users bring. Each one is built, not downloaded. */
export async function realWorldFixtures(): Promise<RealWorldFixture[]> {
  const fixtures: RealWorldFixture[] = []

  // 1. Text-heavy statement saved with object + cross-reference streams (Acrobat/Word style).
  const statement = await (await textDocument(6, "Statement")).save({ useObjectStreams: false })
  fixtures.push({ name: "object-streams.pdf", file: pdfFile("object-streams.pdf", await viaQpdf(statement, ["--object-streams=generate"])), pages: 6, note: "object and xref streams" })

  // 2. Linearized ("fast web view") copy, common for downloaded bank and government PDFs.
  fixtures.push({ name: "linearized.pdf", file: pdfFile("linearized.pdf", await viaQpdf(statement, ["--linearize"])), pages: 6, note: "linearized" })

  // 3. Scan-like pages: one big incompressible image per page.
  const scan = await PDFDocument.create()
  for (let index = 0; index < 3; index += 1) {
    const ref = scan.context.register(PDFRawStream.of(scan.context.obj({ Type: "XObject", Subtype: "Image", Width: 600, Height: 840, BitsPerComponent: 8, ColorSpace: "DeviceGray", Filter: "FlateDecode" }), deflateSync(randomBytes(600 * 840))))
    const page = scan.addPage([595, 842])
    page.node.setXObject(PDFName.of("Scan"), ref)
    page.pushOperators()
  }
  fixtures.push({ name: "scanned.pdf", file: pdfFile("scanned.pdf", await scan.save()), pages: 3, note: "image-only scan pages" })

  // 4. Mixed geometry: rotated pages, a CropBox inside the MediaBox, tiny and maximum-size pages.
  const geometry = await PDFDocument.create()
  const font = await geometry.embedFont(StandardFonts.Helvetica)
  const rotated = geometry.addPage([842, 595])
  rotated.setRotation(degrees(90))
  rotated.drawText("ROTATED 90", { x: 40, y: 500, size: 24, font })
  geometry.addPage([595, 842]).setRotation(degrees(270))
  const cropped = geometry.addPage([612, 792])
  cropped.setCropBox(50, 50, 400, 500)
  cropped.drawRectangle({ x: 60, y: 60, width: 100, height: 100, color: rgb(0.2, 0.4, 0.8) })
  geometry.addPage([72, 72])
  geometry.addPage([14_400, 14_400])
  fixtures.push({ name: "odd-geometry.pdf", file: pdfFile("odd-geometry.pdf", await geometry.save()), pages: 5, note: "rotation, CropBox, 1-inch and 200-inch pages" })

  // 5. A filled-in AcroForm, like GST or tax forms.
  const form = await PDFDocument.create()
  const formPage = form.addPage([595, 842])
  const acro = form.getForm()
  const field = acro.createTextField("taxpayer.name")
  field.setText("Asha Traders")
  field.addToPage(formPage, { x: 50, y: 700, width: 300, height: 24 })
  const box = acro.createCheckBox("declaration")
  box.check()
  box.addToPage(formPage, { x: 50, y: 650, width: 16, height: 16 })
  fixtures.push({ name: "form.pdf", file: pdfFile("form.pdf", await form.save()), pages: 1, note: "filled AcroForm fields" })

  // 6. Long document.
  fixtures.push({ name: "long.pdf", file: pdfFile("long.pdf", await (await textDocument(400, "Ledger")).save()), pages: 400, note: "400 pages" })

  // 7. Old-style file: classic xref table, no object streams.
  fixtures.push({ name: "classic-xref.pdf", file: pdfFile("classic-xref.pdf", await viaQpdf(statement, ["--object-streams=disable", "--force-version=1.3"])), pages: 6, note: "PDF 1.3 with a classic xref table" })

  return fixtures
}

/** A PDF cut off mid-file, like an interrupted download. */
export async function truncatedPdf() {
  const bytes = await (await textDocument(4, "Cut")).save()
  return pdfFile("truncated.pdf", bytes.subarray(0, Math.floor(bytes.length * 0.6)))
}
