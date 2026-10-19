# PDF previews: the next small, working slice

Implemented locally, 19 October 2026. This extends [worker-backed Merge PDFs](merge-worker-milestone.md); it is not the entire proposed document runtime.

## What you can do

Add PDFs to Merge. Each readable file gets a first-page thumbnail. Select a file to inspect its actual pages on the right, move between pages, enter a page number, zoom, or fit the page to the available width. The page rail scrolls independently; a long document does not become thousands of full-size canvases.

Click **Merge & download** as before. When merging finishes, the viewer automatically opens the **same Blob** that the download uses. You can return to an original or inspect the merged file. Adding, removing or reordering sources immediately invalidates the old result and removes it from the viewer's choices.

The viewer is read-only. It does not rewrite the PDF, execute its embedded scripts, expose editable form widgets or introduce uploads. Invoice/POS preview editing remains a different, structured-data feature.

## The system, without the jargon

Think of three separate jobs:

1. **The merge model decides what is current.** Originals have stable IDs. A result belongs to an input revision and job. Duplicate names do not confuse the selection.
2. **The viewer decides what to show.** It asks for one full-size page and a small visible window of thumbnails. It owns focus, navigation and zoom—not engine objects.
3. **The renderer knows PDF.js.** It opens the Blob, starts the local worker, produces canvas pixels, cancels stale work and closes resources. It never downloads files or changes React state.

```text
original File ───────────────────────────────┐
                                           ▼
merge worker → current artifact Blob → preview selection
                        │                  │
                        ▼                  ▼
                     download       shared PDF viewer
                                           │ page / zoom / abort signal
                                           ▼
                                  lazy PDF.js adapter
                                     │           │
                              local PDF worker   canvas on the page
```

The output is not generated twice. Preview and download are two consumers of the accepted artifact. The preview has its own failure/retry state, so a broken renderer cannot block downloading a valid merge.

## Where the code lives

| Responsibility | File |
| --- | --- |
| Current original/result selection | [merge-preview.ts](../features/merge-pdfs/model/merge-preview.ts) |
| Merge integration and source list | [merge-pdfs-page.tsx](../features/merge-pdfs/components/merge-pdfs-page.tsx) |
| Shared viewer, navigation and virtual thumbnail rail | [pdf-preview.tsx](../components/document-preview/pdf-preview.tsx) |
| One page canvas and effect cancellation | [pdf-page-canvas.tsx](../components/document-preview/pdf-page-canvas.tsx) |
| Visible first-page source thumbnails | [source-thumbnail.tsx](../components/document-preview/source-thumbnail.tsx) |
| Small engine-independent interface | [contracts.ts](../lib/document-runtime/preview/contracts.ts) |
| Preview entry points and source-thumbnail queue | [pdf-preview.ts](../lib/document-runtime/preview/pdf-preview.ts) |
| PDF.js loading, rendering and disposal | [pdfjs-renderer.ts](../lib/document-runtime/engines/pdfjs-renderer.ts) |
| Queue/abort and allocation/window rules | [task-queue.ts](../lib/document-runtime/preview/task-queue.ts), [preview-math.ts](../lib/document-runtime/preview/preview-math.ts) |
| Version-matched local assets | [sync-pdfjs-assets.mjs](../scripts/sync-pdfjs-assets.mjs) |
| Real-browser regression suite | [merge-preview.spec.ts](../tests/browser/merge-preview.spec.ts), [Playwright config](../playwright.config.ts) |

No global provider or new persistent document store is required. Another tool can use the shared viewer later, but it must supply an immutable source/artifact identity and own its selection semantics.

## Resource and failure rules

- The PDF.js library is dynamically imported when opening a preview. It is not imported by route metadata or evaluated during server rendering.
- Each open document has a real dedicated PDF.js worker. A worker failure reports an error; there is no silent fake-worker fallback onto the UI thread.
- PDF parsing and operator preparation happen through that worker. **Canvas painting still runs on the page.** This is not an offscreen-rendering or zero-main-thread-work claim.
- At most one viewer document and one source-thumbnail document are intentionally open concurrently. Source thumbnails are serialized and only requested near visible source rows.
- The page rail mounts roughly seven to ten thumbnail entries, rather than one entry per page. Render work is serialized per document, with selected-page requests prioritized over waiting thumbnails.
- Each canvas bitmap is capped at four million pixels and a 16,000-pixel edge. High zoom increases CSS size without allowing unbounded backing allocations. Full-size/high-density pages may look softer under that cap.
- Unmounted/replaced page requests are aborted. New document identities remount the view, so an old render cannot paint into the new document's canvas.
- Inspection and merging temporarily unmount/pause the viewer and cancel source-thumbnail work. This avoids deliberately competing PDF parsing sessions during transforms.
- Opening/acquiring/rendering a page has a 30-second timeout path. Retry preview opens a fresh worker. A corrupt/protected document can fail preview without losing the originals.
- Switching documents, retrying, removing the final source or leaving the route destroys the document/loading task, terminates the worker and revokes its Blob URL. Page canvases are released on unmount.
- There is no persistent render cache. Only mounted canvases and up to 30 tiny source thumbnails are retained by this UI. PDF.js may retain internal document metadata while that document is open; virtualizing the rail does not bound all parser memory.

The existing 250 MB/file and 500 MB/selection guards are not a promise that every device can safely preview/process that much. A scanned, image-heavy file can use far more memory than its compressed size.

## Assets, provenance and deployment

`pdfjs-dist` is pinned to **6.4.299**, Apache-2.0. Node support follows its package engines: 22.13+ on the 22.x line or 24+. See [the upstream release](https://github.com/mozilla/pdf.js/releases/tag/v6.4.299) and [official examples](https://mozilla.github.io/pdf.js/examples/index.html).

`npm run dev` and `npm run build` first run `assets:pdfjs`. The script copies the worker, character maps, standard fonts, WASM/ICC resources and license from the installed dependency to `public/pdfjs/6.4.299/`. Generated files are ignored in Git and excluded from lint. They must be included in deployed build assets. There is no CDN worker or runtime engine download from a third party.

Keep the JS package and asset version together. Updating PDF.js requires rebuilding assets and rerunning both development and production browser checks. If deploying under a subpath, adapt the currently root-relative asset URL deliberately; a custom base path is not tested here.

This remains a network-served app with analytics in the existing root layout. Local document processing is not the same as a fully offline application.

## Try it yourself

```bash
npm ci
npm run dev
npm run test:fixtures
```

Open [Merge PDFs](http://localhost:3000/tools/merge-pdfs). Add alpha, beta and the rotated fixture. Inspect original pages, then merge/download. Compare page order and orientation in the result. Reorder a source: the old merged preview and Download again action must disappear. Merge again to see the new order.

Try a long document: jump to its last page, scroll the thumbnail rail and zoom in. Only the selected full-size page should be rendered; controls and source actions should remain reachable. Try both themes and a narrow viewport.

## Automated verification

```bash
npm run check
npm run build
```

Run the browser suite against an already running development server:

```bash
npx playwright install chromium
npm run test:browser
```

Or use an installed Chrome/Chromium executable:

```bash
PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/google-chrome npm run test:browser
```

Production needs its own run; development success is not sufficient for worker delivery:

```bash
npm start -- --hostname 127.0.0.1 --port 3100
```

In another terminal:

```bash
PLAYWRIGHT_BASE_URL=http://127.0.0.1:3100 npm run test:browser
```

The Node suite covers real merge output, job lifecycle, revision-safe preview selection, allocation caps, thumbnail windows, queue priority and cancellation. Playwright checks actual colored canvas pixels, first-page thumbnails, 100-page navigation, rotation, bounded canvas allocation, source switches, downloaded PDF order, result invalidation, preview-worker failure/retry, route cleanup and mobile light/dark layouts.

These tests use synthetic PDFs and Chromium. They do not certify every PDF variant, accessibility, browser engine, low-memory device or maximum-size selection. The suite is committed; no CI workflow or production deployment was added with this milestone.

### Verification record

On Node.js 22.23.1 in this workspace:

- `npm run check`: all 38 Node tests pass; TypeScript and ESLint pass.
- `npm run build`: production Webpack build passes without the earlier named-JSON-import warning.
- All five Playwright cases pass against both the development server and the production build, with no uncaught page errors.
- The existing local merge regression also passes in production: repeated downloads and order changes, malformed-file recovery, cancellation/retry, navigation cleanup and the legacy rotate export. It additionally cancels an actually active merge after progress on a synthetic 3,000-page PDF, then successfully retries with smaller inputs. This checks recovery, not maximum-file performance.

## What is next—and what is not done

Test representative scanned, font-heavy, transparent and unusual-page-size documents. Then reuse this boundary in the next page operation, rather than introducing a second viewer implementation.

Text selection/search, document-level accessibility/text layers, password entry, editable annotations, content editing, OCR, offline asset caching and a general cross-tool scheduler are not included. There is no browser-history persistence of this selected source list. Keep those omissions explicit when describing the product.
