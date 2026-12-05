// Canvas encoders write images without a resolution, so viewers and printers assume 72 or 96 DPI. These record
// the real one: a PNG pHYs chunk, or the JFIF density of a JPEG.

import { pngChunk } from "../engines/png-encoder.ts"

function pngWithDpi(bytes: Uint8Array, dpi: number) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const perMetre = Math.round(dpi / 0.0254)
  const data = new Uint8Array(9)
  new DataView(data.buffer).setUint32(0, perMetre)
  new DataView(data.buffer).setUint32(4, perMetre)
  data[8] = 1
  const phys = pngChunk("pHYs", data)
  const parts: Uint8Array[] = [bytes.subarray(0, 8)]
  let offset = 8
  while (offset + 8 <= bytes.length) {
    const length = view.getUint32(offset)
    const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8))
    const end = offset + 12 + length
    if (type !== "pHYs") parts.push(bytes.subarray(offset, end))
    // pHYs must come before the image data; right after the header is always valid.
    if (type === "IHDR") parts.push(phys)
    offset = end
  }
  const output = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let at = 0
  for (const part of parts) { output.set(part, at); at += part.length }
  return output
}

function jpegWithDpi(bytes: Uint8Array, dpi: number) {
  const density = Math.max(1, Math.min(65535, Math.round(dpi)))
  const isJfif = bytes[2] === 0xff && bytes[3] === 0xe0 && String.fromCharCode(...bytes.subarray(6, 11)) === "JFIF\0"
  if (isJfif) {
    const output = new Uint8Array(bytes)
    const view = new DataView(output.buffer)
    output[13] = 1
    view.setUint16(14, density)
    view.setUint16(16, density)
    return output
  }
  const app0 = new Uint8Array([0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 1, density >> 8, density & 0xff, density >> 8, density & 0xff, 0, 0])
  const output = new Uint8Array(bytes.length + app0.length)
  output.set(bytes.subarray(0, 2))
  output.set(app0, 2)
  output.set(bytes.subarray(2), 2 + app0.length)
  return output
}

/** The same PNG or JPEG bytes, marked with `dpi`. Anything else is returned unchanged. */
export function withDpi(bytes: Uint8Array, dpi: number): Uint8Array<ArrayBuffer> {
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return pngWithDpi(bytes, dpi)
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return jpegWithDpi(bytes, dpi)
  return new Uint8Array(bytes)
}
