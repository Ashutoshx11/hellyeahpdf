import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRef, PDFString, StandardFonts, degrees, type PDFPage } from "pdf-lib"

// A document with the structure real PDFs carry: bookmarks, links between pages, a web link, a form field,
// metadata and pages that already have a /Rotate. Page tools are checked against it to see what survives.

export const RICH_TITLE = "Quarterly Report"

/**
 * `labels.length` pages, each with its label drawn as text. Bookmarks: one per page ("Go <label>"), with the
 * first bookmark holding a child that points at the last page. Page 1 links to the last page and to a website.
 * The first page's form field is named "name". Rotations apply per page when given.
 */
export async function richPdf(name: string, labels: string[], rotations: number[] = []) {
  const document = await PDFDocument.create()
  const font = await document.embedFont(StandardFonts.Helvetica)
  const pages = labels.map((label, index) => {
    const page = document.addPage([300 + index * 10, 400])
    if (rotations[index]) page.setRotation(degrees(rotations[index]))
    page.drawText(label, { x: 24, y: 350, size: 20, font })
    return page
  })
  const { context } = document
  const last = pages[pages.length - 1]

  const internal = context.register(context.obj({ Type: "Annot", Subtype: "Link", Rect: [20, 20, 120, 60], Border: [0, 0, 0], Dest: [last.ref, "Fit"] }))
  const web = context.register(context.obj({ Type: "Annot", Subtype: "Link", Rect: [130, 20, 230, 60], Border: [0, 0, 0], A: { S: "URI", URI: PDFString.of("https://example.com/") } }))
  pages[0].node.set(PDFName.of("Annots"), context.obj([internal, web]))

  const outlines = context.nextRef()
  const items = pages.map(() => context.nextRef())
  const child = context.nextRef()
  items.forEach((ref, index) => {
    context.assign(ref, context.obj({
      Title: PDFString.of(`Go ${labels[index]}`), Parent: outlines, Dest: [pages[index].ref, "XYZ", null, null, null],
      ...(index > 0 ? { Prev: items[index - 1] } : {}), ...(index < items.length - 1 ? { Next: items[index + 1] } : {}),
      ...(index === 0 ? { First: child, Last: child, Count: 1 } : {}),
    }))
  })
  context.assign(child, context.obj({ Title: PDFString.of("Go back"), Parent: items[0], Dest: [last.ref, "Fit"] }))
  context.assign(outlines, context.obj({ Type: "Outlines", First: items[0], Last: items[items.length - 1], Count: items.length + 1 }))
  document.catalog.set(PDFName.of("Outlines"), outlines)

  const field = document.getForm().createTextField("name")
  field.setText("Asha")
  field.addToPage(pages[0], { x: 24, y: 280, width: 160, height: 24 })

  document.setTitle(RICH_TITLE)
  document.setAuthor("Finance")
  return new File([new Uint8Array(await document.save())], name, { type: "application/pdf" })
}

/** The bookmark tree as nested [title, page index (or -1 when it points nowhere in the document)]. */
export type Bookmark = { title: string; page: number; children: Bookmark[] }

function destPage(document: PDFDocument, item: PDFDict) {
  let dest = item.lookup(PDFName.of("Dest"))
  const action = item.lookup(PDFName.of("A"))
  if (!dest && action instanceof PDFDict) dest = action.lookup(PDFName.of("D"))
  if (!(dest instanceof PDFArray)) return -1
  const target = dest.get(0)
  return target instanceof PDFRef ? document.getPages().findIndex((page) => page.ref === target) : -1
}

export function bookmarks(document: PDFDocument) {
  const read = (first: unknown): Bookmark[] => {
    const list: Bookmark[] = []
    let item = first instanceof PDFDict ? first : undefined
    while (item) {
      const title = item.lookup(PDFName.of("Title"))
      list.push({ title: title instanceof PDFString ? title.decodeText() : String(title), page: destPage(document, item), children: read(item.lookup(PDFName.of("First"))) })
      const next = item.lookup(PDFName.of("Next"))
      item = next instanceof PDFDict ? next : undefined
    }
    return list
  }
  const root = document.catalog.lookup(PDFName.of("Outlines"))
  return root instanceof PDFDict ? read(root.lookup(PDFName.of("First"))) : []
}

/** For each page, its link annotations: the page index an internal link goes to, or the URI of a web link. */
export function links(document: PDFDocument) {
  return document.getPages().map((page: PDFPage): Array<number | string> => {
    const annots = page.node.Annots()
    if (!annots) return []
    return annots.asArray().flatMap((ref): Array<number | string> => {
      const annot = document.context.lookup(ref)
      if (!(annot instanceof PDFDict) || annot.lookup(PDFName.of("Subtype")) !== PDFName.of("Link")) return []
      const action = annot.lookup(PDFName.of("A"))
      const uri = action instanceof PDFDict ? action.lookup(PDFName.of("URI")) : undefined
      if (uri instanceof PDFString) return [uri.decodeText()]
      return [destPage(document, annot)]
    })
  })
}

export function fieldNames(document: PDFDocument) {
  return document.getForm().getFields().map((field) => field.getName())
}
