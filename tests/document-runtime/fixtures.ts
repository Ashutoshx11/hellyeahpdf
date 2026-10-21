import { PDFArray, PDFDocument, PDFRawStream, StandardFonts, decodePDFRawStream, degrees, type PDFPage } from "pdf-lib"

export async function pdfFixture(name: string, labels: string[], width = 240, rotation: number | number[] = 0, title?: string) {
  const document = await PDFDocument.create()
  const font = await document.embedFont(StandardFonts.Helvetica)
  labels.forEach((label, index) => {
    const page = document.addPage([width + index * 10, 400])
    page.setRotation(degrees(Array.isArray(rotation) ? rotation[index] : rotation))
    page.drawText(label, { x: 24, y: 350, size: 20, font })
  })
  if (title) document.setTitle(title)
  return new File([new Uint8Array(await document.save())], name, { type: "application/pdf" })
}

export function pageOperators(page: PDFPage) {
  const contents = page.node.Contents()
  const streams = contents instanceof PDFArray ? contents.asArray() : [contents]
  return streams.map((reference) => {
    const stream = page.doc.context.lookup(reference!)
    if (!(stream instanceof PDFRawStream)) return ""
    return Buffer.from(decodePDFRawStream(stream).decode()).toString("latin1")
  }).join("\n")
}
