<picture>
  <source media="(prefers-color-scheme: dark)" srcset="public/images/hellyeahpdf-icon.svg" />
  <img src="public/images/hellyeahpdf-icon-light.svg" width="64" height="54" alt="Hell Yeah PDF logo" />
</picture>

# Hell Yeah PDF

A browser-first workspace for everyday PDF tasks, scanning, invoices and point-of-sale billing. Built with Next.js, React and TypeScript, with a calm interface that stays out of the document's way.

**Build useful tools. Keep document work local. Make the exported file correct.**

This project is under active development. Several tools have real implementations; other dashboard links are still placeholders. Merge PDFs now has worker-based inspection/merging, cancellation/retry, revision-aware results and real PDF.js page previews. The broader cross-tool runtime below remains a proposed direction.

[Get started](#get-started) · [What works today](#what-works-today) · [Current architecture](#current-architecture) · [Architecture direction](#architecture-direction) · [Contribute](#contributing) · [Detailed blueprint](docs/hell-yeah-pdf-target-architecture.md)

New to the architecture? Start with [Understanding Hell Yeah PDF, together](docs/understanding-hell-yeah-pdf.md): a friendly, example-led explanation of the app, the technical terms, the proposed approach and how to help build it.

Want to try the first implementation? See [the merge milestone and testing guide](docs/merge-worker-milestone.md), including how to generate harmless sample PDFs.

The next slice adds [PDF previews and bounded thumbnails](docs/pdf-preview-milestone.md). The preview opens the same merged Blob that is downloaded, not a separate reconstruction.

Want to change the code? Use the [current folder and ownership map](docs/project-structure.md), [contributor checklist](CONTRIBUTING.md) and [documentation index](docs/README.md). Tool code is grouped under `features/`; shared UI and the worker runtime have separate homes.

## Why this project exists

Working with a document should not mean switching between unrelated tools, uploading it for every small change, or discovering that an attractive preview exports a different result.

Hell Yeah PDF brings file tools and business-document workflows into one workspace. We want a product where people can understand the next step, edit comfortably, and trust the file they download.

Our engineering approach follows from that:

- **Local document processing by default.** Existing document transformations and PDF generation run in browser code.
- **One source of truth.** Invoice and POS previews should use the same structured data and calculations as their exports.
- **Honest capabilities.** A tool card is not proof that the tool is implemented. A success toast is not proof that the PDF is correct.
- **Shared foundations, focused screens.** Reuse processing below the interface without forcing every feature into the same editing model.
- **Small, verifiable improvements.** Preserve working flows while extracting better boundaries one operation at a time.

Local processing does **not** mean the site makes zero network requests or is already fully offline. See [privacy and local data](#privacy-and-local-data).

## What works today

This is an implementation inventory, not a certification that every input format or edge case has been tested. The source of truth for active screens is [the route dispatcher](app/(workspace)/_components/workspace-page.tsx).

| Area | Current implementation | Important boundary |
| --- | --- | --- |
| Workspace | Dashboard, tool discovery, searchable/resizable sidebar, light/dark themes and settings. | Some listed destinations still use the generic fallback screen. |
| Page management | Merge, split, alternate/mix, pages per sheet, flip/mirror, organize, rotate, crop/resize and PDF-to-ZIP. Merge and Rotate have worker jobs, cancellation, stale-result protection, real original/result previews, page navigation and bounded thumbnails. | The viewer is integrated into Merge and Rotate only. Other page tools remain on their existing path. Advanced document structures need explicit preservation testing. |
| Compression | Structural PDF rewriting with object streams. | Not an image-resampling or quality-aware compression engine. Some files may not shrink. |
| Scan | Image selection/camera capture input, page ordering/rotation, color adjustments and PDF export. | Not a shipped OCR engine; camera capture behavior depends on browser/device support. |
| GST invoice | Guided editor, editable live preview, calculations, local drafts/templates and PDF export. | Structured invoice editing is not arbitrary text editing inside an uploaded PDF. |
| POS billing | Product catalog, cart, discounts, held bills, payment flow, live receipt preview and receipt PDF output. | Local-only state/history, not a backend payment processor or synchronized retail system. |
| GST filing prep | Single/batch preparation, merging, page selection, numbering, manual annexure labels, size-based splitting and downloads. | Configured portal presets are not verified legal requirements. No automatic annexure-index recognition or portal submission. |
| Workflow builder | Save a scan recipe locally and open the scanner with that recipe. | Not yet a general-purpose PDF workflow executor. |
| Other categories | Navigation entries for editing, conversion, security, AI, collaboration and supporting pages. | Generic fallback routes are not completed tools. |

If an interface description promises more than the implementation does, correcting that copy is a useful contribution.

## Get started

### Requirements

- Node.js **22.13+ on the 22.x line, or 24+**, matching the pinned PDF.js package's supported engines. The current development workspace uses Node.js 22.23.1.
- npm and Git.
- A modern browser for file APIs, canvas and local storage. Some capabilities vary by device/browser.

### Run the app

```bash
git clone https://github.com/Ashutoshx7/hellyeahpdf.git
cd hellyeahpdf
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). The root route redirects to `/dashboard`.

The current core document tools do not require a database, a backend worker service or a document-processing API key. Do not invent an `.env` file or add credentials just to run them.

For contributing through a fork, clone your fork instead and create a focused branch before making changes:

```bash
git switch -c improve/describe-your-change
```

### Available commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Copy pinned PDF.js assets locally, then start the development server. |
| `npm run typecheck` | Check TypeScript without emitting JavaScript. |
| `npm run lint` | Run ESLint with the repository's configuration. |
| `npm test` | Run architecture-boundary, merge operation, state and worker-client tests with Node's built-in test runner. |
| `npm run test:architecture` | Check local imports, layer/feature boundaries and dependency cycles. |
| `npm run test:fixtures` | Generate synthetic PDFs and a deliberately malformed input in a new temporary directory. |
| `npm run test:browser` | Run the Playwright browser suite against the production build (run `npm run build` first). See the preview guide for browser setup. |
| `npm run assets:pdfjs` | Copy the installed PDF.js worker, fonts, maps and decoders into ignored public assets; no network download. |
| `npm run build` | Prepare PDF.js assets and create the production Webpack build. |
| `npm start` | Serve an existing production build. |
| `npm run check` | Run tests, TypeScript and ESLint together. |

Use the committed `package-lock.json` with `npm ci` for a reproducible install. Do not change dependencies or regenerate the lockfile incidentally in a UI/docs PR.

The focused unit test command uses Node's native TypeScript-stripping and test-isolation flags; it is verified with Node.js 22.23.1. Browser tests use Playwright and need Chromium installed separately.

> Framework note: read [AGENTS.md](AGENTS.md) and the relevant installed guides in `node_modules/next/dist/docs/` before changing Next.js code. This repository explicitly warns that its framework version can differ from familiar examples. Avoid pasting Vite or older Next.js integration code unchanged.

## The stack

| Responsibility | Current choice |
| --- | --- |
| Application/routing | Next.js 16 App Router. |
| Interface | React 19, TypeScript and Tailwind CSS 4. |
| UI primitives | shadcn/ui-style local components and Radix primitives. |
| New product icons | Phosphor through `react-icons/pi`; some older code still uses Lucide. |
| PDF creation/page operations | `pdf-lib`. |
| Actual PDF page previews | Pinned `pdfjs-dist` behind a lazy renderer adapter; worker/assets served from this application. |
| ZIP output | `jszip`. |
| Themes and feedback | `next-themes` and Sonner. |
| Local data | Browser file objects, component state and feature-specific LocalStorage records. |
| Analytics | Vercel Analytics in the root layout. |

Exact dependency versions live in [package.json](package.json) and [package-lock.json](package-lock.json). PDF.js previews are implemented for Merge. OCR/native editing engines, a general shared job scheduler and an IndexedDB project store remain **proposals**.

## Current architecture

![Hand-drawn-style diagram of the current architecture: Next.js routes select browser tool screens inside the workspace shell, and feature-specific code produces PDFs or ZIPs.](docs/images/current-architecture.svg)

### Follow one request

1. [app/page.tsx](app/page.tsx) redirects `/` to `/dashboard`.
2. [The catch-all workspace route](<app/(workspace)/[...slug]/page.tsx>) resolves known paths from [workspace-routes.ts](lib/navigation/workspace-routes.ts). `generateStaticParams` lists the known routes; `dynamicParams = false` excludes unknown ones.
3. [The workspace layout](<app/(workspace)/layout.tsx>) supplies [WorkspaceShell](components/workspace/workspace-shell.tsx): shared navigation, theme surface and layout.
4. [WorkspacePage](app/(workspace)/_components/workspace-page.tsx) dispatches to an implemented tool screen or the generic fallback. Adding a catalog entry alone does not implement a tool.
5. The selected feature owns its inputs, progress, errors and preview. Its screen/controller calls feature helpers or PDF-writing functions, then hands the result to browser download/print code.

Merge has a route-owned controller/model under `features/merge-pdfs/` and worker/job path under `lib/document-runtime/`. It inspects PDFs and merges them off the main thread, terminates on cancellation/navigation, and invalidates output when source order changes. Shared preview components call a separate PDF.js adapter: document parsing runs in its worker and canvas painting remains on the page. Other tools retain their existing paths. A global runtime provider, general operation registry and workflow executor are not implemented yet.

### Three existing processing paths

**Uploaded PDFs:** [the merge screen](features/merge-pdfs/components/merge-pdfs-page.tsx) renders file controls and status; [its controller](features/merge-pdfs/hooks/use-merge-pdfs.ts) keeps original files/metadata and sends inspection/merge jobs through a worker client. The other page tools use [page-management-tool-page.tsx](features/page-management/components/page-management-tool-page.tsx), which reads files and runs every operation through the same worker; the operations live in [pdf-lib-page-tools.ts](lib/document-runtime/engines/pdf-lib-page-tools.ts). GST filing prep sends one `pdf.prepare-filing` job to the same worker, built from the shared engine helpers in [pdf-lib-filing.ts](lib/document-runtime/engines/pdf-lib-filing.ts).

**Generated documents:** invoice types/calculations live in [gst-invoice.ts](features/gst-invoice/model/gst-invoice.ts), and POS types/calculations in [pos-billing.ts](features/pos-billing/model/pos-billing.ts). Their screens still contain PDF writers. Preview editing changes business data; it is not a native PDF-content editor. Completed POS sales capture receipt snapshots that must remain stable after later catalog changes.

**Scans:** [scan-document-page.tsx](features/scan/components/scan-document-page.tsx) owns image inputs, canvas preparation and PDF generation. Browser/device interaction stays distinct from engine-independent document processing.

## Repository map

```text
app/                               Next.js routing, providers and global styles
  (workspace)/
    layout.tsx                     Workspace shell boundary
    [...slug]/page.tsx              Known-route lookup
    _components/workspace-page.tsx Tool/fallback screen composition

features/                          Tool-specific ownership
  dashboard/                       Discovery screen and document illustrations
  merge-pdfs/
    components/                    Upload/order/status UI
    hooks/                         Job lifecycle and download orchestration
    model/                         Pure merge-session state
  page-management/                 Existing page-tool UI and legacy operations
  gst-invoice/                     Invoice editor, preview and domain model
  pos-billing/                     Sale/payment/receipt UI and domain model
  gst-filing-prep/                  Filing setup, preparation and results
  scan/                            Image/camera-to-PDF experience
  workflows/                       Locally saved scan recipes

components/                        Shared interface, not feature screens
  document-preview/                PDF viewer, bounded page rail and source thumbnails
  workspace/                       Sidebar, shell and settings
  theme/                           Provider and theme toggle
  graphics/                        Shared background/corner decoration
  navigation/                      Retained navigation template components
  ui/                              Shared primitives and existing button treatments
hooks/                             Shared viewport hook

lib/
  navigation/workspace-routes.ts   Route metadata, not capability certification
  utils.ts                         Small shared utilities
  document-runtime/                Typed jobs, worker client, operations,
                                   pdf-lib/PDF.js adapters, bounded preview work
                                   and artifact download helper
workers/                           Merge/inspection worker entry point

tests/
  architecture/                    Import/layer/feature boundaries and cycles
  document-runtime/                Actual PDF operations and worker lifecycle
  features/merge-pdfs/              Pure state/revision regression tests
  browser/                         Playwright preview/download regression tests
scripts/create-merge-fixtures.mjs   Synthetic test-file generator
scripts/sync-pdfjs-assets.mjs       Version-matched local renderer assets
public/                            Stable brand assets and static files
docs/                              Current structure, implementation guides,
                                   learning material, plans and editable diagrams
```

See the [full structure and ownership guide](docs/project-structure.md) for import rules, exact source entry points and how to add a tool. The architecture documents describe a broader destination. Only the merge slice of that runtime exists today; the rest of the proposed folders/capabilities must not be treated as implemented.

## Architecture direction

**Target architecture, partly started:** put a shared browser document runtime underneath the existing screens. The merge proof exists; the full cross-tool design is not implemented. Preserve current routes, visual language and domain behavior.

![Hand-drawn-style diagram of the proposed architecture: existing screens and workflows use revisioned sessions and an operation registry, jobs execute through adapters in a worker, and versioned artifacts feed preview and export independently.](docs/images/target-architecture.svg)

### Keep these responsibilities separate

| Layer | Owns | Does not own |
| --- | --- | --- |
| Tool screen | Fields, focus, interactions and readable status. | Native engine handles or WASM setup. |
| Domain model | Invoice/POS data, calculations and finalized sale meaning. | Rendering, downloads or worker creation. |
| Session | Sources, revisions, active jobs and result references. | Product-specific JSX. |
| Operation | Typed intent, validated options and required capabilities. | DOM queries or screen navigation. |
| Job runtime | Scheduling, progress, cancellation and stale-event handling. | Invoice tax policy or engine algorithms. |
| Engine adapter | Loading, execution, output bytes and engine cleanup. | React state or automatic file downloads. |
| Preview/export consumers | Display or deliver the appropriate artifact revision. | Quietly changing the underlying document. |

### Different editing models, shared execution

An uploaded PDF, an invoice draft and a sequence of scanned images are not interchangeable sources of truth:

- **Uploaded PDF:** keep the original file and explicit operations/edits; produce a new artifact.
- **Invoice/POS:** typed business data is authoritative; form and preview update that data. Finalized receipts remain historical snapshots.
- **Scan:** ordered image sources and scan adjustments produce the output document.

They can share jobs, rendering, artifacts and export handling without pretending that changing an invoice name is the same as editing arbitrary text inside an imported PDF.

### Proposed runtime layout

```text
lib/document-runtime/            Proposed; add modules as needed
  contracts/                     Operation/job/session types and validation
  catalog/                       Lightweight metadata and separate lazy loaders
  sessions/                      Original sources, revisions and artifact ownership
  operations/                    Reusable merge, rotate, label, generate… intent
  engines/                       pdf-lib, renderer and evaluated engine adapters
  jobs/                          Scheduling, worker messaging and cancellation
  preview/                       Revision-aware rendering and bounded caches
  exports/                       Snapshot-aware download/print delivery
  workflows/                     Versioned recipes calling the same operations
  storage/                       Explicit local persistence and migrations
  assets/                        Approved engine versions, paths and availability
workers/                         Browser-only execution entry points
features/gst-invoice/lib/        Proposed feature-owned invoice writer extraction
features/pos-billing/lib/        Proposed feature-owned receipt writer extraction
```

### Non-negotiable behavior

1. **Keep originals recoverable.** A failed or cancelled worker must not destroy the only usable input.
2. **Capture revisions.** A filename is not a document identity. Jobs and artifacts identify their session and revision.
3. **Separate preview and export intent.** An older result must not replace a newer live preview. It can still fulfill the explicit download request that captured that older revision.
4. **Support repeat exports.** Edit → download → edit again → download again must include the latest committed changes and leave the editor usable.
5. **Make cancellation real.** Every job settles once. A blocked native call may require terminating its dedicated worker; sending a cancel message alone is not enough.
6. **Load only what is needed.** Keep engine imports out of route metadata and optional large assets out of unrelated tools.
7. **Name limitations.** Structural optimization is not image-aware compression; rendering is not editing; browser-local does not automatically mean offline-ready.

The first merge operation now runs in a worker with cancellation/retry and output checks. Validate this slice against representative files before migrating further. Do not build every folder or introduce every engine up front.

For the exact job protocol, data ownership, preview/export sequence diagrams, storage policies, per-file migration and rollback plan, read the [23-section architecture blueprint](docs/hell-yeah-pdf-target-architecture.md).

## Contributing

Contributions can improve a working feature, make an incomplete capability honest, or build the next tested piece of infrastructure. You do not need to understand every PDF engine to help.

Use [CONTRIBUTING.md](CONTRIBUTING.md) for the short workflow and [project structure](docs/project-structure.md) to find the right owner before editing.

### Choose a useful starting point

These are contribution areas, not a claim that matching issues already exist. Check [existing issues](https://github.com/Ashutoshx7/hellyeahpdf/issues) and discuss larger changes before starting.

| Interest | Useful work | Start reading |
| --- | --- | --- |
| First contribution | Improve setup instructions, accessible labels or misleading feature descriptions. | This README, route dispatcher and the relevant screen. |
| Interface/accessibility | Keyboard focus, dark/light contrast, native input readability and reachable actions on short screens. | `app/globals.css`, shared controls, invoice/POS screens. |
| PDF correctness | Reproducible page-order, crop, rotation, naming and repeated-export cases. | `lib/document-runtime/engines/pdf-lib-page-tools.ts`, current page-tool UI. |
| Business documents | Long item tables, wrapping, preview/export agreement and finalized receipt stability. | Invoice/POS domain helpers and their current writers. |
| Infrastructure | Extend the merge/preview slices with measured resource handling and the next operation boundary. | Merge and preview milestone guides; blueprint sections 7–10 and 23. |
| Filing preparation | Reviewable labels, oversize-page reporting, duplicate output names and documented preset verification. | Filing prep component and helpers. |
| Testing | Expand the focused Node and Playwright suites with representative synthetic cases. | `tests/document-runtime/`, `tests/browser/` and the fixture generator. |
| Documentation/engine research | Small experiments documenting fidelity, memory, assets and license requirements. | The BentoPDF learning guide and its hands-on exercises. |

### Development workflow

1. **Reproduce or define the outcome.** Describe what the user should be able to do and what currently fails or is missing.
2. **Read the smallest relevant path.** Route → screen → domain/helper → output. Review the architecture docs for shared-infrastructure work.
3. **Discuss significant choices.** New engines, dependencies, persistence formats, business calculations or broad visual changes need agreement before a large implementation.
4. **Make a focused change.** Avoid combining a new feature, redesign, tax-policy change and worker migration in one PR.
5. **Verify the exported artifact.** Reopen the PDF/ZIP, not just the preview or success toast.
6. **Report the evidence.** Include commands run, representative inputs, results and anything still unverified.
7. **Update the docs.** If the implementation changes a boundary or capability, keep its status accurate here and in the blueprint.

For bugs, include the route, browser/OS, steps, expected/actual behavior, and a synthetic or redacted sample where possible. Never post customer invoices, passwords or personal documents in an issue.

### Adding or extending a tool

Before adding a dashboard card, make the behavior real:

1. Check whether an existing helper or proposed operation already covers the capability.
2. Define inputs, options, outputs, limitations and failure behavior.
3. Add/adjust domain helpers in the owning feature's `model/` and feature-specific processing in its `lib/`. Put genuinely shared PDF execution in `lib/document-runtime/`; keep validation and calculations out of presentation-only code.
4. Add the screen or extend an existing one. New interactive components need the appropriate client boundary, but browser APIs still must not execute during server rendering.
5. Register the route in [workspace-routes.ts](lib/navigation/workspace-routes.ts) **and** implement dispatch in [workspace-page.tsx](app/(workspace)/_components/workspace-page.tsx). Page-management tools also need their slug/options/execution mapping updated deliberately.
6. Update the sidebar/dashboard discovery where appropriate. These lists are currently separate; keep names, routes and status consistent.
7. Handle empty input, malformed/protected files, stale output, repeated runs, errors and resource cleanup.
8. Check both themes, keyboard interaction and small viewports; document export limitations.

Don't introduce a server upload path, arbitrary remote engine URL, hidden background job or new persistence format as an incidental implementation detail.

### Design and code conventions

- Reuse the existing type scale, spacing and semantic colors (`background`, `foreground`, `muted`, `border`) before adding new colors.
- Keep forms and workspaces restrained. Do not wrap every section in another decorative card.
- Use Phosphor icons from `react-icons/pi` for new product UI. Existing Lucide usage can be migrated in a focused change; don't add a third icon system.
- Preserve established button geometry. The soft-pill treatment describes lighting/shadow/press feedback, not permission to make every button capsule-shaped.
- Keep primary export actions distinct from quiet secondary controls. Check normal, hover, focus, active and disabled states in both themes.
- Keep domain helpers typed and browser-independent where possible. Follow the surrounding file's formatting rather than reformatting unrelated code.
- Lazy-load heavy processing libraries where the feature needs them. Do not import an engine just to populate navigation metadata.
- Dispose object URLs, render tasks, engine handles and worker state on all terminal paths.
- Do not silently change invoice/POS arithmetic, rounding rules, saved record formats or historical receipts while refactoring UI/runtime code.

## Verification

Run the existing checks from the repository root:

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

These are available commands, not a statement that every baseline check is currently passing. If a check fails, distinguish existing failures from regressions and include the exact outcome in your PR.

`npm test` checks import boundaries/cycles, real merge contents/order/geometry, input validation, revisions, cancellation/retry, worker failures and preview resource/selection rules. `npm run test:browser` exercises actual page rendering, downloads, long-document navigation, failure recovery and mobile themes. [GitHub Actions](.github/workflows/tests.yml) runs `npm run check` and the production build plus browser suite on every push and pull request. Type checking and a production build do not replace browser/download checks. See the [merge](docs/merge-worker-milestone.md) and [preview](docs/pdf-preview-milestone.md) guides for scope and setup.

### Manual acceptance checks

| Change | Minimum useful check |
| --- | --- |
| Page operations | Use distinct marked pages; reopen output and verify count, order, orientation, dimensions and requested repeats. |
| Compression | Compare actual sizes and readability. Report unchanged/larger results honestly. |
| Invoice/POS export | Change a value, download, change again, download again; verify the second file. Check calculations and finalized receipt history. |
| Long document layout | Many items, wrapped descriptions/addresses, long terms; no clipped rows or hidden continue/download actions. |
| Filing prep | Under-limit and oversized single-page cases; correct labels/order and visible unresolved limits. |
| New worker path | Cancel, retry, replace inputs during processing and run again; no stale preview or permanently busy controls. |
| Persistence | Reload an existing draft/held bill; handle malformed records or failed writes without silent data loss. |
| UI/theme | Light/dark, keyboard-only, browser zoom and a short/small viewport. |
| Asset/build changes | Test the production build and actual worker/engine URLs, not only the dev server. |

Use synthetic or properly licensed fixtures. A valid PDF that reopens can still contain the wrong totals or page order; inspect the result appropriate to the operation.

### Pull request checklist

- [ ] The change solves a defined user problem and stays within scope.
- [ ] Implemented versus proposed behavior is clear.
- [ ] Available checks were run; results and any baseline failures are reported.
- [ ] Output PDFs/ZIPs were reopened and verified where relevant.
- [ ] Repeat edits/exports and failure recovery were checked where relevant.
- [ ] UI changes include light/dark screenshots and keyboard/viewport checks.
- [ ] Existing drafts, held bills and receipt history remain compatible.
- [ ] No customer data, credentials or unnecessary generated artifacts are included.
- [ ] New dependencies/assets have their version, provenance, license and delivery requirements recorded.
- [ ] Relevant documentation and capability status are updated.

## Privacy and local data

Existing document processing runs in browser code. The site still serves application/assets over the network, and [app/layout.tsx](app/layout.tsx) currently includes Vercel Analytics. Do not describe the whole application as zero-network or fully offline.

Invoices, templates, POS settings/catalogs/drafts/held bills/history and scan recipes use feature-specific local storage where implemented. This is browser-local persistence—not account sync, a durable backup, or a guarantee that data survives browser clearing, private mode or quota failures.

Contributors should preserve these boundaries:

- Never add document bytes, extracted text, customer details, filenames or passwords to analytics/error reporting.
- Keep opening a file distinct from explicitly saving a persistent project.
- Do not silently delete or reset incompatible local records; plan versioned migration and recovery.
- Make external-service data flows explicit before adding a feature that needs them.
- Treat any `NEXT_PUBLIC_*` configuration as public, not a place for secrets.

GST tools prepare documents and perform configured calculations; they do not certify legal compliance or submit a filing. Portal limits and tax-rule claims require current authoritative verification before being presented as guarantees.

## Roadmap and architecture decisions

This is a proposed sequence, not a release schedule:

| Stage | Focus | Done when |
| --- | --- | --- |
| 1. Runtime proof — first slice implemented | Worker inspection/merge, typed jobs, recoverable sources and artifact download. | Focused tests and browser checks cover the small-fixture path; broader file/device validation remains necessary. |
| 2. Preview foundation — first slice implemented in Merge | Lazy PDF.js renderer, original/result viewing and bounded thumbnails. | Extend representative file/device coverage before integrating other tools. |
| 3. Shared primitives — Rotate migrated | Migrate supported page operations and compose filing prep from them. | Existing semantics and oversize warnings remain correct. |
| 4. Business exports | Extract writers and unify snapshot-aware download/print. | Preview values, repeated export and finalized receipt history stay consistent. |
| 5. Specialist capabilities | Evaluate compression, native editing, OCR or conversion individually. | Fidelity, memory, browser support, assets and license terms are understood. |
| 6. Durable workflows/offline | Versioned recipes/projects and intentional engine caching. | Migration, partial failure, cache upgrades and offline readiness are tested. |

Before proposing a big dependency or architecture change, explain the user outcome, current limitation, considered alternatives, affected boundaries, data/privacy impact and how we will test and roll back. A small reproducible engine experiment is more useful than a large integration justified only by a feature list.

## Further reading

- [Current project structure](docs/project-structure.md): real folders, ownership, import rules and where to put a change.
- [Contributing](CONTRIBUTING.md) and [documentation index](docs/README.md): the quick workflow and a reading path for different questions.
- [Merge milestone and testing guide](docs/merge-worker-milestone.md): what was implemented, the file map, verification scope and a hands-on test checklist.
- [Rotate milestone](docs/rotate-worker-milestone.md): the second worker-backed tool, its preservation change and its limits.
- [Understanding Hell Yeah PDF, together](docs/understanding-hell-yeah-pdf.md): the beginner-friendly walkthrough, from PDFs and state to workers, previews, exports, storage and practical contribution exercises.
- [Our target architecture](docs/hell-yeah-pdf-target-architecture.md): 23 sections covering ownership, folders, workers, preview/export sequences, feature integration, storage, tests and migration.
- [Learning from BentoPDF](docs/bentopdf-learning-guide.md): a pinned-source study, engineering lessons, licensing questions and ten hands-on exercises. Reference material—not code already integrated into this project.
- [AGENTS.md](AGENTS.md): repository-specific framework instructions.
- [package.json](package.json): the actual scripts/dependencies, not a roadmap.

The diagrams in this README are local, editable SVGs in [docs/images](docs/images). They use hand-drawn-style paths and have no remote rendering service or diagram-runtime dependency. Update the source and the surrounding explanation together when the architecture changes.

## Credits and licensing

The workspace started with shadcn/ui's sidebar pattern and uses Radix primitives. The existing soft-pill button treatment includes a [Pixel Perfect registry component](https://www.pixel-perfect.space/r/soft-pill-button.json). BentoPDF is an architecture-learning reference; it is not the engine powering every tool in this repository.

There is currently **no root project `LICENSE` file**. Public source availability is not itself a reuse license, and `private: true` in `package.json` controls npm publication rather than granting rights. Clarify the project's intended license with the maintainer before redistributing or substantially reusing it.

Dependencies, fonts, illustrations and any future PDF/WASM engines have their own terms. Record provenance and review those terms before importing third-party code/assets; don't assume one application's or wrapper's license covers its underlying engines.
