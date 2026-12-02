import { cp, mkdir, readFile, writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

// onnxruntime-web runs the Image Studio's AI models. Its WebAssembly is large (15–29 MB), so it is served from
// this site (never a CDN) but left out of the offline copy: the AI tools save it in Cache Storage together
// with the model the first time they're used. Only the two builds the tools load are copied.
const require = createRequire(import.meta.url)
// The package doesn't export its package.json; its CommonJS entry is dist/ort.min.js.
const packageDirectory = dirname(dirname(require.resolve("onnxruntime-web")))
const { version } = JSON.parse(await readFile(join(packageDirectory, "package.json"), "utf8"))
if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`Unexpected onnxruntime-web version ${version}`)

const projectDirectory = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const destination = join(projectDirectory, "public", "onnxruntime", version)
await mkdir(destination, { recursive: true })
const files = [
  // WebGPU (also runs on the CPU when a model can't use the GPU)
  "ort.webgpu.min.mjs", "ort-wasm-simd-threaded.asyncify.mjs", "ort-wasm-simd-threaded.asyncify.wasm",
  // CPU only, for browsers without a usable GPU
  "ort.wasm.min.mjs", "ort-wasm-simd-threaded.mjs", "ort-wasm-simd-threaded.wasm",
]
for (const file of files) await cp(join(packageDirectory, "dist", file), join(destination, file))
await writeFile(join(destination, "NOTICE.txt"), `onnxruntime-web ${version} (MIT License, © Microsoft Corporation) — https://github.com/microsoft/onnxruntime\n`)
console.log(`Local onnxruntime-web ${version} ready at /onnxruntime/${version}/`)
