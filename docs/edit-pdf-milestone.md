# Edit & Annotate: the PDF editor

`/tools/edit-pdf` opens a PDF in [EmbedPDF](https://github.com/embedpdf/embed-pdf-viewer) (MIT), which renders and edits with Google's PDFium compiled to WebAssembly. This is the same engine BentoPDF's editor is built on (`bentopdf-viewer` is its fork of EmbedPDF 2.9); we use the official `@embedpdf/snippet` 2.15.1.

## What you can do

Highlight, underline, strike out and squiggle text; add comments and free text; draw shapes, lines and ink; insert images and signatures; fill in forms; search; and redact text or areas. Locked PDFs are unlocked first with the shared password prompt.

## Nothing loads from a CDN

EmbedPDF's defaults fetch PDFium, fallback fonts and a stamp manifest from jsDelivr, and UI and signature fonts from Google Fonts. The editor overrides all of them:

| Default | Here |
| --- | --- |
| `pdfium.wasm` from jsDelivr | `npm run assets:embedpdf` copies the pinned file to `/embedpdf/<version>/` (absolute URL, because PDFium runs in a `blob:` worker) |
| Noto fallback fonts from jsDelivr | Noto Sans (OFL-1.1, licence copied alongside) served from `/embedpdf/<version>/fonts/`; scripts it doesn't cover fall back to it |
| Open Sans / signature fonts from Google Fonts | Off (`fonts: { ui: null, signature: null }`); the device's own fonts are used |
| Default stamp manifest from jsDelivr | Off (`stamp.manifests: []`); the stamp package has no stated licence, so it isn't redistributed |

[edit-pdf.spec.ts](../tests/browser/edit-pdf.spec.ts) fails if the editor makes any off-site request.

## Downloads are redaction-safe

The viewer's own open, close, export and protect commands are disabled so every download goes through **Download edited PDF**, which:

1. applies any redaction marks still pending, and refuses to download if any remain (a mark that only *looks* redacted never leaves the device);
2. exports with PDFium (`saveAsCopy`), which removes the redacted content from the page;
3. removes the applied redactions' words from places PDFium doesn't touch — annotation and form text, document info, XMP metadata and bookmark titles — with the `pdf.scrub-text` worker job. Signature dictionaries, dates and IDs are left byte-exact.

[redaction-tracker.ts](../features/edit-pdf/model/redaction-tracker.ts) decides which marks were really applied (marks the user removed or cleared are not scrubbed). BentoPDF does the same two-step redaction; its code is AGPL-3.0, so ours is an independent implementation of the idea.

## Limits

- Existing page text can't be rewritten; new text is added as annotations.
- Area redactions have no text to scrub elsewhere; only the page content under them is removed.
- Downloading always rewrites the whole file, so digital signatures in the original stop verifying. The editor warns when a file is signed.
- Non-Latin scripts in new free text use the device's fonts and may not embed in the saved file.
- The editor code and engine add about 17 MB, loaded only on this page (and included in the opt-in offline copy).
