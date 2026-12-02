/**
 * The on-device media engine. See lib/media/README.md for the design and licences.
 *
 * - `MediaEngine` runs jobs in a worker: probe, transcode/remux (with time ranges), GIF, frames, audio decode
 *   to PCM and audio encode. Progress comes as events; `dispose()` cancels and frees memory.
 * - `detectMediaCapabilities()` asks the browser what it can encode.
 * - The model (paths, bitrate, timing, formats) is pure and shared by the tools and the worker.
 */

export { MediaEngine, type RunOptions } from "./engine.ts"
export { detectMediaCapabilities } from "./capabilities.ts"
export { isUserFacing, MediaCancelledError, MediaJobError, MediaReadError } from "./model/errors.ts"
export * from "./model/types.ts"
export * from "./model/formats.ts"
export * from "./model/bitrate.ts"
export * from "./model/timing.ts"
export { canEncodeAudio, choosePath, sizeLimitError, SIZE_LIMIT, type PathChoice } from "./model/paths.ts"
