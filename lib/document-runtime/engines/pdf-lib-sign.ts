import { degrees } from "pdf-lib"

import { DocumentJobError, type PdfArtifact, type PdfProgress, type PdfSource, type PlacedImage } from "../contracts.ts"
import { displayedPage, openSource, outputBaseName, saveVerified } from "./pdf-lib-adapter.ts"

type Report = (stage: PdfProgress["stage"], completed?: number, total?: number) => void

/**
 * Draws pictures (signatures, initials) into the pages, where they were placed on the page as shown.
 * Each picture is embedded once however often it is used. It becomes part of the page, like ink on paper:
 * a visible signature, not a certificate-based digital signature.
 */
export async function placeImages(source: PdfSource, images: PlacedImage[], report: Report): Promise<PdfArtifact> {
  const document = await openSource(source)
  const pages = document.getPages()
  const total = images.reduce((sum, image) => sum + image.placements.length, 0)
  let done = 0

  for (const image of images) {
    let embedded
    try {
      embedded = await document.embedPng(new Uint8Array(await image.png.arrayBuffer()))
    } catch {
      throw new DocumentJobError("INVALID_REQUEST", "The signature picture couldn’t be read. Create it again and retry.")
    }
    for (const { pageIndex, box: [left, top, width, height] } of image.placements) {
      const page = pages[pageIndex]
      if (!page) throw new DocumentJobError("INVALID_REQUEST", `This PDF has no page ${pageIndex + 1}.`)
      const shown = displayedPage(page)
      // The picture's bottom-left corner on the page as shown, turned with the page so it reads upright.
      const corner = shown.toPage(left * shown.width, (1 - top - height) * shown.height)
      page.drawImage(embedded, { x: corner.x, y: corner.y, width: width * shown.width, height: height * shown.height, rotate: degrees(corner.angle) })
      report("transforming", done += 1, total)
    }
  }

  const bytes = await saveVerified(document, pages.length, "The signed PDF could not be verified. Your original file is unchanged; please try again.", report)
  return { blob: new Blob([new Uint8Array(bytes)], { type: "application/pdf" }), fileName: `${outputBaseName(source.file.name)}-signed.pdf`, pageCount: pages.length, sourceIds: [source.id], changed: total }
}
