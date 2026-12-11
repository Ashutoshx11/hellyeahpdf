"use client"

import * as React from "react"
import { PiMagnifyingGlassMinus, PiMagnifyingGlassPlus, PiSpinnerGap } from "react-icons/pi"

import type { PreviewDocument } from "@/lib/document-runtime/preview/contracts"
import { openPdfPreview, previewErrorMessage } from "@/lib/document-runtime/preview/pdf-preview"

import type { PdfBox } from "../model/synctex"

export type PdfPoint = { page: number; x: number; y: number }
export type PdfHighlight = { boxes: PdfBox[]; key: number }

type Props = {
  pdf: Blob | null
  /** Boxes to scroll to and flash, from a jump to the PDF. A new key flashes again. */
  highlight: PdfHighlight | null
  /** A double-click on a page, in points from the page's top-left. */
  onPagePoint?: (point: PdfPoint) => void
  /** A note beside the page count, such as "Out of date". */
  status?: string
  /** Buttons for the toolbar, such as a download. */
  actions?: React.ReactNode
}

const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3]
const GAP = 12
const PADDING = 16

type Layout = { document: PreviewDocument; sizes: Array<{ width: number; height: number }> }

export function LatexPdfView({ pdf, highlight, onPagePoint, status, actions }: Props) {
  const scrollRef = React.useRef<HTMLDivElement>(null)
  // The last PDF that opened stays on screen while the next one opens, so recompiles don't flash or lose the scroll position.
  const [layout, setLayout] = React.useState<Layout | null>(null)
  const [settled, setSettled] = React.useState<{ pdf: Blob; error: string } | null>(null)
  const [zoom, setZoom] = React.useState<number | "fit">("fit")
  const [width, setWidth] = React.useState(0)
  const [currentPage, setCurrentPage] = React.useState(1)
  const loading = pdf !== null && settled?.pdf !== pdf
  const error = pdf && settled?.pdf === pdf ? settled.error : ""
  const shown = pdf ? layout : null

  React.useEffect(() => {
    if (!pdf) return
    let cancelled = false
    const task = openPdfPreview(pdf)
    task.ready.then(async (document) => {
      const sizes = await Promise.all(Array.from({ length: document.pageCount }, (_, index) => document.pageSize(index + 1)))
      if (cancelled) return
      setLayout({ document, sizes })
      setSettled({ pdf, error: "" })
    }).catch((reason) => {
      if (!cancelled) setSettled({ pdf, error: previewErrorMessage(reason) })
    })
    // Dispose after the next layout has taken over, so the old pages never render from a closed document.
    return () => { cancelled = true; setTimeout(() => task.dispose(), 0) }
  }, [pdf])

  React.useEffect(() => {
    const element = scrollRef.current
    if (!element) return
    const observer = new ResizeObserver(() => setWidth(element.clientWidth))
    observer.observe(element)
    setWidth(element.clientWidth)
    return () => observer.disconnect()
  }, [])

  const widest = shown ? Math.max(...shown.sizes.map((size) => size.width)) : 612
  const fitScale = Math.max(0.25, (width - PADDING * 2) / widest)
  const scale = zoom === "fit" ? fitScale : zoom

  // Page tops, to find the page in view and to scroll to boxes.
  const tops = React.useMemo(() => {
    const sizes = shown?.sizes ?? []
    const result: number[] = []
    for (let index = 0; index < sizes.length; index += 1) result.push(index ? result[index - 1] + sizes[index - 1].height * scale + GAP : PADDING)
    return result
  }, [shown, scale])

  const onScroll = React.useCallback(() => {
    const element = scrollRef.current
    if (!element || !tops.length) return
    const middle = element.scrollTop + element.clientHeight / 3
    let page = 1
    for (let index = 0; index < tops.length; index += 1) if (tops[index] <= middle) page = index + 1
    setCurrentPage(page)
  }, [tops])

  // Keep the same place in view when zooming.
  const changeZoom = (next: number | "fit") => {
    const element = scrollRef.current
    const nextScale = next === "fit" ? fitScale : next
    if (element && scale) {
      const ratio = nextScale / scale
      const top = element.scrollTop
      requestAnimationFrame(() => { element.scrollTop = top * ratio })
    }
    setZoom(next)
  }
  const step = (direction: 1 | -1) => {
    const options = direction > 0 ? ZOOMS.filter((value) => value > scale + 0.01) : ZOOMS.filter((value) => value < scale - 0.01).reverse()
    if (options[0]) changeZoom(options[0])
  }

  // Scroll to a jump's first box, once per jump (not again when a recompile changes the layout).
  const scrolledFor = React.useRef(0)
  React.useEffect(() => {
    const element = scrollRef.current
    const first = highlight?.boxes[0]
    if (!element || !highlight || !first || !tops.length || first.page > tops.length || scrolledFor.current === highlight.key) return
    scrolledFor.current = highlight.key
    const top = tops[first.page - 1] + first.y * scale
    element.scrollTo({ top: Math.max(0, top - element.clientHeight / 3), behavior: "smooth" })
  }, [highlight, tops, scale])

  const pageCount = shown?.sizes.length ?? 0

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-border px-3 text-[12px]/[16px] text-muted-foreground">
        <span aria-live="polite">{pageCount ? `Page ${currentPage} of ${pageCount}` : "No PDF yet"}{status && pageCount > 0 && <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-[10.5px] text-foreground">{status}</span>}{loading && pageCount > 0 && <PiSpinnerGap className="ml-2 inline size-3.5 animate-spin motion-reduce:animate-none" aria-label="Updating" />}</span>
        <div className="flex items-center gap-1">
          {actions}
          <button type="button" className="rounded-md p-1 hover:bg-muted hover:text-foreground disabled:opacity-40" onClick={() => step(-1)} disabled={!pageCount || scale <= ZOOMS[0] + 0.01} aria-label="Zoom out"><PiMagnifyingGlassMinus className="size-4" aria-hidden="true" /></button>
          <button type="button" className="min-w-14 rounded-md px-1.5 py-1 tabular-nums hover:bg-muted hover:text-foreground disabled:opacity-40" onClick={() => changeZoom("fit")} disabled={!pageCount} aria-label="Fit to width" title="Fit to width">{zoom === "fit" ? "Fit" : `${Math.round(scale * 100)}%`}</button>
          <button type="button" className="rounded-md p-1 hover:bg-muted hover:text-foreground disabled:opacity-40" onClick={() => step(1)} disabled={!pageCount || scale >= ZOOMS[ZOOMS.length - 1] - 0.01} aria-label="Zoom in"><PiMagnifyingGlassPlus className="size-4" aria-hidden="true" /></button>
        </div>
      </div>
      <div ref={scrollRef} onScroll={onScroll} className="relative min-h-0 flex-1 overflow-auto bg-muted/40" data-latex-pdf="" tabIndex={0} aria-label="PDF preview">
        {error && <p role="alert" className="m-4 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-[13px] leading-5 text-foreground">{error}</p>}
        {!shown && !error && <div className="flex h-full items-center justify-center p-6 text-center text-[13px]/[20px] text-muted-foreground">
          {loading ? <span className="inline-flex items-center gap-2"><PiSpinnerGap className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />Opening the PDF…</span> : "Compile to see your PDF here."}
        </div>}
        {shown && <div className="flex flex-col items-center" style={{ padding: PADDING, gap: GAP, minWidth: "min-content" }}>
          {shown.sizes.map((size, index) => (
            <PdfPage key={index} document={shown.document} pageNumber={index + 1} size={size} scale={scale} root={scrollRef}
              boxes={highlight?.boxes.filter((box) => box.page === index + 1) ?? []} highlightKey={highlight?.key ?? 0} onPagePoint={onPagePoint} />
          ))}
        </div>}
      </div>
    </div>
  )
}

function fadeOut(element: HTMLSpanElement | null) {
  element?.animate([{ opacity: 1 }, { opacity: 1, offset: 0.6 }, { opacity: 0 }], { duration: 2400, fill: "forwards" })
}

function PdfPage({ document, pageNumber, size, scale, root, boxes, highlightKey, onPagePoint }: {
  document: PreviewDocument; pageNumber: number; size: { width: number; height: number }; scale: number
  root: React.RefObject<HTMLDivElement | null>; boxes: PdfBox[]; highlightKey: number; onPagePoint?: (point: PdfPoint) => void
}) {
  const holderRef = React.useRef<HTMLDivElement>(null)
  const frameRef = React.useRef<HTMLDivElement>(null)
  const [near, setNear] = React.useState(false)
  const [rendered, setRendered] = React.useState(false)

  React.useEffect(() => {
    const element = frameRef.current
    if (!element) return
    const observer = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), { root: root.current, rootMargin: "800px 0px" })
    observer.observe(element)
    return () => observer.disconnect()
  }, [root])

  // Render into a new canvas and swap it in when done, so the old page stays visible meanwhile.
  React.useEffect(() => {
    const holder = holderRef.current
    if (!holder) return
    // Far-off pages give their canvas back; a long document would otherwise hold hundreds of MB.
    if (!near) { holder.replaceChildren(); return }
    const controller = new AbortController()
    const canvas = window.document.createElement("canvas")
    canvas.className = "block"
    canvas.setAttribute("role", "img")
    canvas.setAttribute("aria-label", `PDF page ${pageNumber}`)
    canvas.dataset.pdfPage = String(pageNumber)
    document.renderPage({ canvas, pageNumber, width: size.width * scale, zoom: scale, pixelRatio: window.devicePixelRatio, signal: controller.signal })
      .then(() => {
        if (controller.signal.aborted) return
        holder.replaceChildren(canvas)
        setRendered(true)
      })
      .catch(() => { canvas.width = 0; canvas.height = 0 })
    return () => controller.abort()
  }, [document, pageNumber, near, scale, size.width])

  const onDoubleClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!onPagePoint) return
    const rect = event.currentTarget.getBoundingClientRect()
    onPagePoint({ page: pageNumber, x: (event.clientX - rect.left) / scale, y: (event.clientY - rect.top) / scale })
  }

  return (
    <div ref={frameRef} className="relative shrink-0 bg-white shadow-sm ring-1 ring-black/5" style={{ width: size.width * scale, height: size.height * scale }}
      onDoubleClick={onDoubleClick} data-page-number={pageNumber} title={onPagePoint ? "Double-click to find this place in the source" : undefined}>
      <div ref={holderRef} className="absolute inset-0 overflow-hidden" />
      {!rendered && near && <span className="absolute inset-0 flex items-center justify-center text-neutral-400"><PiSpinnerGap className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /></span>}
      {boxes.map((box, index) => (
        // A new key per jump remounts the box, which fades out on its own.
        <span key={`${highlightKey}-${index}`} ref={fadeOut} aria-hidden="true" className="pointer-events-none absolute rounded-sm bg-amber-300/40 ring-2 ring-amber-500/70"
          style={{ left: box.x * scale - 2, top: box.y * scale - 2, width: Math.max(8, box.width * scale) + 4, height: Math.max(8, box.height * scale) + 4 }} />
      ))}
    </div>
  )
}
