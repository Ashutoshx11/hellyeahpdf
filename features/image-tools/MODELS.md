# AI models in the Image Studio

Remove Background, Upscale Image and Remove Objects run an ONNX model on the user's device with
[onnxruntime-web](https://github.com/microsoft/onnxruntime) 1.31.1 (MIT). Images never leave the browser.

Each model is downloaded once, from a URL pinned to a Hugging Face commit, checked against its size and
SHA-256, and kept in Cache Storage (`hellyeah-ai-v1`) so later visits start at once and work offline. The
weights are not in git and not in `public/`, so they add nothing to the repository or the offline precache.
The pinned URLs and checksums live in [`model/ai-models.ts`](model/ai-models.ts).

| Tool | Model | Licence | File | Size |
|---|---|---|---|---|
| Remove Background | ISNet general use (DIS), fp16 | Apache-2.0 (weights, [xuebinqin/DIS](https://github.com/xuebinqin/DIS)); MIT (ONNX conversion) | [`imgly/isnet-general-onnx@440dea9` `onnx/model_fp16.onnx`](https://huggingface.co/imgly/isnet-general-onnx/tree/440dea96dd4a3b06bbbf5abec3e26569dd7ec49f) | 88.2 MB |
| Upscale Image | Real-ESRGAN general x4v3 (SRVGGNetCompact), fp32 | BSD-3-Clause ([xinntao/Real-ESRGAN](https://github.com/xinntao/Real-ESRGAN)) | [`vlad-grig/realesr-general-x4v3-onnx@0e95d93` `onnx/model.onnx`](https://huggingface.co/vlad-grig/realesr-general-x4v3-onnx/tree/0e95d93e454cf6b5de9bdf5a1c9e7ec340d38231) | 4.9 MB |
| Remove Objects | MI-GAN (pipeline v2) | MIT ([Picsart-AI-Research/MI-GAN](https://github.com/Picsart-AI-Research/MI-GAN)) | [`andraniksargsyan/migan@406830d` `migan_pipeline_v2.onnx`](https://huggingface.co/andraniksargsyan/migan/tree/406830d0fa60666da0071c342ad2fbc8f30c5c64) | 28.1 MB |

The runtime is served from this site (`/onnxruntime/1.31.1/`, copied by `scripts/sync-onnxruntime-assets.mjs`)
and cached with the model. A browser fetches one build: the WebGPU build (28.9 MB) when it has a real GPU,
otherwise the CPU-only WebAssembly build (14.9 MB). So the first download is, for example, 103 MB (background,
CPU) or 117 MB (background, GPU); later tools only add their model.

## Why these

- **Background: ISNet, not BiRefNet.** BiRefNet-lite (MIT) gives finer edges but needs more memory than
  WebAssembly's 4 GB allows at 1024 × 1024: both its fp16 (115 MB) and fp32 (224 MB) files fail with
  `bad_alloc` on the CPU, so it would only work with WebGPU. ISNet fp16 runs on both. MODNet (Apache, 6.6 MB)
  is far smaller but only handles portraits; U²-Net-p is small but visibly worse. RMBG-1.4/2.0 are
  non-commercial and were not considered.
- **Upscale: Real-ESRGAN general x4v3.** 1.2 M parameters, a plain convolutional network with dynamic input
  size, so it tiles cleanly and is fast on the CPU. Swin2SR (Apache) is a transformer and much slower per
  tile. ×2 runs the ×4 model and halves each tile exactly, as Real-ESRGAN's own `--outscale 2` does. The ONNX
  file is a community export of the official `realesr-general-x4v3.pth`; two independent exports
  (`vlad-grig/…` and `SteveShines-0123/…`) give bit-identical outputs on random input, which is how it was
  checked.
- **Inpainting: MI-GAN, not LaMa.** 28 MB against LaMa's 208 MB, MIT, made for mobile. The pipeline export takes
  uint8 image and mask at any size (mask 0 = fill, 255 = keep). The tool sends only a crop around the painted
  area (with context, at most 1024 px) and replaces only the painted pixels, so big photos stay fast and the
  rest of the photo keeps its full resolution.

## Pre- and post-processing

| Model | Input | Output |
|---|---|---|
| ISNet | `input` float32 `[1, 3, 1024, 1024]`, RGB `value / 255 − 0.5` | `output` float32 `[1, 1, 1024, 1024]`, 0–1; min–max stretched, resized to the photo, optional blur ("soft edge") |
| Real-ESRGAN | `input` float32 `[1, 3, H, W]`, RGB 0–1 | `output` float32 `[1, 3, 4H, 4W]`, clamped to 0–1; alpha is scaled bilinearly |
| MI-GAN | `image` uint8 `[1, 3, H, W]`, `mask` uint8 `[1, 1, H, W]` | `result` uint8 `[1, 3, H, W]` |

Tiles: 192 px with 12 px overlap on the CPU, 512 px with 16 px on WebGPU. Limits: background and object
removal take up to 40 megapixels; upscaled results are capped at 8192 px a side and 36 megapixels.

## Measured (this repo's dev machine, Chromium 158, headless)

| | WebAssembly (no GPU) | WebGPU (NVIDIA, Vulkan) |
|---|---|---|
| Remove background, 1600 × 1598 | 12.9 s (each run) | 2.9 s first run, 0.9 s after |
| Upscale ×4, 400 × 400 → 1600 × 1600 | 17.9 s | 1.4 s |
| Remove objects, 1500 × 1000 photo | 3.4 s | 2.9 s (some MI-GAN nodes run on the CPU) |

WebAssembly runs single-threaded: the tool pages are not cross-origin isolated, so threads aren't available.
Chromium on Linux exposes WebGPU only with `--enable-unsafe-webgpu --enable-features=Vulkan`; without them
there is no adapter and the tools use WebAssembly. Software adapters (SwiftShader) are ignored because they
are slower than WebAssembly.

## Tests

The browser tests (`tests/browser/image-ai-tools.spec.ts`) serve tiny ONNX models with the same inputs and
outputs (`tests/features/image-tools/onnx-fixtures.ts`), through a test-only hook
(`globalThis.__HELLYEAH_AI_TEST__`, read by `lib/ai-plan.ts`), so CI never downloads the real weights.
