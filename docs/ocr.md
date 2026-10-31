# OCR: searchable scans

`/tools/ocr-pdf` makes scanned PDFs searchable, and PDF to Word and PDF to Text offer OCR when a PDF turns out to be a scan.

## How it runs

1. [recognize.ts](../lib/document-runtime/ocr/recognize.ts) renders each page with our pdf.js preview, at 200 DPI by default or 300 for small print, as the page is displayed (after `/Rotate`).
2. tesseract.js 7 (Apache-2.0, the engine BentoPDF uses) reads the image in its own worker using the LSTM engine. It returns lines of words with pixel boxes and baselines.
3. The `pdf.add-text-layer` worker job ([pdf-lib-ocr.ts](../lib/document-runtime/engines/pdf-lib-ocr.ts)) draws each word with opacity 0 over the place it appears. Each word is sized so its width matches its box, and it uses the same displayed-page mapping as the stamping tools (`displayedPage`). The original page content is untouched, so quality and size barely change.

Pages that already have selectable text (20+ characters from pdf.js) are skipped by default, so text isn't doubled.

## Assets

`scripts/sync-tesseract-assets.mjs` copies to `/tesseract/<version>/`:

- the worker
- the three LSTM core builds; tesseract.js picks relaxed SIMD, SIMD or plain to suit the browser
- the `best_int` English and Hindi models, about 6 MB for English including the engine

Nothing comes from a CDN. tesseract.js keeps the language data in IndexedDB after the first run. The engine is left out of the offline service-worker copy, like LibreOffice.

## Languages

English, and English + Hindi. Hindi is recognised and comes out in the .txt download and in PDF to Word and PDF to Text. It is left out of the searchable PDF layer, because the embedded fonts can't map Devanagari correctly (see [page-stamping-and-cleanup.md](page-stamping-and-cleanup.md)), and the result says how many words were left out. Doing this properly needs a glyph-less font like Tesseract's own PDF renderer uses.

## Tests

- `tests/document-runtime/ocr-text-layer.test.ts` reads the searchable PDF back with pdf.js. It checks the words and their positions, on upright and rotated pages.
- `tests/browser/ocr.spec.ts` runs real Tesseract on a canvas-drawn "scan", end to end, and checks no request leaves the site.
