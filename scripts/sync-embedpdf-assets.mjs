import { cp, mkdir, readFile } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

// Copies the pinned PDFium engine and Latin text font used by the PDF editor into /public, so the
// editor never fetches executable code or fonts from a CDN.
const projectDirectory = resolve(dirname(fileURLToPath(import.meta.url)), "..")
// These packages don't export package.json, so they are read from node_modules directly.
const packageDirectory = (name) => join(projectDirectory, "node_modules", ...name.split("/"))
const version = async (name) => JSON.parse(await readFile(join(packageDirectory(name), "package.json"), "utf8")).version

const pdfiumVersion = await version("@embedpdf/pdfium")
if (!/^\d+\.\d+\.\d+$/.test(pdfiumVersion)) throw new Error("Unexpected PDFium asset version")
const destination = join(projectDirectory, "public", "embedpdf", pdfiumVersion)
await mkdir(join(destination, "fonts"), { recursive: true })
await cp(join(packageDirectory("@embedpdf/pdfium"), "dist", "pdfium.wasm"), join(destination, "pdfium.wasm"))
await cp(join(packageDirectory("@embedpdf/snippet"), "LICENSE"), join(destination, "LICENSE"))
await cp(join(packageDirectory("@embedpdf/pdfium"), "LICENSE.pdfium"), join(destination, "LICENSE.pdfium"))
for (const font of ["NotoSans-Regular.ttf", "NotoSans-Bold.ttf", "NotoSans-Italic.ttf", "NotoSans-BoldItalic.ttf"]) {
  await cp(join(packageDirectory("@embedpdf/fonts-latin"), "fonts", font), join(destination, "fonts", font))
}
// The SIL Open Font License travels with the fonts.
await cp(join(packageDirectory("@embedpdf/fonts-latin"), "LICENSE"), join(destination, "fonts", "OFL.txt"))
console.log(`Local EmbedPDF ${pdfiumVersion} engine and fonts ready at /embedpdf/${pdfiumVersion}/`)
