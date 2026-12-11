// LaTeX → PDF with BusyTeX: pdfTeX from TeX Live 2026 compiled to WebAssembly (texlyre-busytex, AGPL-3.0-or-later).
// It is browser-only and loaded on first use: the engine (~13 MB) and HellYeah's TeX Live bundle (~28 MB) are
// fetched gzipped from /latex/<version>/ (scripts/sync-latex-assets.mjs) and stay in the browser's cache.
// Nothing leaves the device: the engine has no network access of its own, and shell escape is off.

// Must match BUSYTEX_VERSION and BUNDLE in scripts/sync-latex-assets.mjs.
export const LATEX_VERSION = "1.4.1"
export const LATEX_BUNDLE = "texlive-hellyeah-1"
const BASE = `/latex/${LATEX_VERSION}`

export type LatexFile = { path: string; contents: string | Uint8Array }
export type LatexResult = { pdf: Uint8Array | null; log: string; exitCode: number }
export type EngineProgress = { loaded: number; total: number }

/** A compile that hasn't finished in this long is stuck (an endless macro loop, say); the engine restarts. */
export const COMPILE_TIMEOUT_MS = 90_000

type WorkerMessage = {
  print?: string
  initialized?: unknown
  exception?: string
  latexData?: EngineProgress
  latexDataError?: string
  pdf?: Uint8Array | null
  log?: string
  exit_code?: number
  logs?: Array<{ cmd: string; log: string; stdout: string; stderr: string; exit_code: number }>
}

type Engine = { worker: Worker; wasmUrl: string; busy: Promise<unknown> }

let ready: Promise<Engine> | null = null

/** Fetches a gzipped file with byte-level progress and returns a URL to the decompressed copy. */
async function decompressedUrl(path: string, type: string, onBytes: (loaded: number, total: number) => void) {
  const response = await fetch(path)
  if (!response.ok || !response.body) throw new Error(`The LaTeX engine couldn’t be downloaded (${response.status}). Check your connection and try again.`)
  const total = Number(response.headers.get("Content-Length")) || 0
  let loaded = 0
  const counted = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) { loaded += chunk.byteLength; onBytes(loaded, total); controller.enqueue(chunk) },
  }))
  const blob = await new Response(counted.pipeThrough(new DecompressionStream("gzip") as unknown as TransformStream<Uint8Array, Uint8Array>)).blob()
  return URL.createObjectURL(new Blob([blob], { type }))
}

/** One engine per tab: the first call downloads it (about 41 MB, once), later compiles reuse it. */
export function loadLatexEngine(onProgress: (progress: EngineProgress) => void = () => {}) {
  ready ??= (async () => {
    const parts = { wasm: { loaded: 0, total: 0 }, data: { loaded: 0, total: 0 } }
    const report = () => onProgress({ loaded: parts.wasm.loaded + parts.data.loaded, total: parts.wasm.total + parts.data.total })
    const worker = new Worker(`${BASE}/busytex_worker.js`)
    let wasmUrl = ""
    try {
      const initialized = new Promise<void>((resolve, reject) => {
        worker.addEventListener("message", ({ data }: MessageEvent<WorkerMessage>) => {
          if (data.latexData) { parts.data = data.latexData; report() }
          if (data.latexDataError) reject(new Error(`The LaTeX files couldn’t be downloaded: ${data.latexDataError}`))
          if (data.exception) reject(new Error(data.exception))
          if (data.initialized) resolve()
        })
        worker.addEventListener("error", (event) => { event.preventDefault(); reject(new Error(event.message || "The LaTeX engine failed to start.")) })
      })
      wasmUrl = await decompressedUrl(`${BASE}/busytex.wasm.gz`, "application/wasm", (loaded, total) => { parts.wasm = { loaded, total }; report() })
      const bundle = [`${LATEX_BUNDLE}.js`]
      worker.postMessage({
        busytex_js: "busytex.js", busytex_wasm: wasmUrl, preload_data_packages_js: bundle, data_packages_js: bundle,
        texmf_local: [], preload: true, verbose: "silent", driver: "pdftex_bibtex8",
      })
      await initialized
      return { worker, wasmUrl, busy: Promise.resolve() }
    } catch (error) {
      worker.terminate()
      if (wasmUrl) URL.revokeObjectURL(wasmUrl)
      throw error
    }
  })()
  // A failed load (offline, blocked) can be retried later.
  ready.catch(() => { ready = null })
  return ready
}

function resetEngine(engine: Engine) {
  engine.worker.terminate()
  URL.revokeObjectURL(engine.wasmUrl)
  ready = null
}

/** A path inside the project: no leading slash, no "..", no empty or hidden-control segments. */
export function safeProjectPath(path: string) {
  const parts = path.replaceAll("\\", "/").split("/").map((part) => part.replace(/[\u0000-\u001f]/g, "").trim()).filter((part) => part && part !== "." && part !== "..")
  return parts.join("/")
}

/**
 * Compiles `mainPath` with pdfLaTeX, running BibTeX when there is a .bib file and repeating passes until
 * references settle. Compiles run one at a time; a stuck or crashed engine is replaced for the next one.
 */
export async function compileLatex(files: LatexFile[], mainPath: string, onProgress?: (progress: EngineProgress) => void): Promise<LatexResult> {
  const engine = await loadLatexEngine(onProgress)
  const previous = engine.busy
  const run = previous.catch(() => undefined).then(() => new Promise<LatexResult>((resolve, reject) => {
    const timer = setTimeout(() => { cleanup(); resetEngine(engine); reject(new Error("Compiling took too long, so it was stopped. Check for a command that repeats forever, then try again.")) }, COMPILE_TIMEOUT_MS)
    const onMessage = ({ data }: MessageEvent<WorkerMessage>) => {
      if (data.exception) { cleanup(); resetEngine(engine); reject(new Error(`The LaTeX engine stopped: ${data.exception.split("\n")[0]}`)); return }
      if (!("exit_code" in data)) return
      cleanup()
      resolve({ pdf: data.pdf && data.pdf.length ? data.pdf : null, log: texLogOf(data), exitCode: data.exit_code ?? 1 })
    }
    const onError = (event: ErrorEvent) => { event.preventDefault(); cleanup(); resetEngine(engine); reject(new Error(`The LaTeX engine crashed: ${event.message || "unknown error"}. Try again.`)) }
    function cleanup() { clearTimeout(timer); engine.worker.removeEventListener("message", onMessage); engine.worker.removeEventListener("error", onError) }
    engine.worker.addEventListener("message", onMessage)
    engine.worker.addEventListener("error", onError)
    const project = files.map(({ path, contents }) => ({ path: safeProjectPath(path), contents })).filter(({ path }) => path)
    engine.worker.postMessage({
      files: project, main_tex_path: safeProjectPath(mainPath), bibtex: project.some(({ path }) => path.toLowerCase().endsWith(".bib")),
      makeindex: null, rerun: null, verbose: "silent", driver: "pdftex_bibtex8", data_packages_js: [`${LATEX_BUNDLE}.js`],
    })
  }))
  engine.busy = run
  return run
}

/** The TeX log of the last pass (where errors are), or what the engine printed if TeX never wrote one. */
function texLogOf(data: WorkerMessage) {
  const logs = data.logs ?? []
  const tex = [...logs].reverse().find((entry) => entry.log)
  if (tex) return tex.log
  return logs.map((entry) => [entry.stdout, entry.stderr].filter(Boolean).join("\n")).filter(Boolean).join("\n") || data.log || ""
}
