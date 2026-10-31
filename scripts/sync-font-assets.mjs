import { cp, mkdir, readFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const require = createRequire(import.meta.url)
const packageDirectory = dirname(require.resolve("dejavu-fonts-ttf/package.json"))
const { version } = JSON.parse(await readFile(join(packageDirectory, "package.json"), "utf8"))
if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error("Unexpected DejaVu asset version")
const projectDirectory = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const destination = join(projectDirectory, "public", "fonts", "dejavu", version)
await mkdir(destination, { recursive: true })
// Regular and bold only. The text tools embed just the glyphs they use (a subset) when the text needs more
// than the standard PDF fonts can show, such as ₹, Cyrillic or Greek.
await cp(join(packageDirectory, "ttf", "DejaVuSans.ttf"), join(destination, "DejaVuSans.ttf"))
await cp(join(packageDirectory, "ttf", "DejaVuSans-Bold.ttf"), join(destination, "DejaVuSans-Bold.ttf"))
await cp(join(packageDirectory, "LICENSE"), join(destination, "LICENSE.txt"))
console.log(`DejaVu Sans ${version} ready at /fonts/dejavu/${version}/`)
