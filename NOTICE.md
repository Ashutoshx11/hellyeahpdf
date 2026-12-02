# Notices

Hell Yeah PDF is licensed under the GNU Affero General Public License v3.0 (see `LICENSE`).
If you run a modified version for other people over a network, you must offer them its source code.

## BentoPDF

Parts of this project are adapted from [BentoPDF](https://github.com/alam00000/bentopdf)
(© BentoPDF contributors, AGPL-3.0). Files that contain adapted code say so in a header comment.
BentoPDF's separately licensed components (Hyper Compress, Kura) are not used.

Third-party engines shipped from `node_modules` keep their own licenses; each `public/` engine folder
carries its LICENSE or NOTICE file.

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
- `tests/fixtures/speech/jfk.*`: John F. Kennedy's inaugural address (1961), a US government work in the public domain.

## Workflow Studio

- React Flow (`@xyflow/react`, MIT, © webkid GmbH) draws the node editor.
- The workflow engine's rules (only nodes that lead to a download run, in dependency order; a node given several PDFs
  applies to each; an encrypted PDF can only be downloaded) and the node set follow BentoPDF's workflow builder
  (AGPL-3.0, `src/js/workflow/`). The files that adapt it say so in a header comment.
