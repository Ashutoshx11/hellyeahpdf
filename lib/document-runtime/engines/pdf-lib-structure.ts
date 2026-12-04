import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNull, PDFNumber, PDFObjectCopier, PDFRef, PDFStream, PDFString, type PDFObject, type PDFPage } from "pdf-lib"

// Keeps what a reader relies on when pages move into a new document: bookmarks, links between pages, form
// fields and the document's title and author. pdf-lib's copyPages copies only the pages themselves, so on its
// own a split or merge loses the bookmarks and form, and every internal link quietly drags a copy of the page
// it points to into the new file (pages the user meant to leave out stay readable inside it).

type View = PDFObject[]
type Target = { page: number; view: View }
type OutlineNode = { title: PDFObject; target?: Target; action?: PDFDict; open: boolean; style: PDFObject[]; children: OutlineNode[] }

/** What a document's pages point at, read before the pages are copied anywhere. */
export type SourceStructure = {
  document: PDFDocument
  outline: OutlineNode[]
  /** Per page, per position in its /Annots: where an internal link goes (null when it goes nowhere). */
  links: Map<number, Map<number, Target | null>>
  hasForm: boolean
}

/** One stretch of output pages: output page `pages[k]` shows source page `indices[k]` of `structure`. */
export type CopiedPart = { structure: SourceStructure; indices: number[]; pages: PDFPage[] }

const name = (value: string) => PDFName.of(value)
const isText = (value: unknown): value is PDFString | PDFHexString => value instanceof PDFString || value instanceof PDFHexString

/** Named destinations from both the old /Dests dictionary and the /Names /Dests tree. */
function namedDestinations(document: PDFDocument) {
  const named = new Map<string, PDFObject>()
  const oldStyle = document.catalog.lookup(name("Dests"))
  if (oldStyle instanceof PDFDict) for (const [key, value] of oldStyle.entries()) named.set(key.decodeText(), value)
  const walk = (node: unknown, depth: number) => {
    if (!(node instanceof PDFDict) || depth > 32) return
    const names = node.lookup(name("Names"))
    if (names instanceof PDFArray) {
      for (let index = 0; index + 1 < names.size(); index += 2) {
        const key = names.lookup(index)
        if (isText(key)) named.set(key.decodeText(), names.get(index + 1))
      }
    }
    const kids = node.lookup(name("Kids"))
    if (kids instanceof PDFArray) for (let index = 0; index < kids.size(); index += 1) walk(kids.lookup(index), depth + 1)
  }
  const names = document.catalog.lookup(name("Names"))
  if (names instanceof PDFDict) walk(names.lookup(name("Dests")), 0)
  return named
}

/** Resolves a destination (explicit array, name, or a dictionary holding /D) to a page index and view. */
function destinationResolver(document: PDFDocument) {
  const pageIndex = new Map(document.getPages().map((page, index) => [page.ref.tag, index]))
  let named: Map<string, PDFObject> | undefined
  const resolve = (value: PDFObject | undefined, depth = 0): Target | undefined => {
    if (depth > 4 || value === undefined) return undefined
    if (value instanceof PDFRef) return resolve(document.context.lookup(value), depth + 1)
    if (value instanceof PDFName || isText(value)) {
      named ??= namedDestinations(document)
      return resolve(named.get(value.decodeText()), depth + 1)
    }
    if (value instanceof PDFDict) return resolve(value.get(name("D")), depth + 1)
    if (!(value instanceof PDFArray) || !value.size()) return undefined
    const first = value.get(0)
    const page = first instanceof PDFRef ? pageIndex.get(first.tag) : undefined
    if (page === undefined) return undefined
    return { page, view: value.asArray().slice(1).map((item) => (item instanceof PDFRef ? document.context.lookup(item) : item) ?? PDFNull) }
  }
  return resolve
}

/** The internal destination an annotation or bookmark uses: its /Dest, or a GoTo action's /D. */
function internalDestination(dict: PDFDict) {
  const dest = dict.get(name("Dest"))
  if (dest) return { dest, isInternal: true }
  const action = dict.lookup(name("A"))
  if (action instanceof PDFDict && action.lookup(name("S")) === name("GoTo")) return { dest: action.get(name("D")), isInternal: true }
  return { dest: undefined, isInternal: false }
}

function readOutline(document: PDFDocument, resolve: ReturnType<typeof destinationResolver>) {
  const seen = new Set<PDFDict>()
  const read = (first: PDFObject | undefined, depth: number): OutlineNode[] => {
    const nodes: OutlineNode[] = []
    let item = first instanceof PDFRef ? document.context.lookup(first) : first
    while (item instanceof PDFDict && !seen.has(item) && depth < 64) {
      seen.add(item)
      const { dest, isInternal } = internalDestination(item)
      const action = item.lookup(name("A"))
      const count = item.lookup(name("Count"))
      nodes.push({
        title: item.lookup(name("Title")) ?? PDFString.of(""),
        target: isInternal ? resolve(dest) : undefined,
        action: !isInternal && action instanceof PDFDict ? action : undefined,
        open: count instanceof PDFNumber ? count.asNumber() > 0 : false,
        style: ["C", "F"].flatMap((key) => {
          const value = item instanceof PDFDict ? item.lookup(name(key)) : undefined
          return value ? [name(key), value] : []
        }),
        children: read(item.get(name("First")), depth + 1),
      })
      const next = item.get(name("Next"))
      item = next instanceof PDFRef ? document.context.lookup(next) : next
    }
    return nodes
  }
  const root = document.catalog.lookup(name("Outlines"))
  return root instanceof PDFDict ? read(root.get(name("First")), 0) : []
}

function annotationsOf(page: PDFPage) {
  const annots = page.node.lookup(name("Annots"))
  return annots instanceof PDFArray ? annots : undefined
}

function readLinks(document: PDFDocument, resolve: ReturnType<typeof destinationResolver>) {
  const links = new Map<number, Map<number, Target | null>>()
  document.getPages().forEach((page, pageIndex) => {
    const annots = annotationsOf(page)
    if (!annots) return
    for (let position = 0; position < annots.size(); position += 1) {
      const annot = annots.lookup(position)
      if (!(annot instanceof PDFDict) || annot.lookup(name("Subtype")) !== name("Link")) continue
      const { dest, isInternal } = internalDestination(annot)
      if (!isInternal) continue
      if (!links.has(pageIndex)) links.set(pageIndex, new Map())
      links.get(pageIndex)!.set(position, resolve(dest) ?? null)
    }
  })
  return links
}

/**
 * Replaces every reference to a page object outside the page tree itself: dictionary entries are removed and
 * array items become null. Nothing outside the tree (a link, a bookmark, a widget's /P, a structure element)
 * can then pull those pages into another file, or keep a removed page alive inside this one.
 */
function cutPageReferences(document: PDFDocument, pages: Set<string>) {
  const seen = new Set<PDFObject>()
  const visit = (value: PDFObject) => {
    if (seen.has(value)) return
    seen.add(value)
    if (value instanceof PDFDict || value instanceof PDFStream) {
      const dict = value instanceof PDFStream ? value.dict : value
      if (dict.lookup(name("Type")) === name("Pages")) return
      for (const [key, item] of dict.entries()) {
        if (item instanceof PDFRef && pages.has(item.tag)) dict.delete(key)
        else if (!(item instanceof PDFRef)) visit(item)
      }
    } else if (value instanceof PDFArray) {
      for (let index = 0; index < value.size(); index += 1) {
        const item = value.get(index)
        if (item instanceof PDFRef && pages.has(item.tag)) value.set(index, PDFNull)
        else if (!(item instanceof PDFRef)) visit(item)
      }
    }
  }
  // The catalog and the document information are indirect objects too, so this covers everything in the file.
  for (const [, object] of document.context.enumerateIndirectObjects()) visit(object)
}

/**
 * Reads the document's bookmarks and internal links, then detaches them from the page objects so that
 * copyPages copies only the pages asked for. Call once, before copying; restore them with restoreStructure.
 */
export function detachStructure(document: PDFDocument): SourceStructure {
  const resolve = destinationResolver(document)
  const structure: SourceStructure = {
    document,
    outline: readOutline(document, resolve),
    links: readLinks(document, resolve),
    hasForm: document.catalog.lookup(name("AcroForm")) instanceof PDFDict,
  }
  const pages = document.getPages()
  for (const [pageIndex, positions] of structure.links) {
    const annots = annotationsOf(pages[pageIndex])!
    for (const position of positions.keys()) {
      const annot = annots.lookup(position) as PDFDict
      annot.delete(name("Dest"))
      annot.delete(name("A"))
    }
  }
  cutPageReferences(document, new Set(pages.map((page) => page.ref.tag)))
  return structure
}

/** Builds an outline under `parent` from nodes whose pages are found by `pageFor`; nodes without one hand their children up. */
function writeOutline(document: PDFDocument, nodes: Array<{ node: OutlineNode; copy: (value: PDFObject) => PDFObject; pageFor: (target: Target) => PDFRef | undefined }>, exactViews: boolean) {
  const { context } = document
  type Written = { ref: PDFRef; dict: PDFDict; visible: number }
  const build = (list: typeof nodes, parent: PDFRef): Written[] => {
    const written: Written[] = []
    for (const { node, copy, pageFor } of list) {
      const children = node.children.map((child) => ({ node: child, copy, pageFor }))
      const page = node.target ? pageFor(node.target) : undefined
      if (node.target && !page) {
        // The bookmark's page isn't in this document; keep what is under it, one level up.
        written.push(...build(children, parent))
        continue
      }
      if (!node.target && !node.action && !node.children.length) continue
      const ref = context.nextRef()
      const dict = context.obj({ Title: node.title, Parent: parent }) as PDFDict
      for (let index = 0; index + 1 < node.style.length; index += 2) dict.set(node.style[index] as PDFName, copy(node.style[index + 1]))
      if (page) dict.set(name("Dest"), context.obj([page, ...(exactViews ? node.target!.view : [name("Fit")])]))
      else if (node.action) dict.set(name("A"), copy(node.action))
      const kids = build(children, ref)
      if (kids.length) {
        link(kids, dict)
        const descendants = kids.reduce((sum, kid) => sum + 1 + kid.visible, 0)
        dict.set(name("Count"), PDFNumber.of(node.open ? descendants : -kids.length))
      }
      context.assign(ref, dict)
      written.push({ ref, dict, visible: node.open && kids.length ? kids.reduce((sum, kid) => sum + 1 + kid.visible, 0) : 0 })
    }
    return written
  }
  const link = (items: Written[], parent: PDFDict) => {
    items.forEach((item, index) => {
      item.dict.delete(name("Prev"))
      item.dict.delete(name("Next"))
      if (index > 0) item.dict.set(name("Prev"), items[index - 1].ref)
      if (index < items.length - 1) item.dict.set(name("Next"), items[index + 1].ref)
    })
    parent.set(name("First"), items[0].ref)
    parent.set(name("Last"), items[items.length - 1].ref)
  }
  const root = context.nextRef()
  const top = build(nodes, root)
  document.catalog.delete(name("Outlines"))
  if (!top.length) return
  const rootDict = context.obj({ Type: "Outlines" }) as PDFDict
  link(top, rootDict)
  rootDict.set(name("Count"), PDFNumber.of(top.reduce((sum, item) => sum + 1 + item.visible, 0)))
  context.assign(root, rootDict)
  document.catalog.set(name("Outlines"), root)
}

/** The field a widget belongs to, at the top of its /Parent chain, as the reference /Fields would hold. */
function rootField(document: PDFDocument, widget: PDFRef) {
  let ref = widget
  for (let depth = 0; depth < 32; depth += 1) {
    const dict = document.context.lookup(ref)
    const parent = dict instanceof PDFDict ? dict.get(name("Parent")) : undefined
    if (!(parent instanceof PDFRef)) return ref
    ref = parent
  }
  return ref
}

/** Keeps only the widgets that are on a page, and the fields above them; returns whether anything is left. */
function pruneField(document: PDFDocument, ref: PDFRef, onPage: Set<string>, depth = 0): boolean {
  const dict = document.context.lookup(ref)
  if (!(dict instanceof PDFDict) || depth > 32) return false
  const kids = dict.lookup(name("Kids"))
  if (!(kids instanceof PDFArray)) return onPage.has(ref.tag)
  for (let index = kids.size() - 1; index >= 0; index -= 1) {
    const kid = kids.get(index)
    if (!(kid instanceof PDFRef) || !pruneField(document, kid, onPage, depth + 1)) kids.remove(index)
  }
  return kids.size() > 0 || onPage.has(ref.tag)
}

function fieldName(document: PDFDocument, ref: PDFRef) {
  const dict = document.context.lookup(ref)
  const title = dict instanceof PDFDict ? dict.lookup(name("T")) : undefined
  return isText(title) ? title.decodeText() : undefined
}

/** Rebuilds /AcroForm /Fields from the widgets now on the document's pages, renaming fields that would clash. */
function rebuildForm(output: PDFDocument, parts: CopiedPart[]) {
  const onPage = new Set<string>()
  const roots: PDFRef[] = []
  const used = new Set<string>()
  const partOfPage = new Map<string, number>()
  parts.forEach((part, partIndex) => part.pages.forEach((page) => { if (!partOfPage.has(page.ref.tag)) partOfPage.set(page.ref.tag, partIndex) }))
  const rootsByPart = parts.map(() => [] as PDFRef[])
  for (const page of output.getPages()) {
    const annots = annotationsOf(page)
    if (!annots) continue
    for (let position = 0; position < annots.size(); position += 1) {
      const ref = annots.get(position)
      const annot = annots.lookup(position)
      if (!(ref instanceof PDFRef) || !(annot instanceof PDFDict) || annot.lookup(name("Subtype")) !== name("Widget")) continue
      onPage.add(ref.tag)
      const root = rootField(output, ref)
      if (roots.some((known) => known.tag === root.tag)) continue
      roots.push(root)
      rootsByPart[partOfPage.get(page.ref.tag) ?? 0].push(root)
    }
  }
  roots.forEach((root) => pruneField(output, root, onPage))
  // Two documents with a field of the same name would share one value once merged; keep them apart.
  rootsByPart.forEach((list, partIndex) => {
    const names = new Set<string>()
    for (const root of list) {
      const title = fieldName(output, root)
      if (title === undefined) continue
      let unique = title
      for (let copy = partIndex + 1; used.has(unique) && !names.has(unique); copy += 1) unique = `${title}_${copy}`
      names.add(unique)
      used.add(unique)
      if (unique !== title) (output.context.lookup(root) as PDFDict).set(name("T"), PDFHexString.fromText(unique))
    }
  })
  output.catalog.delete(name("AcroForm"))
  if (!roots.length) return
  const form = output.context.obj({ Fields: roots }) as PDFDict
  const resources = output.context.obj({}) as PDFDict
  for (const part of parts) {
    const source = part.structure.document.catalog.lookup(name("AcroForm"))
    if (!(source instanceof PDFDict)) continue
    const copier = PDFObjectCopier.for(part.structure.document.context, output.context)
    for (const key of ["DA", "Q", "NeedAppearances"]) {
      const value = source.get(name(key))
      if (value !== undefined && !form.has(name(key))) form.set(name(key), copier.copy(value))
    }
    const dr = source.lookup(name("DR"))
    if (dr instanceof PDFDict) {
      for (const [category, entries] of dr.entries()) {
        const list = dr.lookup(category)
        if (!(list instanceof PDFDict)) { if (!resources.has(category)) resources.set(category, copier.copy(entries)); continue }
        const target = resources.lookup(category) instanceof PDFDict ? resources.lookup(category) as PDFDict : output.context.obj({}) as PDFDict
        for (const [key, value] of list.entries()) if (!target.has(key)) target.set(key, copier.copy(value))
        resources.set(category, target)
      }
    }
  }
  if (resources.keys().length) form.set(name("DR"), resources)
  output.catalog.set(name("AcroForm"), output.context.register(form))
}

const infoKeys = ["Title", "Author", "Subject", "Keywords", "Creator", "CreationDate"]

/** Copies the document information and language of `source` to `output`. */
export function copyMetadata(source: PDFDocument, output: PDFDocument) {
  const copier = PDFObjectCopier.for(source.context, output.context)
  const from = source.context.lookup(source.context.trailerInfo.Info)
  if (from instanceof PDFDict) {
    let to = output.context.lookup(output.context.trailerInfo.Info)
    if (!(to instanceof PDFDict)) {
      to = output.context.obj({})
      output.context.trailerInfo.Info = output.context.register(to as PDFDict)
    }
    for (const key of infoKeys) {
      const value = from.lookup(name(key))
      if (value !== undefined && !(value instanceof PDFDict) && !(value instanceof PDFArray)) (to as PDFDict).set(name(key), copier.copy(value))
    }
  }
  const lang = source.catalog.lookup(name("Lang"))
  if (lang) output.catalog.set(name("Lang"), copier.copy(lang))
}

export type RestoreOptions = {
  /** Fix internal links on copied pages (and drop the ones whose page didn't come along). Default true. */
  links?: boolean
  /** Rebuild the form from the copied widgets. Default true. */
  forms?: boolean
  /** "exact" keeps each bookmark's view; "fit" shows the whole page (for pages that were redrawn). Default "exact". */
  outline?: "exact" | "fit" | "none"
  /** Copy the first part's title, author and language. Default true. */
  metadata?: boolean
}

/** Rewires bookmarks, links and form fields of the copied parts to the pages now in `output`. */
export function restoreStructure(output: PDFDocument, parts: CopiedPart[], options: RestoreOptions = {}) {
  const { links = true, forms = true, outline = "exact", metadata = true } = options
  const pageFors = parts.map((part) => {
    const map = new Map<number, PDFRef>()
    part.indices.forEach((index, position) => { if (!map.has(index)) map.set(index, part.pages[position].ref) })
    return map
  })

  if (links) {
    // Pages copied twice in one call share their /Annots array; fix each array once.
    const done = new Set<PDFArray>()
    parts.forEach((part, partIndex) => {
      part.indices.forEach((sourceIndex, position) => {
        const slots = part.structure.links.get(sourceIndex)
        const annots = slots && annotationsOf(part.pages[position])
        if (!slots || !annots || done.has(annots)) return
        done.add(annots)
        for (const slot of [...slots.keys()].sort((a, b) => b - a)) {
          const target = slots.get(slot)
          const page = target ? pageFors[partIndex].get(target.page) : undefined
          const annot = annots.lookup(slot)
          if (!(annot instanceof PDFDict)) continue
          if (page) annot.set(name("Dest"), output.context.obj([page, ...target!.view]))
          else annots.remove(slot)
        }
      })
    })
  }

  if (outline !== "none") {
    const nodes = parts.flatMap((part, partIndex) => {
      const copier = PDFObjectCopier.for(part.structure.document.context, output.context)
      const copy = (value: PDFObject) => copier.copy(value)
      return part.structure.outline.map((node) => ({ node, copy, pageFor: (target: Target) => pageFors[partIndex].get(target.page) }))
    })
    writeOutline(output, nodes, outline === "exact")
    const mode = parts[0]?.structure.document.catalog.lookup(name("PageMode"))
    if (mode === name("UseOutlines") && output.catalog.has(name("Outlines"))) output.catalog.set(name("PageMode"), mode)
  }

  if (forms && parts.some((part) => part.structure.hasForm)) rebuildForm(output, parts)
  if (metadata && parts[0]) copyMetadata(parts[0].structure.document, output)
}

/**
 * Before pages are removed from a document in place: drops the bookmarks, links and form fields that would
 * point at them, then cuts every remaining reference so the removed pages really leave the file on save.
 */
export function detachRemovedPages(document: PDFDocument, removed: Set<number>) {
  const pages = document.getPages()
  const resolve = destinationResolver(document)
  const kept = pages.flatMap((page, index) => removed.has(index) ? [] : [{ index, ref: page.ref }])
  const keptRef = new Map(kept.map(({ index, ref }) => [index, ref]))

  // Links on kept pages that go to a removed page.
  for (const [pageIndex, positions] of readLinks(document, resolve)) {
    if (removed.has(pageIndex)) continue
    const annots = annotationsOf(pages[pageIndex])!
    for (const position of [...positions.keys()].sort((a, b) => b - a)) {
      const target = positions.get(position)
      if (!target || removed.has(target.page)) annots.remove(position)
    }
  }

  // Bookmarks: rebuilt in place, minus the ones for removed pages (their children move up).
  const outline = readOutline(document, resolve)
  if (outline.length) {
    const copy = (value: PDFObject) => value
    writeOutline(document, outline.map((node) => ({ node, copy, pageFor: (target: Target) => keptRef.get(target.page) })), true)
  }

  // Form fields whose widgets were all on removed pages.
  const form = document.catalog.lookup(name("AcroForm"))
  if (form instanceof PDFDict) {
    const onPage = new Set<string>()
    for (const { index } of kept) {
      const annots = annotationsOf(pages[index])
      for (let position = 0; annots && position < annots.size(); position += 1) {
        const ref = annots.get(position)
        if (ref instanceof PDFRef) onPage.add(ref.tag)
      }
    }
    const fields = form.lookup(name("Fields"))
    if (fields instanceof PDFArray) {
      for (let index = fields.size() - 1; index >= 0; index -= 1) {
        const field = fields.get(index)
        if (!(field instanceof PDFRef) || !pruneField(document, field, onPage)) fields.remove(index)
      }
    }
    form.delete(name("CO"))
  }

  // Named destinations and an opening view that go to a removed page.
  const openAction = document.catalog.get(name("OpenAction"))
  if (openAction) {
    const target = resolve(openAction instanceof PDFRef ? document.context.lookup(openAction) : openAction)
    if (target && removed.has(target.page)) document.catalog.delete(name("OpenAction"))
  }
  cutPageReferences(document, new Set(pages.filter((_, index) => removed.has(index)).map((page) => page.ref.tag)))
}
