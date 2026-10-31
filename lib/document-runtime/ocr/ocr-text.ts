import type { OcrPage } from "../contracts.ts"
import type { PageText } from "../preview/contracts.ts"

/** A page already has real text when pdf.js finds a reasonable amount of it. */
export function hasText(text: PageText) {
  return text.items.reduce((count, item) => count + item.text.trim().length, 0) >= 20
}

/** Turns OCR lines into the positioned text runs PDF to Word and PDF to Text lay out, in points of the page as shown. */
export function ocrPageText(page: OcrPage, dpi: number): PageText {
  const scale = 72 / dpi
  const pageWidth = page.imageWidth * scale
  const pageHeight = page.imageHeight * scale
  return {
    width: pageWidth,
    height: pageHeight,
    items: page.lines.filter((line) => line.words.length).map((line) => {
      const x0 = Math.min(...line.words.map((word) => word.box[0]))
      const x1 = Math.max(...line.words.map((word) => word.box[2]))
      const top = Math.min(...line.words.map((word) => word.box[1]))
      return {
        text: line.words.map((word) => word.text).join(" "),
        x: x0 * scale,
        y: pageHeight - line.baseline * scale,
        width: (x1 - x0) * scale,
        // Cap height is about 70% of the font size.
        fontSize: Math.max(1, ((line.baseline - top) * scale) / 0.7),
        endsLine: true,
      }
    }),
  }
}
