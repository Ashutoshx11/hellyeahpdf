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

// Compressing takes ~20 s, so it only happens when the pinned build changes.
if ((await readFile(stampPath, "utf8").catch(() => "")) === stamp) {
  console.log(`Local LibreOffice ${version} already at /libreoffice/${version}/`)
} else {
  await mkdir(destination, { recursive: true })
  for (const file of ["soffice.wasm", "soffice.data"]) {
    await pipeline(createReadStream(join(packageDirectory, "wasm", file)), createGzip({ level: 9 }), createWriteStream(join(destination, `${file}.gz`)))
  }
  await cp(join(packageDirectory, "wasm", "soffice.js"), join(destination, "soffice.js"))
  await cp(join(packageDirectory, "wasm", "soffice.worker.js"), join(destination, "soffice.worker.js"))
  await cp(join(packageDirectory, "dist", "browser.worker.global.js"), join(destination, "browser.worker.global.js"))
  await writeFile(join(destination, "NOTICE.txt"), [
    `@matbee/libreoffice-converter ${version} (${license}) — https://www.npmjs.com/package/@matbee/libreoffice-converter`,
    "Contains LibreOffice compiled to WebAssembly (MPL-2.0) — source: https://www.libreoffice.org/about-us/source-code/",
    "Mozilla Public License 2.0: https://www.mozilla.org/MPL/2.0/",
    "",
  ].join("\n"))
  await writeFile(stampPath, stamp)
  console.log(`Local LibreOffice ${version} engine ready at /libreoffice/${version}/`)
}
