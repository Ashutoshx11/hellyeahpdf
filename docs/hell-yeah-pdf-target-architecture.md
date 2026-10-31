# Hell Yeah PDF: proposed browser document architecture

Prepared 17 October 2026. Application baseline: `c171dba`. Reference study: BentoPDF at `167b7e8f90adcd7db37bc98b3ed1ece80ae72872`.

**Implementation update, 19 October 2026:** the first merge slice now exists: typed inspection/merge jobs, a route-owned worker client, pdf-lib execution, cancellation/retry, result invalidation and focused tests. See the [merge milestone guide](merge-worker-milestone.md). The broader architecture below remains the target; its original baseline observations describe the pre-migration app.

**Organization update:** feature-owned folders, a separate merge controller/model and import-boundary tests now exist. [Project structure](project-structure.md) is the authoritative current file map; the larger runtime tree below remains a destination. Source links follow the reorganized files, not the old baseline paths.

**Preview update, 19 October 2026:** PDF.js 6.4.299 is now installed behind a lazy adapter. Merge has actual original/result viewing, bounded thumbnail rendering, cancellation/cleanup and Playwright checks. See the [preview milestone](pdf-preview-milestone.md). Descriptions below of the renderer as “proposed” refer to the original baseline; the broader cross-tool design is still not complete.

**Status: design proposal, not an implemented migration.** The folders, contracts, tests and behavior described as proposed below do not exist just because this document exists. Existing behavior is called out separately. No engines were installed, application code changed, or deployment performed for this document.

Read this alongside [Learning from BentoPDF](bentopdf-learning-guide.md). That guide explains the reference repository, its engines and licensing, and ten exercises. This document answers the next question: **what should the architecture of our own project look like, and how do we get there safely?**

If you want the ideas explained from the ground up first, read [Understanding Hell Yeah PDF, together](understanding-hell-yeah-pdf.md). It walks through the current tools and the reasons behind these boundaries using concrete examples.

## Contents

1. [The result we want](#1-the-result-we-want)
2. [The architecture at a glance](#2-the-architecture-at-a-glance)
3. [Where this lives in Next.js](#3-where-this-lives-in-nextjs)
4. [The proposed folder structure](#4-the-proposed-folder-structure)
5. [Responsibilities and import rules](#5-responsibilities-and-import-rules)
6. [Three document models, one shared runtime](#6-three-document-models-one-shared-runtime)
7. [Sessions, sources, revisions and artifacts](#7-sessions-sources-revisions-and-artifacts)
8. [Tool catalog and operation registry](#8-tool-catalog-and-operation-registry)
9. [Worker jobs and their protocol](#9-worker-jobs-and-their-protocol)
10. [Engine adapters and lazy loading](#10-engine-adapters-and-lazy-loading)
11. [Preview, direct editing and long documents](#11-preview-direct-editing-and-long-documents)
12. [The edit-download-edit-download contract](#12-the-edit-download-edit-download-contract)
13. [How each existing feature connects](#13-how-each-existing-feature-connects)
14. [Workflows and batch processing](#14-workflows-and-batch-processing)
15. [Storage and data lifetimes](#15-storage-and-data-lifetimes)
16. [Memory, scheduling and cleanup](#16-memory-scheduling-and-cleanup)
17. [Errors, recovery and capability reporting](#17-errors-recovery-and-capability-reporting)
18. [Privacy, asset delivery and offline use](#18-privacy-asset-delivery-and-offline-use)
19. [Tests that prove user outcomes](#19-tests-that-prove-user-outcomes)
20. [File-by-file migration map](#20-file-by-file-migration-map)
21. [Implementation phases and rollback](#21-implementation-phases-and-rollback)
22. [Decisions and open choices](#22-decisions-and-open-choices)
23. [The first implementation slice](#23-the-first-implementation-slice)

## 1. The result we want

We should keep Hell Yeah PDF's existing workspace and put a reliable browser document runtime underneath it. We are not proposing a rewrite into BentoPDF's interface, a second design system, or a server that receives every PDF.

The intended product has these properties:

- The current font, neutral light/dark surfaces, restrained shadows, button shapes and Phosphor icons remain the visual language.
- Merge, rotate and other PDF actions run locally without freezing navigation and editing during heavy processing.
- An invoice field edited in the form or on the live preview changes the same underlying invoice data.
- The preview and download can identify the exact document revision they represent.
- Downloading does not end a session. Edit again, download again, and get the new version.
- GST filing prep and workflows reuse operations rather than maintaining separate versions of merge, split and labeling.
- A feature is shown as ready only when its engine, assets and required capabilities are actually available.
- Originals stay recoverable during processing, cancellation and retry.

The main architectural improvement is **shared processing and document ownership**, not more UI decoration. Small typed modules and an incremental migration are enough; we do not need a general-purpose plugin platform before one merge operation works.

## 2. The architecture at a glance

```mermaid
flowchart TB
    subgraph Browser[User browser]
        UI[Existing React workspace and tool screens]
        Domain[Invoice and POS domain models]
        API[Document runtime API]
        Sessions[Sessions and revisions]
        Registry[Operation registry]
        Scheduler[Job scheduler]
        Worker[PDF transformation worker]
        Adapters[Engine adapters]
        Results[Output artifact store]
        Preview[Preview coordinator]
        Renderer[PDF renderer and its worker]
        Export[Download and print controller]
        Recipes[Workflow runner]
        Storage[Local persistence]
        Assets[Versioned engine asset loader]

        UI --> Domain
        UI --> API
        Domain --> API
        API --> Sessions
        API --> Registry
        Recipes --> Registry
        Registry --> Scheduler
        Scheduler --> Worker
        Worker --> Adapters
        Adapters --> Results
        Results --> Sessions
        Sessions --> Preview
        Preview --> Renderer
        Sessions --> Export
        Storage <--> Sessions
        Assets --> Adapters
        Assets --> Renderer
    end
    Host[Application and approved asset hosting] --> Assets
```

This is a responsibility diagram, not a claim that a worker directly writes a React store. In implementation, worker messages return output data to the main-thread runtime, which registers artifacts and updates session/job state.

There are two separate questions:

1. **What does the user mean?** An operation such as merge these sources in this order, or generate this invoice snapshot.
2. **How is it executed?** A selected engine, worker, memory policy and output writer.

Separating them lets a single-tool page, GST filing prep and a workflow request the same operation. The engine does not need to know which screen requested it.

The initial runtime should support our built-in operations only. User-installed engines, arbitrary remote scripts, collaborative synchronization and a backend queue are not part of this first design.

## 3. Where this lives in Next.js

### Current application boundary

The [workspace layout](<../app/(workspace)/layout.tsx>) currently wraps its children in `WorkspaceShell`. The [workspace route](<../app/(workspace)/[...slug]/page.tsx>) generates known route parameters and disables unknown dynamic parameters. The [route dispatcher](../app/(workspace)/_components/workspace-page.tsx) chooses existing tool components.

Keep this routing structure. A document runtime does not require replacing the App Router or turning every route into a processing endpoint.

### Proposed provider placement

Place a client `DocumentRuntimeProvider` under the workspace layout, around the existing shell and its children. It supplies a runtime instance, stable session IDs and small subscriptions to tool screens. Placing it at the shared layout boundary allows browser sessions to survive client-side navigation while the workspace remains mounted.

The layout itself can stay a Server Component. A Client Component provider can receive the existing shell/children without importing PDF engines into the server route catalog.

Initialization rules:

- Do not construct `Worker`, access `window`, open IndexedDB or inspect browser storage at module initialization.
- Initialize browser-only resources after mounting or on the first explicit operation.
- If an external store is used, provide a stable server snapshot; browser state must not create a hydration mismatch.
- Subscribe to small slices such as one session's status or one job's progress. Do not rerender the whole workspace for every processed page.
- Keep the initial route bundle free of optional OCR, native editor and Office conversion engines.

The installed Next.js guides were read for this proposal: `node_modules/next/dist/docs/01-app/03-api-reference/01-directives/use-client.md` and `node_modules/next/dist/docs/01-app/02-guides/lazy-loading.md`. Client Components may still be prerendered. Lazy imports and browser initialization are separate concerns.

Worker creation and asset URL construction must be tested with this repository's installed Next.js build tooling. BentoPDF's Vite-specific worker and base-path code is not a drop-in implementation for our app.

## 4. The proposed folder structure

The tree below shows the destination, not a requirement to create empty files immediately. Add a module when a real operation needs it.

```text
app/
  (workspace)/
    layout.tsx                     Existing layout; add runtime provider later
    [...slug]/page.tsx              Existing route entry point

components/
  workspace/workspace-shell.tsx    Existing navigation, theme and layout
  document-runtime-provider.tsx    Proposed browser runtime boundary
  document-preview/
    pdf-preview.tsx                Uploaded/generated PDF rendering UI
    page-thumbnails.tsx            Lazy thumbnail navigation
    generated-document-preview.tsx Invoice/receipt interaction surface
features/
  merge-pdfs/                     Existing merge screen/controller/model
  gst-invoice/
    model/gst-invoice.ts          Existing types and calculation rules
    lib/gst-invoice-pdf.ts        Proposed extraction of current PDF writer
  pos-billing/
    model/pos-billing.ts          Existing types and calculation rules
    lib/pos-receipt-pdf.ts        Proposed extraction of current receipt writer
  ...other tool features          Keep their product-specific interactions

lib/
  document-runtime/
    contracts/
      operations.ts               Typed operation inputs/options/results
      jobs.ts                     Serializable worker messages and errors
      sessions.ts                 Source, revision and artifact identities
    catalog/
      tools.ts                    Lightweight metadata; safe for route discovery
      client-loaders.ts           Explicit lazy loaders; browser-only boundary
    sessions/
      session-store.ts            Current revision and session state
      source-store.ts             Original File/Blob ownership
      artifact-store.ts           Generated outputs and references
    operations/
      registry.ts                 Built-in operation definitions
      merge.ts                    Validate merge intent; delegate to adapter
      rotate.ts                   Rotation semantics
      select-pages.ts             Ordered page selection
      optimize.ts                 Explicit optimization mode
      label.ts                    Reviewed labels/page numbering
      generate-invoice.ts         Proposed portable snapshot contract; no feature imports
      generate-receipt.ts         Proposed portable snapshot contract; no feature imports
    engines/
      pdf-lib-adapter.ts          Current structural PDF capabilities
      pdfjs-renderer.ts           Proposed PDF preview renderer
      optional-engine-loaders.ts  Only approved, evaluated integrations
    jobs/
      scheduler.ts                Queue and resource policy
      worker-client.ts            Dispatch, messages, worker generation
      lifecycle.ts                Completion, failure, cancellation and disposal
    preview/
      preview-coordinator.ts      Revision-aware preview requests
      render-cache.ts             Bounded page/thumbnail render cache
    exports/
      export-controller.ts        Snapshot, generate/reuse, download/print
      download.ts                 Browser file delivery and URL cleanup
      print.ts                    User-gesture-aware print handoff
    workflows/
      recipe.ts                   Versioned operation graph/sequence
      runner.ts                   Calls the same registered operations
    storage/
      preferences.ts              Small local preferences
      projects.ts                 Explicitly saved projects/drafts
      migrations.ts               Version validation and safe upgrades
    assets/
      engine-manifest.ts          Versions, paths, licenses and capabilities
      asset-status.ts             Loading, failure and offline readiness

workers/
  pdf-transform.worker.ts         Worker entry; no React or DOM imports
  specialized/                   Add only if an engine needs its own worker

tests/                            Proposed test organization
  document-runtime/              Contracts, jobs, operations and adapters
  fixtures/pdf/                  Small reproducible sample documents
  journeys/                      Browser-level user outcomes
```

`tests/` is a proposed organization, not a claim that a test runner or those suites are already installed. Likewise, `pdfjs-renderer.ts` is a proposed capability, not an installed dependency.

## 5. Responsibilities and import rules

| Part | Owns | Must not own |
| --- | --- | --- |
| Tool screen | Form state, focus, navigation, readable status, theme and accessibility. | Native engine handles, engine asset paths or hidden download side effects. |
| Business domain model | Invoice/POS fields, validation, totals and finalized sale meaning. | Canvas rendering, worker creation or object URLs. |
| Session store | Source identities, current revision, active artifacts and lifetime. | Product-specific JSX or toast wording. |
| Operation | Validated intent, supported options and required capabilities. | Looking up DOM fields or reading a React component's state. |
| Job scheduler/client | Dispatch, resource limits, events, cancellation and terminal state. | Invoice layout or a compressor's internal implementation. |
| Engine adapter | Engine initialization, PDF/native calls and engine-local cleanup. | Navigation, customer UI or final file download. |
| Preview coordinator | Which revision/pages should be displayed and cache invalidation. | Mutating totals directly or silently exporting a stale artifact. |
| Export controller | Capture an export intent, obtain the right output, deliver it. | Recalculating business rules independently. |
| Persistence | Versioned serialization, quota/error handling and recovery. | Pretending a failed write was successful. |

Import rules should make these responsibilities enforceable:

1. Screens call runtime APIs and domain helpers; they do not import WASM internals.
2. Workers import operations/adapters/contracts, never React components.
3. Domain modules stay usable without a browser or PDF engine.
4. Lightweight catalog metadata does not import its execution engine.
5. Operations use adapters; they do not reach sideways into another screen's handler.
6. Download/print code consumes artifacts; adapters do not trigger downloads themselves.
7. Shared contracts carry serializable data, not `PDFDocument`, functions or DOM nodes.

We can implement these boundaries with ordinary TypeScript modules first. A framework of factories, dependency injection containers or many global contexts would add complexity before proving the benefit.

## 6. Three document models, one shared runtime

Not everything in our application starts as a PDF. Forcing everything into a single editable-PDF model would make business tools harder to maintain.

| Model | Source of truth | Editing method | Output |
| --- | --- | --- | --- |
| Uploaded PDF | Original `File`/`Blob` plus an explicit sequence of changes. | Page operations, annotations or an evaluated native-content editor. | A new PDF artifact; original remains available. |
| Generated business document | Typed invoice or POS data. | Form and live preview update the same fields. | A PDF generated from a captured domain snapshot. |
| Captured scan | Ordered image sources and scan adjustments. | Reorder, rotate, crop or image adjustments; optional later OCR. | A PDF generated from the image sequence. |

### Why the distinction matters

Changing a customer's name in a generated invoice is a domain update. Replacing an arbitrary paragraph inside an uploaded PDF requires a content-editing engine and font/layout handling. Those are different features even if both look like typing on a page.

For invoices, the form and preview should use the same field update path. For example, a preview customer-name edit updates the invoice's buyer field and increments its revision; it does not paint replacement text over an unrelated exported PDF.

For POS, an active bill is editable domain state. A completed sale produces a finalized receipt snapshot. Later product-price or shop-setting changes must not rewrite historical receipts.

If someone exports an invoice and then opens that PDF in a general PDF editor, those edits do not automatically reconstruct or update the original invoice model. A reliable reverse mapping would be a separate feature. State that boundary plainly.

All three models can still share job scheduling, artifact ownership, rendering, download handling, persistence conventions and errors.

## 7. Sessions, sources, revisions and artifacts

### The four identities

| Identity | Meaning | Example |
| --- | --- | --- |
| Session ID | One editable working context. | An invoice draft or a merge workspace. |
| Source ID | A particular original input or immutable snapshot. | Two different files both named `invoice.pdf` have different source IDs. |
| Revision | A monotonically increasing version within a session. | Buyer name changed: revision 12 becomes 13. |
| Artifact ID | A particular produced output. | The PDF generated for revision 12. |

A filename is a display label, not an identity. A timestamp alone is also an unreliable substitute for an explicit revision.

An artifact should record its producing session/revision, operation/version, engine build, relevant options, output type and byte length. A workflow artifact additionally records its input artifact/source references. An output checksum can be added when integrity or durable caching requires it; hashing every large file should not block the initial UI.

### Proposed session state

A session has a source model, current revision, source references or domain snapshot, current job references, result references, validation issues and a save state. View-specific state such as an open dropdown stays in the component, unless restoring it is useful to the product.

Transitions are explicit:

1. Add source or create draft: create session/source IDs.
2. Edit validated data/options: increment the session revision.
3. Run: capture an immutable request for that revision.
4. Complete: register the artifact with its own revision metadata.
5. Present: let the requesting consumer decide whether it is still relevant.
6. Close: release references; dispose resources when nothing still needs them.

The original `File`/`Blob` is retained for retry. Engine instances are not the source of truth. Worker-owned PDF handles can disappear on cancellation without losing the user's input.

### Route departure policy

For the first migration, leaving a tool cancels route-owned jobs and preview tasks, while its in-memory session may remain available until explicitly closed or the tab ends. Do not introduce invisible background processing.

Later, if the product needs jobs to continue across tool navigation, add a visible workspace job indicator and an explicit ownership policy. The shared provider enables that extension; it does not require it on day one.

## 8. Tool catalog and operation registry

The catalog answers **what can the user discover?** The registry answers **what can the runtime execute?**

### Lightweight tool catalog

Catalog entries can contain a tool ID, existing route, title, category, supported input types, required operation IDs and availability. Keep them data-only and usable by server-side route discovery. Preserve current routes and names during the migration.

Client loaders live separately in an explicit map of lazy imports. Avoid a dynamic user-supplied import path or a catalog that imports every engine just to draw dashboard cards.

### Operation registry

An operation definition specifies its version, input contract, validated options, required capabilities, output contract and execution adapter. It is independent of a page's layout.

| Proposed operation ID | Meaning | Initial implementation direction |
| --- | --- | --- |
| `pdf.merge` | Combine selected sources in an explicit order. | Existing pdf-lib behavior, extracted behind a worker. |
| `pdf.select-pages` | Produce specified ordered pages/groups. | Existing split/organize primitives. |
| `pdf.rotate` | Apply requested page rotations. | Existing page-management primitive. |
| `pdf.optimize` | Optimize using an explicitly named mode. | Begin with current structural rewrite only. |
| `pdf.label-pages` | Apply reviewed labels or page numbering. | Extract current GST drawing behavior. |
| `pdf.split-to-limit` | Group pages into outputs under a configured byte cap when possible. | Extract current GST splitting logic and oversized-page reporting. |
| `business.invoice.export` | Generate a PDF from an invoice snapshot. | Extract the existing invoice writer. |
| `business.receipt.export` | Generate a PDF from a finalized receipt snapshot. | Extract the existing POS writer. |
| `images.to-pdf` | Generate a PDF from a defined image sequence. | Extract scanner PDF generation. |

The remaining page-management operations can register as they migrate; this is not an exhaustive promise of future tools.

### Correctness belongs in the contract

Normalize user page numbers once at the boundary: the UI can show pages starting at 1, while internal indices start at 0. Preserve requested repeats and order for organize operations; don't deduplicate pages accidentally. Validate ranges against the correct source.

Preservation requirements must be explicit. A merge that preserves visible pages does not automatically guarantee preservation of bookmarks, embedded files, forms, signatures or every metadata structure. If an adapter cannot meet a requested requirement, reject it or show a deliberate limitation instead of silently downgrading it.

The current compression path rewrites PDF structure with object streams. It should not be advertised as image-quality-aware compression. A future image-aware mode needs separate capabilities, quality options, output validation and benchmarks.

## 9. Worker jobs and their protocol

### Request shape

Every job needs a job ID, session ID, captured revision, operation ID/version, validated options and an input descriptor. The dispatcher resolves source/artifact references to data and sends only what the worker needs.

This is illustrative request metadata, not a finalized wire schema:

```json
{
  "jobId": "job-example-1",
  "sessionId": "session-example-1",
  "revision": 12,
  "operation": "pdf.merge",
  "operationVersion": 1,
  "inputSourceIds": ["source-A", "source-B"],
  "options": { "pageSelection": "all" }
}
```

The full contract needs a discriminated input union: PDF source inputs, image inputs, invoice snapshots and receipt snapshots are different payloads. The byte-oriented example in the learning guide is a starting sketch, not a complete business-document API.

Runtime message validation is required even with TypeScript: verify operation ID/version, payload shape, input count, option bounds and message size before execution.

### Message families

| Direction | Message | Required behavior |
| --- | --- | --- |
| Main to worker | `run` | Execute one captured request with its resolved inputs. |
| Worker to main | `progress` | Identify job/revision and report a real stage or measurable work. |
| Worker to main | `complete` | Return output descriptors/data; settle the job once. |
| Worker to main | `error` | Return a stable error code and safe details; settle once. |
| Main to worker | `cancel` | Cooperate when the engine can yield/check cancellation. |
| Runtime lifecycle | Cancelled/terminated | Settle the promise, clean resources and invalidate the worker generation. |

A worker client also tracks its own generation. Messages from a retired worker must not fulfill a new job that happens to occupy the same UI slot.

### Moving data safely

`File` and `Blob` are suitable source representations for structured cloning. If the implementation transfers an `ArrayBuffer`, treat that buffer as worker-owned after transfer; its sender-side view can become unusable. Keep a recoverable original source separately and create transferable working data deliberately.

Do not send live `PDFDocument` objects, React state setters, callbacks, canvas DOM nodes or class instances whose behavior depends on a JavaScript prototype crossing intact. Construct engine handles inside the execution environment that owns them.

### Progress and cancellation

Use honest phases: waiting, loading engine, reading sources, processing page N of M, writing output, validating output, complete. An engine call with no progress API should show an indeterminate stage instead of an invented percentage.

Cancellation between pages can be cooperative. Posting `cancel` does not interrupt a synchronous native call that never yields. For that case, terminate the dedicated worker, reject/settle its job as cancelled, clean main-thread references, and initialize a fresh worker on retry.

A timeout or worker crash must also settle the waiting promise and reset the client. A button must not remain permanently busy because the process that owned the promise disappeared.

## 10. Engine adapters and lazy loading

An adapter hides an engine's API and quirks behind an operation-compatible interface. It owns initialization, supported capabilities, handle lifetime, engine-local files and output extraction.

### Initial engine choices

| Capability | Proposed approach | Decision status |
| --- | --- | --- |
| Existing structural PDF operations | Continue using our existing pdf-lib behavior behind an adapter. | First migration candidate. |
| ZIP output | Reuse current JSZip integration through output/export helpers. | Existing dependency; ownership needs cleanup. |
| PDF preview | Evaluate PDF.js behind a renderer adapter. | Proposed, not installed by this document. |
| Image-aware compression | Benchmark candidate browser engine/path. | Open choice. |
| Native text/content editing | Evaluate engine, font handling, save behavior and terms. | Open choice; not equivalent to invoice field editing. |
| OCR | Evaluate browser engine, language assets, searchable output and memory. | Open choice. |
| Office conversion | Evaluate fidelity, asset weight, browser support and terms. | Open choice. |

Do not import a native editor or Office engine into the merge route simply because the runtime knows those capability names.

### Loading lifecycle

An engine loader maintains states such as idle, loading, ready and failed. Concurrent requests can share an initialization promise. If initialization fails, an explicit retry must be possible; a permanently rejected cached promise should not poison the feature for the rest of the tab session.

Load only the assets needed by the selected operation. Start with one transformation worker and the renderer's own worker. Add specialized workers only when an engine's isolation, API or cancellation requirements justify them.

### Engine manifest

Record the exact wrapper/package version, native/WASM build identity, asset paths, worker paths, allowed network origins, capabilities, license/provenance and initialization requirements. Version a wrapper and its binary together, not just the JavaScript import name.

Licensing must be evaluated per selected component and actual artifact. BentoPDF application code, its viewer, a bundled native engine and a directly integrated upstream library can have different terms. See the [licensing section of the learning guide](bentopdf-learning-guide.md#15-licensing-and-dependency-decisions). This proposal does not resolve or grant reuse rights.

## 11. Preview, direct editing and long documents

### Uploaded PDFs

The preview coordinator selects an artifact/source revision and asks the renderer for a page at a scale and rotation. A cache key includes session/artifact identity, revision, page index, scale, rotation and renderer build. Rendering an old revision must not replace a newer page.

Render visible pages and a small nearby buffer, with lower-resolution thumbnails as needed. Cancel irrelevant render tasks after source, page, zoom or revision changes. Release canvas/image resources and URLs when their consumers are gone.

Arbitrary PDF content editing is a separate layer over the renderer, not a feature supplied merely by drawing PDF pages to a canvas.

### Generated invoices and receipts

Keep the current useful behavior: editable fields on the live preview and the form both update the typed domain model. The proposed shared layer must preserve it.

For accessible direct editing:

- Provide visible hover/focus cues without turning every field into a permanent heavy input box.
- Give fields meaningful accessible names and keyboard focus order.
- Keep dates, rates and numeric values typed and validated.
- Send updates through the same domain action as the corresponding form control.
- Distinguish computed values from editable inputs. Clicking a total can reveal the responsible inputs; it should not bypass the calculation rules.
- Ensure field-local edit buffers are committed into the canonical draft before an export snapshot is captured.

### Preview fidelity is an explicit decision

Our HTML live preview and the PDF writer are not automatically the same layout engine. Feeding them the same data prevents stale values, but does not prove matching line wraps, pagination, fonts or table heights.

The initial migration should preserve the existing preview and verify exported content/layout using fixtures. Later choose one of these approaches if closer fidelity is needed:

1. A shared generated-layout model that feeds both the interactive surface and PDF writer.
2. A rendered PDF preview, with field hit regions/overlays derived from generation metadata.

The first keeps interaction straightforward but still needs layout tests. The second displays the actual PDF pages but requires deliberate editable-field mapping. Neither should be promised as pixel-identical until tested.

### Long content and reachable controls

Long invoices/receipts must not be hidden inside a fixed-height white rectangle. The writer needs proper page breaks, repeated table headers where appropriate, wrapping and a reachable final summary. The preview must show every generated page, not just scale a growing document into an unreadable single sheet.

Keep the editor body and preview independently scrollable within the workspace. Reserve space for continue/back/export controls so they remain reachable. Test short laptop viewports, browser zoom, mobile layouts and many items. This is a layout contract, not a reason to add nested decorative cards.

## 12. The edit-download-edit-download contract

This is one of the most important product guarantees. A successful first download must not leave the editor stuck or make the next download use an old snapshot.

```mermaid
sequenceDiagram
    participant User
    participant Editor
    participant Runtime
    participant Worker
    User->>Editor: Change buyer name
    Editor->>Runtime: Commit revision 12
    User->>Editor: Download
    Editor->>Runtime: Capture export intent for revision 12
    Runtime->>Worker: Generate captured snapshot 12
    User->>Editor: Edit another field while export runs
    Editor->>Runtime: Commit revision 13
    Worker-->>Runtime: PDF artifact for revision 12
    Runtime-->>User: Fulfill requested download 12
    Note over Runtime,Editor: Do not replace current revision 13 preview with 12
    User->>Editor: Download again
    Editor->>Runtime: Capture export intent for revision 13
    Runtime->>Worker: Generate snapshot 13
    Worker-->>Runtime: PDF artifact for revision 13
    Runtime-->>User: Download updated PDF 13
```

The export procedure should be explicit:

1. Commit active input buffers and validate the current document.
2. Capture an immutable domain snapshot or source/operation revision.
3. Create an export intent that records that revision and requested format.
4. Reuse an artifact only if its full input/options/engine identity matches.
5. Otherwise run the required generation/transformation job.
6. Deliver that intent's artifact without making it the current preview if the editor has moved on.
7. Clear the export's busy state in every terminal path and leave the session editable.

Not every late result should be discarded globally. A revision-12 result is stale for a revision-13 **live preview**, but it can still be the correct result for an explicit revision-12 **download request**. Consumers need their own acceptance rule.

While one export is running, disable or coalesce repeated identical clicks for that intent. Keep document editing available where safe. After completion, the next click captures the latest revision. Output filenames should distinguish outputs when needed, without using names as cache identities.

Print has an extra browser constraint: create any required print window from the initiating user gesture before awaiting long generation. Detect blocked popups and offer a recoverable download/print alternative. Do not lose a successfully generated artifact just because the print handoff fails.

For POS history, export the selected finalized `PosReceipt` snapshot. A new active bill or later product edit must not alter the old receipt. An intentional receipt correction needs its own explicit product behavior, not a silent overwrite.

## 13. How each existing feature connects

### Page-management tools

Done: [page-management UI](../features/page-management/components/page-management-tool-page.tsx) now registers sources and sends validated options to worker operations in [pdf-lib-page-tools.ts](../lib/document-runtime/engines/pdf-lib-page-tools.ts). The worker owns every `PDFDocument`. The paragraphs below record the original reasoning.

Proposed change: the screen registers source files and sends validated options to operations. The worker constructs/owns `PDFDocument` handles and returns artifacts. Preserve existing ordering, page-range semantics and ZIP naming through fixture tests before replacing the old call.

Do not move a live engine object through the worker boundary. Reopening a source in a worker is initially simpler than a persistent cross-job document-handle cache. Optimize only after measuring repeated-load cost.

### GST invoice

Today, [gst-invoice.ts](../features/gst-invoice/model/gst-invoice.ts) defines domain data and calculations, while [gst-invoice-page.tsx](../features/gst-invoice/components/gst-invoice-page.tsx) contains the PDF writer and UI.

Done: the writer lives in [invoice-pdf.ts](../features/gst-invoice/lib/invoice-pdf.ts), recalculates totals from the captured snapshot, and exports through the shared `deliverPdf` helper (download, print, or download when print is blocked). Original plan: extract the existing `buildInvoicePdf` into a business-document writer that accepts a captured `GstInvoiceData` snapshot and its consistent calculated totals. Keep the domain calculator authoritative and test that the writer's totals correspond to the same snapshot. Share preview/form updates through domain state, not worker events.

Changing arithmetic representation, rounding policy or GST calculation rules is separate work. A runtime refactor should not quietly alter business calculations.

### POS billing

Today, [pos-billing.ts](../features/pos-billing/model/pos-billing.ts) defines bill/product/receipt types and calculation helpers. [pos-billing-page.tsx](../features/pos-billing/components/pos-billing-page.tsx) owns the live sale, held bills, payment flow, finalized receipt snapshot and PDF generation.

Done: [receipt-pdf.ts](../features/pos-billing/lib/receipt-pdf.ts) writes from the finalized receipt only, and `createPosReceipt` in the model makes the deep copy that `completeSale` uses. Original plan: extract `buildReceiptPdf` without changing the sale/payment state machine. Preserve the deep-captured receipt meaning in `completeSale`. Route final receipt download/print through shared export handling, and keep draft receipt previews identified separately from completed-sale artifacts.

### Scan

Today, [scan-document-page.tsx](../features/scan/components/scan-document-page.tsx) handles camera/image inputs and canvas-based preparation. Keep user permission prompts, camera/video interaction and DOM-specific work in the browser UI layer.

Extract image preparation/PDF assembly where appropriate. A worker implementation using OffscreenCanvas or image decoding requires capability detection and a supported fallback; moving all canvas code blindly into a worker is not sufficient. Add OCR later as a distinct operation and asset choice.

### GST filing prep

Done: filing prep now runs as one `pdf.prepare-filing` worker job in [pdf-lib-filing.ts](../lib/document-runtime/engines/pdf-lib-filing.ts), reusing the shared open/verify helpers; the ZIP download reuses `pdf.zip`. Portal presets stay in [gst-filing.ts](../features/gst-filing-prep/model/gst-filing.ts). Optional image compression (Off / Balanced / Strong, default Off) now runs after labels and numbering and before the byte-cap split, using the same engine as Compress PDF, so step 4 below is implemented. [gst-filing-prep-page.tsx](../features/gst-filing-prep/components/gst-filing-prep-page.tsx) owns setup, status and results.

The target sequence is:

1. Register sources and validate ordering/page selection.
2. Merge/select the required pages.
3. Apply reviewed annexure labels and numbering.
4. Optionally optimize using a clearly named, evaluated mode.
5. Split into outputs against the selected byte cap.
6. Review each output's actual size, ordering and readability.
7. Download individual artifacts or a ZIP without rerunning unnecessarily.

This is an operation composition, not another independent PDF engine integration. Keep a page that cannot fit the cap visible as an oversized result; don't hide it or declare success. A single oversized page may need a different optimization strategy or user action.

Current SCN/APL presets are application settings, not a verified legal/portal specification. Store limit presets separately from processing mechanics, label their source/verification status, and verify current official requirements before presenting a preset as a filing rule.

Automatic annexure-index extraction is not the current manual labeling implementation. If added, show detected mappings for user review, retain page-reference conventions, and handle scanned indexes/OCR separately. Never stamp guessed mappings invisibly.

### Workflows and placeholder routes

Done: the builder's **PDF workflow** tab is a visual node canvas modelled on BentoPDF's workflow editor, drawn with React Flow (`@xyflow/react`, MIT) because BentoPDF's Rete.js setup targets Lit rather than React. [workflow-graph.ts](../features/workflows/model/workflow-graph.ts) holds the node catalog (PDF/Images input; Merge, Rotate, Choose pages, Flip, Crop, Pages per sheet, Split; Compress; Protect; Download), connection rules (forward only, no loops), validation against the worker contract, and the runner. Like BentoPDF, only nodes that lead to a Download run, a node given several PDFs applies to each, Merge combines everything connected (top to bottom on the canvas), and Protect may only feed Downloads. Unlike BentoPDF, every step is a worker job, independent branches keep going when another branch fails, and Download nodes are ordered by canvas position. Workflows save locally or export/import as JSON with Protect passwords blanked; list recipes from the earlier builder appear under Load, converted to graphs without rewriting their stored copies.

The current [workflow builder](../features/workflows/components/workflow-builder-page.tsx) stores scan recipes and navigates to the scanner. It is not yet a general PDF operation executor.

The route dispatcher also sends several categories to generic fallback pages. A shared runtime makes future implementation easier, but an entry in a catalog must not mark an unimplemented feature as working. Describe capabilities honestly until their operations and outcome tests exist.

## 14. Workflows and batch processing

### A recipe is reusable intent

A recipe stores its schema version, logical input slots, operation IDs/versions, validated options and connections between node outputs and inputs. It should not store tab-local source IDs as if they were durable reusable inputs.

At run time, bind actual sources to the recipe's input slots and create a run with its own ID and artifacts. Validate the graph/sequence before expensive work: missing inputs, incompatible types, unavailable engines, unsupported operation versions and cycles should be caught early.

Start with a sequential operation list, not a complex parallel visual DAG engine. The runtime can evolve to branching only when a real user workflow needs it.

### Execution example

For a reviewed filing recipe, merge produces an intermediate artifact; labeling consumes it; splitting consumes the labeled output. Every node calls the same registry used by the corresponding single-tool screen.

Node status should distinguish waiting, running, completed, failed, cancelled and skipped. A failure should identify the responsible step. Retain successful intermediates while retry still needs them; release them when the run is closed or references are no longer needed.

Any intermediate reuse key needs input artifact identities/revisions, operation/version, normalized options and engine build. A matching filename does not prove a safe cache hit.

### Batch behavior

Batch means independent inputs processed with a defined configuration; merge means combining inputs. Keep those behaviors distinct in both the contract and UI.

Initially schedule heavy batch jobs sequentially. Report success/failure per input and allow successful outputs to be downloaded if another input fails. Give duplicate filenames collision-safe result names. ZIP assembly also needs memory limits, cancellation and honest progress.

Existing saved scan recipes need a compatibility reader or an explicit migration path. Do not reinterpret legacy records as a new graph format or delete them when the new runner first loads.

## 15. Storage and data lifetimes

| Location | Suitable data | Intended lifetime |
| --- | --- | --- |
| Component state | Open menu, focused field, temporary UI selection. | Current view. |
| Runtime memory | Active sessions, `File`/`Blob` references, jobs and transient artifacts. | Workspace/tab session, subject to explicit closing and bounds. |
| LocalStorage | Small preferences and existing compatible draft records. | Across reloads; not an unbounded binary archive. |
| IndexedDB, if introduced | Versioned structured drafts, explicitly saved projects and approved large local data. | User-visible persistence subject to browser quota/eviction. |
| CacheStorage, if introduced | Versioned app/engine assets for offline reuse. | Managed asset cache; not implicit document storage. |

The current business tools already save local drafts/history. Their formats must be inventoried before moving them. A new runtime should not break the next reload of an existing invoice draft, held bill or receipt history.

### Safe migration pattern

Read the old record, validate its shape/version, create a new versioned record, write it, and verify it can be read back. Keep the old value recoverable until success is established. If migration fails, report the issue and offer recovery; do not replace useful data with an empty default and a success toast.

Browser storage may be unavailable, full or cleared. Catch those failures and keep the active in-memory work usable where possible. “Automatically saved” should mean a confirmed local write, not merely an attempted debounce.

### Saving document bytes is a product choice

Opening a file does not automatically authorize indefinite local archiving. Start with original sources in memory; add explicit project saving if needed. Explain what is retained and provide per-project deletion/export. “Clear processing cache,” “close session,” and “delete saved project” should not be the same destructive action.

Engine passwords remain transient unless a separately reviewed feature explicitly needs otherwise. Do not store them in recipes, diagnostics, URLs or ordinary preferences.

## 16. Memory, scheduling and cleanup

A browser has a limited memory budget. PDF input bytes, engine heaps, decoded images, output bytes, canvases and ZIP buffers can all coexist. Download size is not the same as peak processing memory.

### Initial scheduling policy

- Permit one heavy transformation job at a time.
- Allow preview rendering separately, but bound the visible-page buffer and deprioritize thumbnails while heavy work runs.
- Load specialist engines only on demand; release/reset them when their lifecycle requires it.
- Process batch inputs sequentially until measurements justify more concurrency.
- Avoid full-resolution render caches for every page in a large document.

There is no evidence yet for a universal safe megabyte/page limit across supported devices. Set budgets after profiling representative small phones, laptops and large-document fixtures. Treat “any size” as a marketing claim we should not make without a defined limit and evidence.

### Ownership and disposal checklist

| Resource | Owner | Release condition |
| --- | --- | --- |
| Original source `File`/`Blob` | Source store. | Session closed and no retained project/run/export reference. |
| Engine/native document handle | Adapter in its worker. | Operation completion/failure/cancellation. |
| Worker | Worker client. | Reset, fatal error, hard cancellation or provider shutdown. |
| Render task/canvas/image resource | Preview coordinator/renderer. | Page leaves buffer, revision changes or view unmounts. |
| Object URL | Consumer that created it. | Consumer is done; not immediately before download/print has consumed it. |
| Intermediate/output artifact | Artifact store. | No active consumer/run/project references and retention policy permits disposal. |
| Engine temporary files | Adapter. | All terminal paths, including partial initialization failure. |

Cleanup must be idempotent. A cancelled worker may also fire an error handler; those two paths must not settle the same job twice or delete a source still used by another consumer.

## 17. Errors, recovery and capability reporting

Use stable internal codes and understandable user actions. Engine stack traces and native error strings belong in sanitized developer diagnostics, not directly in a toast.

| Example code | User-facing meaning | Recovery |
| --- | --- | --- |
| `INVALID_PAGE_RANGE` | The selected pages don't exist or the range is invalid. | Focus the responsible control; preserve sources/options. |
| `PASSWORD_REQUIRED` | This operation needs access to a protected PDF. | Ask securely if the adapter supports it; otherwise explain the limitation. |
| `ENGINE_UNAVAILABLE` | Required engine/assets could not load or aren't supported. | Retry assets, explain offline/browser limitations. |
| `WORKER_FAILED` | Processing stopped unexpectedly. | Reset worker and retry using original inputs. |
| `OUTPUT_INVALID` | Output could not be reopened or failed basic checks. | Do not present it as a verified success; retain inputs and diagnostics. |
| `STORAGE_FAILED` | Local saving failed or storage is unavailable. | Keep active work, provide export/recovery guidance. |

Capabilities should distinguish implemented, experimental, unavailable in this browser, missing assets, and not yet built. An engine successfully loading does not prove every requested preservation/editing capability works.

Perform low-cost operation-appropriate output checks: nonempty bytes, expected file type, reopen where practical, page count/order metadata and configured size caps. Deep visual/fidelity testing belongs in fixtures as well; runtime reopening alone cannot certify semantic correctness.

Warnings are first-class results. For example, “one page is still above the selected limit” is not the same as a worker crash and must not be hidden behind a generic success toast.

## 18. Privacy, asset delivery and offline use

### Local processing is not zero networking

The intended default is that document contents are processed in the browser. The application and engine assets still need delivery, and the current [root layout](../app/layout.tsx) includes Vercel Analytics. This document does not change that integration or claim the whole site makes no network requests.

The proposed runtime should not send document bytes, extracted text, customer details, filenames, passwords or operation payloads into analytics/telemetry. Review the site's broader analytics and privacy policy separately before making stronger claims.

External services such as certificate timestamping would need explicit product disclosure and a separate data-flow review if introduced. Do not treat every future feature as local merely because ordinary merge is local.

### Approved assets, not arbitrary executable URLs

Start with a fixed, reviewed engine manifest. Do not expose arbitrary engine JavaScript URLs to ordinary users as a customization setting. Such URLs execute code with access to the page's document-processing environment.

Frontend configuration is public; no engine license secret or service credential belongs in shipped environment variables. Asset hosting, CORS and content-security policy need testing with the selected actual engine URLs.

Do not add broad COOP/COEP headers simply because one reference uses WASM. Ordinary workers and different engine builds have different requirements. Apply isolation requirements only after selecting an engine/build that needs them, then test effects on popups and other integrations.

### Offline states

Distinguish first visit, engine downloading, engine ready, cached offline ready and missing offline assets. An offline-ready engine needs its wrapper, WASM, worker, fonts/models and other required assets available as a consistent build.

Cache keys must use full build identity. Update caches deliberately; don't delete a build that a running job still depends on. Test a fresh deployment, a warm reload, no-network use and upgrade from a previous cached build. Offline support is a separate delivery milestone, not an automatic consequence of browser processing.

**Implemented (opt-in).** *Offline use* in the workspace settings registers `/sw.js`, which `npm run build` generates from [the template](../scripts/service-worker.template.js) via [build-service-worker.mjs](../scripts/build-service-worker.mjs). The cache is named `hyp-<Next BUILD_ID>` and is filled with exactly that build's prerendered pages, `/_next/static` files and `/public` assets (pdf.js, qpdf, the PDFium editor engine and fonts, images; about 30 MB), fetched fresh; one failed file fails the install, so "Available offline" always means a complete, consistent build. Pages are network-first (online users always get the live build) with the cache as the offline fallback; static and engine files are cache-first. A new deploy installs alongside and waits — no `skipWaiting` — so tabs keep the build they started with; the setting shows "Reload to update", and the old cache is deleted only when the new build takes over. Turning the setting off unregisters the worker and deletes every `hyp-` cache. Compared with BentoPDF's service worker (hand-bumped cache name, runtime caching, immediate `skipWaiting`), this trades automatic updates for consistency. [offline.spec.ts](../tests/browser/offline.spec.ts) covers the fresh install, merge and unlock with no network, and an upgrade from a previous cached build.

## 19. Tests that prove user outcomes

The following is a proposed verification plan, not a report of executed tests.

| Layer/journey | Test | Evidence of success |
| --- | --- | --- |
| Domain calculations | Existing invoice and POS examples, discounts, tax and rounding. | Refactor preserves current expected values; policy changes are separately reviewed. |
| Operation contract | Invalid input, ranges, duplicate pages, option bounds and unsupported capabilities. | Predictable validation; no silent semantic changes. |
| Merge/selection | Distinct marked pages, mixed sizes and repeated page requests. | Reopen output; correct count, order, geometry and required preservation. |
| Worker lifecycle | Cancel while queued/running, crash, timeout, retry. | Every promise settles once; fresh job runs without losing originals. |
| Stale events | Old source/revision completes after a new one. | New preview is untouched; matching export intent still resolves correctly. |
| Repeated export | Edit, download, edit again, download again. | Second PDF includes the new values and no permanently busy UI. |
| Print | Long generation and blocked popup. | Gesture-safe handoff or recoverable artifact and clear alternative. |
| POS history | Finalize sale, change current product/shop values, export historical receipt. | Original finalized receipt remains unchanged. |
| Long invoice | Many wrapped items, long addresses/terms and multiple pages. | No clipped rows or missing summary; all preview pages and actions reachable. |
| Filing limits | Output under cap and one oversized single page. | Actual byte checks and visible warning for impossible grouping. |
| Batch | Duplicate names, one invalid input and successful others. | No overwrites; individual outcomes and usable successful downloads. |
| Rendering | Source/zoom changes during page rendering. | No stale page replacement; bounded canvas/cache resources. |
| Storage | Existing record migration, quota error and malformed record. | Recoverable data; no false saved state or destructive reset. |
| Build/assets | Production build and hosted worker/WASM/model paths. | No accidental server/browser import errors or missing production URLs. |
| Offline upgrade | Cold, warm, offline and old-cache-to-new-build. | Honest readiness and compatible complete asset sets. |
| Accessibility/theme | Keyboard, focus, contrast, short viewport and both themes. | Controls are identifiable, reachable and consistent with the current UI. |

Keep fixtures small, licensed/owned and reproducible. Include text PDFs, scans, rotated/mixed-size pages, forms/protected inputs where supported, long business documents and a deliberately malformed file. Avoid real customer documents in source control.

Use unit tests for pure contracts/calculations, adapter integration tests for actual PDF bytes, and browser journeys for downloads, workers, focus and layout. Visual snapshots can supplement PDF inspection; a screenshot alone does not prove exported text or page structure is correct.

## 20. File-by-file migration map

| Existing file | Preserve | Proposed change |
| --- | --- | --- |
| [workspace layout](<../app/(workspace)/layout.tsx>) | Shared workspace route boundary. | Wrap the existing shell in a client runtime provider. |
| [workspace route](<../app/(workspace)/[...slug]/page.tsx>) | Known route generation and parameter handling. | Keep catalog imports lightweight; no engine imports for route discovery. |
| [workspace-shell.tsx](../components/workspace/workspace-shell.tsx) | Sidebar, theme, fonts and navigation behavior. | Only expose visible job state if background-job support is deliberately added. |
| [workspace-page.tsx](../app/(workspace)/_components/workspace-page.tsx) | Current working route/component mapping. | Connect migrated tools; distinguish unavailable placeholder capabilities. |
| `pdf-page-tools.ts` (removed; now worker operations) | Tested page transformation semantics. | Extract operations/adapters; stop requiring UI-held live engine instances. |
| [page-management-tool-page.tsx](../features/page-management/components/page-management-tool-page.tsx) | Upload/options/results interaction. | Register sources, submit jobs and consume artifacts/progress through the runtime. |
| `gst-filing-tools.ts` (removed; now a worker operation) | Reviewed labels, page grouping and oversize results. | Compose shared operations; move browser download effects to export helpers. |
| [gst-filing-prep-page.tsx](../features/gst-filing-prep/components/gst-filing-prep-page.tsx) | Minimal setup/review/results workflow and theme. | Track one filing run with explicit per-step/input results. |
| [gst-invoice.ts](../features/gst-invoice/model/gst-invoice.ts) | Typed invoice model and calculation authority. | Add snapshot/revision integration without changing tax policy. |
| [gst-invoice-page.tsx](../features/gst-invoice/components/gst-invoice-page.tsx) | Guided editing and direct preview interactions. | Extract writer; route exports through snapshot-aware controller; preserve drafts. |
| [pos-billing.ts](../features/pos-billing/model/pos-billing.ts) | POS types, calculation rules and finalized receipt model. | Versioned persistence boundaries as needed; no silent history rewrite. |
| [pos-billing-page.tsx](../features/pos-billing/components/pos-billing-page.tsx) | Sale/payment/receipt flow and held bills. | Extract receipt writer and reuse artifact download/print handling. |
| [scan-document-page.tsx](../features/scan/components/scan-document-page.tsx) | Camera permissions and scan editing UX. | Extract safe processing steps; retain capability-aware DOM fallbacks. |
| [workflow-builder-page.tsx](../features/workflows/components/workflow-builder-page.tsx) | Existing saved scan recipes and entry behavior. | Introduce compatible versioned recipes and a real operation runner later. |

The safest first extraction changes the engine boundary without redesigning its screen. Once processing behavior is verified, improve shared preview or layout in a separate, reviewable step.

## 21. Implementation phases and rollback

| Phase | Deliverable | Exit condition |
| --- | --- | --- |
| A. Minimal runtime proof | Source/session IDs, job contract, one worker, `pdf.merge`, artifact download. | Existing merge fixtures pass; cancel/retry/repeated runs recover; UI unchanged. |
| B. Preview foundation | Renderer adapter, revision-aware preview and bounded thumbnails. | Source changes and long documents render without stale pages or runaway resources. |
| C. Shared PDF primitives | Migrate remaining supported page operations and GST composition in small slices. | Equivalent output ordering/size warnings; no duplicate business-specific primitives. |
| D. Business export consistency | Extract invoice/receipt writers and add snapshot-aware export. | Form/preview/download agree on values; edit-download-edit-download and receipt-history tests pass. |
| E. Selected specialist capability | One evaluated compression/editor/OCR/conversion path at a time. | License/assets/browser compatibility and output-quality evidence recorded. |
| F. Durable workflows/offline | Versioned runner/projects and intentional asset caching. | Migration, partial failure, offline and cache-upgrade journeys pass. |

These are architectural dependencies, not a schedule or a promise to ship every category. A small engine experiment may occur earlier to answer feasibility, without being installed across the product.

### Rollback policy

Migrate one operation at a time behind an explicit internal selection. If its worker path fails validation, revert that operation's selection without deleting source files, drafts or projects. During a short transition the legacy path may remain available for comparison; do not maintain two independent implementations indefinitely.

Persisted data changes must remain backward-recoverable or include a verified migration/export path. A deployment rollback must not leave users with an unreadable new draft format. Separate irreversible storage migrations from routine engine refactors.

Do not push/deploy this migration merely because the design exists. Implementation and production rollout require their own request and verification.

## 22. Decisions and open choices

### Recommended decisions

- Preserve Next.js/React and our existing design language.
- Keep processing local by default and make exceptions explicit.
- Retain distinct uploaded-PDF, generated-business-document and captured-image models.
- Introduce explicit sessions/revisions/artifacts before adding more engines.
- Start with existing pdf-lib operations and one heavy worker job at a time.
- Keep domain calculations and finalized receipt history authoritative.
- Share operations across single tools, filing prep and workflows.
- Make output verification, cancellation, cleanup and repeated export part of “working.”

### Choices requiring evidence before adoption

| Choice | What must be evaluated |
| --- | --- |
| Preview renderer/build | Browser support, fidelity, worker delivery, accessibility hooks and bundle cost. |
| Compression path | Real size reduction, text/vector retention, readability, memory and licensing. |
| Native content editor | Fonts, replacement behavior, save/reopen fidelity and engine terms. |
| OCR/conversion engines | Models/assets, output quality, language/layout coverage and peak memory. |
| Durable project storage | Which documents users explicitly want retained, quotas and recovery UX. |
| Preview fidelity strategy | Shared layout versus actual-PDF rendering plus editable overlays. |
| Concurrency/resource budgets | Measurements on target devices rather than arbitrary universal limits. |
| Portal limit presets | Current authoritative requirements and how verified dates are displayed. |

A sound architecture leaves these choices replaceable. It does not pretend that an adapter makes all engines equally capable or that browser execution removes licensing, memory and fidelity constraints.

## 23. The first implementation slice

If we approve implementation next, start with **one existing merge journey**, not the entire tree:

1. Add minimal source/session and job/result types.
2. Register original `File`/`Blob` sources without removing existing recovery paths.
3. Extract merge intent and its current pdf-lib implementation from the screen-facing function.
4. Run it in a dedicated worker, constructing engine handles there.
5. Connect existing progress/results UI through a small worker client.
6. Return an immutable artifact and download it through a reusable helper.
7. Prove cancel, retry, input replacement, stale completion and repeated download behavior.
8. Test the production worker URL and output PDF before migrating another tool.

The visible screen should feel familiar. The improvement is that processing is isolated, results have clear ownership, and we have a tested path for the next operation.

From there, the same boundary can support previews, invoice/POS exports, GST preparation and real workflows without each feature rebuilding its own engine loader, cancellation logic and download lifecycle.

The lesson from BentoPDF is not “copy all its tools.” It is to learn how a broad browser PDF product coordinates specialized engines, then build the smallest reliable version that fits our own application and users.
