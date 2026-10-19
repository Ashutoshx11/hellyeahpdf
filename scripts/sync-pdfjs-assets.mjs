import { cp, mkdir, readFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const require = createRequire(import.meta.url)
const packageDirectory = dirname(require.resolve("pdfjs-dist/package.json"))
const { version } = JSON.parse(await readFile(join(packageDirectory, "package.json"), "utf8"))
if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error("Unexpected PDF.js asset version")
const projectDirectory = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const destination = join(projectDirectory, "public", "pdfjs", version)
await mkdir(destination, { recursive: true })
// Only installed, pinned dependency assets; never fetch executable code at runtime.
for (const directory of ["cmaps", "standard_fonts", "wasm", "iccs"]) {
  await cp(join(packageDirectory, directory), join(destination, directory), { recursive: true })
}
await cp(join(packageDirectory, "build", "pdf.worker.min.mjs"), join(destination, "pdf.worker.min.mjs"))
await cp(join(packageDirectory, "LICENSE"), join(destination, "LICENSE"))
console.log(`Local PDF.js ${version} worker/fonts/decoders ready at /pdfjs/${version}/`)
