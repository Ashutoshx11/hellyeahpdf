// A small PNG writer for raw 8-bit pixels. It uses the platform's CompressionStream (browsers, workers
// and Node 18+) for zlib, so extracted images need no canvas.

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

function crc32(bytes: Uint8Array) {
  let crc = 0xffffffff
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

async function zlib(data: Uint8Array) {
  const stream = new Blob([new Uint8Array(data)]).stream().pipeThrough(new CompressionStream("deflate"))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

function chunk(type: string, data: Uint8Array) {
  const out = new Uint8Array(12 + data.length)
  const view = new DataView(out.buffer)
  view.setUint32(0, data.length)
  for (let index = 0; index < 4; index += 1) out[4 + index] = type.charCodeAt(index)
  out.set(data, 8)
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)))
  return out
}

export type PngChannels = 1 | 2 | 3 | 4

/** Encodes 8-bit samples: 1 = gray, 2 = gray + alpha, 3 = RGB, 4 = RGBA. */
export async function encodePng(width: number, height: number, channels: PngChannels, pixels: Uint8Array) {
  if (pixels.length < width * height * channels) throw new Error("Not enough pixel data for this image size")
  const rowBytes = width * channels
  // Each scanline starts with filter type 0 (none).
  const raw = new Uint8Array((rowBytes + 1) * height)
  for (let row = 0; row < height; row += 1) raw.set(pixels.subarray(row * rowBytes, (row + 1) * rowBytes), row * (rowBytes + 1) + 1)
  const header = new Uint8Array(13)
  const view = new DataView(header.buffer)
  view.setUint32(0, width)
  view.setUint32(4, height)
  header[8] = 8
  header[9] = ({ 1: 0, 2: 4, 3: 2, 4: 6 } as const)[channels]
  const parts = [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", header), chunk("IDAT", await zlib(raw)), chunk("IEND", new Uint8Array())]
  const png = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let offset = 0
  for (const part of parts) { png.set(part, offset); offset += part.length }
  return png
}

/** One PNG chunk (length, type, data, CRC), for writers that add metadata to an existing PNG. */
export { chunk as pngChunk }
