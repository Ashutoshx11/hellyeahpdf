import { readFile, readdir, writeFile } from "node:fs/promises"
import { dirname, join, relative, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"

// Writes public/sw.js for the build that just finished: its BUILD_ID names the cache and the list
// below is exactly what that build serves, so "available offline" means the whole app, not a guess.
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const build = (await readFile(join(root, ".next", "BUILD_ID"), "utf8")).trim()
if (!/^[\w-]+$/.test(build)) throw new Error("Unexpected Next.js BUILD_ID")

async function files(directory) {
  const entries = await readdir(directory, { withFileTypes: true, recursive: true })
  return entries.filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name))
}

const toUrl = (base, path) => `${base}/${relative(base === "" ? join(root, "public") : join(root, ".next", "static"), path).split(sep).join("/")}`

const { routes } = JSON.parse(await readFile(join(root, ".next", "prerender-manifest.json"), "utf8"))
const pages = Object.keys(routes).filter((route) => route !== "/" && !route.startsWith("/_"))
const staticFiles = (await files(join(root, ".next", "static"))).map((path) => toUrl("/_next/static", path))
// LibreOffice (~77 MB), the OCR engine (~16 MB), the AI runtimes (15–41 MB), ffmpeg (~31 MB) and LaTeX (~41 MB) are too large for
// the offline copy; they need a connection the first time. The AI and speech tools keep their runtime and models in
// Cache Storage themselves, and the video tools still work offline on the WebCodecs path.
const publicFiles = (await files(join(root, "public"))).map((path) => toUrl("", path)).filter((url) => url !== "/sw.js" && !url.startsWith("/libreoffice/") && !url.startsWith("/tesseract/") && !url.startsWith("/onnxruntime/") && !url.startsWith("/ort/") && !url.startsWith("/ffmpeg/") && !url.startsWith("/latex/") && !url.startsWith("/launch/"))
const precache = [...new Set([...pages, ...staticFiles, ...publicFiles])].sort()

const template = await readFile(join(root, "scripts", "service-worker.template.js"), "utf8")
const output = template
  .replace('"__HYP_BUILD__"', JSON.stringify(build))
  .replace('"__HYP_PRECACHE__"', JSON.stringify(precache, null, 0))
await writeFile(join(root, "public", "sw.js"), output)
console.log(`Offline service worker for build ${build}: ${pages.length} pages, ${precache.length} files`)
