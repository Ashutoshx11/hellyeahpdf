# OCR: searchable scans

`/tools/ocr-pdf` makes scanned PDFs searchable, and PDF to Word and PDF to Text offer OCR when a PDF turns out to be a scan.

## How it runs

1. [recognize.ts](../lib/document-runtime/ocr/recognize.ts) renders each page with our pdf.js preview, at 200 DPI by default or 300 for small print, as the page is displayed (after `/Rotate`).
2. tesseract.js 7 (Apache-2.0, the engine BentoPDF uses) reads the image in its own worker using the LSTM engine. It returns lines of words with pixel boxes and baselines.
3. The `pdf.add-text-layer` worker job ([pdf-lib-ocr.ts](../lib/document-runtime/engines/pdf-lib-ocr.ts)) draws each word with opacity 0 over the place it appears. Each word is sized so its width matches its box, and it uses the same displayed-page mapping as the stamping tools (`displayedPage`). The original page content is untouched, so quality and size barely change.

Pages that already have selectable text (20+ characters from pdf.js) are skipped by default, so text isn't doubled.

## Recognised text panel

After a run, OCR PDF shows what was read under the file card ([ocr-text-panel.tsx](../features/ocr-pdf/components/ocr-text-panel.tsx)). Each page starts with a `--- Page N ---` line using the PDF page number, so skipped pages leave a gap. The text can be edited in place and has:

- literal search with a match count, next/previous (Enter / Shift+Enter, Ctrl+F to jump to the box) and match case
- highlights drawn by a mirror behind the textarea that wraps exactly like it
- replace and replace all, and go to page
- clean-ups: join lines, tidy spaces, and UPPER, lower and Title Case. They skip the page lines.
- undo for the clean-ups and replaces, and reset to the OCR output
- copy full text, download `.txt` as shown, and word, character and line counts

The text logic is pure and tested in [text-tools.ts](../features/ocr-pdf/lib/text-tools.ts). Edits are kept with the tool's other state and cleared when a new file is added or OCR runs again. The sidebar's "Download text (.txt)" still gives the untouched OCR output.

## Assets

`scripts/sync-tesseract-assets.mjs` copies to `/tesseract/<version>/`:

- the worker
- the three LSTM core builds; tesseract.js picks relaxed SIMD, SIMD or plain to suit the browser
- the `best_int` English and Hindi models, about 6 MB for English including the engine

Nothing comes from a CDN. tesseract.js keeps the language data in IndexedDB after the first run. The engine is left out of the offline service-worker copy, like LibreOffice.

## Languages

English, and English + Hindi. Hindi is recognised and comes out in the .txt download, in PDF to Word and PDF to Text, and in the searchable PDF layer, where it is shaped like any other Hindi text (see [hindi-text.md](hindi-text.md)) so search and copy give back the words as written. Words in a script no embedded font can show are left out of the layer, and the result says how many.

## Tests

- `tests/document-runtime/ocr-text-layer.test.ts` reads the searchable PDF back with pdf.js. It checks the words and their positions, on upright and rotated pages.
- `tests/features/ocr-pdf/text-tools.test.ts` covers search, replace, page markers, counts and the clean-ups.
- `tests/browser/ocr.spec.ts` runs real Tesseract on a canvas-drawn "scan", end to end, and checks no request leaves the site. It also searches, replaces, cleans up, undoes, copies, downloads and resets in the text panel.
