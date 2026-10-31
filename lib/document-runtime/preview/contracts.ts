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
export type PreviewDocument = {
  pageCount: number
  renderPage: (options: PreviewRenderOptions) => Promise<void>
}
export type PreviewLoadTask = { ready: Promise<PreviewDocument>; dispose: () => void }
