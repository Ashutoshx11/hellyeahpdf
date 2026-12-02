/**
 * The "audiogram" job: a video drawn frame by frame from already-mixed sound, a background, bars whose heights are
 * given per frame, fixed text and timed captions. The tool works out the layout and the bar heights from the real
 * audio (features/podcast-editor/model/audiogram.ts); the engine only draws and encodes. Plain data, like the rest
 * of the vocabulary in types.ts, which adds these to MediaJob and MediaResult.
 */

// Written out rather than imported: types.ts imports this file, and the two mustn't import each other.
type PcmAudio = { sampleRate: number; channels: Float32Array[] }

/** Lines of text, centred on `x`; `y` is the first line's baseline. Sizes and positions in output pixels. */
export type AudiogramText = { lines: string[]; x: number; y: number; size: number; lineHeight: number; weight: number; color: string }

export type AudiogramBars = {
  count: number
  /** Left edge of the first bar. */
  x: number
  barWidth: number
  gap: number
  /** Bars grow up and down from this line, to at most `maxHeight` in all. */
  centerY: number
  maxHeight: number
  color: string
}

/** Longest audiogram, seconds; longer ones are refused. */
export const MAX_AUDIOGRAM_SECONDS = 120

export type AudiogramJob = {
  kind: "audiogram"
  /** MP4 is H.264 and AAC; WebM is VP9 and Opus. */
  container: "mp4" | "webm"
  width: number
  height: number
  fps: number
  /** The sound, mixed: its length is the video's. */
  pcm: PcmAudio
  /** Bar heights 0–1: `bars.count` numbers per frame, frame after frame. */
  levels: Float32Array
  /** A colour (#rrggbb); an image, when given, covers the frame (cropped to fill, centred). */
  background: { color: string; image?: Blob }
  bars: AudiogramBars
  /** Drawn on every frame. */
  texts: AudiogramText[]
  /** Each drawn from `start` to `end` seconds, on a dark box for legibility. */
  captions: (AudiogramText & { start: number; end: number })[]
  videoBitrate?: number
  audioBitrate?: number
}

export type AudiogramResult = {
  kind: "audiogram"
  blob: Blob
  container: "mp4" | "webm"
  path: "webcodecs"
  width: number
  height: number
  /** Seconds. */
  duration: number
  frames: number
}
