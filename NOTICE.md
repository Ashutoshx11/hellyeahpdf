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
