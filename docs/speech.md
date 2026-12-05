# Speech tools: Speech to Text, Automatic Subtitles, Noise Reduction

Three tools that work on recordings and videos in the browser. Recordings never leave the device: they
are decoded on the page and processed in Web Workers. The only thing downloaded is the Whisper model, after
the person agrees to it.

| Tool | Route | Studio | Engine |
| --- | --- | --- | --- |
| Speech to Text | `/tools/speech-to-text` | Audio | Whisper (transformers.js + ONNX Runtime Web) |
| Automatic Subtitles | `/tools/auto-subtitles` | Video | Whisper, same engine |
| Noise Reduction | `/tools/noise-reduction` | Audio | RNNoise (WebAssembly) |

The engine is shared with the Podcast Editor, so it lives in [`lib/speech/`](../lib/speech): `model/` is plain
data and maths (tested in Node) and `runtime/` the workers and their page-side clients. The run logic and the
download question are in [`components/media-tools/use-transcription.ts`](../components/media-tools/use-transcription.ts)
and [`speech-consent.tsx`](../components/media-tools/speech-consent.tsx); [`features/speech/components/`](../features/speech/components)
has the three pages. The registry entries are in [`lib/registry/audio-tools.ts`](../lib/registry/audio-tools.ts).

## What happens when you press Transcribe

1. **Decode** ([`runtime/decode.ts`](../lib/speech/runtime/decode.ts)). The file is read with Web Audio
   (`OfflineAudioContext.decodeAudioData`) at the rate the tool needs, 16 kHz for Whisper and 48 kHz for
   RNNoise, and mixed down to mono. Chromium-based browsers also read the sound of MP4 and WebM videos this
   way. A file the browser can't decode fails here, before anything is downloaded, with a message that names
   the file and the formats that usually work.
2. **Ask before downloading** ([`runtime/model-cache.ts`](../lib/speech/runtime/model-cache.ts)). If the model's
   files aren't in this browser's Cache API yet, a dialog shows the model, its exact size, the source
   (`huggingface.co/onnx-community/whisper-…`), where it runs and its licence. Nothing is fetched until
   **Download** is pressed. "Not now" or Escape cancels the run.
3. **Transcribe** ([`runtime/whisper.worker.ts`](../lib/speech/runtime/whisper.worker.ts)). The worker loads
   the model and runs it over the audio in 30-second windows that overlap by 5 seconds on each side
   (`chunk_length_s: 30`, `stride_length_s: 5`, `return_timestamps: true`). Progress is reported per window,
   and the text heard so far is shown live.
4. **Cancel** stops the worker straight away (`Worker.terminate()`). The next run loads the model again from
   the browser's cache.

### Models

| Model | Processor (WebAssembly, q8) | Graphics card (WebGPU, fp32 encoder + q4 decoder) |
| --- | --- | --- |
| Whisper Tiny (`onnx-community/whisper-tiny`) | 43.6 MB | 122.4 MB |
| Whisper Base (`onnx-community/whisper-base`) | 79.7 MB | 208.8 MB |

- The weights are OpenAI's Whisper (MIT) in ONNX form; the Hugging Face model cards say Apache-2.0.
  Both licences are permissive.
- Each repository is pinned to a commit ([`model/whisper.ts`](../lib/speech/model/whisper.ts)), so
  the files and sizes the dialog shows don't change under us.
- **Run on** defaults to the graphics card when WebGPU gives the page an adapter, and to the processor
  otherwise. If WebGPU fails to load the model, the error says so and the setting switches to Processor.
- The model is built from its parts (`AutoProcessor`, `AutoTokenizer`, `WhisperForConditionalGeneration`)
  rather than with `pipeline()`. In transformers.js 4.3, `pipeline()` with a progress callback looks files
  up at the `main` revision and ignores the pin.

**Language.** Pick one of Whisper's 99 languages, or *Detect automatically*. transformers.js itself falls
back to English when no language is given, so the worker detects the language: it runs one decoder step
after `<|startoftranscript|>` on the first 30 seconds and takes the most likely language token. The result
says which language was used and whether it was detected. **Translate to English** uses Whisper's
`translate` task.

### What is fetched from the network, and when

| What | From | When |
| --- | --- | --- |
| ONNX Runtime Web WebAssembly (`ort-wasm-simd-threaded.asyncify.{mjs,wasm}`, about 27 MB) | This site, `/ort/<version>/` | The first transcription. After that, from transformers.js's cache. |
| Whisper config, tokenizer and ONNX weights | `huggingface.co` (redirects to its CDN) | Only after the consent dialog, the first time. After that, from the `transformers-cache` Cache API. |
| A few 1-byte range requests (`Range: bytes=0-0`) | `huggingface.co` | While a model loads. transformers.js uses them to learn a file's size. One of them, for `tokenizer_config.json`, goes to `main` rather than the pinned revision. They carry nothing from the page. |
| RNNoise | Nothing: its WebAssembly is inside the noise reduction worker's script | — |

[`scripts/sync-ort-assets.mjs`](../scripts/sync-ort-assets.mjs) copies ONNX Runtime's files to
`public/ort/<version>/` before `dev` and `build`. In webpack and Turbopack, `onnxruntime-web/webgpu` is
aliased to its plain build (`ort.webgpu.min.mjs`). The default "bundle" build would copy the 27 MB
WebAssembly into every build's `/_next/static`, and so into the offline precache. `/ort/` is left out of the
service worker precache in the same way as LibreOffice and Tesseract. The site sends no Content-Security-Policy,
so no CSP change was needed. If one is added, it must allow `connect-src https://huggingface.co` and the
Hugging Face CDN (`*.hf.co`, `cdn-lfs.huggingface.co`) for the speech tools.

**Status.** Next to the model picker, the page reads "Downloaded · ready" when every file is in the cache,
or "Not downloaded · N MB" otherwise. "Remove from this browser" deletes the model's weights from the cache.

## Outputs

[`model/cues.ts`](../lib/speech/model/cues.ts) turns Whisper's chunks into cues and writes:

- **TXT**: one segment per line, optionally `[m:ss]` timestamps (also what **Copy text** copies)
- **SRT**: numbered, `HH:MM:SS,mmm`
- **WebVTT**: `WEBVTT` header, `HH:MM:SS.mmm`
- **JSON**: `{ model, language, task, duration, source, text, segments: [{ start, end, text }] }`

Text is cleaned so it can't break the formats: blank lines are collapsed and `-->` becomes `→`.

## Automatic Subtitles

After transcribing the video's sound, each cue can be edited:

- **Text**: edit in place. The preview and the exported files wrap lines at **Characters per line** (16–80, default 42).
- **Timing**: nudge the start or end by 0.1 s. A cue never crosses its neighbours, never gets shorter than
  0.2 s, and stays inside the video.
- **Split**: cuts at the word break nearest the middle and shares the time by length.
- **Merge**: joins a cue with the next one.
- **Delete**.
- Cues longer than two lines are split when they're made; after changing the line length, one button splits
  any that no longer fit.

The `<video>` preview shows the current cue as an overlay, updated every frame while playing, in the burn-in
style below. Clicking a cue's number seeks to it. Exports: SRT and WebVTT.

**Open SRT or WebVTT** loads cues from a subtitle file instead of transcribing
([`importSubtitles`](../lib/speech/model/cues.ts)): tags such as `<i>` and `{\an8}` are removed, lines are
joined (the editor wraps them again) and cues with no text or backwards times are dropped. Nothing is downloaded.

### Burn into the video

[`burn-captions.tsx`](../features/speech/components/burn-captions.tsx) re-encodes the whole video with the edited
cues drawn on every frame, through the media engine's `edit` job ([`model/burn.ts`](../lib/speech/model/burn.ts)
builds it):

- **Style**: text size (2–15% of the picture's height), text colour, a dark box behind the text (off: the
  text gets a dark outline instead) and position (bottom or top, 6% from the edge). The preview uses the same font,
  size, colour, box and place.
- **Format**: MP4 (H.264 and AAC) or WebM (VP9 and Opus), at the source's size, frame rate and length. The
  picture's bitrate is the "high" compress preset, never above the source's own.
- **Progress and cancel**. Cancel stops the media worker straight away; nothing is kept.
- Each cue is wrapped at **Characters per line**, as in the SRT and WebVTT files; a line still wider than 90% of
  the frame wraps again.

The captions are drawn by the WebCodecs renderer (`lib/media/worker/render.ts`) with
[`paintCaption`](../lib/media/model/captions.ts), so this needs WebCodecs video encoding (recent Chrome, Edge,
Safari). Without it, the page says so and the SRT and WebVTT downloads still work. The ffmpeg fallback can't draw
captions, so it's never used for this.

## Noise Reduction

RNNoise ([`@shiguredo/rnnoise-wasm`](https://github.com/shiguredo/rnnoise-wasm), Apache-2.0, built from
[xiph/rnnoise](https://github.com/xiph/rnnoise), BSD-3-Clause) runs at 48 kHz in a worker, on 480-sample
frames at 16-bit scale, once per channel with its own state. Its output lags its input by one frame. The worker shifts the output back
([`processInFrames`](../lib/speech/model/audio.ts)), so the cleaned audio lines up with the original
sample for sample and has exactly its length.

- **Strength** (0–100%) is a dry/wet mix with the original, redone on the page when the slider stops. The
  cleaned audio is not recomputed.
- **A/B**: two players, and a switch that jumps between them at the same moment.
- The page shows the background level before and after: the 10th-percentile RMS of 20 ms frames.
- **Channels**: mono and stereo are kept as they are. Files with more channels are mixed to stereo by the Web
  Audio speaker rules (quad, 5.1) or to mono for other layouts
  ([`keptChannels`](../lib/speech/model/denoise-output.ts)).
- **Save as**: *Same as the original* (the default: the source's format when it's one below, WAV otherwise), WAV,
  FLAC, M4A (AAC), MP3 or OGG (Opus), at 48 kHz, encoded by the media engine's `encode-audio` job when Download
  is pressed, with progress and cancel. Lossy formats use 128 kb/s mono or 192 kb/s stereo (Opus: 96 or
  128 kb/s). MP3 and FLAC are made by the engine's ffmpeg path, loaded from this site the first time. The
  "After" player plays a WAV made on the page.

## Limits

- Speech tools: up to 60 minutes per file (16 kHz mono floats: about 230 MB). Noise Reduction: up to 20 minutes
  of mono or 10 of stereo (two 48 kHz copies: about 460 MB). Files over 1 GB are refused before reading, because decoding needs the
  whole file in memory.
- transformers.js prepares the features for every 30-second window before decoding. Memory grows with length
  (about 1 MB per window) on top of the audio itself.
- Timestamps are per phrase, as Whisper gives them, not per word. Subtitle cues that are split share their
  time by character count.
- Whisper Tiny and Base are small models: fine for clear speech, weaker on accents, noise and names.
- Decoding the sound of MOV/MKV depends on the browser's codecs. MP4 (AAC) and WebM (Opus) work in Chromium.
- Only Chromium is tested (Playwright). Safari before 26 without WebGPU gets ONNX Runtime's plain build,
  as transformers.js would choose; this path hasn't been tried.

## Tests

- `tests/features/speech/speech-model.test.ts` (`npm test`): SRT/VTT/TXT/JSON, opening subtitle files, cue
  edits, the WAV writer/reader, resampling, dry/wet mixing, frame delay compensation, noise floor and model sizes.
- `tests/features/speech/denoise-output.test.ts`: kept channels, length limits, formats, bitrates and names.
- `tests/features/speech/burn.test.ts` and `tests/media/captions.test.ts`: the burn job, caption timing, wrapping,
  layout and painting, and that burned-in captions only run on WebCodecs.
- `tests/browser/speech.spec.ts` (Playwright) covers:
  - Real Whisper Tiny on [`tests/fixtures/speech/jfk.ogg`](../tests/fixtures/speech) (public domain) and its WebM.
  - The consent dialog, with no request before acceptance; focus stays inside it and goes back to the run button.
  - Pinned-revision downloads.
  - No request with a body.
  - Cancel.
  - Undecodable files, and empty files turned down when they're added.
  - Subtitle editing and exports.
  - Burning captions into a generated video from an SRT file: MP4 and WebM keep the size and length; at a cue's
    time the box and the text colour are where the layout says, and between cues the frame is untouched.
    Cancel, and the message for a browser without WebCodecs.
  - Denoise on generated audio: noise down more than 10 dB, length kept, 0% strength equals the original.
  - Stereo denoise: both channels cleaned on their own (the voice stays on its side), and WAV, FLAC, M4A, MP3 and
    OGG downloads with the right magic bytes, two channels, 48 kHz and the same length.
  - The phone layout.

  Hugging Face responses are kept in `tests/.cache/huggingface/` (gitignored). The first run needs a
  connection; later runs don't.
