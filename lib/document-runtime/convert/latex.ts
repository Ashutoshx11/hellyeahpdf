// LaTeX → PDF with BusyTeX: pdfTeX and XeTeX from TeX Live 2026 compiled to WebAssembly (texlyre-busytex,
// AGPL-3.0-or-later). It is browser-only and loaded on first use from this site's /latex/<version>/
// (scripts/sync-latex-assets.mjs): the engine (~13 MB) and the common TeX files (~28 MB) up front, the XeLaTeX
// format and fonts (~27 MB) on the first XeLaTeX compile, Biber (~31 MB) on the first biblatex compile, and any
// other TeX Live file one at a time when a document asks for it (by file name, from /latex/<version>/tl/).
// Documents never leave the device, and shell escape is off.

// Must match BUSYTEX_VERSION, BUNDLE and XETEX_BUNDLE in scripts/sync-latex-assets.mjs.
export const LATEX_VERSION = "1.4.1"
export const LATEX_BUNDLE = "texlive-hellyeah-3"
export const XETEX_BUNDLE = "texlive-hellyeah-xetex-1"
const BASE = `/latex/${LATEX_VERSION}`

export type LatexEngineName = "pdflatex" | "xelatex"
export type LatexFile = { path: string; contents: string | Uint8Array }
/** `synctex` is the gzipped SyncTeX data that links PDF positions to source lines. */
export type LatexResult = { pdf: Uint8Array | null; synctex: Uint8Array | null; log: string; exitCode: number }
export type EngineProgress = { loaded: number; total: number }
export type CompileOptions = { engine?: LatexEngineName; onProgress?: (progress: EngineProgress) => void }

const DRIVER: Record<LatexEngineName, string> = { pdflatex: "pdftex_bibtex8", xelatex: "xetex_bibtex8_dvipdfmx" }
const BUNDLES: Record<LatexEngineName, string[]> = { pdflatex: [`${LATEX_BUNDLE}.js`], xelatex: [`${LATEX_BUNDLE}.js`, `${XETEX_BUNDLE}.js`] }

/** A compile that hasn't finished in this long is stuck (an endless macro loop, say); the engine restarts. */
export const COMPILE_TIMEOUT_MS = 120_000

type WorkerMessage = {
  print?: string
  initialized?: unknown
  exception?: string
  latexData?: EngineProgress & { name?: string }
  latexDataError?: string
  pdf?: Uint8Array | null
  synctex?: Uint8Array | null
  log?: string
  exit_code?: number
  logs?: Array<{ cmd: string; log: string; stdout: string; stderr: string; exit_code: number }>
}

type Engine = { name: LatexEngineName; worker: Worker; wasmUrl: string; busy: Promise<unknown> }

// One engine at a time: pdfLaTeX and XeLaTeX need different files preloaded, and each holds a few hundred MB.
let current: { name: LatexEngineName; ready: Promise<Engine> } | null = null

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

const absolute = (path: string) => new URL(path, self.location.href).href

/** Starts (or reuses) the engine for `name`; the first start downloads its files, later ones come from the cache. */
export function loadLatexEngine(name: LatexEngineName = "pdflatex", onProgress: (progress: EngineProgress) => void = () => {}) {
  if (current?.name === name) return current.ready
  // The other engine stops once any compile it is running has finished.
  if (current) void current.ready.then((engine) => engine.busy.catch(() => undefined).then(() => stopEngine(engine)), () => undefined)
  const ready = (async () => {
    const parts = new Map<string, EngineProgress>()
    const report = () => {
      let loaded = 0, total = 0
      for (const part of parts.values()) { loaded += part.loaded; total += part.total }
      onProgress({ loaded, total })
    }
    const worker = new Worker(`${BASE}/hellyeah-worker.js`)
    let wasmUrl = ""
    try {
      const initialized = new Promise<void>((resolve, reject) => {
        worker.addEventListener("message", ({ data }: MessageEvent<WorkerMessage>) => {
          if (data.latexData) { parts.set(data.latexData.name ?? "data", data.latexData); report() }
          if (data.latexDataError) reject(new Error(`The LaTeX files couldn’t be downloaded: ${data.latexDataError}`))
          if (data.exception) reject(new Error(data.exception))
          if (data.initialized) resolve()
        })
        worker.addEventListener("error", (event) => { event.preventDefault(); reject(new Error(event.message || "The LaTeX engine failed to start.")) })
      })
      wasmUrl = await decompressedUrl(`${BASE}/busytex.wasm.gz`, "application/wasm", (loaded, total) => { parts.set("wasm", { loaded, total }); report() })
      worker.postMessage({
        busytex_js: "busytex.js", busytex_wasm: wasmUrl, preload_data_packages_js: BUNDLES[name], data_packages_js: BUNDLES[name],
        texmf_local: [], preload: true, verbose: "silent", driver: DRIVER[name],
        // Biber is fetched only when a biblatex document first needs it.
        biber_js: absolute(`${BASE}/biber.js`), biber_wasm: absolute(`${BASE}/biber.wasm`), biber_data: absolute(`${BASE}/biber.data`),
      })
      await initialized
      return { name, worker, wasmUrl, busy: Promise.resolve() }
    } catch (error) {
      worker.terminate()
      if (wasmUrl) URL.revokeObjectURL(wasmUrl)
      throw error
    }
  })()
  const entry = { name, ready }
  current = entry
  // A failed load (offline, blocked) can be retried later.
  ready.catch(() => { if (current === entry) current = null })
  return ready
}

function stopEngine(engine: Engine) {
  engine.worker.terminate()
  URL.revokeObjectURL(engine.wasmUrl)
}

function resetEngine(engine: Engine) {
  stopEngine(engine)
  if (current?.name === engine.name) current = null
}

/** A path inside the project: no leading slash, no "..", no empty or hidden-control segments. */
export function safeProjectPath(path: string) {
  const parts = path.replaceAll("\\", "/").split("/").map((part) => part.replace(/[\u0000-\u001f]/g, "").trim()).filter((part) => part && part !== "." && part !== "..")
  return parts.join("/")
}

const textOf = (file: LatexFile) => (typeof file.contents === "string" ? file.contents : "")
const uncommented = (source: string) => source.replace(/(^|[^\\])%.*$/gm, "$1")

/** biblatex uses Biber unless the document picks backend=bibtex; BusyTeX only notices an explicit backend=biber. */
export function usesBiber(files: LatexFile[]) {
  return files.some((file) => {
    const source = uncommented(textOf(file))
    const load = source.match(/\\(?:usepackage|RequirePackage)\s*(\[[^\]]*\])?\s*\{[^}]*\bbiblatex\b[^}]*\}/)
    return Boolean(load) && !/backend\s*=\s*bibtex/.test(load?.[1] ?? "")
  })
}

/**
 * Compiles `mainPath`, running BibTeX or Biber and makeindex when the document uses them and repeating passes until
 * references settle. Compiles run one at a time; a stuck or crashed engine is replaced for the next one.
 */
export async function compileLatex(files: LatexFile[], mainPath: string, { engine: engineName = "pdflatex", onProgress }: CompileOptions = {}): Promise<LatexResult> {
  const engine = await loadLatexEngine(engineName, onProgress)
  const previous = engine.busy
  const run = previous.catch(() => undefined).then(() => new Promise<LatexResult>((resolve, reject) => {
    const timer = setTimeout(() => { cleanup(); resetEngine(engine); reject(new Error("Compiling took too long, so it was stopped. Check for a command that repeats forever, then try again.")) }, COMPILE_TIMEOUT_MS)
    const onMessage = ({ data }: MessageEvent<WorkerMessage>) => {
      if (data.exception) { cleanup(); resetEngine(engine); reject(new Error(`The LaTeX engine stopped: ${data.exception.split("\n")[0]}`)); return }
      if (!("exit_code" in data)) return
      cleanup()
      resolve({ pdf: data.pdf && data.pdf.length ? data.pdf : null, synctex: data.synctex && data.synctex.length ? data.synctex : null, log: texLogOf(data), exitCode: data.exit_code ?? 1 })
    }
    const onError = (event: ErrorEvent) => { event.preventDefault(); cleanup(); resetEngine(engine); reject(new Error(`The LaTeX engine crashed: ${event.message || "unknown error"}. Try again.`)) }
    function cleanup() { clearTimeout(timer); engine.worker.removeEventListener("message", onMessage); engine.worker.removeEventListener("error", onError) }
    engine.worker.addEventListener("message", onMessage)
    engine.worker.addEventListener("error", onError)
    const project = files.map(({ path, contents }) => ({ path: safeProjectPath(path), contents })).filter(({ path }) => path)
    const biber = usesBiber(project)
    engine.worker.postMessage({
      files: project, main_tex_path: safeProjectPath(mainPath),
      bibtex: project.some(({ path }) => path.toLowerCase().endsWith(".bib")) || null, biber: biber || null,
      makeindex: null, rerun: null, verbose: "silent", driver: DRIVER[engine.name], data_packages_js: BUNDLES[engine.name],
      // Missing TeX Live files are fetched by name from this site (the engine has no other network access).
      remote_endpoint: absolute(`${BASE}/tl`),
    })
  }))
  engine.busy = run
  return run
}

/** The TeX log of the last pass (where errors are), or what the engine printed if TeX never wrote one. */
function texLogOf(data: WorkerMessage) {
  const logs = data.logs ?? []
  const tex = [...logs].reverse().find((entry) => entry.log && !/^(bibtex|biber|makeindex|xdvipdfmx)/.test(entry.cmd))
  const output = logs.map((entry) => [entry.stdout, entry.stderr].filter(Boolean).join("\n")).filter(Boolean).join("\n")
  if (tex) return tex.log
  return output || data.log || ""
}
