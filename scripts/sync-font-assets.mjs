import { cp, mkdir, readFile, writeFile } from "node:fs/promises"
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

// Hindi (Devanagari): Noto Sans Devanagari, shaped with HarfBuzz. Both are served from this site; the text
// tools embed just the glyphs used.
const notoDirectory = dirname(require.resolve("@expo-google-fonts/noto-sans-devanagari/package.json"))
const notoVersion = JSON.parse(await readFile(join(notoDirectory, "package.json"), "utf8")).version
if (!/^\d+\.\d+\.\d+$/.test(notoVersion)) throw new Error("Unexpected Noto Sans Devanagari asset version")
const notoDestination = join(projectDirectory, "public", "fonts", "noto-devanagari", notoVersion)
await mkdir(notoDestination, { recursive: true })
await cp(join(notoDirectory, "400Regular", "NotoSansDevanagari_400Regular.ttf"), join(notoDestination, "NotoSansDevanagari-Regular.ttf"))
await cp(join(notoDirectory, "700Bold", "NotoSansDevanagari_700Bold.ttf"), join(notoDestination, "NotoSansDevanagari-Bold.ttf"))
// The OFL asks for its full text to travel with the fonts. The licence body is the same for every OFL font,
// so it is taken from an installed Fontsource package, under Noto's own copyright line.
const ofl = await readFile(join(dirname(require.resolve("@fontsource/caveat/package.json")), "LICENSE"), "utf8")
const oflBody = ofl.slice(ofl.indexOf("-----------------------------------------------------------\nSIL OPEN FONT LICENSE"))
if (!oflBody.includes("SIL OPEN FONT LICENSE Version 1.1")) throw new Error("Couldn't find the SIL Open Font License text")
await writeFile(join(notoDestination, "LICENSE.txt"), [
  "Copyright 2022 The Noto Project Authors (https://github.com/notofonts/devanagari)",
  "",
  "This Font Software is licensed under the SIL Open Font License, Version 1.1.",
  "This license is copied below, and is also available with a FAQ at: https://openfontlicense.org",
  `(Noto Sans Devanagari, from the @expo-google-fonts/noto-sans-devanagari ${notoVersion} package.)`,
  "",
  "",
  oflBody,
].join("\n"))
console.log(`Noto Sans Devanagari ${notoVersion} ready at /fonts/noto-devanagari/${notoVersion}/`)

// harfbuzzjs only exports its entry point and wasm files, so its folder is found from the wasm.
const harfbuzzDirectory = dirname(dirname(require.resolve("harfbuzzjs/dist/harfbuzz.wasm")))
const harfbuzzVersion = JSON.parse(await readFile(join(harfbuzzDirectory, "package.json"), "utf8")).version
if (!/^\d+\.\d+\.\d+$/.test(harfbuzzVersion)) throw new Error("Unexpected harfbuzzjs asset version")
const harfbuzzDestination = join(projectDirectory, "public", "harfbuzz", harfbuzzVersion)
await mkdir(harfbuzzDestination, { recursive: true })
// The shaper and the subsetter, as plain WebAssembly; the engine loads them without the Emscripten glue.
await cp(join(harfbuzzDirectory, "dist", "harfbuzz.wasm"), join(harfbuzzDestination, "harfbuzz.wasm"))
await cp(join(harfbuzzDirectory, "dist", "harfbuzz-subset.wasm"), join(harfbuzzDestination, "harfbuzz-subset.wasm"))
await cp(join(harfbuzzDirectory, "LICENSE"), join(harfbuzzDestination, "LICENSE.txt")).catch(() => undefined)
console.log(`HarfBuzz (harfbuzzjs ${harfbuzzVersion}) ready at /harfbuzz/${harfbuzzVersion}/`)
