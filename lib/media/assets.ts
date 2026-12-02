/**
 * Where the self-hosted ffmpeg core lives. scripts/sync-ffmpeg-assets.mjs copies the pinned @ffmpeg/core into
 * public/ffmpeg/<version>/ and fails the build if this constant and the installed package disagree, so the URL
 * never changes content and can be cached for a year.
 */
export const FFMPEG_CORE_VERSION = "0.12.10"

export const ffmpegCoreUrls = (origin: string) => {
  const base = `${origin}/ffmpeg/${FFMPEG_CORE_VERSION}`
  return { script: `${base}/ffmpeg-core.js`, wasm: `${base}/ffmpeg-core.wasm` }
}
