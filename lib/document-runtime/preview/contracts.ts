import type { PageWord } from "../compare/words.ts"

export type PreviewSource = { key: string; blob: Blob; title: string; expectedPageCount: number }
export type PreviewRenderOptions = {
  canvas: HTMLCanvasElement
  pageNumber: number
  width: number
  maximumHeight?: number
  zoom?: number | "fit"
  pixelRatio?: number
  signal: AbortSignal
  thumbnail?: boolean
  /** Bitmap cap; previews keep the default, image export allows larger pages. */
  maximumPixels?: number
}
/** One run of text on a page: x/y are the baseline start in PDF points from the bottom-left. */
export type PageTextItem = { text: string; x: number; y: number; width: number; fontSize: number; endsLine: boolean }
export type PageText = { width: number; height: number; items: PageTextItem[] }
/** A page's words with boxes, for comparing documents; sizes are the page as shown, in points. */
export type PageWords = { width: number; height: number; words: PageWord[] }
export type PreviewDocument = {
  pageCount: number
  renderPage: (options: PreviewRenderOptions) => Promise<void>
  /** The page's text with positions, for conversions such as PDF to Word. */
  pageText: (pageNumber: number) => Promise<PageText>
  pageWords: (pageNumber: number) => Promise<PageWords>
  /** The page's size as shown (after /Rotate), in points. */
  pageSize: (pageNumber: number) => Promise<{ width: number; height: number }>
}
export type PreviewLoadTask = { ready: Promise<PreviewDocument>; dispose: () => void }
