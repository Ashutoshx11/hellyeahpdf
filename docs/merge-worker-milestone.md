# Merge PDFs: first worker milestone

Implemented locally on 19 October 2026. This is the first slice of the [target architecture](hell-yeah-pdf-target-architecture.md), not the complete shared runtime.

**Subsequent preview update:** Merge now also shows real source/result pages and bounded thumbnails. See the [PDF preview milestone](pdf-preview-milestone.md). The original worker-milestone scope and verification below remain recorded separately.

## What changed, in plain English

The Merge PDFs page still lets you select files, arrange them and download one PDF. Reading and merging those PDFs now happens in a dedicated browser worker rather than opening engine objects in the React screen.

The page retains original files and lightweight inspection metadata. Every request identifies its job, session and input revision. Reordering, adding or removing a file clears the previous result, so Download again cannot silently represent a different list order.

Cancel terminates the job's worker and preserves the selected originals. Cancelling inspection leaves unread files selected with a Retry reading PDFs action. An invalid PDF stays visibly attached to its own row; removing it does not discard valid inputs.

The file list is locked during inspection/merge. Cancel and navigation remain available. Leaving the screen disposes its worker; late results cannot update the unmounted screen. There is no invisible background job or persistence of selected sources across navigation/reload.

## Where the implementation lives

| File | Responsibility |
| --- | --- |
| [merge-pdfs-page.tsx](../features/merge-pdfs/components/merge-pdfs-page.tsx) | Existing-style file list, upload/order controls and visible job status. |
| [use-merge-pdfs.ts](../features/merge-pdfs/hooks/use-merge-pdfs.ts) | Original File references, route lifecycle, job orchestration, actions and download effects. |
| [contracts.ts](../lib/document-runtime/contracts.ts) | Message shapes, identities, errors, limits and runtime validation. |
| [merge-session.ts](../features/merge-pdfs/model/merge-session.ts) | Pure state transitions, locking, input revisions and output invalidation. |
| [worker-client.ts](../lib/document-runtime/jobs/worker-client.ts) | One active job, matching messages, timeout, hard cancellation and worker disposal. |
| [pdf-transform.worker.ts](../workers/pdf-transform.worker.ts) | Browser-only worker entry; no React or DOM processing. |
| [execute-pdf-job.ts](../lib/document-runtime/operations/execute-pdf-job.ts) | Dispatch inspection/merge and report stage progress. |
| [pdf-lib-adapter.ts](../lib/document-runtime/engines/pdf-lib-adapter.ts) | Read sources, inspect pages, merge and reopen the output for a page-count check. |
| [download.ts](../lib/document-runtime/exports/download.ts) | Browser file delivery and delayed object-URL cleanup. |
| [runtime tests](../tests/document-runtime) | Real PDF operation and worker-client verification with Node's built-in runner. |
| [feature tests](../tests/features/merge-pdfs) | Pure merge-session state, revision and invalidation verification. |
| [architecture tests](../tests/architecture) | Resolved imports, feature/layer boundaries and local dependency cycles. |

The route dispatcher selects the new Merge screen only. Other page tools and GST/invoice/POS processing remain on their existing paths. The legacy merge helper is retained during this transition but is not used by the new screen.

The [project structure guide](project-structure.md) documents the subsequent organization pass. It separates this feature's UI/controller/model from shared worker execution without changing the public route or export behavior.

Each request currently uses a fresh dedicated worker. This keeps handle ownership and cancellation simple, at the cost of reinitializing the library. Original files are reopened for merge after inspection; a persistent engine/document cache is deliberately not part of this slice.

## Try it locally

```bash
npm ci
npm run dev
```

Open [Merge PDFs on localhost:3000](http://localhost:3000/tools/merge-pdfs).

Create harmless sample inputs with:

```bash
npm run test:fixtures
```

The command prints a newly created temporary directory containing:

- `01-alpha.pdf`: two clearly labeled pages.
- `02-beta.pdf`: one clearly labeled page with a different width.
- `03-rotated.pdf`: a rotated page for geometry inspection.
- `04-invalid.pdf`: deliberately malformed data for error recovery.

These files contain synthetic content only. They are not placed in the public site or committed as binary fixtures.

## Your manual test checklist

1. Select alpha and beta. Wait for local inspection. Confirm the list reports two files and three pages.
2. Click Merge & download. Open the PDF: ALPHA 1, ALPHA 2, BETA 1 should appear in that order.
3. Move beta above alpha. The old Download again action must disappear. Merge again: BETA 1, ALPHA 1, ALPHA 2 should be the new order.
4. Use Download again without editing the list. It should deliver the same current result.
5. Add the malformed input. Confirm an actionable error is attached to that row and merging is disabled. Remove that row; the original good files should remain usable.
6. With sufficiently large inputs, cancel inspection. Sources should remain selected, with Retry reading PDFs available. Retry without selecting the files again.
7. Cancel a merge. Confirm no cancelled output becomes the current result, files remain selected and another merge can run. Tiny inputs can finish too quickly to click Cancel; that is normal.
8. While work is active, confirm add/remove/reorder controls are locked. Navigate away and return: there should be no late result or permanently busy state. Returning starts a new empty merge context.
9. Test light/dark mode and a narrow viewport. Reordering controls should remain accessible on mobile.
10. Try Rotate PDF too: it now uses the same worker (`pdf.rotate`) and should download `<name>-rotated.pdf`.

The shared theme toggle also received a hydration fix: a saved light preference previously changed the first client icon/label relative to server HTML. The initial render now matches before resolving the theme, and the toggle uses Phosphor icons.

## Automated verification

```bash
npm test
npm run typecheck
npm run lint
npm run build
```

The test command is verified with Node.js 22.23.1 and uses native TypeScript stripping plus the built-in test runner in single-process mode. It requires a Node version supporting those flags; it installs no extra test framework. Single-process mode also makes individual test results explicit in the execution environment used here.

The focused suite covers:

- Local import resolution, feature/shared-layer boundaries and dependency cycles after the organization pass.
- Actual merged text operators, page order, geometry and rotation after reopening output.
- Repeated merges with a changed order and duplicate display names.
- Partial inspection errors and input/count/size/protocol validation.
- Output invalidation when inputs/order change and source preservation on cancellation.
- Job/session/revision matching, wrong-source results, worker failure, timeout, startup/postMessage failure, disposal and retry.

The original local browser verification exercises actual built workers/downloaded PDFs, order changes, repeat downloads, malformed-input recovery, controlled-startup cancellation/retry, inspection retry, light/mobile rendering and the legacy rotate path. Its controlled-startup cancellation case is not a large-file performance benchmark. A committed Playwright preview/download suite was subsequently added with the preview milestone; no CI pipeline has been added.

An additional production-browser check cancelled a genuinely active merge after receiving worker progress on a synthetic 3,000-page PDF, then removed that source and successfully merged smaller inputs. This checks in-flight recovery, not a maximum-size or low-memory-device performance guarantee.

## Limits and deliberate omissions

- Up to 30 PDFs; 250 MB per file and 500 MB combined. These are input guards, not a guarantee that a low-memory device can process the maximum safely.
- One inspection or merge job at a time, with a three-minute timeout. Retry may need a smaller selection on a slow device.
- Locked PDFs are unlocked with qpdf (`pdf.unlock`, see below). Passwords are typed into a dialog, used once in the worker, and never stored.
- Output is reopened and its page count checked. This does not certify visual fidelity, bookmarks, forms, signatures or every PDF structure. Those are not guaranteed to be preserved.
- The original worker slice did not add a renderer; the subsequent preview milestone adds PDF.js separately. Image-aware compression, OCR, a general workflow executor, global runtime provider and persistent project archive remain unimplemented.
- No document uploads, new external processing service or production deployment is part of these local changes.

Every page tool now runs on this worker: rotate, split, organize, flip, crop, pages per sheet, alternate mix, PDF to ZIP and optimize. Split and PDF to ZIP can return a ZIP artifact; same-named files inside a ZIP get `-2`, `-3` suffixes instead of overwriting each other. GST filing prep runs here too as `pdf.prepare-filing`: the worker gets only a byte cap (presets stay in the feature), returns each part with a `withinLimit` verdict, and the ZIP download reuses `pdf.zip`.

Images → PDF runs here too as `pdf.from-images`. JPG and PNG are embedded byte-for-byte; EXIF rotations 3/6/8 become page `/Rotate` so phone photos stay upright without re-compression. WebP, GIF, BMP, AVIF and mirrored JPEGs are decoded with `createImageBitmap` + `OffscreenCanvas` inside the worker and embedded as lossless PNG; browsers without those get a clear "use a JPG or PNG copy" error. HEIC is detected by file signature and rejected with export instructions. Limits: 100 images, 50 MB each, 500 MB combined.

Compress PDF (`pdf.optimize` with a `level`) also runs here. *Lossless* only re-saves the structure. *Balanced* (JPEG quality 0.75, longest side ≤ 2500 px) and *Strong* (0.5, ≤ 1500 px) — the same pairs BentoPDF uses for its image presets — re-encode 8-bit RGB/gray photos and scans (JPEG, Flate, and Flate with PNG predictors) with `createImageBitmap` + `OffscreenCanvas` in the worker. Masks, CMYK, indexed, 16-bit, `/Decode` and tiny images keep their exact bytes; a re-encode is used only if it saves at least 10%, EXIF is stripped before decoding so the browser can't rotate a PDF image, and the output is never larger than the input. Text, fonts and vector drawings are never touched. BentoPDF's own PDF compressor (`hyper-compress-wasm`) is AGPL-3.0, so it was studied but not used. Saved recipes from before levels existed keep their lossless meaning. A byte target (`level: { maxBytes }`) is also accepted; see [compression to a size target](compression.md).

Locked PDFs: `pdf.unlock` runs [qpdf](https://github.com/qpdf/qpdf) 12.2 (Apache-2.0) compiled to WebAssembly by `@neslinesli93/qpdf-wasm` 0.3.0 (ISC). `npm run assets:qpdf` copies the pinned `qpdf.wasm` to `/public/qpdf/<version>/`; the worker loads it only when a locked file appears. Encryption is detected with pdf-lib plus a scan for the `/Encrypt` key (pdf-lib often fails on encrypted object streams before it can say "encrypted"; BentoPDF uses the same key scan). Every tool that reads PDFs — page tools, Merge, GST filing prep, and the Unlock PDF page — first tries an empty password, so files that only restrict printing/editing open silently, then asks with a dialog until the password works or the user skips the file. BentoPDF unlocks with cpdf/PyMuPDF, which are AGPL, so they were not used. `next.config.ts` maps `fs`/`path`/`crypto` to an empty module in browser bundles (webpack `resolve.fallback`, Turbopack `resolveAlias`) because qpdf's Emscripten loader references them behind a Node-only branch. The Workflow Builder reads and unlocks PDFs when they are added to a recipe, so runs never stop on a locked input.
