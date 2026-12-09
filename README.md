<div align="center">

<a href="https://www.hellyeahtools.com"><img src="public/images/hellyeah-mark.svg" width="96" height="96" alt="HellYeah logo" /></a>

# HellYeah

### Make anything. Right in your browser.

**87 free tools for PDFs, images, video, audio and design, in one tab.**<br />
No uploads. No sign-up. No watermarks. Your files never leave your device.

[**hellyeahtools.com →**](https://www.hellyeahtools.com)

[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-e5484d?style=flat-square)](LICENSE) [![87 tools](https://img.shields.io/badge/tools-87-e5484d?style=flat-square)](#studios) [![Runs on your device](https://img.shields.io/badge/files-never%20uploaded-18181b?style=flat-square)](#privacy) [![Works offline](https://img.shields.io/badge/works-offline-18181b?style=flat-square)](#privacy) [![Next.js 16](https://img.shields.io/badge/Next.js-16-18181b?style=flat-square&logo=nextdotjs)](https://nextjs.org)

<br />

<a href="https://www.hellyeahtools.com/launch/hellyeah-launch.mp4"><img src="docs/media/launch-poster.jpg" width="880" alt="Watch the HellYeah launch film (52 seconds)" /></a>

<sub>▶ <a href="https://www.hellyeahtools.com/launch/hellyeah-launch.mp4">Watch the 52-second launch film</a>. Every shot is the real app.</sub>

</div>

---

## Why HellYeah

Most online file tools make you upload your files to their server, sign up, pay to remove a watermark, or wait in a queue. HellYeah does the work **inside your browser tab** with WebAssembly, WebCodecs, Web Workers and on-device AI. Nothing is uploaded, so it's fast, private and free.

- 📄 **PDF:** merge, compress, split, sign, edit, OCR, convert, protect and 40+ more
- 🖼️ **Image:** remove backgrounds, upscale, erase objects, compress, convert, a layered editor
- 🎬 **Video and audio:** a multitrack editor, auto subtitles, speech to text, noise reduction, a podcast editor
- 🎨 **Screenshots:** beautiful screenshots on 60 original wallpapers, device frames, social and store sizes, 3D tilt, motion exports
- 🎥 **Screen Recorder:** record a demo, then add auto-zooms, captions, a webcam bubble and backgrounds
- ✏️ **Whiteboard:** an endless board you can draw on together, live, browser to browser
- 🔗 **Workflows:** chain tools into a pipeline and run it on a whole folder
- 📡 **P2P File Share:** send any file straight to another device
- 📴 **Works offline** and installs as an app. No account, ever.

## A look inside

<table>
  <tr>
    <td width="50%"><img src="docs/media/dashboard.jpg" alt="The HellYeah dashboard" /><br /><sub><b>Dashboard.</b> Every studio and the most-used tools, one search away (Ctrl K).</sub></td>
    <td width="50%"><img src="docs/media/design-editor.jpg" alt="The Screenshot Editor with a wallpaper background and 3D tilt" /><br /><sub><b>Screenshot Editor.</b> Wallpapers, device frames, 3D tilt and every social size.</sub></td>
  </tr>
  <tr>
    <td><img src="docs/media/remove-background.jpg" alt="Remove Background cutting out an astronaut" /><br /><sub><b>Remove Background.</b> On-device AI with a before/after slider.</sub></td>
    <td><img src="docs/media/screen-recorder.jpg" alt="The Screen Recorder editor with zoom segments on the timeline" /><br /><sub><b>Screen Recorder.</b> Auto-zooms, captions and backgrounds on a timeline.</sub></td>
  </tr>
  <tr>
    <td><img src="docs/media/whiteboard.jpg" alt="A live whiteboard with a launch plan and another person's cursor" /><br /><sub><b>Whiteboard.</b> Draw together live, browser to browser.</sub></td>
    <td><img src="docs/media/merge-pdfs.jpg" alt="Merge PDFs with page previews" /><br /><sub><b>Merge PDFs.</b> Reorder, preview every page, then download.</sub></td>
  </tr>
</table>

## Privacy

- **Your files are never uploaded to a server.** Every tool processes files in the browser tab, mostly in Web Workers and WebAssembly. Each tool is marked `execution: "local"` in the registry.
- **AI models are downloaded only after you agree.** Remove Background, Upscale and Remove Objects show a **Download** button with the model size. Speech tools open a consent dialog that shows the model, its size, its source and its licence. Nothing is downloaded until you confirm. Models are then kept in the browser's Cache Storage.
- **P2P File Share** sends files straight from one browser to another over WebRTC. Relays only pass the encrypted connection offers between devices. The files never go through them.
- **What does use the network:** the site itself and its engine files, the one-time model downloads, the ffmpeg core (loaded only when the fallback path runs), and Vercel Analytics on production builds. Offline mode is opt-in. It precaches the app, but it leaves out the large engines: LibreOffice, the OCR engine, the AI runtimes and models, and ffmpeg. Those still need a connection the first time you use them.

## Studios

**87 working tools** across eight studios. Every tool listed here has its own page at `/tools/<id>`. The tool list comes from [`lib/registry/`](lib/registry).

### PDF Studio (52 tools)

| Group | Tools |
| --- | --- |
| Scan & OCR | Scan Document, OCR PDF (Tesseract) |
| Page Management | Merge, Compress, Split, Alternate & Mix, Pages Per Sheet, Make a Booklet, Add Blank Pages, Split Pages in Half, Remove Blank Pages, Flip / Mirror, Organize Pages, Rotate, Crop & Resize, PDF to ZIP, Delete Pages, Extract Pages, Reverse Pages, Collate Two-Sided Scan, Combine into One Page, Fix Page Size, Rotate by Any Angle, Overlay PDFs, Posterize PDF, Repair PDF |
| Edit & Annotate | Edit PDF (annotate, highlight, comment, sign, fill forms and redact, using PDFium), Add Watermark, Page Numbers, Header & Footer, Bates Numbering, Sign PDF, Compare PDFs, Grayscale, Invert Colours, Flatten, Background Colour, Page Labels, Remove Annotations |
| Create & Convert to PDF | Text to PDF, Office to PDF (LibreOffice WebAssembly), Images to PDF |
| Convert to Other Formats | Extract Embedded Images, PDF to Text, PDF to Word, PDF to Images |
| Security & Privacy | Protect PDF (AES-256, qpdf), Edit Metadata, Unlock PDF |
| Business | GST Invoice, POS Billing, GST Filing Prep |

### Image Studio (12 tools)

| Group | Tools |
| --- | --- |
| Optimize & Convert | Compress, Convert (JPG, PNG, WebP, AVIF), Resize, Crop, Remove Image Metadata |
| Edit & Enhance | Image Editor (layers; saves `.hyimage` projects), Remove Background, Upscale Image, Remove Objects. The last three use on-device AI. |
| Create | Passport Photo, Collage Maker, Image to SVG |

### Video Studio (11 tools)

| Group | Tools |
| --- | --- |
| Convert & Compress | Compress Video, Convert Video, Video to GIF, Extract Audio, Extract Frames |
| Edit | Trim & Crop, Merge Videos, Change Speed, Social Formats, Automatic Subtitles (Whisper; exports SRT or WebVTT) |
| Timeline Editor | Video Editor (multitrack, crossfades, MP4 or WebM export; saves `.hyvideo` projects) |

### Audio Studio (6 tools)

| Group | Tools |
| --- | --- |
| Convert & Edit | Compress & Convert Audio, Trim & Merge Audio, Remove Silence |
| Enhance & Transcribe | Speech to Text (Whisper), Noise Reduction (RNNoise), Podcast Editor (multitrack, ducking, chapters, transcript, audiograms; saves `.hypodcast` projects) |

### Workflow Studio

**Workflow Builder** is a node canvas built on React Flow. You chain PDF and image steps (53 nodes: merge, organize, edit, OCR, compress, repair, protect, image resize/compress/strip and more) from inputs to a download, starting blank or from a template. Workflows run on your device and produce files or a ZIP; an input node can also take a whole folder, and each PDF or image in it goes through the steps in turn; they save, export and import as JSON.

### Product Studio (2 tools)

**Screen Recorder** records your screen, camera and voice, then polishes it into a demo with backgrounds, zooms, a webcam bubble and captions. **Device Mockups** puts screenshots in phone, tablet, laptop, monitor and browser frames.

### Screenshot Studio (1 editor)

**Screenshot Editor** opens straight from the studio. Drop or paste a screenshot (up to three for a row, fan or stack), or start from text or code. Wallpaper, gradient, colour or image backgrounds with grain and patterns; padding, corners and shadow; browser windows and laptop, monitor, tablet and phone frames; 3D tilt. Layers for text (Inter, Geist, Instrument Serif, JetBrains Mono, Caveat; bundled, OFL), images, arrows, shapes, highlights and blur or pixelate. Twelve templates and every social and store size (X, Open Graph, LinkedIn, Instagram, YouTube, Chrome Web Store, App Store, Google Play, Product Hunt). Code cards are highlighted on the device with Shiki. Exports PNG, JPEG or WebP at 1–3×, a ZIP of several sizes, a copy to the clipboard, and motion presets as MP4, WebM or GIF; saves `.hydesign` projects. Based in part on [Screenshot Studio](https://github.com/opennookorg/screenshot-studio) (Apache-2.0; see [NOTICE.md](NOTICE.md)).

### File Utilities (2 tools)

**P2P File Share** sends any file from one browser to another. Up to eight receivers can join one share code. **Whiteboard** is an endless board for sketching, writing and planning, with shapes, arrows, sticky notes and PNG, SVG or JSON export. Press **Draw together** and other people join live, browser to browser.

## How it works

| Area | Engine |
| --- | --- |
| PDF | `pdf-lib` for page operations in a Web Worker, PDF.js for previews and text, PDFium through EmbedPDF for Edit PDF, qpdf-wasm for encryption and repair, Tesseract.js for OCR, LibreOffice WebAssembly for Office to PDF, `docx` for PDF to Word |
| Video and audio | WebCodecs first, through [Mediabunny](https://mediabunny.dev). ffmpeg.wasm is the fallback for containers or codecs the browser can't handle (such as AVI or WMV), for MP3 and FLAC output, and as a retry if WebCodecs fails mid-job. `gifenc` makes GIFs. See [`lib/media/README.md`](lib/media/README.md). |
| Image AI | `onnxruntime-web` (WebGPU, falling back to WASM) running ISNet, Real-ESRGAN and MI-GAN. Model files and sizes are listed in [`features/image-tools/MODELS.md`](features/image-tools/MODELS.md). |
| Speech | Whisper (tiny or base) through transformers.js, run in a worker. RNNoise WebAssembly for noise reduction. See [`docs/speech.md`](docs/speech.md). |
| Workflows | React Flow (`@xyflow/react`) on top of the shared PDF worker operations |
| File sharing and live whiteboard | WebRTC through Trystero |

Engine files are copied from `node_modules` into `public/<engine>/<version>/` before every dev run and build. They are served from the app itself with immutable caching, not loaded from a CDN.

## Local development

Requires **Node.js 22.13+ (22.x) or 24+**, and npm.

```bash
git clone https://github.com/Ashutoshxx7/hellyeahpdf.git
cd hellyeahpdf
npm install          # or `npm ci` for an exact install from package-lock.json
npm run dev          # copies engine assets, then starts Next.js on http://localhost:3000
```

No `.env`, database or API keys are needed.

| Command | What it does |
| --- | --- |
| `npm test` | Node test runner: architecture boundaries, document runtime, feature models, media maths |
| `npm run typecheck` / `npm run lint` | TypeScript and ESLint |
| `npm run check` | `test` + `typecheck` + `lint` |
| `npm run build` | Production build (Webpack). It also writes the offline service worker. |
| `npm run test:browser` | Playwright suite in `tests/browser/` |
| `npm run test:fixtures` | Generate synthetic sample PDFs |

### Browser tests (Playwright)

```bash
npm run build
npm run test:browser   # starts the production server on port 3100 by itself
```

- `PLAYWRIGHT_BASE_URL=http://localhost:3000`: test a server that is already running instead. Use `localhost`, not `127.0.0.1`, with `next dev`.
- `PLAYWRIGHT_CHROMIUM_EXECUTABLE=/path/to/chromium`: use a Chromium you already have. Otherwise run `npx playwright install chromium`.

CI ([`.github/workflows/tests.yml`](.github/workflows/tests.yml)) runs `npm run check`, then a build and the browser suite, on Node 22.

## Project structure

```text
app/          Next.js App Router: one catch-all workspace route, sitemap, robots
features/     One folder per tool or editor (screen, hooks, model)
components/   Shared UI: workspace shell, document preview, media-tool controls, theme
lib/
  registry/          Studios, categories and every tool. Navigation, search and pages read from here.
  document-runtime/  PDF job contracts, worker client and engine adapters
  media/             WebCodecs/Mediabunny + ffmpeg.wasm media engine
  speech/            Whisper and RNNoise workers
  audio/ projects/   Audio analysis, project-file storage
workers/      PDF worker entry point
scripts/      Engine-asset sync, service-worker build, fixtures
tests/        architecture/, document-runtime/, features/, media/ (Node), browser/ (Playwright)
docs/         Guides for each subsystem. Start at docs/README.md.
```

To add a tool, add a registry entry in `lib/registry/` with `status: "available"` only once its page works. See [`docs/project-structure.md`](docs/project-structure.md).

## Tech stack

Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, Radix primitives, Phosphor icons (`react-icons/pi`), `next-themes`, Sonner. Exact versions are in [`package.json`](package.json).

## Licensing

HellYeah is licensed under **AGPL-3.0** ([LICENSE](LICENSE)). If you run a modified version for other people over a network, you must offer them its source code.

[NOTICE.md](NOTICE.md) lists the third-party code, engines and models. In short:

- Parts are adapted from [BentoPDF](https://github.com/alam00000/bentopdf) (AGPL-3.0). The files that contain adapted code say so in a header comment.
- The ffmpeg fallback is `@ffmpeg/core` (GPL-2.0-or-later). It is **self-hosted, unmodified,** from `public/ffmpeg/<version>/`, and its `NOTICE.txt` points to the source and build scripts.
- AI models (ISNet, Real-ESRGAN, MI-GAN, Whisper) are not shipped in this repository. They are downloaded from pinned Hugging Face files, with your consent.

## Contributing

1. Read [CONTRIBUTING.md](CONTRIBUTING.md), [AGENTS.md](AGENTS.md) (this Next.js version differs from older examples) and [`docs/project-structure.md`](docs/project-structure.md).
2. Keep changes focused. Put tool code in `features/<tool>/` and shared engines in `lib/`.
3. Run `npm run check` and `npm run build`, and the browser suite if you touched a tool. Open the exported file and check it: a success toast doesn't prove the output is correct.
4. Use synthetic or properly licensed test files. Never commit personal documents.
5. Don't add a server upload path, a remote engine URL or a new dependency without discussing it first. Record any new engine's license in NOTICE.md.

Bugs and ideas: [GitHub issues](https://github.com/Ashutoshxx7/hellyeahpdf/issues).

---

<div align="center">
<a href="https://www.hellyeahtools.com"><img src="public/images/hellyeah-mark.svg" width="40" height="40" alt="" /></a><br />
<sub>If HellYeah saved you an upload, give it a ⭐</sub>
</div>
