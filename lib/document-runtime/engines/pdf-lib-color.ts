import { PDFArray, PDFName } from "pdf-lib"

import type { PdfArtifact, PdfProgress, PdfSource } from "../contracts.ts"
import { openSource, outputBaseName, saveVerified } from "./pdf-lib-adapter.ts"

type Report = (stage: PdfProgress["stage"], completed?: number, total?: number) => void

/**
 * Greyscale or inverted pages without turning them into pictures: text stays selectable and sharp.
 *
 * Each page gets a white sheet drawn under its content and a white rectangle over it with a PDF blend
 * mode (ISO 32000-1 §11.3.5). "Saturation" with a colourless source keeps each colour's lightness and
 * drops its colour; "Difference" with white turns every colour into its opposite. The sheet underneath
 * makes the paper itself opaque, so viewers that start from a transparent page blend against white too.
 * The original colours stay in the file; comments and form fields, drawn on top of the page, are unchanged.
 */
export async function recolorPdf(source: PdfSource, mode: "grayscale" | "invert", report: Report): Promise<PdfArtifact> {
  const document = await openSource(source)
  const { context } = document
  const blend = context.register(context.obj({ Type: "ExtGState", BM: mode === "invert" ? "Difference" : "Saturation", ca: 1, CA: 1 }))
  const pages = document.getPages()

  // Some files share one /Contents array between pages. Each page gets its own copy first, so adding the
  // layers to one page doesn't add them to the others too (two Difference layers would cancel out).
  for (const page of pages) {
    const contents = page.node.Contents()
    if (contents instanceof PDFArray) page.node.set(PDFName.of("Contents"), context.obj(contents.asArray()))
  }

  pages.forEach((page, index) => {
    const { x, y, width, height } = page.getMediaBox()
    const box = `${x} ${y} ${width} ${height} re f`
    page.node.normalize()
    const state = page.node.newExtGState("Recolor", blend)
    const under = context.register(context.flateStream(`q 1 g ${box} Q\n`))
    const over = context.register(context.flateStream(`q ${state.toString()} gs 1 g ${box} Q\n`))
    // normalize() has already wrapped the page's own content in q/Q, so its state can't leak into ours.
    if (!page.node.wrapContentStreams(under, over)) {
      page.node.set(PDFName.of("Contents"), context.obj([under, over]))
    }
    report("transforming", index + 1, pages.length)
  })

  const suffix = mode === "invert" ? "inverted" : "grayscale"
  const bytes = await saveVerified(document, pages.length, `The ${suffix} PDF could not be verified. Your original file is unchanged; please try again.`, report)
  return { blob: new Blob([new Uint8Array(bytes)], { type: "application/pdf" }), fileName: `${outputBaseName(source.file.name)}-${suffix}.pdf`, pageCount: pages.length, sourceIds: [source.id] }
}
