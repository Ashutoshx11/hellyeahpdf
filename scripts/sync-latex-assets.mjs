import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { createReadStream, createWriteStream, existsSync } from "node:fs"
import { cp, mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import { Readable } from "node:stream"
import { pipeline } from "node:stream/promises"
import { fileURLToPath } from "node:url"
import { gzipSync } from "node:zlib"

import { packageReader, readPackageIndex } from "./latex/emscripten-package.mjs"

// The LaTeX tool's engine: BusyTeX (pdfTeX from TeX Live 2026, compiled to WebAssembly) as packaged by
// texlyre-busytex (AGPL-3.0-or-later). Its release archive is pinned by SHA-256 and kept in node_modules/.cache,
// so it downloads once per machine. TeX Live's "extra" set is 326 MB; scripts/latex/bundle.txt picks the
// ~65 MB that common documents use (see scripts/latex/README.md), served gzipped from /latex/<version>/ and
// preloaded. Every other TeX Live file is served one by one from /latex/<version>/tl/<name>; kpathsea fetches one
// by name from this site only when a document asks for it. Biber (for biblatex) and the XeLaTeX format load only
// when a document needs them.
export const BUSYTEX_VERSION = "1.4.1"
const ARCHIVE_URL = `https://github.com/TeXlyre/texlyre-busytex/releases/download/assets-v${BUSYTEX_VERSION}/busytex-assets.tar.gz`
const ARCHIVE_SHA256 = "4f63731fe4ec9238d877846074ab424350add6f6e956944def389e6752d2c78b"
// Bump with every change to bundle.txt or the loader below: files under /latex/<version>/ are cached for a year.
// Must match LATEX_BUNDLE in lib/document-runtime/convert/latex.ts.
export const BUNDLE = "texlive-hellyeah-3"
// Loaded on the first XeLaTeX compile: the format file, which the engine opens by path, and the OpenType fonts,
// which fontconfig finds by name only when they're on disk. The main bundle's ls-R lists them, so kpathsea finds
// them by file name too once they're loaded.
export const XETEX_BUNDLE = "texlive-hellyeah-xetex-1"
const XETEX_FILES = [
  "/texlive/texmf-dist/texmf-var/web2c/xetex/xelatex.fmt",
  "/texlive/fonts.conf",
  "/texlive/icudt78l.dat",
  ...["lm", "lm-math", "tex-gyre", "tex-gyre-math", "libertine", "fontawesome5", "academicons"].map((family) => `/texlive/texmf-dist/fonts/opentype/public/${family}/`),
  ...["marvosym", "academicons"].map((family) => `/texlive/texmf-dist/fonts/truetype/public/${family}/`),
]
// Served on demand from /latex/<version>/tl/. Not ConTeXt, font metrics for other programs, sources or LaTeX's
// pre-release copies; the formats and the preloaded bundle are loaded another way.
const ON_DEMAND = "tl"
const notOnDemand = /^\/texlive\/texmf-dist\/(fonts\/(afm|source)|tex\/context|tex\/latex-dev|texmf-var|doc|source)\//

const projectDirectory = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const cacheDirectory = join(projectDirectory, "node_modules", ".cache", "hellyeah-latex")
const archivePath = join(cacheDirectory, `busytex-assets-${BUSYTEX_VERSION}.tar.gz`)
const extractDirectory = join(cacheDirectory, `busytex-${BUSYTEX_VERSION}`)
const destination = join(projectDirectory, "public", "latex", BUSYTEX_VERSION)
const listPath = join(projectDirectory, "scripts", "latex", "bundle.txt")
const extrasPath = join(projectDirectory, "scripts", "latex", "extra-packages.json")
const extrasDirectory = join(cacheDirectory, "texlive-2025")
const PDFTEX_MAP = "/texlive/texmf-dist/texmf-var/fonts/map/pdftex/updmap/pdftex.map"
const ENGINE_FILES = ["busytex.js", "busytex.wasm", "busytex_pipeline.js", "busytex_worker.js", "busytex_biber.js", "biber.js", "biber.wasm", "biber.data"]
const SOURCE_PACKAGE = "texlive-extra"

const hashFile = (path, algorithm) => new Promise((done, fail) => {
  const hash = createHash(algorithm)
  createReadStream(path).on("data", (chunk) => hash.update(chunk)).on("end", () => done(hash.digest("hex"))).on("error", fail)
})

async function ensureArchive() {
  if (existsSync(archivePath) && await hashFile(archivePath, "sha256") === ARCHIVE_SHA256) return
  await mkdir(cacheDirectory, { recursive: true })
  console.log(`Downloading the BusyTeX ${BUSYTEX_VERSION} release (~500 MB, once)…`)
  const response = await fetch(ARCHIVE_URL)
  if (!response.ok || !response.body) throw new Error(`BusyTeX download failed: ${response.status} ${ARCHIVE_URL}`)
  const partial = `${archivePath}.partial`
  await pipeline(Readable.fromWeb(response.body), createWriteStream(partial))
  const actual = await hashFile(partial, "sha256")
  if (actual !== ARCHIVE_SHA256) {
    await rm(partial, { force: true })
    throw new Error(`BusyTeX archive checksum mismatch: expected ${ARCHIVE_SHA256}, got ${actual}`)
  }
  await rename(partial, archivePath)
}

async function ensureExtracted() {
  const wanted = [...ENGINE_FILES, `${SOURCE_PACKAGE}.js`, `${SOURCE_PACKAGE}.data`]
  if (wanted.every((file) => existsSync(join(extractDirectory, "busytex", file)))) return
  await mkdir(extractDirectory, { recursive: true })
  execFileSync("tar", ["-xzf", archivePath, "-C", extractDirectory, ...wanted.map((file) => `busytex/${file}`)], { stdio: "inherit" })
}

/**
 * The packages in extra-packages.json, downloaded once into node_modules/.cache (any mirror; the sha512 decides) and
 * unpacked. Returns their files as [{ path: "/texlive/texmf-dist/…", file }] plus the font map files to merge.
 */
async function ensureExtraPackages() {
  const { mirrors, packages } = JSON.parse(await readFile(extrasPath, "utf8"))
  const files = []
  const maps = []
  for (const [name, { sha512, maps: mapNames = [] }] of Object.entries(packages)) {
    const archive = join(extrasDirectory, `${name}.tar.xz`)
    const unpacked = join(extrasDirectory, name)
    const verified = existsSync(archive) && await hashFile(archive, "sha512") === sha512
    if (!verified) {
      await mkdir(extrasDirectory, { recursive: true })
      let lastError = null
      for (const mirror of mirrors) {
        try {
          const response = await fetch(`${mirror}${name}.tar.xz`)
          if (!response.ok || !response.body) throw new Error(`${response.status} ${mirror}${name}.tar.xz`)
          await pipeline(Readable.fromWeb(response.body), createWriteStream(`${archive}.partial`))
          const actual = await hashFile(`${archive}.partial`, "sha512")
          if (actual !== sha512) throw new Error(`checksum mismatch for ${name} from ${mirror}`)
          await rename(`${archive}.partial`, archive)
          lastError = null
          break
        } catch (error) {
          lastError = error
        }
      }
      if (lastError) throw new Error(`TeX Live package ${name} couldn't be downloaded: ${lastError.message}`)
    }
    // TeX Live's package archives hold texmf-dist's folders (tex/, fonts/…) and tlpkg/ with the package's metadata.
    if (!verified || !existsSync(join(unpacked, "tlpkg"))) {
      await rm(unpacked, { recursive: true, force: true })
      await mkdir(unpacked, { recursive: true })
      execFileSync("tar", ["-xJf", archive, "-C", unpacked], { stdio: "inherit" })
    }
    for (const file of await readdir(unpacked, { recursive: true, withFileTypes: true })) {
      if (!file.isFile()) continue
      const full = join(file.parentPath, file.name)
      const relative = full.slice(unpacked.length + 1)
      if (relative.startsWith("tlpkg/")) continue
      const path = `/texlive/texmf-dist/${relative}`
      files.push({ path, file: full })
      if (mapNames.includes(file.name) && path.includes("/fonts/map/dvips/")) maps.push(full)
    }
    const missingMaps = mapNames.filter((map) => !maps.some((path) => path.endsWith(`/${map}`)))
    if (missingMaps.length) throw new Error(`TeX Live package ${name} has no ${missingMaps.join(", ")}`)
  }
  return { files, maps }
}

/** The bundle list: "dir/" takes everything under it, anything else is one file; paths are under /texlive/ unless absolute. */
function parseList(text) {
  return text.split("\n").map((line) => line.trim()).filter((line) => line && !line.startsWith("#"))
}

/** A kpathsea filename database (ls-R) for every file under `root`. */
function lsR(root, paths) {
  const tree = new Map([[".", new Set()]])
  for (const path of paths) {
    if (!path.startsWith(root)) continue
    const parts = path.slice(root.length).split("/")
    for (let depth = 0; depth < parts.length; depth++) {
      const directory = depth === 0 ? "." : `./${parts.slice(0, depth).join("/")}`
      if (!tree.has(directory)) tree.set(directory, new Set())
      tree.get(directory).add(parts[depth])
    }
  }
  tree.get(".").add("ls-R")
  const blocks = [...tree].map(([directory, entries]) => `${directory === "." ? "./:\n.:" : `${directory}:`}\n${[...entries].join("\n")}\n`)
  return `% ls-R -- filename database for kpathsea; do not change this line.\n\n${blocks.join("\n")}\n`
}

/** A small file-packager loader for the uncompressed bundle (the shape BusyTeX's pipeline expects of one). */
function loader(name, directories, files, size, provides) {
  return `${provides.map((name) => `// \\ProvidesPackage{${name}}`).join("\n")}
// HellYeah's TeX Live bundle for BusyTeX, generated by scripts/sync-latex-assets.mjs from texlive-extra
// (TeX Live 2026). Files: ${files.length}. The data is gzipped; progress is posted as { latexData: { name, loaded, total } }.
var Module = typeof BusytexPipeline != 'undefined' ? BusytexPipeline : {};
(() => {
  const DATA = ${JSON.stringify(`${name}.data.gz`)}, SIZE = ${size};
  const DIRECTORIES = ${JSON.stringify(directories)};
  const FILES = ${JSON.stringify(files)};
  const data = (async () => {
    const response = await fetch(new URL(DATA, self.location.href));
    if (!response.ok || !response.body) throw new Error('The LaTeX files could not be downloaded (' + response.status + ')');
    const total = Number(response.headers.get('Content-Length')) || 0;
    let loaded = 0;
    const counted = response.body.pipeThrough(new TransformStream({ transform(chunk, controller) { loaded += chunk.byteLength; self.postMessage({ latexData: { name: ${JSON.stringify(name)}, loaded, total } }); controller.enqueue(chunk); } }));
    const reader = counted.pipeThrough(new DecompressionStream('gzip')).getReader();
    const bytes = new Uint8Array(SIZE);
    let offset = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (offset + value.length > SIZE) throw new Error('The LaTeX files are larger than expected');
      bytes.set(value, offset);
      offset += value.length;
    }
    if (offset !== SIZE) throw new Error('The LaTeX files were cut short');
    return bytes;
  })();
  data.catch((error) => self.postMessage({ latexDataError: String(error && error.message || error) }));
  function runWithFS(Module) {
    for (const [parent, name] of DIRECTORIES) Module['FS_createPath'](parent, name, true, true);
    Module['addRunDependency']('datafile_${name}');
    data.then((bytes) => {
      for (const [path, start, end] of FILES) Module['FS_createDataFile'](path, null, bytes.subarray(start, end), true, true, true);
      Module['removeRunDependency']('datafile_${name}');
    });
  }
  if (Module['calledRun']) runWithFS(Module);
  else (Module['preRun'] ??= []).push(runWithFS);
})();
`
}

/** Picks the files `rules` name ("dir/" takes everything under it) and fails on a rule that matches nothing. */
function pick(index, rules, listName) {
  const picked = index.files.filter(({ filename }) => !filename.endsWith("/ls-R") && rules.some((rule) => rule.endsWith("/") ? filename.startsWith(rule) : filename === rule))
  const missing = rules.filter((rule) => !picked.some(({ filename }) => rule.endsWith("/") ? filename.startsWith(rule) : filename === rule))
  if (missing.length) throw new Error(`${listName} names files that TeX Live ${SOURCE_PACKAGE} doesn't have:\n${missing.join("\n")}`)
  return picked
}

/** Writes one preloadable data package (gzipped data and its loader); `indexed` paths get kpathsea's ls-R indexes. */
async function writeBundle(name, picked, read, indexed = null, replaced = new Map()) {
  const contents = picked.map((file) => ({ path: file.filename, bytes: replaced.get(file.filename) ?? read(file) }))
  const paths = indexed
  if (paths) for (const root of ["/texlive/texmf-dist/", "/texlive/texmf-dist/texmf-var/", "/texlive/texmf-dist/texmf-config/"]) {
    contents.push({ path: `${root}ls-R`, bytes: new TextEncoder().encode(lsR(root, paths)) })
  }
  contents.sort((a, b) => (a.path < b.path ? -1 : 1))

  const directories = new Set()
  for (const { path } of contents) for (let at = path.indexOf("/", 1); at > 0; at = path.indexOf("/", at + 1)) directories.add(path.slice(0, at))
  const size = contents.reduce((sum, { bytes }) => sum + bytes.length, 0)
  const data = new Uint8Array(size)
  const files = []
  let offset = 0
  for (const { path, bytes } of contents) {
    data.set(bytes, offset)
    files.push([path, offset, offset + bytes.length])
    offset += bytes.length
  }
  const provides = [...new Set(contents.filter(({ path }) => path.endsWith(".sty")).map(({ path }) => path.slice(path.lastIndexOf("/") + 1, -4)))].sort()
  const createPaths = [...directories].sort().map((directory) => [directory.slice(0, directory.lastIndexOf("/")) || "/", directory.slice(directory.lastIndexOf("/") + 1)])
  await writeFile(join(destination, `${name}.data.gz`), gzipSync(data, { level: 9 }))
  await writeFile(join(destination, `${name}.js`), loader(name, createPaths, files, size, provides))
  return { count: files.length, size }
}

/**
 * Where a file is served under tl/. The engine requests tl/<kpathsea format>/<name as TeX asked for it>, and
 * next.config.ts rewrites any request without a file of its own to tl/<name>. TeX asks for font metrics without
 * their extension (cmr10, not cmr10.tfm), so .tfm files live only at tl/3/<base>; \input may leave off .tex, so
 * .tex files are at both tl/<name> and tl/26/<base>.
 */
function servedAt(name) {
  const dot = name.lastIndexOf(".")
  const [base, extension] = dot > 0 ? [name.slice(0, dot), name.slice(dot + 1)] : [name, ""]
  if (extension === "tfm") return [`3/${base}`]
  if (extension === "tex") return [name, `26/${base}`]
  return [name]
}

/**
 * Every other TeX Live file, one per name under /latex/<version>/tl/ (see servedAt). Where two files share a name,
 * the one under tex/latex/ wins, then the first in TeX Live's order.
 */
async function writeOnDemand(index, read, preloaded, extras) {
  const byName = new Map()
  for (const file of index.files) {
    const { filename } = file
    if (preloaded.has(filename) || !filename.startsWith("/texlive/texmf-dist/") || filename.endsWith("/ls-R") || notOnDemand.test(filename)) continue
    const name = filename.slice(filename.lastIndexOf("/") + 1)
    if (!name || name.length > 255 || /[?#%\\]/.test(name)) continue
    const current = byName.get(name)
    if (!current || (!current.filename.includes("/tex/latex/") && filename.includes("/tex/latex/"))) byName.set(name, file)
  }
  // TeX Live 2025 additions fill only names the extra set doesn't have. OpenType and TrueType copies are left out:
  // XeTeX finds fonts only on disk (see XETEX_FILES), and pdfTeX uses the Type 1 ones.
  const extraFiles = new Map()
  for (const { path, file } of extras) {
    const name = path.slice(path.lastIndexOf("/") + 1)
    if (byName.has(name) || extraFiles.has(name) || notOnDemand.test(path) || /\/fonts\/(opentype|truetype)\//.test(path) || !name || name.length > 255 || /[?#%\\]/.test(name)) continue
    if (preloaded.has(path)) continue
    extraFiles.set(name, file)
  }
  const directory = join(destination, ON_DEMAND)
  for (const folder of ["", "3", "26"]) await mkdir(join(directory, folder), { recursive: true })
  let size = 0
  const served = []
  const write = async (name, bytes) => {
    for (const target of servedAt(name)) {
      size += bytes.length
      served.push(target)
      await writeFile(join(directory, target), bytes)
    }
  }
  for (const [name, file] of byName) await write(name, read(file))
  for (const [name, file] of extraFiles) await write(name, await readFile(file))
  // The worker answers requests for anything not listed here without the network (scripts/latex/hellyeah-worker.js).
  await writeFile(join(destination, "tl-index.txt.gz"), gzipSync(served.sort().join("\n"), { level: 9 }))
  return { count: byName.size + extraFiles.size, size, extras: extraFiles.size }
}

async function buildBundles() {
  const source = join(extractDirectory, "busytex")
  const index = readPackageIndex(await readFile(join(source, `${SOURCE_PACKAGE}.js`), "utf8"))
  const read = packageReader(index, await readFile(join(source, `${SOURCE_PACKAGE}.data`)))
  const rules = parseList(await readFile(listPath, "utf8")).map((rule) => (rule.startsWith("/") ? rule : `/texlive/${rule}`))
  const core = pick(index, rules, "bundle.txt")
  const xetex = pick(index, XETEX_FILES, "XETEX_FILES")
  const extras = await ensureExtraPackages()
  // pdfTeX finds a font's Type 1 file through pdftex.map, so the added fonts' maps join it (as updmap would).
  const pdftexMap = core.find(({ filename }) => filename === PDFTEX_MAP)
  if (!pdftexMap) throw new Error(`bundle.txt must include ${PDFTEX_MAP}`)
  const addedMaps = await Promise.all(extras.maps.map((path) => readFile(path, "utf8")))
  const mergedMap = new TextEncoder().encode(`${new TextDecoder().decode(read(pdftexMap))}\n${addedMaps.join("\n")}\n`)
  const main = await writeBundle(BUNDLE, core, read, [...core, ...xetex].map(({ filename }) => filename), new Map([[PDFTEX_MAP, mergedMap]]))
  await writeBundle(XETEX_BUNDLE, xetex, read)
  const onDemand = await writeOnDemand(index, read, new Set([...core, ...xetex].map(({ filename }) => filename)), extras.files)
  return { ...main, onDemand }
}

const listHash = createHash("sha256").update(await readFile(listPath)).update(await readFile(extrasPath)).update(await readFile(join(projectDirectory, "scripts", "latex", "hellyeah-worker.js"))).update(await readFile(fileURLToPath(import.meta.url))).digest("hex").slice(0, 16)
const stamp = `${BUSYTEX_VERSION}:${BUNDLE}:${listHash}`
const stampPath = join(destination, "STAMP")
if ((await readFile(stampPath, "utf8").catch(() => "")) === stamp) {
  console.log(`Local LaTeX engine ${BUSYTEX_VERSION} already at /latex/${BUSYTEX_VERSION}/`)
} else {
  await ensureArchive()
  await ensureExtracted()
  await rm(destination, { recursive: true, force: true })
  await mkdir(destination, { recursive: true })
  const source = join(extractDirectory, "busytex")
  // Biber's wasm and data are fetched by its own loader, so they're served as they are (the host compresses them).
  for (const file of ENGINE_FILES.filter((file) => file !== "busytex.wasm")) await cp(join(source, file), join(destination, file))
  await writeFile(join(destination, "busytex.wasm.gz"), gzipSync(await readFile(join(source, "busytex.wasm")), { level: 9 }))
  await cp(join(projectDirectory, "scripts", "latex", "hellyeah-worker.js"), join(destination, "hellyeah-worker.js"))
  const { count, size, onDemand } = await buildBundles()
  await writeFile(join(destination, "NOTICE.txt"), [
    `BusyTeX WebAssembly build from texlyre-busytex ${BUSYTEX_VERSION} (AGPL-3.0-or-later): https://github.com/TeXlyre/texlyre-busytex`,
    `Built from BusyTeX (https://github.com/busytex/busytex) and TeX Live 2026 (https://tug.org/texlive/), whose programs`,
    "and packages are under their own free licenses: https://tug.org/texlive/copying.html",
    "Sources: https://github.com/TeX-Live/texlive-source and https://github.com/TeXlyre/texlyre-busytex-build",
    `${BUNDLE}.js/.data.gz hold ${count} files picked from TeX Live's ${SOURCE_PACKAGE} set by scripts/latex/bundle.txt.`,
    `${ON_DEMAND}/ holds ${onDemand.count} more files from the same set, fetched one at a time when a document needs them;`,
    `${onDemand.extras} of them come from TeX Live 2025 packages listed in scripts/latex/extra-packages.json (each under its own free licence).`,
    "biber.js, biber.wasm and biber.data are Biber (Artistic-2.0) and Perl (Artistic or GPL), built for WebAssembly by texlyre-busytex.",
    "",
  ].join("\n"))
  await writeFile(stampPath, stamp)
  console.log(`Local LaTeX engine ${BUSYTEX_VERSION} ready at /latex/${BUSYTEX_VERSION}/ (${count} preloaded TeX files, ${(size / 1048576).toFixed(1)} MB; ${onDemand.count} on demand, ${(onDemand.size / 1048576).toFixed(0)} MB)`)
}
