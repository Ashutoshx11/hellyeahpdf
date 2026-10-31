import { cp, mkdir, readFile, writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const require = createRequire(import.meta.url)
const packageDirectory = (name) => dirname(require.resolve(`${name}/package.json`))
const versionOf = async (name) => JSON.parse(await readFile(join(packageDirectory(name), "package.json"), "utf8")).version
const version = await versionOf("tesseract.js")
const coreVersion = await versionOf("tesseract.js-core")
if (!/^\d+\.\d+\.\d+$/.test(version) || version !== coreVersion) throw new Error(`tesseract.js ${version} and its core ${coreVersion} must match`)

const projectDirectory = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const destination = join(projectDirectory, "public", "tesseract", version)
await mkdir(join(destination, "core"), { recursive: true })
await mkdir(join(destination, "lang"), { recursive: true })
// The worker, and only the LSTM engine builds: tesseract.js picks relaxed SIMD, SIMD or plain by what the
// browser supports. Nothing is fetched from a CDN.
await cp(join(packageDirectory("tesseract.js"), "dist", "worker.min.js"), join(destination, "worker.min.js"))
for (const build of ["lstm", "simd-lstm", "relaxedsimd-lstm"]) {
  await cp(join(packageDirectory("tesseract.js-core"), `tesseract-core-${build}.wasm.js`), join(destination, "core", `tesseract-core-${build}.wasm.js`))
}
// "best_int" models: close to the best accuracy at a fraction of the size.
for (const language of ["eng", "hin"]) {
  await cp(join(packageDirectory(`@tesseract.js-data/${language}`), "4.0.0_best_int", `${language}.traineddata.gz`), join(destination, "lang", `${language}.traineddata.gz`))
}
await writeFile(join(destination, "NOTICE.txt"), [
  `tesseract.js ${version} and tesseract.js-core ${coreVersion} (Apache License 2.0) — https://github.com/naptha/tesseract.js`,
  "Tesseract OCR and its trained language data (Apache License 2.0) — https://github.com/tesseract-ocr",
  "",
].join("\n"))
console.log(`Local Tesseract ${version} ready at /tesseract/${version}/`)
