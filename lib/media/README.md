# Media engine

On-device video and audio processing for the Video Studio (and the Audio Studio next). Files never leave the
browser tab.

## Using it

```ts
import { MediaEngine } from "@/lib/media/engine"

const engine = new MediaEngine()
const { probe } = await engine.run(file, { kind: "probe" })
const { blob, path } = await engine.run(file, {
  kind: "transcode", container: "mp4",
  video: { codec: "avc", bitrate: 2_000_000, maxShortSide: 720 },
  audio: { codec: "aac", bitrate: 128_000 },
  range: { start: 5, end: 20 },
}, { onProgress: ({ stage, value }) => {}, signal })
engine.dispose() // cancels a running job and frees the worker
```

| Job | Does | Result |
| --- | --- | --- |
| `probe` | Container, duration, size, bitrate, video (codec, size, fps, rotation) and audio (codec, channels, rate), and whether WebCodecs can decode each | `MediaProbe` |
| `transcode` | Re-encode, remux (streams already in the target codec are copied) or drop tracks, with a time range and a max resolution | `Blob` |
| `gif` | A `GifPlan` from `planGif()` (exact frames, delays, size, loop) to an animated GIF | `Blob`, frame count |
| `frames` | Stills at given times as PNG, JPEG or WebP | `{ blob, time, width, height }[]` |
| `decode-audio` | Audio (optionally a range) to 32-bit float PCM, one array per channel, at the file's own rate | `PcmAudio` |
| `encode-audio` | PCM to WAV, M4A (AAC), WebM or OGG (Opus), MP3 or FLAC | `Blob` |
| `audiogram` | Mixed PCM (up to 2 minutes), a background colour or image, bars with a height per frame, fixed text and timed captions, drawn on a canvas and encoded as MP4 (H.264/AAC) or WebM (VP9/Opus); WebCodecs only | `Blob`, size, duration, frame count |
| `motion` | A Launch Video or Animated Typography document drawn frame by frame by the shared renderer (`lib/motion/render.ts`, the same code as the preview), with its clips decoded in order and its fitted music; MP4 (H.264/AAC), WebM (VP9/Opus, optionally VP9 with alpha) or GIF. Without an H.264 encoder an MP4 is rendered as WebM and converted by ffmpeg | `Blob`, size, duration, frame count, path |

An `edit` job can carry an `overlay` (`model/captions.ts`): captions drawn onto every frame by the WebCodecs
renderer, timed in source seconds. It needs an exact cut and WebCodecs; ffmpeg can't draw it, so such a job never
falls back to ffmpeg and is refused with a reason instead.

An audio `transcode` can also resample (`sampleRate`), mix to mono or stereo (`channels`) and change the level
(`gain`, in dB); any of them re-encodes. Pass `transfer: pcm.channels.map((c) => c.buffer)` to `run` to hand an
encode-audio job's PCM to the worker instead of copying it.

The `audiogram` job draws what it's given and works nothing out itself: the Podcast Editor computes the layout
and the bar heights from the real audio (`features/podcast-editor/model/audiogram.ts`).

Every result says which `path` ran it. Errors meant for people are `MediaJobError` (or `MediaReadError` for a
damaged or unreadable file); `dispose()` and aborting `signal` reject with `MediaCancelledError`.

`model/` is pure and unit tested (`tests/media/`): path selection, size limits, bitrate and size maths, frame
and GIF timing, ffmpeg command lines and log parsing.

## Two paths

**Hardware (WebCodecs)**, preferred: [Mediabunny](https://mediabunny.dev) reads the file in pieces, the
browser's own (often hardware) codecs decode and encode, and the output is written in pieces into blob parts.
Inputs: MP4, MOV, WebM, MKV, MP3, WAV, Ogg, FLAC, AAC, MPEG-TS. Outputs: MP4 (H.264/AAC), WebM (VP9/Opus),
M4A, WAV, OGG (Opus). Browsers without an AAC encoder (Chromium on Linux, Firefox) get Mediabunny's WebAssembly AAC encoder,
loaded only when needed.

**Compatibility (ffmpeg)**, the fallback: the single-threaded `@ffmpeg/core`, so no SharedArrayBuffer and no
cross-origin isolation headers. It runs when Mediabunny can't read the container (AVI, FLV, WMV, MPEG), when the
browser can't decode or encode a codec, for MP3 and FLAC output (no browser encodes either), and as a retry when WebCodecs fails part-way. The input
is mounted read-only (WORKERFS), not copied into memory.

`choosePath()` picks per job from the probe and `detectMediaCapabilities()` (real `isConfigSupported` checks).
Files that aren't media are rejected from their first bytes, without downloading ffmpeg.

## Limits

- 2 GB input on the WebCodecs path, 1 GB on ffmpeg (its WebAssembly memory tops out at a few GB and it keeps the
  whole result in memory). `sizeLimitError()` words the message.
- GIFs: up to 600 frames and 1280 px wide. Frames: up to 300 per run.
- The ffmpeg core is about 31 MB (about 10 MB compressed). It's left out of the offline copy, so the
  compatibility path needs a connection the first time; the WebCodecs path works offline.

## Assets

`scripts/sync-ffmpeg-assets.mjs` copies the pinned core into `public/ffmpeg/<version>/` before dev and build,
served with a one-year immutable cache (`next.config.ts`). `assets.ts` pins the version and the script fails
if it doesn't match the installed package.

## Licences

| Package | Licence | Used for |
| --- | --- | --- |
| `mediabunny`, `@mediabunny/aac-encoder` | MPL-2.0 (the AAC encoder wraps FFmpeg's, LGPL-2.1) | WebCodecs path, AAC fallback |
| `@ffmpeg/core` | GPL-2.0-or-later (FFmpeg with x264, x265, libvpx, LAME, Opus…) | Compatibility path |
| `gifenc` | MIT | GIF palettes and encoding |

All are compatible with this project's AGPL-3.0. The ffmpeg core is served unmodified from the npm package; its
source is at https://github.com/ffmpegwasm/ffmpeg.wasm, and `public/ffmpeg/<version>/NOTICE.txt` says so.
