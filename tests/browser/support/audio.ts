// Test audio is written as WAV right here: tones and silences with known lengths and levels, so results can be
// checked sample by sample. Results in WAV are read back the same way; other formats through support/media.ts.

export type Part = { seconds: number; amplitude?: number; hz?: number }

/** 16-bit PCM WAV of tones (sines) and silences, the same in every channel. */
export function makeWav(parts: Part[], { rate = 48_000, channels = 1 } = {}) {
  const frames = parts.reduce((sum, part) => sum + Math.round(part.seconds * rate), 0)
  const data = Buffer.alloc(frames * channels * 2)
  let frame = 0
  for (const part of parts) {
    const count = Math.round(part.seconds * rate)
    for (let index = 0; index < count; index++, frame++) {
      const value = Math.round((part.amplitude ?? 0) * Math.sin((2 * Math.PI * (part.hz ?? 440) * index) / rate) * 32767)
      for (let channel = 0; channel < channels; channel++) data.writeInt16LE(value, (frame * channels + channel) * 2)
    }
  }
  const header = Buffer.alloc(44)
  header.write("RIFF", 0, "latin1")
  header.writeUInt32LE(36 + data.length, 4)
  header.write("WAVEfmt ", 8, "latin1")
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(channels, 22)
  header.writeUInt32LE(rate, 24)
  header.writeUInt32LE(rate * channels * 2, 28)
  header.writeUInt16LE(channels * 2, 32)
  header.writeUInt16LE(16, 34)
  header.write("data", 36, "latin1")
  header.writeUInt32LE(data.length, 40)
  return Buffer.concat([header, data])
}

export type Wav = { rate: number; channels: number; bits: number; frames: number; seconds: number; samples: Float32Array[] }

/** Reads a PCM WAV (16-bit or 32-bit float), walking its chunks. */
export function readWav(bytes: Uint8Array): Wav {
  const view = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (view.toString("latin1", 0, 4) !== "RIFF" || view.toString("latin1", 8, 12) !== "WAVE") throw new Error("Not a WAV file")
  let offset = 12
  let rate = 0
  let channels = 0
  let bits = 0
  let format = 0
  while (offset + 8 <= view.length) {
    const id = view.toString("latin1", offset, offset + 4)
    const size = view.readUInt32LE(offset + 4)
    const body = offset + 8
    if (id === "fmt ") {
      format = view.readUInt16LE(body)
      channels = view.readUInt16LE(body + 2)
      rate = view.readUInt32LE(body + 4)
      bits = view.readUInt16LE(body + 14)
    } else if (id === "data") {
      const bytesPer = bits / 8
      const length = Math.min(size, view.length - body)
      const frames = Math.floor(length / (bytesPer * channels))
      const samples = Array.from({ length: channels }, () => new Float32Array(frames))
      for (let frame = 0; frame < frames; frame++) {
        for (let channel = 0; channel < channels; channel++) {
          const at = body + (frame * channels + channel) * bytesPer
          samples[channel][frame] = format === 3 ? view.readFloatLE(at) : view.readInt16LE(at) / 32768
        }
      }
      return { rate, channels, bits, frames, seconds: frames / rate, samples }
    }
    offset = body + size + (size % 2)
  }
  throw new Error("No data chunk")
}

/** Root mean square of a stretch of samples, seconds from `from` to `to`. */
export function rms(wav: Wav, from: number, to: number, channel = 0) {
  const start = Math.round(from * wav.rate)
  const end = Math.min(wav.frames, Math.round(to * wav.rate))
  let sum = 0
  for (let index = start; index < end; index++) sum += wav.samples[channel][index] ** 2
  return Math.sqrt(sum / Math.max(1, end - start))
}

/** The longest run of near-silence, in seconds. */
export function longestSilence(wav: Wav, threshold = 0.005) {
  let longest = 0
  let run = 0
  for (const value of wav.samples[0]) {
    run = Math.abs(value) < threshold ? run + 1 : 0
    longest = Math.max(longest, run)
  }
  return longest / wav.rate
}
