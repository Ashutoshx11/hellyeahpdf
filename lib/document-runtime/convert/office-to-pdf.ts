// Office → PDF with LibreOffice compiled to WebAssembly (@matbee/libreoffice-converter, MPL-2.0), the
// engine BentoPDF uses. It is browser-only and loaded on first use.

// Must match the pinned @matbee/libreoffice-converter version that scripts/sync-libreoffice-assets.mjs copies.
export const LIBREOFFICE_VERSION = "2.7.2"
const BASE = `/libreoffice/${LIBREOFFICE_VERSION}`

export const OFFICE_EXTENSIONS = ["doc", "docx", "odt", "rtf", "txt", "html", "htm", "xls", "xlsx", "ods", "csv", "ppt", "pptx", "odp", "odg"] as const
export type OfficeExtension = (typeof OFFICE_EXTENSIONS)[number]

export function officeExtension(fileName: string): OfficeExtension | null {
  const extension = fileName.split(".").pop()?.toLowerCase() ?? ""
  return (OFFICE_EXTENSIONS as readonly string[]).includes(extension) ? (extension as OfficeExtension) : null
}

export type EngineProgress = { loaded: number; total: number }
type Converter = {
  initialize(): Promise<void>
  convert(input: Uint8Array, options: { outputFormat: "pdf"; inputFormat?: string }, filename?: string): Promise<{ data: Uint8Array; mimeType: string }>
}

/** Fetches a gzipped engine file with byte-level progress and returns a URL to the decompressed copy. */
async function decompressedUrl(path: string, type: string, onBytes: (bytes: number, total: number) => void) {
  const response = await fetch(path)
  if (!response.ok || !response.body) throw new Error(`The converter engine couldn’t be downloaded (${response.status}). Check your connection and try again.`)
  const total = Number(response.headers.get("Content-Length")) || 0
  let loaded = 0
  const counted = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) { loaded += chunk.byteLength; onBytes(loaded, total); controller.enqueue(chunk) },
  }))
  const blob = await new Response(counted.pipeThrough(new DecompressionStream("gzip") as unknown as TransformStream<Uint8Array, Uint8Array>)).blob()
  return URL.createObjectURL(new Blob([blob], { type }))
}

let ready: Promise<Converter> | null = null

/** One converter per tab: the ~77 MB engine downloads once, then later conversions reuse it. */
export function loadOfficeConverter(onProgress: (progress: EngineProgress) => void = () => {}) {
  ready ??= (async () => {
    if (typeof SharedArrayBuffer === "undefined" || !globalThis.crossOriginIsolated) {
      throw new Error("This page needs to reload once before converting. Reload and try again.")
    }
    const parts = { wasm: { loaded: 0, total: 0 }, data: { loaded: 0, total: 0 } }
    const report = () => onProgress({ loaded: parts.wasm.loaded + parts.data.loaded, total: parts.wasm.total + parts.data.total })
    const [wasm, data] = await Promise.all([
      decompressedUrl(`${BASE}/soffice.wasm.gz`, "application/wasm", (loaded, total) => { parts.wasm = { loaded, total }; report() }),
      decompressedUrl(`${BASE}/soffice.data.gz`, "application/octet-stream", (loaded, total) => { parts.data = { loaded, total }; report() }),
    ])
    const { WorkerBrowserConverter } = await import("@matbee/libreoffice-converter/browser")
    const converter = new WorkerBrowserConverter({
      sofficeJs: `${BASE}/soffice.js`,
      sofficeWasm: wasm,
      sofficeData: data,
      sofficeWorkerJs: `${BASE}/soffice.worker.js`,
      browserWorkerJs: `${BASE}/browser.worker.global.js`,
      verbose: false,
    }) as unknown as Converter
    await converter.initialize()
    return converter
  })()
  // A failed load (offline, blocked) can be retried later.
  ready.catch(() => { ready = null })
  return ready
}

export async function convertOfficeFile(converter: Converter, file: File) {
  const extension = officeExtension(file.name)
  if (!extension) throw new Error(`“${file.name}” isn’t a supported document type.`)
  const result = await converter.convert(new Uint8Array(await file.arrayBuffer()), { outputFormat: "pdf", inputFormat: extension }, file.name)
  return new Blob([new Uint8Array(result.data)], { type: "application/pdf" })
}
