import { existsSync } from "node:fs"
import { cp, mkdir, readFile, writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

// ONNX Runtime Web's WebAssembly, served by this site so the speech tools fetch nothing from a CDN. Only the
// Whisper model weights come from Hugging Face, after the person agrees to download them.
// Neither package exports its package.json, so walk up from its entry point to its folder.
async function packageRoot(name, from) {
  let directory = dirname(createRequire(from).resolve(name))
  while (!existsSync(join(directory, "package.json")) || JSON.parse(await readFile(join(directory, "package.json"), "utf8")).name !== name) {
    if (directory === dirname(directory)) throw new Error(`Can't find ${name}`)
    directory = dirname(directory)
  }
  return directory
}
const transformers = await packageRoot("@huggingface/transformers", import.meta.url)
// The copy transformers.js imports (it pins its own onnxruntime-web).
const ortDirectory = await packageRoot("onnxruntime-web", join(transformers, "package.json"))
const { version } = JSON.parse(await readFile(join(ortDirectory, "package.json"), "utf8"))
if (!/^[\w.-]+$/.test(version)) throw new Error(`Unexpected onnxruntime-web version ${version}`)

const projectDirectory = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const destination = join(projectDirectory, "public", "ort", version)
await mkdir(destination, { recursive: true })
// transformers.js uses the asyncify build (WebAssembly and WebGPU); Safari before 26 without WebGPU uses the plain one.
for (const build of ["ort-wasm-simd-threaded.asyncify", "ort-wasm-simd-threaded"]) {
  for (const extension of ["mjs", "wasm"]) await cp(join(ortDirectory, "dist", `${build}.${extension}`), join(destination, `${build}.${extension}`))
}
await writeFile(join(destination, "NOTICE.txt"), `ONNX Runtime Web ${version} (MIT License) — https://github.com/microsoft/onnxruntime\n`)
console.log(`Local ONNX Runtime Web ${version} ready at /ort/${version}/`)
