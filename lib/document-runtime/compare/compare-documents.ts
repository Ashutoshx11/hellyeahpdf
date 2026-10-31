// Compares two PDFs in the browser: their words, page by page in reading order, and how each pair of
// pages looks, so changes to pictures and drawings are caught too.

import { openPdfPreview } from "../preview/pdf-preview.ts"
import { changesBetween, pixelDifference, type Change } from "./diff.ts"
import type { PageWord } from "./words.ts"

export type PageSize = { width: number; height: number }
export type CompareResult = {
  /** Word changes, or null when the documents are too different to compare word by word. */
  changes: Change[] | null
  /** Page numbers (from 1) that look different although no words on them changed. */
  visual: number[]
  /** Pages only one file has, with no word changes on them (such as an added blank or scanned page). */
  onlyIn: { original: number[]; revised: number[] }
  original: { pages: PageSize[]; words: number }
  revised: { pages: PageSize[]; words: number }
}
export type CompareProgress = { stage: "reading" | "looking"; done: number; total: number }

// Share of pixels that may differ (anti-aliasing, tiny shifts) before a page counts as looking different.
const VISUAL_LIMIT = 0.004

async function render(document: { renderPage: (options: { canvas: HTMLCanvasElement; pageNumber: number; width: number; pixelRatio: number; signal: AbortSignal }) => Promise<void> }, pageNumber: number, signal: AbortSignal) {
  const canvas = window.document.createElement("canvas")
  await document.renderPage({ canvas, pageNumber, width: 240, pixelRatio: 1, signal })
  const pixels = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height).data
  canvas.width = 0
  canvas.height = 0
  return pixels
}

export async function compareDocuments(original: Blob, revised: Blob, options: { signal: AbortSignal; onProgress?: (progress: CompareProgress) => void }): Promise<CompareResult> {
  const tasks = [openPdfPreview(original), openPdfPreview(revised)]
  const cancel = () => tasks.forEach((task) => task.dispose())
  options.signal.addEventListener("abort", cancel, { once: true })
  try {
    const [left, right] = await Promise.all(tasks.map((task) => task.ready))
    const total = left.pageCount + right.pageCount
    let done = 0
    const read = async (document: typeof left) => {
      const pages: PageSize[] = []
      const words: PageWord[] = []
      for (let pageNumber = 1; pageNumber <= document.pageCount; pageNumber += 1) {
        if (options.signal.aborted) throw new DOMException("Cancelled", "AbortError")
        const page = await document.pageWords(pageNumber)
        pages.push({ width: page.width, height: page.height })
        words.push(...page.words)
        options.onProgress?.({ stage: "reading", done: done += 1, total })
      }
      return { pages, words }
    }
    const before = await read(left)
    const after = await read(right)
    const changes = changesBetween(before.words, after.words)

    const touched = { original: new Set<number>(), revised: new Set<number>() }
    for (const change of changes ?? []) {
      change.removed.forEach((word) => touched.original.add(word.page))
      change.added.forEach((word) => touched.revised.add(word.page))
    }
    const visual: number[] = []
    const pairs = Math.min(left.pageCount, right.pageCount)
    for (let pageNumber = 1; pageNumber <= pairs; pageNumber += 1) {
      if (options.signal.aborted) throw new DOMException("Cancelled", "AbortError")
      if (!touched.original.has(pageNumber) && !touched.revised.has(pageNumber)) {
        const difference = pixelDifference(await render(left, pageNumber, options.signal), await render(right, pageNumber, options.signal))
        if (difference > VISUAL_LIMIT) visual.push(pageNumber)
      }
      options.onProgress?.({ stage: "looking", done: pageNumber, total: pairs })
    }
    const unpaired = (count: number, side: Set<number>) => Array.from({ length: Math.max(0, count - pairs) }, (_, index) => pairs + index + 1).filter((page) => !side.has(page))
    const onlyIn = { original: unpaired(left.pageCount, touched.original), revised: unpaired(right.pageCount, touched.revised) }
    return { changes, visual, onlyIn, original: { pages: before.pages, words: before.words.length }, revised: { pages: after.pages, words: after.words.length } }
  } finally {
    options.signal.removeEventListener("abort", cancel)
    cancel()
  }
}
