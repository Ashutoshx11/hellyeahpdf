// Reads files out of an Emscripten file-packager bundle (a loader .js plus a .data blob) built with -sLZ4,
// as BusyTeX's TeX Live packages are. Used by scripts/sync-latex-assets.mjs at build time only.

/** The loader's file list ({ filename, start, end } in uncompressed offsets) and its LZ4 chunk table. */
export function readPackageIndex(loaderSource) {
  const metadataMatch = loaderSource.match(/loadPackage\((\{"files".*?\})\);/s)
  if (!metadataMatch) throw new Error("No file list in the TeX Live loader")
  const metadata = JSON.parse(metadataMatch[1])
  const marker = "var compressedData = "
  const at = loaderSource.indexOf(marker)
  if (at < 0) throw new Error("The TeX Live loader is not LZ4-compressed as expected")
  const compressed = JSON.parse(loaderSource.slice(at + marker.length, loaderSource.indexOf(";", at)))
  return { files: metadata.files, compressed }
}

/** Decodes one LZ4 block (no frame header) into `output`, returning the number of bytes written. */
export function lz4DecodeBlock(input, output) {
  let i = 0
  let o = 0
  while (i < input.length) {
    const token = input[i++]
    let literals = token >> 4
    if (literals === 15) {
      let add
      do { add = input[i++]; literals += add } while (add === 255)
    }
    output.set(input.subarray(i, i + literals), o)
    i += literals
    o += literals
    if (i >= input.length) break // the last sequence has literals only
    const offset = input[i] | (input[i + 1] << 8)
    i += 2
    if (offset === 0) throw new Error("Corrupt LZ4 block: zero offset")
    let length = token & 15
    if (length === 15) {
      let add
      do { add = input[i++]; length += add } while (add === 255)
    }
    length += 4
    // Matches may overlap what they copy, so copy byte by byte.
    for (let k = 0; k < length; k++, o++) output[o] = output[o - offset]
  }
  return o
}

const CHUNK_SIZE = 2048 // Emscripten's LZ4 codec chunk size (lz4.js CHUNK_SIZE)

/** Returns a reader that gives the bytes of any file in the bundle, decoding only the chunks it needs. */
export function packageReader(index, data) {
  const { offsets, sizes, successes } = index.compressed
  const cache = new Map()
  function chunk(n) {
    let bytes = cache.get(n)
    if (bytes) return bytes
    const source = data.subarray(offsets[n], offsets[n] + sizes[n])
    if (successes[n]) {
      bytes = new Uint8Array(CHUNK_SIZE)
      bytes = bytes.subarray(0, lz4DecodeBlock(source, bytes))
    } else bytes = source
    if (cache.size > 64) cache.clear()
    cache.set(n, bytes)
    return bytes
  }
  return function read(file) {
    const out = new Uint8Array(file.end - file.start)
    let position = file.start
    while (position < file.end) {
      const n = Math.floor(position / CHUNK_SIZE)
      const bytes = chunk(n)
      const from = position - n * CHUNK_SIZE
      const take = Math.min(bytes.length - from, file.end - position)
      if (take <= 0) throw new Error(`Short LZ4 chunk ${n} while reading ${file.filename}`)
      out.set(bytes.subarray(from, from + take), position - file.start)
      position += take
    }
    return out
  }
}
