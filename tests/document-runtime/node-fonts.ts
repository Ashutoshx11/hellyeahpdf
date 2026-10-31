import { readFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { dirname, join } from "node:path"

import type { FontLoader } from "../../lib/document-runtime/engines/pdf-lib-annotate.ts"

const require = createRequire(import.meta.url)
const dejavu = dirname(require.resolve("dejavu-fonts-ttf/package.json"))
const noto = dirname(require.resolve("@expo-google-fonts/noto-sans-devanagari/package.json"))
const harfbuzz = dirname(require.resolve("harfbuzzjs/dist/harfbuzz.wasm"))
const read = async (path: string) => new Uint8Array(await readFile(path))

/** The text tools' fonts and HarfBuzz, read from node_modules instead of fetched from the site. */
export const nodeFonts: FontLoader = {
  dejavu: (bold) => read(join(dejavu, "ttf", bold ? "DejaVuSans-Bold.ttf" : "DejaVuSans.ttf")),
  devanagari: (bold) => read(join(noto, bold ? "700Bold/NotoSansDevanagari_700Bold.ttf" : "400Regular/NotoSansDevanagari_400Regular.ttf")),
  harfbuzz: async () => ({ shaper: await read(join(harfbuzz, "harfbuzz.wasm")), subsetter: await read(join(harfbuzz, "harfbuzz-subset.wasm")) }),
}
