# Conversions, Recent files, Starred and content pages

Everything here runs in the browser. Only the AI tools, Collaborate & Share and Business Contracts are still marked "Soon".

## Office to PDF (`/tools/office-to-pdf`)

LibreOffice compiled to WebAssembly via `@matbee/libreoffice-converter` 2.7.2 (MPL-2.0), the engine BentoPDF uses. `npm run assets:libreoffice` gzips the 250 MB engine to about 77 MB under `/public/libreoffice/<version>/` (re-compressed only when the version changes); the page downloads it with a progress bar on first use and decompresses it with `DecompressionStream`.

The package's browser worker is copied as `browser.worker.patched-1.js`, with three fixes applied by `scripts/sync-libreoffice-assets.mjs` (each must match exactly once, or the sync fails): CSV load options are sent without the `FilterName=…,FilterOptions=` prefix (LibreOfficeKit passed the whole string to the CSV filter, so imports started at line 76 and short CSVs came out blank), the input is named after the user's file so a spreadsheet's page header shows its name instead of "doc", and engine stdout/stderr go to `console.debug`. Engine files are cached as immutable, so a change to the patches must also rename the file here and in `LIBREOFFICE_WORKER`.

LibreOffice's threaded build needs `SharedArrayBuffer`, so the page needs cross-origin isolation. Unlike BentoPDF, which isolates its whole site, `next.config.ts` sends `COOP: same-origin` + `COEP: require-corp` only on this route, plus `COEP` on worker scripts (`/_next/static`, `/pdfjs`, `/libreoffice`), where it has no effect on ordinary pages. Arriving through an in-app link reloads the page once so the headers apply. Converted files are reopened by the PDF worker before download. The engine is left out of the opt-in offline copy.

## PDF to Word (`/tools/pdf-to-word`)

BentoPDF uses PyMuPDF (AGPL), so this is our own approach: pdf.js reads each page's text with positions ([pdfjs-renderer.ts](../lib/document-runtime/engines/pdfjs-renderer.ts) `pageText`), [text-layout.ts](../features/pdf-to-word/model/text-layout.ts) rebuilds lines, paragraphs, list items and headings, and the `docx` library (MIT) writes the file with a page break per PDF page. It gives editable text, not an exact layout: tables, columns and pictures aren't reproduced, and scanned PDFs (no text layer) are refused with an explanation.

## Extract Embedded Images (`/tools/extract-images`)

The `pdf.extract-images` worker job (our own; BentoPDF's uses PyMuPDF) saves JPEG and JPEG 2000 images byte-for-byte and writes 8-bit RGB, gray and palette images, with soft-mask transparency, as lossless PNGs through a small canvas-free [PNG encoder](../lib/document-runtime/engines/png-encoder.ts). Images used on several pages are saved once; tiny icons can be left out; formats that can't be saved exactly (CMYK, 1-bit masks) are counted, not converted.

## Recent files and Starred

[library.ts](../lib/workspace/library.ts) keeps both in this browser's localStorage. Every download goes through `downloadPdfArtifact`, which records the file name, tool and time — never the file — unless "Remember the names of files I download" is switched off on Recent files. The star in the top bar adds the current tool to Starred.

"Ask for a file name when downloading" in workspace settings (on by default; switching it off stores `hell-yeah-pdf-ask-file-name` = `0` in localStorage) makes `downloadPdfArtifact` wait for a name before saving. [download-name.ts](../lib/document-runtime/exports/download-name.ts) holds the setting, the naming rule (`namedFile` keeps the suggested extension and replaces characters invalid in file names) and the registration that `DownloadNamePrompt` (mounted in the workspace shell) fills in. Requests queue and show one at a time. Escape saves with the suggested name rather than dropping the file, and the save runs inside the dialog's submit so the browser still counts it as a user-initiated download. Recent files records the final name. Browser tests run with it switched off (`storageState` in playwright.config.ts) so each tool's own spec sees its download straight away; `download-names.spec.ts` opts back in.

## Tools remember their work

`useToolMemory` (`lib/workspace/tool-memory.ts`) works like `useState` but keeps each tool's files, settings and last result after the tool unmounts (in memory) and across reloads (in this browser's IndexedDB, database `hell-yeah-pdf-tools`; nothing is uploaded). Keys belong to one tool (page tools are keyed by path). Nothing is written until the kept value has been read, so an empty first render can't overwrite it. `keep` drops what can't resume, such as a job whose worker went away with the page; `revive` rebuilds what a reload loses, such as thumbnail object URLs. Protect PDF never keeps passwords. Files still being read when you leave are dropped, and Edit PDF reopens its file without edits that weren't saved.

"Keep files after reload" in workspace settings (on by default) turns the IndexedDB part off and deletes everything kept; moving between tools still keeps work for the session.

The Workflow Builder's graph is kept as a draft in localStorage (`hell-yeah-pdf-workflow-draft`, passwords blanked); its files and results go through `useToolMemory` like every other tool.

## About, Technical Blog, Sponsor and Donate

Edit [pages.ts](../features/content-pages/model/pages.ts): replace each `PLACEHOLDER` with text or a link. Until then the page shows a dashed "coming soon" box in that place. Blog posts are entries in the blog's `sections` list. The About page also lists the bundled open-source engines and their licences.
