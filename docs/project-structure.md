# Project structure and ownership

This is the implemented repository layout after the 19 October 2026 organization pass. It is a map of real files, not the full future architecture.

**Preview update:** the tree now includes the subsequent [PDF preview milestone](pdf-preview-milestone.md). Verification and non-changes specifically labeled “organization pass” below describe that earlier pass, not the later renderer integration.

The simple rule: **find the feature first; then find the responsibility inside it.** Shared code goes outside a feature only when its responsibility is genuinely shared.

## The working map

```text
app/                                   Next.js composition and routes
  layout.tsx                           Theme provider, toasts and analytics
  globals.css                          Existing design tokens and global styles
  page.tsx                             Redirect to the dashboard
  (workspace)/
    layout.tsx                         Shared workspace wrapper
    [...slug]/page.tsx                  Known-route resolution
    _components/workspace-page.tsx     Server-side screen selection/fallback

features/                              Tool-specific code, grouped by ownership
  dashboard/components/               Discovery screen and its SVG illustrations
  merge-pdfs/
    components/merge-pdfs-page.tsx    File list, controls and visible status
    hooks/use-merge-pdfs.ts           Route lifecycle, commands and downloads
    model/merge-session.ts           Pure revision/job/result state transitions
    model/merge-preview.ts           Current original/result preview selection
  page-management/
    components/                       Existing page-tool interface
    model/page-tool-request.ts        Screen options → worker operation, result summary
  gst-invoice/
    components/                       Guided editor and live preview
    lib/invoice-pdf.ts                PDF writer for one captured invoice snapshot
    model/gst-invoice.ts              Invoice data and calculation authority
  pos-billing/
    components/                       Sale/payment/receipt UI
    lib/receipt-pdf.ts                PDF writer for one finalized receipt
    model/pos-billing.ts              Catalog, cart, receipt capture and calculations
  gst-filing-prep/
    components/                       Filing setup, review and results
    model/gst-filing.ts               Portal presets, worker options and result summaries
  images-to-pdf/components/           Images → PDF screen (conversion runs as `pdf.from-images` in the worker)
  scan/components/                    Image/camera-to-PDF experience
  workflows/components/               Workflow Builder: node canvas (React Flow) plus the original scan recipe tab
  workflows/model/workflow-graph.ts   Node catalog, connection rules, validation and the graph runner
  workflows/model/pdf-recipe.ts       Earlier list recipes: reading, validation and conversion support

components/                            Reusable interface, not tool screens
  document-preview/                   PDF viewer, page canvases and source thumbnails
  workspace/                          Sidebar, shell and workspace settings
  theme/                              Theme provider and hydration-safe toggle
  graphics/                           Shared background and corner decoration
  navigation/                         Retained navigation template components
  ui/                                 Radix/shadcn primitives and button treatments
  soft-pill-button.tsx                 Retained compatibility re-export

hooks/use-mobile.ts                    Shared viewport hook

lib/
  navigation/workspace-routes.ts       URL/title/description catalog
  utils.ts                            Shared class-name utility
  document-runtime/
    contracts.ts                      Typed worker messages, errors and limits
    jobs/worker-client.ts             Worker transport, timeout and cancellation
    operations/execute-pdf-job.ts      Validated inspect/merge dispatch
    engines/pdf-lib-adapter.ts         Engine calls and output validation
    engines/pdfjs-renderer.ts          Lazy PDF.js loading, rendering and cleanup
    preview/                          Preview interface, queues and allocation rules
    exports/download.ts               Browser artifact delivery

workers/pdf-transform.worker.ts        Bundler-visible PDF worker entry point

tests/
  architecture/                       Import resolution, boundaries and cycles
  document-runtime/                   Real PDF operations and worker-client tests
  features/merge-pdfs/                 Pure merge-session regression tests
  browser/                            Real canvas/download Playwright checks

scripts/create-merge-fixtures.mjs       Synthetic sample PDFs in a temporary folder
scripts/sync-pdfjs-assets.mjs           Installed, pinned renderer assets to public/
public/                               Assets served at stable public URLs
docs/                                 Learning, current implementation and plans
```

Small features do not need every subfolder. Add `hooks/`, `model/` or `lib/` when there is real code for it. Do not create empty abstractions to match a template.

## Follow one merge

```text
workspace route → screen dispatcher → merge screen
                                           │ user action
                                           ▼
                                    useMergePdfs controller
                                      │             │
                         pure merge state       worker client
                                                    │ messages
                                                    ▼
                                              worker entry
                                                    │
                                        operation → pdf-lib adapter
                                                    │ validated artifact
                                                    ▼
                                    controller → state + download
```

The screen renders fields and status. The hook owns lifecycle and effects. The model owns accepted state transitions. The runtime handles the job protocol and processing. This separation lets us test state and real output bytes without mounting the whole workspace.

The preview selector consumes current sources or the accepted result Blob independently of download. Shared `components/document-preview/` asks the runtime's `preview/` interface for page pixels; only `engines/pdfjs-renderer.ts` knows the PDF.js API. See the [preview guide](pdf-preview-milestone.md) for lifecycle and resource limits.

## Where should a change go?

| Change | First place to look |
| --- | --- |
| Merge upload controls, order buttons or visible status | [Merge screen](../features/merge-pdfs/components/merge-pdfs-page.tsx) |
| Merge retry, route cleanup or download orchestration | [Merge controller](../features/merge-pdfs/hooks/use-merge-pdfs.ts) |
| Stale-result handling or source revisions | [Merge model](../features/merge-pdfs/model/merge-session.ts) |
| Which original/result the viewer opens | [Preview selector](../features/merge-pdfs/model/merge-preview.ts) |
| PDF navigation, zoom and thumbnail interface | [Shared viewer](../components/document-preview/pdf-preview.tsx) |
| Actual PDF page rendering, worker assets or cleanup | [PDF.js adapter](../lib/document-runtime/engines/pdfjs-renderer.ts) and [asset script](../scripts/sync-pdfjs-assets.mjs) |
| Worker messages, cancellation or timeout | [Worker client](../lib/document-runtime/jobs/worker-client.ts) and [contracts](../lib/document-runtime/contracts.ts) |
| How source pages are copied or validated | [PDF adapter](../lib/document-runtime/engines/pdf-lib-adapter.ts) |
| Invoice calculations | [Invoice model](../features/gst-invoice/model/gst-invoice.ts) |
| POS calculations or finalized receipt data | [POS model](../features/pos-billing/model/pos-billing.ts) |
| A button used across tools | [Shared UI](../components/ui) |
| Sidebar layout or resizing | [Workspace shell](../components/workspace/workspace-shell.tsx) |
| A route's title or URL | [Route metadata](../lib/navigation/workspace-routes.ts) |
| Which component a route opens | [Screen dispatcher](<../app/(workspace)/_components/workspace-page.tsx>) |

## Import rules

1. `app/` composes screens and shared layout. Tool logic should not import routes back into itself.
2. A feature may import its own files, shared components/hooks and shared libraries. It must not reach into another feature's implementation.
3. `components/`, `hooks/` and `lib/` must not import `features/` or `app/`. Otherwise the supposedly reusable foundation depends on a product screen.
4. Feature UI uses the worker client, not runtime operation/engine internals. Existing legacy PDF paths stay in their owning features until deliberately migrated.
5. Domain models, runtime and worker code do not import React, Next.js UI, toasts or screen components.
6. Worker entry points depend on the shared runtime. They do not read component state or manipulate the DOM.
7. Keep local imports acyclic. Import a specific module rather than adding an all-features barrel that eagerly pulls unrelated screens together.

`npm run test:architecture` checks resolved static, type and literal dynamic imports against these boundaries, including relative imports. It also checks for local source dependency cycles. It is not a complete sandbox, a browser-global purity proof or a replacement for reviewing responsibilities.

The broader `npm test` command includes these checks with the existing operation, worker-client and state tests.

## Naming and Next.js boundaries

- Use descriptive kebab-case file names and existing named exports.
- Prefer relative imports within a feature and `@/` for shared modules. Tests and worker-runtime modules retain explicit relative `.ts` imports for Node's native TypeScript runner.
- Keep interactive entry points marked `"use client"`. Pure models and runtime code do not need that directive.
- `app/(workspace)/_components/` is private route composition, not another URL. Existing public routes remain unchanged.
- Keep the worker URL statically discoverable with `new URL(..., import.meta.url)`. File moves must be checked in both development and the production build.
- Keep current public asset paths, design tokens and LocalStorage keys stable during structural work.

## Adding or changing a tool

1. Find the closest existing feature and decide what is specific versus genuinely shared.
2. Put the screen under `features/<tool>/components/`. Extract a pure model or a controller when the behavior needs that boundary, not just to split line counts.
3. Put engine-independent operations and engine calls in the runtime when migrating a PDF transformation. Keep rendering, focus and downloads out of engine code.
4. Update the route catalog and dispatcher for a new route. Sidebar and dashboard discovery still have separate presentation data; update them deliberately when adding a destination. There is not yet a single capability registry.
5. Add tests under `tests/features/<tool>/` for domain/state behavior and `tests/document-runtime/` for shared execution. Use synthetic fixtures.
6. Run `npm run check` and `npm run build`. Exercise the actual browser flow and reopen its export, including editing and downloading again.
7. Update the capability inventory and implementation guide. Do not claim an unfinished route is a working tool.

## What this organization pass did not change

- No redesign, button restyling, route renaming, tax-rule changes or LocalStorage migrations.
- No replacement of invoice/POS writers, scan processing or filing/page-tool engines. Those larger components are now in the right features, but their internal extraction remains future work.
- No global runtime provider, general scheduler, operation registry, PDF.js preview, IndexedDB project store or fully offline mode.
- No new runtime dependency, deployment or database.

The move is a clearer foundation, not a claim that every proposed architecture layer has already shipped. Read the [target blueprint](hell-yeah-pdf-target-architecture.md) for that larger plan and the [merge milestone](merge-worker-milestone.md) for the implemented worker behavior.

## Verification of this organization pass

- `npm run check`: 28 automated tests, TypeScript and ESLint pass.
- `npm run build`: the production Webpack build passes with the existing routes.
- Local browser checks exercised all 31 known workspace routes, invoice preview edits followed by two PDF exports, POS checkout/receipt export and filing preparation through its moved helper.
- Merge was rechecked in development and production, including real downloads, order changes, cancellation/retry, malformed-input recovery, both themes and mobile controls. The active 3,000-page cancellation case checks recovery, not a performance guarantee.
- Local documentation links were checked after updating source paths. The 26 previously committed moved source files that were not already being changed matched their earlier contents apart from local import paths.

Browser checks were run locally; they are not a committed browser regression runner or a CI guarantee. Invoice/POS model and writer behavior was preserved, not comprehensively certified for every document.
