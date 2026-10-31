# Rotate PDF: the second worker-backed tool

Implemented locally on 21 October 2026. Rotate is the first page tool to follow [Merge](merge-worker-milestone.md) onto the worker runtime and the shared [PDF preview](pdf-preview-milestone.md). It is a small step into Phase C of the [target architecture](hell-yeah-pdf-target-architecture.md#21-implementation-phases-and-rollback), not the whole phase.

## What you can do

Choose one PDF. The worker reads it and the preview shows its pages. Pick 90°, 180° or 270° clockwise, then click **Rotate & download**. The worker adds that angle to every page's existing rotation, saves the file, reopens it, and checks every page's angle before it accepts the result. The download is named `<name>-rotated.pdf`, and the preview opens the same Blob.

Changing the angle or replacing the file clears the old result, its **Download again** action, and its preview option. Cancel terminates the worker and keeps your file. A malformed or protected PDF shows its error on the file row, and choosing another file recovers.

## What changed under the screen

| Responsibility | File |
| --- | --- |
| `pdf.rotate` request (`rotation`, a `PdfRotation`), validation and result checks | [contracts.ts](../lib/document-runtime/contracts.ts) |
| In-place page rotation and output verification (page count and every page's angle) | [pdf-lib-adapter.ts](../lib/document-runtime/engines/pdf-lib-adapter.ts) |
| Operation dispatch | [execute-pdf-job.ts](../lib/document-runtime/operations/execute-pdf-job.ts) |
| Revision, job and result state | [rotate-session.ts](../features/rotate-pdf/model/rotate-session.ts) |
| Original and result preview selection | [rotate-preview.ts](../features/rotate-pdf/model/rotate-preview.ts) |
| Route lifecycle, worker client and downloads | [use-rotate-pdf.ts](../features/rotate-pdf/hooks/use-rotate-pdf.ts) |
| Screen | [rotate-pdf-page.tsx](../features/rotate-pdf/components/rotate-pdf-page.tsx) |

The adapter rotates pages inside the loaded document instead of copying them into a new one. The old path copied pages into an empty document, which dropped document-level data such as the title. A test now checks that the title survives.

The legacy `rotatePdf` helper and the rotate entries in the page-management screen are deleted, not kept beside the new path. When this PR was merged into `main`, the other page tools had since moved onto the same worker (with a shared engine in [pdf-lib-page-tools.ts](../lib/document-runtime/engines/pdf-lib-page-tools.ts)); Rotate keeps this dedicated screen because of its previews.

## Verify it

```bash
npm run check
npm run build
```

`npm run test:browser` starts the production build itself after `npm run build`. To test a server you already run, including `next dev` (use `localhost`):

```bash
npm run dev
PLAYWRIGHT_BASE_URL=http://localhost:3000 npm run test:browser
```

`npm test` covers the angle arithmetic, including 270° on a page already at 180°, plus page size, text, title, file name, request validation and stale-result handling. [rotate-preview.spec.ts](../tests/browser/rotate-preview.spec.ts) checks downloaded angles, canvas orientation, invalidation after an angle change, malformed-file recovery, cancellation of a 4,000-page rotation, worker cleanup on navigation, and mobile layout in both themes.

## Limits

- One file at a time, every page, clockwise only. There is no per-page selection.
- The output keeps the document title. Bookmarks, forms and signatures are not tested and are not guaranteed.
- Locked PDFs are unlocked after reading, with the shared password prompt (an empty password is tried first).
- The same 250 MB file limit and three-minute timeout as Merge apply. These are input guards, not a device guarantee.
