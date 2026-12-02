/**
 * Reads the sound of an audio or video file with Web Audio, resampled to the rate a tool needs and mixed to
 * mono. Decoding runs on the page (workers have no AudioContext); the result is handed to a worker.
 */

import { downmix, resampleLinear } from "../model/audio.ts"

/** Files are read whole into memory to decode, so very large ones are refused up front. */
export const MAX_FILE_BYTES = 1024 * 1024 * 1024

export class DecodeError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "SpeechError"
  }
}

export type DecodedAudio = {
  /** Mono samples at `sampleRate`. */
  samples: Float32Array
  sampleRate: number
  /** Seconds. */
  duration: number
  /** How many channels the file had before mixing down. */
  channels: number
}

const minutes = (seconds: number) => `${Math.round(seconds / 60)} minutes`

export async function decodeAudio(file: File, sampleRate: number, { maxSeconds }: { maxSeconds: number }): Promise<DecodedAudio> {
  if (file.size === 0) throw new DecodeError(`“${file.name}” is empty.`)
  if (file.size > MAX_FILE_BYTES) throw new DecodeError(`“${file.name}” is over 1 GB, too large to read in the browser. Save just the audio, or a shorter part, and try that.`)
  if (typeof OfflineAudioContext === "undefined") throw new DecodeError("This browser can’t decode audio (no Web Audio). Try a recent Chrome, Edge, Firefox or Safari.")
  const bytes = await file.arrayBuffer()
  // decodeAudioData resamples to the context's rate, so decoding at the target rate keeps memory down.
  const context = new OfflineAudioContext(1, 1, sampleRate)
  let buffer: AudioBuffer
  try {
    buffer = await context.decodeAudioData(bytes)
  } catch {
    const video = file.type.startsWith("video/") || /\.(mp4|m4v|mov|webm|mkv)$/i.test(file.name)
    throw new DecodeError(video
      ? `This browser can’t read the sound in “${file.name}”. The video may have no audio track, or use a codec the browser doesn’t support. MP4 (AAC) and WebM (Opus) usually work.`
      : `This browser can’t read “${file.name}” as audio. Try MP3, WAV, M4A (AAC), OGG, Opus or FLAC.`)
  }
  if (!buffer.length || !Number.isFinite(buffer.duration)) throw new DecodeError(`“${file.name}” has no sound to read.`)
  if (buffer.duration > maxSeconds) throw new DecodeError(`“${file.name}” is ${minutes(buffer.duration)} long. This tool takes up to ${minutes(maxSeconds)} at a time, to stay within the browser’s memory. Split it into shorter parts first.`)
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, index) => buffer.getChannelData(index))
  let samples = downmix(channels)
  // Every browser resamples to the context's rate; this is only a fallback if one ever doesn't.
  if (buffer.sampleRate !== sampleRate) samples = resampleLinear(samples, buffer.sampleRate, sampleRate)
  // A fresh, unshared copy: it may be transferred to a worker.
  if (samples === channels[0]) samples = samples.slice()
  return { samples, sampleRate, duration: samples.length / sampleRate, channels: buffer.numberOfChannels }
}
