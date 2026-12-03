# Notices

Hell Yeah PDF is licensed under the GNU Affero General Public License v3.0 (see `LICENSE`).
If you run a modified version for other people over a network, you must offer them its source code.

## BentoPDF

Parts of this project are adapted from [BentoPDF](https://github.com/alam00000/bentopdf)
(© BentoPDF contributors, AGPL-3.0). Files that contain adapted code say so in a header comment.
BentoPDF's separately licensed components (Hyper Compress, Kura) are not used.

Third-party engines shipped from `node_modules` keep their own licenses; each `public/` engine folder
carries its LICENSE or NOTICE file.

## OpenScreen

Parts of HellYeah are adapted from [OpenScreen](https://github.com/siddharthvaddem/openscreen), Copyright (c) 2025
Siddharth Vaddem and 2025-2026 OpenScreen contributors, MIT License. Files that contain adapted code say so in a header
comment.

- The media timelines' look and parts of their code (`components/media-tools/timeline/`, used by the Video Editor and
  the Podcast Editor).
- The Screen Recorder's zoom maths (the depth presets, the cubic-bezier and spring easings, log-space scale
  interpolation, chained zooms that pan instead of zooming out) and the idea behind its suggested zooms.
- The Video Editor's zoom easing curves (`lib/media/model/motion.ts`).
- The Screen Recorder's 3D camera (`features/screen-recorder/model/camera3d.ts`): the "screen turned left/right"
  angles and the orbit's numbers (±22° azimuth, 4° resting elevation, ±12° up and down), the orbit posed by a zoom's
  focus point, and a layout sized for the whole orbit so the screen doesn't breathe, from OpenScreen's
  `docs/3d-effects-v2.md`. The perspective mesh it's drawn with is this project's own (from Device Mockups).
- The Screen Recorder's keyboard shortcut model: bindings, conflict checks, formatting and merging saved choices with
  the defaults (`features/screen-recorder/lib/shortcuts.ts`), and the idea of a caption translation kept beside the
  transcript rather than rewriting it.
- The Screen Recorder's split-screen block layout (`features/screen-recorder/model/split.ts`, from OpenScreen's
  `computeCompositeLayout`: the screen keeps its aspect, the camera shares its edge and stays near square, the block
  is contain-fitted into the padded frame).

None of OpenScreen's bundled ffmpeg or demuxer builds, wallpapers or other assets are used; the Screen Recorder's
wallpapers are original artwork made for this project (`scripts/generate-wallpapers.mjs` draws them from code; no
third-party images are used or traced).

> Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
> documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
> rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit
> persons to whom the Software is furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all copies or substantial portions of the
> Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
> WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
> COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
> OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

## AI models

Remove Background, Upscale Image and Remove Objects download their model the first time they're used, from
pinned Hugging Face files, and run it with onnxruntime-web (MIT). The models are ISNet (Apache-2.0),
Real-ESRGAN general x4v3 (BSD-3-Clause) and MI-GAN (MIT); `features/image-tools/MODELS.md` lists the exact
files, sources and sizes. None of them is distributed with this repository.

## Media engine

The video and audio tools use [Mediabunny](https://github.com/Vanilagy/mediabunny) and `@mediabunny/aac-encoder`
(MPL-2.0; the AAC encoder wraps LGPL-2.1 code) with the browser's WebCodecs, and [gifenc](https://github.com/mattdesl/gifenc) (MIT).
When WebCodecs can't handle a file they fall back to [ffmpeg.wasm](https://github.com/ffmpegwasm/ffmpeg.wasm)
(`@ffmpeg/core` 0.12.10, GPL-2.0-or-later, built from FFmpeg with libx264, LAME, Opus and others). It is served unmodified
from `public/ffmpeg/<version>/`, whose `NOTICE.txt` points to its source and build scripts. GPL-2.0-or-later is
compatible with this project's AGPL-3.0.

## Speech tools

- transformers.js (`@huggingface/transformers`, Apache-2.0) and ONNX Runtime Web (`onnxruntime-web`, MIT).
  ONNX Runtime's WebAssembly is copied to `public/ort/<version>/` with a NOTICE file.
- RNNoise (BSD-3-Clause, © Xiph.Org, Mozilla, Jean-Marc Valin), built to WebAssembly by `@shiguredo/rnnoise-wasm` (Apache-2.0).
- Whisper models are not shipped. They're downloaded from Hugging Face (`onnx-community/whisper-tiny`, `whisper-base`) only
  after the person agrees: OpenAI Whisper weights (MIT; Apache-2.0 on the model cards).
- Caption translation models are not shipped either. The Screen Recorder downloads one from Hugging Face only after the
  person agrees, pinned to a commit: OPUS-MT by the Language Technology Research Group at the University of Helsinki
  (Jörg Tiedemann et al.), as ONNX exports by Xenova. `Xenova/opus-mt-en-de` (from `Helsinki-NLP/opus-mt-en-de`,
  CC-BY-4.0), `Xenova/opus-mt-en-fr`, `opus-mt-en-es` and `opus-mt-en-it` (from the Helsinki-NLP models, Apache-2.0).
  The licence is shown in the download prompt; the list is in `lib/speech/model/translation.ts`.
- `tests/fixtures/speech/jfk.*`: John F. Kennedy's inaugural address (1961), a US government work in the public domain.

## Workflow Studio

- React Flow (`@xyflow/react`, MIT, © webkid GmbH) draws the node editor.
- The workflow engine's rules (only nodes that lead to a download run, in dependency order; a node given several PDFs
  applies to each; an encrypted PDF can only be downloaded) and the node set follow BentoPDF's workflow builder
  (AGPL-3.0, `src/js/workflow/`). The files that adapt it say so in a header comment.

