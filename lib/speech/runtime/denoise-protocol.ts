/** Messages between the Noise Reduction page and its worker. */

/** 48 kHz samples, one array per channel; each channel is cleaned on its own. */
export type DenoiseRequest = { channels: Float32Array[] }

export type DenoiseReply =
  | { type: "progress"; value: number }
  | { type: "done"; wet: Float32Array[] }
  | { type: "error"; message: string }

/**
 * RNNoise's output lags its input by one 480-sample frame (10 ms at 48 kHz): it overlaps each frame with the
 * previous one. The worker shifts it back so the cleaned audio lines up with the original for dry/wet mixing.
 */
export const RNNOISE_DELAY = 480
