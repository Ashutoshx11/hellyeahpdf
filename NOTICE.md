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

None of OpenScreen's bundled ffmpeg or demuxer builds, wallpapers or other assets are used. The Layers and Fluid
wallpapers are original artwork made for this project (`scripts/generate-wallpapers.mjs` draws them from code; no
third-party images are used or traced). The Places wallpapers are photographs credited below.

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

## Screenshot Studio

Parts of the Design Editor, and the shared studio editor layout in `components/studio-editor/` used by the Design and Product Studio editors, are derived from [Screenshot Studio](https://github.com/opennookorg/screenshot-studio),
Copyright 2025 Kartik Labhshetwar, licensed under the Apache License, Version 2.0. Screenshot Studio has no NOTICE file.
The files below say so in a header comment, keep the copyright line, and state that they were modified:

- `components/studio-editor/kit.tsx`: the editor layout (top bar, icon tab panels, folding uppercase sections,
  visual preset tiles, framed canvas) after `components/editor/EditorLayout.tsx`, `EditorHeader.tsx` and
  `style-tabs.tsx`, rewritten in this app's components and tokens.
- `features/design-editor/model/presets.ts`: the social, store and standard canvas sizes (from
  `lib/constants/aspect-ratios.ts`), changed to exact pixel sizes, updated to the stores' current requirements and
  extended with Google Play, Product Hunt, Open Graph and banner sizes.
- `features/design-editor/model/motion.ts`: a subset of the motion presets and their easings (from
  `lib/animation/presets.ts` and `lib/animation/interpolation.ts`), rewritten as plain keyframe data with a pure sampler.

The editor's layout, renderer, frames, wallpapers, templates and code-card themes are this project's own; no
Screenshot Studio component code is used. None of its assets are used: its wallpapers, backgrounds, overlays, device
images and fonts (SF Pro) are under other or unclear terms, so the Design Editor uses this project's original
wallpapers and drawn frames (`lib/graphics/`) and bundled OFL fonts. Its server features (screenshot cache in
Postgres/R2, screenshotting a URL on a server, analytics, sign-in) were not brought over.

    Licensed under the Apache License, Version 2.0 (the "License");
    you may not use this file except in compliance with the License.
    You may obtain a copy of the License at

        http://www.apache.org/licenses/LICENSE-2.0

    Unless required by applicable law or agreed to in writing, software
    distributed under the License is distributed on an "AS IS" BASIS,
    WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
    See the License for the specific language governing permissions and
    limitations under the License.

The code images use [Shiki](https://github.com/shikijs/shiki) (MIT) and the VS Code themes it bundles (each MIT).
The editor's fonts (Inter, Geist, JetBrains Mono, Instrument Serif, Caveat) are SIL Open Font License 1.1, installed
from Fontsource and served from this site.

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

## Wallpapers: Places

Photographs of California landscapes from Wikimedia Commons, each public domain or CC0 (no attribution required, but
given here and in each wallpaper's tooltip). They are cropped and resized by `scripts/prepare-place-wallpapers.mjs`. No
photograph published by Apple is used, and no Apple wallpaper is copied or imitated.

| Wallpaper | Photographer | Licence | Source |
| --- | --- | --- | --- |
| Yosemite Valley | Carol M. Highsmith (Library of Congress) | Public domain | [File page](https://commons.wikimedia.org/wiki/File:Yosemite_Valley,_California_LCCN2010630947.tif) |
| El Capitan | Carol M. Highsmith (Library of Congress) | Public domain | [File page](https://commons.wikimedia.org/wiki/File:El_Capitan_at_Yosemite_National_Park_which_spans_eastern_portions_of_Tuolumne,_Mariposa_and_Madera_counties_in_California_LCCN2013634847.tif) |
| Sierra Nevada | Romain Guy | CC0 | [File page](https://commons.wikimedia.org/wiki/File:Sierra_Sunset.jpg) |
| Alabama Hills | Jesse Pluim, Bureau of Land Management | Public domain (US government work) | [File page](https://commons.wikimedia.org/wiki/File:Alabama_Hills_at_Sunset.jpg) |
| Tenaya Lake | Romain Guy | CC0 | [File page](https://commons.wikimedia.org/wiki/File:Tenaya_Lake_(5910227147).jpg) |
| Kelso Dunes | Kelsey Graczyk, National Park Service | Public domain (US government work) | [File page](https://commons.wikimedia.org/wiki/File:Mojave_Preserve_Kelso_Dunes_(49531757763).jpg) |
| Catalina Island | Carol M. Highsmith (Library of Congress) | Public domain | [File page](https://commons.wikimedia.org/wiki/File:View_of_coast_Santa_Catalina_Island,_a_rocky_island_off_the_coast_of_California_LCCN2013634961.tif) |
| Big Sur | Carol M. Highsmith (Library of Congress) | Public domain | [File page](https://commons.wikimedia.org/wiki/File:Fog_settles_over_coastal_mountains_of_central_California_and_the_Big_Sur_coastline_near_Monterey,_California_LCCN2011634275.tif) |
| Monterey Bay | Joe Milmoe, US Fish and Wildlife Service | Public domain (US government work) | [File page](https://commons.wikimedia.org/wiki/File:Monterey_Bay_Coast_(7161010684).jpg) |
| Giant Sequoias | Guywelch2000 | CC0 | [File page](https://commons.wikimedia.org/wiki/File:Sunrise_giant_sequoias_Mariposa_Grove_Yosemite.jpg) |
