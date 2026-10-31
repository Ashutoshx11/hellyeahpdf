import { PDFHexString, PDFName, type PDFPage } from "pdf-lib"

import { DocumentJobError, type ChangeMark, type PdfArtifact, type PdfProgress, type PdfSource } from "../contracts.ts"
import { openSource, outputBaseName, saveVerified } from "./pdf-lib-adapter.ts"

type Report = (stage: PdfProgress["stage"], completed?: number, total?: number) => void
type Rect = [number, number, number, number]

const ADDED = [0.22, 0.74, 0.38]
const REMOVED = [0.88, 0.22, 0.2]

function bounds(rects: Rect[]): Rect {
  return [Math.min(...rects.map((rect) => rect[0])), Math.min(...rects.map((rect) => rect[1])), Math.max(...rects.map((rect) => rect[2])), Math.max(...rects.map((rect) => rect[3]))]
}

const round = (value: number) => Math.round(value * 100) / 100

/**
 * A highlight over the rectangles, with its own appearance (multiplied, so the words stay readable)
 * because not every viewer draws highlights that come without one.
 */
function highlight(page: PDFPage, rects: Rect[], note: string) {
  const { context } = page.doc
  const rect = bounds(rects)
  const fill = rects.map(([x0, y0, x1, y1]) => `${round(x0)} ${round(y0)} ${round(x1 - x0)} ${round(y1 - y0)} re`).join(" ")
  const appearance = context.register(context.flateStream(`/Mark gs ${ADDED.join(" ")} rg ${fill} f`, {
    Type: "XObject", Subtype: "Form", BBox: rect,
    Resources: { ExtGState: { Mark: { Type: "ExtGState", BM: "Multiply", ca: 0.45 } } },
  }))
  return context.obj({
    Type: "Annot", Subtype: "Highlight", Rect: rect, F: 4, C: ADDED, CA: 0.45,
    QuadPoints: rects.flatMap(([x0, y0, x1, y1]) => [x0, y1, x1, y1, x0, y0, x1, y0]),
    Contents: PDFHexString.fromText(note), T: PDFHexString.fromText("Hell Yeah PDF compare"),
    AP: { N: appearance },
  })
}

/** A closed sticky note just after the word, where the removed words were, holding them. */
function stickyNote(page: PDFPage, rect: Rect, note: string) {
  const [, , x, y] = rect
  return page.doc.context.obj({
    Type: "Annot", Subtype: "Text", Rect: [x + 1, y, x + 19, y + 18], F: 4, C: REMOVED, Name: "Comment", Open: false,
    Contents: PDFHexString.fromText(note), T: PDFHexString.fromText("Hell Yeah PDF compare"),
  })
}

/** Marks what changed on a copy of the revised PDF: highlights on new words, notes where words were removed. */
export async function markChanges(source: PdfSource, marks: ChangeMark[], report: Report): Promise<PdfArtifact> {
  const document = await openSource(source)
  const pages = document.getPages()
  marks.forEach((mark, index) => {
    const page = pages[mark.pageIndex]
    if (!page) throw new DocumentJobError("INVALID_REQUEST", "A change points to a page this PDF doesn’t have. Compare the files again.")
    const annotation = mark.kind === "added" ? highlight(page, mark.rects, mark.note) : stickyNote(page, mark.rects[0], mark.note)
    const reference = document.context.register(annotation)
    annotation.set(PDFName.of("P"), page.ref)
    page.node.addAnnot(reference)
    if (index % 50 === 0) report("transforming", index + 1, marks.length)
  })
  const bytes = await saveVerified(document, pages.length, "The marked-up PDF could not be verified. Your original file is unchanged; please try again.", report)
  return { blob: new Blob([new Uint8Array(bytes)], { type: "application/pdf" }), fileName: `${outputBaseName(source.file.name)}-changes.pdf`, pageCount: pages.length, sourceIds: [source.id], changed: marks.length }
}
