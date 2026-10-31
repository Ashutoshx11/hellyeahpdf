import { degrees } from "pdf-lib"

import { DocumentJobError, type OcrPage, type PdfArtifact, type PdfProgress, type PdfSource } from "../contracts.ts"
import { browserFonts, displayedPage, fontPicker, type FontLoader } from "./pdf-lib-annotate.ts"
import { openSource, outputBaseName, saveVerified } from "./pdf-lib-adapter.ts"

type Report = (stage: PdfProgress["stage"], completed?: number, total?: number) => void

/**
 * Makes scanned pages searchable: every recognised word is written, invisibly, over the place it appears
 * in the image, sized to the word's width so selecting and searching line up with the scan. The pages
 * themselves are untouched. Hindi words are shaped like any other Hindi text; words in scripts the fonts
 * can't show are left out of the layer rather than added as wrong text.
 */
export async function addTextLayer(source: PdfSource, pages: OcrPage[], report: Report, loadFont: FontLoader = browserFonts): Promise<PdfArtifact> {
  const document = await openSource(source)
  const all = document.getPages()
  const pick = fontPicker(document, loadFont)
  let written = 0

  for (const [index, ocr] of pages.entries()) {
    const page = all[ocr.pageIndex]
    if (!page) throw new DocumentJobError("INVALID_REQUEST", `Page ${ocr.pageIndex + 1} isn’t in this PDF.`)
    const shown = displayedPage(page)
    const scale = shown.width / ocr.imageWidth
    for (const line of ocr.lines) {
      for (const word of line.words) {
        const text = word.text.trim()
        if (!text) continue
        const [x0, y0, x1, y1] = word.box
        const width = (x1 - x0) * scale
        if (width <= 0 || y1 <= y0) continue
        let picked: Awaited<ReturnType<typeof pick>>
        try { picked = await pick({ font: "sans", bold: false, fontSize: 1 }, text) } catch { continue }
        if (picked.width <= 0) continue
        // Sized so the word spans exactly its box; it sits on the line's baseline (or the box bottom).
        const size = width / picked.width
        const baseline = Math.min(Math.max(line.baseline, y0), y1)
        const at = shown.toPage(x0 * scale, shown.height - baseline * scale)
        picked.draw(page, text, { x: at.x, y: at.y, size, opacity: 0, rotate: degrees(at.angle) })
        written += 1
      }
    }
    report("transforming", index + 1, pages.length)
  }
  if (!written) throw new DocumentJobError("INVALID_REQUEST", "No text was recognised on these pages, so nothing was added.")
  await pick.finish()
  report("saving")
  const bytes = await saveVerified(document, all.length, "The searchable PDF could not be verified. Your original is unchanged.")
  return {
    blob: new Blob([new Uint8Array(bytes)], { type: "application/pdf" }), fileName: `${outputBaseName(source.file.name)}-searchable.pdf`,
    pageCount: all.length, sourceIds: [source.id], changed: written,
  }
}
