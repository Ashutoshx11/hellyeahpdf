import { cp, mkdir, readFile, writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const require = createRequire(import.meta.url)
const packageDirectory = dirname(require.resolve("@neslinesli93/qpdf-wasm/package.json"))
const { version } = JSON.parse(await readFile(join(packageDirectory, "package.json"), "utf8"))
if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error("Unexpected qpdf-wasm asset version")
const projectDirectory = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const destination = join(projectDirectory, "public", "qpdf", version)
await mkdir(destination, { recursive: true })
// Only the installed, pinned engine; the unlock worker never fetches code from anywhere else.
await cp(join(packageDirectory, "dist", "qpdf.wasm"), join(destination, "qpdf.wasm"))
await writeFile(join(destination, "NOTICE.txt"), [
  `qpdf-wasm ${version} (ISC) — https://github.com/neslinesli93/qpdf-wasm`,
  "Wraps QPDF (Apache License 2.0) — https://github.com/qpdf/qpdf",
  "",
].join("\n"))
console.log(`Local qpdf ${version} WebAssembly ready at /qpdf/${version}/`)
