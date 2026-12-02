/**
 * What this browser can encode, asked of the browser itself (VideoEncoder/AudioEncoder.isConfigSupported) rather
 * than guessed from its name. Works on the page and in workers; the answer is kept for the session.
 */

import type { AudioCodecId, MediaCapabilities, VideoCodecId } from "./model/types.ts"

// Codec strings at a common size: H.264 High 4.0 and VP9 profile 0 at 1280×720.
const VIDEO_PROBES: [VideoCodecId, string][] = [["avc", "avc1.640028"], ["vp9", "vp09.00.40.08"]]
const AUDIO_PROBES: [AudioCodecId, string][] = [["aac", "mp4a.40.2"], ["opus", "opus"]]

let detected: Promise<MediaCapabilities> | null = null

async function supported(check: () => Promise<{ supported?: boolean }>) {
  try {
    return Boolean((await check()).supported)
  } catch {
    return false
  }
}

export function detectMediaCapabilities(): Promise<MediaCapabilities> {
  detected ??= (async () => {
    const webassembly = typeof WebAssembly === "object" && typeof Worker !== "undefined"
    const webcodecs = typeof VideoEncoder !== "undefined" && typeof VideoDecoder !== "undefined" && typeof AudioDecoder !== "undefined"
    if (!webcodecs) return { webcodecs, videoEncode: [], audioEncode: [], aacFallback: false, webassembly }
    const videoEncode: VideoCodecId[] = []
    for (const [id, codec] of VIDEO_PROBES) {
      if (await supported(() => VideoEncoder.isConfigSupported({ codec, width: 1280, height: 720, bitrate: 2_000_000, framerate: 30 }))) videoEncode.push(id)
    }
    const audioEncode: AudioCodecId[] = []
    if (typeof AudioEncoder !== "undefined") {
      for (const [id, codec] of AUDIO_PROBES) {
        if (await supported(() => AudioEncoder.isConfigSupported({ codec, sampleRate: 48_000, numberOfChannels: 2, bitrate: 128_000 }))) audioEncode.push(id)
      }
    }
    // Mediabunny's AAC encoder is WebAssembly in its own worker; it needs AudioData to hand samples over.
    const aacFallback = webassembly && typeof AudioData !== "undefined"
    return { webcodecs, videoEncode, audioEncode, aacFallback, webassembly }
  })()
  return detected
}
