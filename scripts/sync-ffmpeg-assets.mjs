import { cp, mkdir, readFile, writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const require = createRequire(import.meta.url)
// The package exports only its entry points, so find its folder from the main module.
const packageDirectory = resolve(dirname(require.resolve("@ffmpeg/core")), "..", "..")
const { version } = JSON.parse(await readFile(join(packageDirectory, "package.json"), "utf8"))
if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error("Unexpected @ffmpeg/core version")
const projectDirectory = resolve(dirname(fileURLToPath(import.meta.url)), "..")
// The media worker builds its URL from this constant; a package bump must update it, or the URL would serve stale code.
const pinned = (await readFile(join(projectDirectory, "lib", "media", "assets.ts"), "utf8")).match(/FFMPEG_CORE_VERSION = "([^"]+)"/)?.[1]
if (pinned !== version) throw new Error(`lib/media/assets.ts pins ffmpeg core ${pinned}, but ${version} is installed`)
const destination = join(projectDirectory, "public", "ffmpeg", version)
await mkdir(destination, { recursive: true })
// The single-threaded ES module build: no SharedArrayBuffer, so no cross-origin isolation headers are needed.
for (const file of ["ffmpeg-core.js", "ffmpeg-core.wasm"]) await cp(join(packageDirectory, "dist", "esm", file), join(destination, file))
await writeFile(join(destination, "NOTICE.txt"), [
  `@ffmpeg/core ${version} (GPL-2.0-or-later) — https://github.com/ffmpegwasm/ffmpeg.wasm`,
  "FFmpeg with libx264, libx265, libvpx, LAME, Opus, Vorbis, Theora, libwebp, zimg and others; see https://ffmpeg.org/legal.html",
  "Source: https://github.com/ffmpegwasm/ffmpeg.wasm/tree/main/build",
  "",
].join("\n"))
console.log(`Local ffmpeg core ${version} ready at /ffmpeg/${version}/`)
