"use client"

import { useEffect, useId, useRef, useState, type ReactNode } from "react"
import { PiArrowClockwise, PiArrowsHorizontal, PiCaretLeft, PiCaretRight, PiFilePdf, PiMagnifyingGlassMinus, PiMagnifyingGlassPlus, PiSpinnerGap } from "react-icons/pi"

import type { PreviewDocument, PreviewSource } from "@/lib/document-runtime/preview/contracts"
import { openPdfPreview, previewErrorMessage } from "@/lib/document-runtime/preview/pdf-preview"
import { clampPage, THUMBNAIL_ROW_HEIGHT, thumbnailWindow } from "@/lib/document-runtime/preview/preview-math"

import { PdfPageCanvas } from "./pdf-page-canvas"

const control = "inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-border bg-background px-2.5 text-[11px] font-medium text-foreground shadow-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-foreground/25 disabled:pointer-events-none disabled:opacity-35 dark:shadow-none"

export function PdfPreview({ source, paused = false, controls, description }: { source: PreviewSource | null; paused?: boolean; controls?: ReactNode; /** Replaces the file name and page count under the title, for a preview shown right under its file. */ description?: string }) {
  const [attempt, setAttempt] = useState(0)
  return <section className="min-w-0 overflow-hidden rounded-2xl border border-border bg-card/65 shadow-sm" aria-label="PDF preview">
    <header className="flex min-w-0 flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3.5">
      <div className="min-w-0 flex-1"><h2 className="text-[13px]/[18px] font-semibold">PDF preview</h2><p className="mt-1 truncate text-[11px] text-muted-foreground" title={description ? undefined : source?.title}>{description ?? (source ? `${source.title} · ${source.expectedPageCount} ${source.expectedPageCount === 1 ? "page" : "pages"}` : "Inspect your pages before and after processing.")}</p></div>
      {controls}
    </header>
    {!source || paused ? <div className="flex h-[610px] flex-col items-center justify-center gap-3 px-6 text-center text-muted-foreground">
      {paused ? <PiSpinnerGap className="size-6 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <PiFilePdf className="size-8" aria-hidden="true" />}
      <p role="status" className="text-[13px]/[18px] font-medium text-foreground">{paused ? "Preview paused during PDF processing" : "Your pages will appear here"}</p>
      <p className="max-w-xs text-[12px] leading-5">{paused ? "It resumes when PDF processing finishes. Download remains part of the same one-click action." : "Add a PDF to see its pages here. Original files stay unchanged."}</p>
    </div> : <DocumentView key={`${source.key}:${attempt}`} source={source} onRetry={() => setAttempt((value) => value + 1)} />}
  </section>
}

function DocumentView({ source, onRetry }: { source: PreviewSource; onRetry: () => void }) {
  const [resource, setResource] = useState<{ document?: PreviewDocument; error?: string }>({})
  const [pageNumber, setPageNumber] = useState(1)
  const [pageInput, setPageInput] = useState("1")
  const [zoom, setZoom] = useState<number | "fit">("fit")
  const [width, setWidth] = useState(0)
  const [railScroll, setRailScroll] = useState(0)
  const railRef = useRef<HTMLDivElement>(null)
  const viewportRef = useRef<HTMLDivElement>(null)
  const document = resource.document
  const loaded = Boolean(document)
  const pageInputId = useId()
  const count = document?.pageCount ?? source.expectedPageCount

  useEffect(() => {
    let active = true
    const task = openPdfPreview(source.blob)
    task.ready.then((loaded) => {
      if (active) setResource({ document: loaded })
    }).catch((error) => {
      if (active) setResource({ error: previewErrorMessage(error) })
    })
    return () => { active = false; task.dispose() }
  }, [source.blob])

  useEffect(() => {
    const viewport = viewportRef.current
    if (!viewport) return
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(120, Math.floor(entry.contentRect.width) - 40)))
    observer.observe(viewport)
    return () => observer.disconnect()
  }, [loaded])

  function goToPage(value: number) {
    const page = clampPage(value, count)
    setPageNumber(page)
    setPageInput(String(page))
    viewportRef.current?.scrollTo({ top: 0, left: 0 })
    const rail = railRef.current
    if (rail) {
      const top = (page - 1) * THUMBNAIL_ROW_HEIGHT
      if (top < rail.scrollTop || top + THUMBNAIL_ROW_HEIGHT > rail.scrollTop + rail.clientHeight) {
        rail.scrollTop = Math.max(0, top - (rail.clientHeight - THUMBNAIL_ROW_HEIGHT) / 2)
        setRailScroll(rail.scrollTop)
      }
    }
  }

  const pages = thumbnailWindow(count, railScroll, 550)
  return <div data-preview-document={source.key}>
    <div role="toolbar" aria-label="PDF preview controls" className="flex flex-wrap items-center gap-1.5 border-b border-border px-3 py-2.5">
      <button type="button" className={control} aria-label="Previous PDF page" disabled={!document || pageNumber <= 1} onClick={() => goToPage(pageNumber - 1)}><PiCaretLeft aria-hidden="true" /></button>
      <form className="flex items-center gap-1.5 text-[11px] text-muted-foreground" onSubmit={(event) => { event.preventDefault(); goToPage(Number(pageInput)) }}>
        <label className="sr-only" htmlFor={pageInputId}>Preview page number</label>
        <input id={pageInputId} aria-label="Preview page number" inputMode="numeric" className="h-8 w-12 rounded-lg border border-border bg-background px-1.5 text-center text-[12px]/[16px] text-foreground outline-none focus-visible:ring-2 focus-visible:ring-foreground/25" value={pageInput} disabled={!document} onChange={(event) => setPageInput(event.target.value.replace(/\D/g, ""))} onBlur={() => goToPage(Number(pageInput))} />
        <span><span aria-hidden="true">/ </span><span className="sr-only">of </span>{count}</span>
      </form>
      <button type="button" className={control} aria-label="Next PDF page" disabled={!document || pageNumber >= count} onClick={() => goToPage(pageNumber + 1)}><PiCaretRight aria-hidden="true" /></button>
      <span className="mx-1 h-4 w-px bg-border" aria-hidden="true" />
      <button type="button" className={control} aria-label="Zoom out PDF" disabled={!document || (zoom !== "fit" && zoom <= 0.25)} onClick={() => setZoom((value) => Math.max(0.25, (value === "fit" ? 1 : value) - 0.25))}><PiMagnifyingGlassMinus className="size-3.5" aria-hidden="true" /></button>
      <select aria-label="PDF zoom" className={`${control} w-[92px] px-1.5`} disabled={!document} value={zoom} onChange={(event) => setZoom(event.target.value === "fit" ? "fit" : Number(event.target.value))}>
        <option value="fit">Fit width</option>{[0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 3].map((value) => <option key={value} value={value}>{Math.round(value * 100)}%</option>)}
      </select>
      <button type="button" className={control} aria-label="Zoom in PDF" disabled={!document || (zoom !== "fit" && zoom >= 3)} onClick={() => setZoom((value) => Math.min(3, (value === "fit" ? 1 : value) + 0.25))}><PiMagnifyingGlassPlus className="size-3.5" aria-hidden="true" /></button>
      <button type="button" className={control} aria-label="Fit PDF to width" disabled={!document} onClick={() => setZoom("fit")}><PiArrowsHorizontal className="size-3.5" aria-hidden="true" /></button>
      <button type="button" className={`${control} ml-auto`} aria-label="Retry preview" onClick={onRetry}><PiArrowClockwise className="size-3.5" aria-hidden="true" /></button>
    </div>
    {!document ? <div className="flex h-[550px] flex-col items-center justify-center gap-3 px-6 text-center">
      {resource.error ? <p role="alert" className="max-w-sm text-[12px] leading-5 text-foreground">{resource.error}</p> : <p role="status" className="flex items-center gap-2 text-[12px]/[16px] text-muted-foreground"><PiSpinnerGap className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />Loading local PDF preview…</p>}
      {resource.error && <button type="button" className={control} onClick={onRetry}>Retry preview</button>}
    </div> : <div className="grid h-[550px] min-w-0 grid-cols-[88px_minmax(0,1fr)] sm:grid-cols-[104px_minmax(0,1fr)]">
      <div ref={railRef} aria-label="PDF page thumbnails" className="min-h-0 overflow-y-auto border-r border-border bg-background/50" onScroll={(event) => setRailScroll(event.currentTarget.scrollTop)}>
        <div className="relative" style={{ height: count * THUMBNAIL_ROW_HEIGHT }}>
          {pages.map((page) => <button type="button" key={page} aria-label={`Go to PDF page ${page}`} aria-pressed={page === pageNumber} onClick={() => goToPage(page)}
            className={`absolute inset-x-0 flex h-[120px] flex-col items-center justify-center gap-1 border-l-2 px-1 text-[11px] outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-foreground/30 ${page === pageNumber ? "border-foreground bg-foreground/[0.06] font-semibold text-foreground" : "border-transparent text-muted-foreground hover:bg-muted/60"}`} style={{ top: (page - 1) * THUMBNAIL_ROW_HEIGHT }}>
            <PdfPageCanvas document={document} pageNumber={page} width={72} thumbnail />
            <span>{page}</span>
          </button>)}
        </div>
      </div>
      <div ref={viewportRef} aria-label={`PDF page ${pageNumber} viewport`} tabIndex={0} className="min-h-0 min-w-0 overflow-auto bg-neutral-200/70 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-foreground/30 dark:bg-black/20">
        <div className="w-fit min-w-full p-5">
          {width > 0 && <PdfPageCanvas key={`${pageNumber}:${width}:${zoom}`} document={document} pageNumber={pageNumber} width={width} zoom={zoom} />}
        </div>
      </div>
    </div>}
    <p className="border-t border-border px-4 py-2.5 text-[11px] leading-4 text-muted-foreground">{document ? `Page ${pageNumber} of ${count}. ` : ""}Read-only page preview · original files are unchanged · no uploads</p>
  </div>
}
