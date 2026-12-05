import { createReadStream, createWriteStream } from "node:fs"
import { cp, mkdir, readFile, stat, writeFile } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import { pipeline } from "node:stream/promises"
import { fileURLToPath } from "node:url"
import { createGzip } from "node:zlib"

// Copies the pinned LibreOffice WebAssembly build used by Office → PDF into /public. The 250 MB engine
// is stored gzipped (~77 MB) and decompressed in the browser, as BentoPDF does.
const projectDirectory = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const packageDirectory = join(projectDirectory, "node_modules", "@matbee", "libreoffice-converter")
const { version, license } = JSON.parse(await readFile(join(packageDirectory, "package.json"), "utf8"))
if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error("Unexpected LibreOffice converter version")
const destination = join(projectDirectory, "public", "libreoffice", version)
const stampPath = join(destination, "STAMP")
const stamp = `${version}:${(await stat(join(packageDirectory, "wasm", "soffice.wasm"))).size}:${(await stat(join(packageDirectory, "wasm", "soffice.data"))).size}`

/**
 * The converter's worker is patched, not copied. Engine files are cached for a year under the version folder,
 * so every change here must also rename the file (and LIBREOFFICE_WORKER in lib/document-runtime/convert/office-to-pdf.ts).
 */
const WORKER_FILE = "browser.worker.patched-1.js"
const WORKER_PATCHES = [
  {
    // LibreOfficeKit hands the whole load-options string to the CSV filter as its FilterOptions, so the
    // "FilterName=…,FilterOptions=" prefix shifted every option along by two: the character set became
    // "first line 76" and a short CSV imported as an empty sheet. Only the CSV options themselves are sent.
    find: '"FilterName=Text - txt - csv (StarCalc),FilterOptions=44,34,76,1,,1033,',
    replace: '"44,34,76,1,,1033,',
  },
  {
    // The input is named after the user's file (sent as documentName by office-to-pdf.ts) instead of "doc",
    // because a spreadsheet prints its sheet name, taken from the file name, in the page header.
    find: "s=`/tmp/input/doc.${t||\"docx\"}`",
    replace: "s=`/tmp/input/${l.documentName||\"doc\"}.${t||\"docx\"}`",
  },
  {
    // LibreOffice writes harmless warnings to stderr on every conversion. They go to the debug console;
    // a failed conversion still rejects and is reported on the page.
    find: "print:console.log,printErr:console.error}",
    replace: "print:console.debug,printErr:console.debug}",
  },
]

/** Applies each patch exactly once; a converter update that moves the code fails the sync instead of shipping unpatched. */
function patchWorker(source) {
  for (const { find, replace } of WORKER_PATCHES) {
    const count = source.split(find).length - 1
    if (count !== 1) throw new Error(`LibreOffice worker patch matched ${count} times: ${find}`)
    source = source.replace(find, () => replace)
  }
  return source
}

// Compressing takes ~20 s, so it only happens when the pinned build changes.
if ((await readFile(stampPath, "utf8").catch(() => "")) === stamp) {
  console.log(`Local LibreOffice ${version} already at /libreoffice/${version}/`)
} else {
  await mkdir(destination, { recursive: true })
  for (const file of ["soffice.wasm", "soffice.data"]) {
    await pipeline(createReadStream(join(packageDirectory, "wasm", file)), createGzip({ level: 9 }), createWriteStream(join(destination, `${file}.gz`)))
  }
  await writeFile(stampPath, stamp)
  console.log(`Local LibreOffice ${version} engine ready at /libreoffice/${version}/`)
}

// The small files are copied every time, so a change to the worker patches below reaches existing checkouts.
await cp(join(packageDirectory, "wasm", "soffice.js"), join(destination, "soffice.js"))
await cp(join(packageDirectory, "wasm", "soffice.worker.js"), join(destination, "soffice.worker.js"))
await writeFile(join(destination, WORKER_FILE), patchWorker(await readFile(join(packageDirectory, "dist", "browser.worker.global.js"), "utf8")))
await writeFile(join(destination, "NOTICE.txt"), [
  `@matbee/libreoffice-converter ${version} (${license}) — https://www.npmjs.com/package/@matbee/libreoffice-converter`,
  "Contains LibreOffice compiled to WebAssembly (MPL-2.0) — source: https://www.libreoffice.org/about-us/source-code/",
  "Mozilla Public License 2.0: https://www.mozilla.org/MPL/2.0/",
  `${WORKER_FILE} is the package's dist/browser.worker.global.js with the fixes listed in scripts/sync-libreoffice-assets.mjs.`,
  "",
].join("\n"))
