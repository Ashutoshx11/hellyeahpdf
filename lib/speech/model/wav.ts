/**
 * A small WAV (RIFF, 16-bit PCM) writer and reader. Samples are floats in [-1, 1]; anything outside is clipped.
 * No DOM: runs on the page, in workers and in Node tests.
 */

const HEADER_BYTES = 44

/** Encodes one or more channels of equal length as a 16-bit PCM WAV file. */
export function encodeWav(channels: Float32Array[], sampleRate: number): Uint8Array<ArrayBuffer> {
  if (!channels.length) throw new Error("No audio to encode")
  const frames = channels[0].length
  if (channels.some((channel) => channel.length !== frames)) throw new Error("Channels must be the same length")
  if (!Number.isInteger(sampleRate) || sampleRate <= 0) throw new Error("Bad sample rate")
  const channelCount = channels.length
  const dataBytes = frames * channelCount * 2
  if (HEADER_BYTES + dataBytes > 0xffff_ffff) throw new Error("Too long for a WAV file")
  const buffer = new ArrayBuffer(HEADER_BYTES + dataBytes)
  const view = new DataView(buffer)
  const ascii = (offset: number, text: string) => { for (let index = 0; index < text.length; index++) view.setUint8(offset + index, text.charCodeAt(index)) }

  ascii(0, "RIFF")
  view.setUint32(4, 36 + dataBytes, true)
  ascii(8, "WAVE")
  ascii(12, "fmt ")
  view.setUint32(16, 16, true) // fmt chunk size
  view.setUint16(20, 1, true) // PCM
  view.setUint16(22, channelCount, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * channelCount * 2, true) // byte rate
  view.setUint16(32, channelCount * 2, true) // block align
  view.setUint16(34, 16, true) // bits per sample
  ascii(36, "data")
  view.setUint32(40, dataBytes, true)

  const samples = new Int16Array(buffer, HEADER_BYTES, frames * channelCount)
  for (let frame = 0, at = 0; frame < frames; frame++) {
    for (let channel = 0; channel < channelCount; channel++, at++) samples[at] = floatToPcm16(channels[channel][frame])
  }
  return new Uint8Array(buffer)
}

/** -1…1 to a 16-bit sample, rounding to nearest and clipping; NaN becomes silence. */
export function floatToPcm16(value: number) {
  if (!(value === value)) return 0
  const clipped = Math.max(-1, Math.min(1, value))
  return clipped < 0 ? Math.round(clipped * 0x8000) : Math.round(clipped * 0x7fff)
}

export type DecodedWav = { sampleRate: number; channels: Float32Array[] }

/** Reads a 16-bit PCM WAV (as written above, or by most tools); other encodings are refused. */
export function decodeWav(bytes: Uint8Array): DecodedWav {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const text = (offset: number) => String.fromCharCode(...bytes.subarray(offset, offset + 4))
  if (bytes.byteLength < 12 || text(0) !== "RIFF" || text(8) !== "WAVE") throw new Error("Not a WAV file")
  let offset = 12
  let format: { channels: number; sampleRate: number; bits: number; type: number } | null = null
  while (offset + 8 <= bytes.byteLength) {
    const id = text(offset)
    const size = view.getUint32(offset + 4, true)
    const body = offset + 8
    if (id === "fmt ") {
      format = { type: view.getUint16(body, true), channels: view.getUint16(body + 2, true), sampleRate: view.getUint32(body + 4, true), bits: view.getUint16(body + 14, true) }
    } else if (id === "data") {
      if (!format || format.type !== 1 || format.bits !== 16) throw new Error("Only 16-bit PCM WAV is supported")
      const frames = Math.floor(Math.min(size, bytes.byteLength - body) / (2 * format.channels))
      const channels = Array.from({ length: format.channels }, () => new Float32Array(frames))
      for (let frame = 0; frame < frames; frame++) {
        for (let channel = 0; channel < format.channels; channel++) {
          const sample = view.getInt16(body + (frame * format.channels + channel) * 2, true)
          channels[channel][frame] = sample < 0 ? sample / 0x8000 : sample / 0x7fff
        }
      }
      return { sampleRate: format.sampleRate, channels }
    }
    offset = body + size + (size % 2)
  }
  throw new Error("WAV file has no audio data")
}
