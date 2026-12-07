// Must match the pinned @embedpdf/pdfium version that scripts/sync-embedpdf-assets.mjs copies to /public.
export const PDFIUM_VERSION = "2.15.1"
export const EDITOR_ASSETS = `/embedpdf/${PDFIUM_VERSION}`
/** pdfium.wasm's size in bytes, for the download progress shown while the editor loads. */
export const PDFIUM_BYTES = 4646932
