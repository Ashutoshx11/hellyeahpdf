// Office → PDF with LibreOffice compiled to WebAssembly (@matbee/libreoffice-converter, MPL-2.0), the
// engine BentoPDF uses. It is browser-only and loaded on first use.

// Must match the pinned @matbee/libreoffice-converter version that scripts/sync-libreoffice-assets.mjs copies.
export const LIBREOFFICE_VERSION = "2.7.2"
const BASE = `/libreoffice/${LIBREOFFICE_VERSION}`
// The converter's worker with our fixes applied (see WORKER_PATCHES in scripts/sync-libreoffice-assets.mjs).
const LIBREOFFICE_WORKER = "browser.worker.patched-1.js"

export const OFFICE_EXTENSIONS = ["doc", "docx", "odt", "rtf", "txt", "html", "htm", "xls", "xlsx", "ods", "csv", "ppt", "pptx", "odp", "odg"] as const
export type OfficeExtension = (typeof OFFICE_EXTENSIONS)[number]

export function officeExtension(fileName: string): OfficeExtension | null {
  const extension = fileName.split(".").pop()?.toLowerCase() ?? ""
  return (OFFICE_EXTENSIONS as readonly string[]).includes(extension) ? (extension as OfficeExtension) : null
}

export type EngineProgress = { loaded: number; total: number }
type Converter = {
  /** The name the next conversion's input is saved under inside the engine; see nameNextDocument. */
  documentName?: string
  /** Rejects with ConversionTimeout if the engine's worker crashes, so the watchdog restarts it at once. */
  crashed?: Promise<never>
  initialize(): Promise<void>
  destroy?(): Promise<void>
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
      browserWorkerJs: `${BASE}/${LIBREOFFICE_WORKER}`,
      verbose: false,
    }) as unknown as Converter
    await converter.initialize()
    converter.crashed = watchForCrash(converter)
    sendDocumentName(converter)
    return converter
  })()
  // A failed load (offline, blocked) can be retried later.
  ready.catch(() => { ready = null })
  return ready
}

export class ConversionTimeout extends Error {}

/**
 * LibreOffice's worker can crash (WebAssembly traps such as "table index is out of bounds") and then never
 * answer. The crash is handled here, so it isn't reported as an error on the page, and it counts as a hang:
 * the watchdog restarts the engine straight away instead of waiting out its deadline.
 */
function watchForCrash(converter: Converter) {
  const worker = (converter as unknown as { worker?: Worker | null }).worker
  const crashed = new Promise<never>((_, reject) => {
    worker?.addEventListener("error", (event) => {
      event.preventDefault()
      reject(new ConversionTimeout(`LibreOffice crashed: ${event.message || "unknown error"}`))
    })
  })
  crashed.catch(() => undefined)
  return crashed
}

/**
 * The package doesn't pass the file name to its worker, which saves every input as "doc.<ext>"; a spreadsheet
 * then prints "doc" as its sheet name in the page header. Each convert message carries the name instead.
 */
function sendDocumentName(converter: Converter) {
  const worker = (converter as unknown as { worker?: Worker | null }).worker
  if (!worker) return
  const post = worker.postMessage.bind(worker)
  worker.postMessage = ((message: unknown, transfer?: Transferable[]) => {
    const named = message && typeof message === "object" && (message as { type?: unknown }).type === "convert" && converter.documentName
    post(named ? { ...message, documentName: converter.documentName } : message, transfer ?? [])
  }) as Worker["postMessage"]
}

/** A file name without its extension, safe as a single path segment inside the engine's file system. */
export function engineDocumentName(fileName: string) {
  const stem = fileName.replace(/\.[^.]*$/, "")
  // eslint-disable-next-line no-control-regex
  const safe = stem.replace(/[\u0000-\u001f/\\]/g, "_").trim().slice(0, 100)
  return safe && safe !== "." && safe !== ".." ? safe : "document"
}

/** Converting is allowed 60 s plus 15 s per MB (at most 10 minutes); a normal document takes a few seconds. */
export function conversionTimeoutMs(bytes: number) {
  return Math.min(600_000, 60_000 + Math.ceil(bytes / 1_048_576) * 15_000)
}

/**
 * Runs `attempt` with a deadline. If it doesn't finish in time, `restart` replaces whatever is stuck (untimed)
 * and the attempt runs once more; a second timeout gives up. Errors other than a timeout are passed through.
 */
export async function withWatchdog<T>(attempt: () => Promise<T>, restart: () => Promise<void>, timeoutMs: number): Promise<T> {
  const once = () => new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new ConversionTimeout("timed out")), timeoutMs)
    attempt().then(resolve, reject).finally(() => clearTimeout(timer))
  })
  try {
    return await once()
  } catch (error) {
    if (!(error instanceof ConversionTimeout)) throw error
    await restart()
    return once()
  }
}

/** Ends a converter whose worker may be stuck: a moment to shut down cleanly, then the worker is terminated. */
async function abandon(converter: Converter) {
  await Promise.race([converter.destroy?.().catch(() => undefined), new Promise((resolve) => setTimeout(resolve, 2_000))])
  ;(converter as unknown as { worker?: Worker | null }).worker?.terminate()
}

/**
 * Converts one document. LibreOffice in WebAssembly occasionally hangs or crashes after loading a document
 * (seen on slow machines); when that happens the engine is restarted, from the browser's cache, and the
 * file is tried once more before it is reported as failed.
 */
export async function convertOfficeFileSafely(file: File, onEngine: (progress: EngineProgress) => void = () => {}) {
  // Only the conversion is timed. Downloading and starting the engine shows its own progress and can take
  // well over a minute on a slow connection or machine, which must not count as a hang.
  await loadOfficeConverter(onEngine)
  try {
    return await withWatchdog(
      async () => convertOfficeFile(await loadOfficeConverter(onEngine), file),
      async () => {
        const stuck = ready
        ready = null
        if (stuck) await stuck.then(abandon, () => undefined)
        await loadOfficeConverter(onEngine)
      },
      conversionTimeoutMs(file.size),
    )
  } catch (error) {
    if (error instanceof ConversionTimeout) throw new Error(`LibreOffice stopped responding while converting “${file.name}”, twice. Reload the page and try again, or save the document in a newer format first.`)
    throw error
  }
}

export async function convertOfficeFile(converter: Converter, file: File) {
  const extension = officeExtension(file.name)
  if (!extension) throw new Error(`“${file.name}” isn’t a supported document type.`)
  const input = new Uint8Array(await file.arrayBuffer())
  converter.documentName = engineDocumentName(file.name)
  const conversion = converter.convert(input, { outputFormat: "pdf", inputFormat: extension }, file.name)
  converter.documentName = undefined
  const result = await (converter.crashed ? Promise.race([conversion, converter.crashed]) : conversion)
  return new Blob([new Uint8Array(result.data)], { type: "application/pdf" })
}
