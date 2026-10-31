# Learning from BentoPDF and applying it to Hell Yeah PDF

A practical guide to the architecture, the code worth studying, and the engineering decisions behind a browser PDF workspace.

Written on 17 October 2026. BentoPDF source reviewed: version **2.8.8**, commit **`167b7e8f90adcd7db37bc98b3ed1ece80ae72872`**. Hell Yeah PDF comparison: commit **`c171dba`**. Recheck those snapshots when either project changes.

**Project update, 19 October 2026:** our first worker-backed merge slice and focused tests have since been implemented. See the [merge milestone guide](merge-worker-milestone.md). The current-state comparison later in this study refers to the pinned pre-migration baseline above.

**Organization update:** tool screens and domain helpers now live under `features/`, while shared UI and worker execution remain separate. Repository links below follow the moved files; historical behavior descriptions still refer to the pinned snapshot. Use the [current structure guide](project-structure.md) for the implemented tree.

## How to use this document

For a friendly introduction to our own app and its architecture terms, start with [Understanding Hell Yeah PDF, together](understanding-hell-yeah-pdf.md). Then return here for the reference-source study and engine details.

If you are learning the subject, start with sections 1–4, trace the merge example in section 5, then work through the exercises in section 17. You do not need to understand the editing engine on your first pass.

If you want to make a product decision, read sections 11–15. They explain our current capabilities, the ways we could use the reference project, and a proposed implementation sequence.

For the detailed architecture of our own application, continue with [Hell Yeah PDF: proposed browser document architecture](hell-yeah-pdf-target-architecture.md). It includes the target folder tree, ownership rules, worker/export sequences and a migration mapped to our existing files.

Throughout the guide:

- **Observed** means behavior or structure found in the pinned source.
- **Lesson** means an engineering conclusion drawn from that source.
- **Proposed** means a design for our app, not an existing implementation.
- **Exercise** means optional practice; those experiments have not been performed by writing this guide.

This is a source review. I inspected representative tools, workers, loaders, editors, workflows, caching, tests, and deployment configuration. I did not install the reference project's dependencies, execute its build/test suite, benchmark it, or validate every advertised tool. Writing this document does not integrate any BentoPDF code or engine into our product.

## Contents

1. [The central idea](#1-the-central-idea)
2. [The browser concepts you need](#2-the-browser-concepts-you-need)
3. [The repository map](#3-the-repository-map)
4. [Which engine does which job](#4-which-engine-does-which-job)
5. [Follow a merge from click to download](#5-follow-a-merge-from-click-to-download)
6. [What compression actually means](#6-what-compression-actually-means)
7. [Understand the two editors](#7-understand-the-two-editors)
8. [OCR, fonts, and Office conversion](#8-ocr-fonts-and-office-conversion)
9. [Understand the workflow engine](#9-understand-the-workflow-engine)
10. [Files, memory, caching, and privacy](#10-files-memory-caching-and-privacy)
11. [What our app has today](#11-what-our-app-has-today)
12. [Ways we can use what we learn](#12-ways-we-can-use-what-we-learn)
13. [A proposed architecture for our app](#13-a-proposed-architecture-for-our-app)
14. [A sensible implementation sequence](#14-a-sensible-implementation-sequence)
15. [Licensing and dependency decisions](#15-licensing-and-dependency-decisions)
16. [How to judge whether a PDF tool works](#16-how-to-judge-whether-a-pdf-tool-works)
17. [A hands-on learning path](#17-a-hands-on-learning-path)
18. [Build and deployment lessons](#18-build-and-deployment-lessons)
19. [Questions to answer before integration](#19-questions-to-answer-before-integration)
20. [Source references and reading order](#20-source-references-and-reading-order)

## 1. The central idea

BentoPDF is an application that coordinates several specialist document engines inside the browser. Its interface supplies files and settings; those engines do the document work.

The main application uses **Vite, TypeScript, HTML pages, and Tailwind CSS**. Tool controllers attach event listeners and update the DOM. Shared templates provide navigation and other repeated markup. The workflow editor uses Rete and Lit, the packaged viewer lists Preact, and the documentation uses VitePress. The main app is therefore not a React/Next.js workspace like ours. [B1] [B2]

The important reusable idea is a separation of responsibilities:

```mermaid
flowchart TD
    UI[Tool screen: files and settings] --> OP[Document operation]
    OP --> ENGINE[Appropriate browser engine]
    ENGINE --> RESULT[Result bytes and metadata]
    RESULT --> PREVIEW[Preview and download]
    WORKFLOW[Workflow step] --> OP
    BATCH[Batch job] --> OP
```

The same merge operation can serve a merge screen, a workflow, or a filing-preparation task. We want that kind of reuse below our existing interface.

**Lesson:** a large number of attractive tool cards is a navigation system. Real capability comes from reliable operations, previews, engine integration, output handling, and tests.

## 2. The browser concepts you need

| Concept | Plain explanation | Why it matters here |
| --- | --- | --- |
| `File` | A selected file with a name, size, type, and readable contents. | Keep a stable reference to the original input. |
| `Blob` | A container for binary data, optionally with a media type. | Useful for output files, images, and downloads. |
| `ArrayBuffer` | A block of binary memory. | Most engines need the actual document bytes. |
| `Uint8Array` | A byte-oriented view into a buffer. | A common PDF engine input/output format. |
| Object URL | A temporary browser address for a Blob. | Preview/download without uploading the file. |
| Main thread | Where browser interface code executes. | Long calculations can delay input and rendering. |
| Dedicated worker | A separate execution context communicating by messages. | Run supported heavy work while the interface responds. |
| WebAssembly, or WASM | Compiled code that the browser can execute. | Bring native document engines into the application. |
| Adapter | Our wrapper around one engine's API. | Keep engine-specific details out of screens. |
| Registry | A lookup from an operation name to its definition. | Let screens and workflows discover the same capabilities. |
| Serialization | Turning a recipe/state into a transferable or storable representation. | Save workflow structure without saving live engine objects. |
| Rasterization | Turning page content into pixels. | Changes output quality and can discard editable structure. |
| Annotation | Additional content such as a note, highlight, or stamp. | Different from changing an original paragraph. |
| OCR | Recognizing characters from page images. | Add searchable text to scanned documents. |
| IndexedDB | Browser storage for structured data and larger assets. | Useful for persistent assets or explicitly saved projects. |
| Service worker | A browser worker that can intercept eligible network requests. | Cache application/engine assets and support offline use. |

A worker and WASM solve different problems. WASM can execute on the main thread. A worker can run ordinary JavaScript. Choosing one does not automatically give the other.

Workers communicate through messages and do not directly update the page DOM. Transferable buffers can move ownership to a worker; after transfer, the sender's buffer is detached. These mechanics are documented in [MDN's worker guide][W1] and [transferable objects guide][W2].

For PDF.js, distinguish the renderer on the page from its configured PDF worker. The official [PDF.js examples][W3] show the basic document/page/render sequence.

### Why `async` alone does not prevent freezing

An asynchronous function can still spend a long time calculating on the main thread. Declaring a function `async`, showing a spinner, or wrapping a calculation in a Promise does not move the calculation into a worker.

When studying any operation, ask: **where does its expensive work execute?** Then inspect its worker creation or engine call to find the answer.

## 3. The repository map

The pinned checkout has 125 HTML files under `src/pages`, 112 `-page.ts` controllers, 77 `-node.ts` workflow implementations, and 48 test files. Those are source-file counts, not verified totals of independent working features.

```text
bentopdf/
  index.html                  Home/tool discovery
  simple-index.html           Simplified home variant
  src/
    pages/                    HTML for individual tools
    partials/                 Shared navigation, footer, dialogs
    css/                      Global and editor-specific styles
    js/
      main.ts                 Shared initialization, catalog, shortcuts, settings
      state.ts                Current files/document state
      config/                 Tools, engines, fonts, OCR languages
      logic/                  Tool controllers and some processing code
      handlers/               Shared/older file handling
      utils/                  Engine loaders, previews, PDF operations, downloads
      workflow/               Nodes, graph editor, execution, saved recipes
      editcore/               Existing-content editor integration
      compare/                Page/text/visual comparison
      types/                  Engine and operation interfaces
    tests/                    Tests and PDF fixtures
  public/
    workers/                  Several CPDF processing workers
    libreoffice-wasm/         Office engine assets and workers
    pdfjs-viewer/             Viewer distribution and assets
    pdfjs-annotation-viewer/  Annotation/signing viewer assets
    sw.js                     Asset caching
  vendor/                     Pinned viewer/engine packages
  scripts/                    Build, SEO, translation, packaging, releases
  docs/                       User and deployment documentation
  cloudflare/                 Optional proxy workers
  .github/workflows/          CI and dependency update automation
```

Begin reading at the tool catalog, then open one HTML page and its controller. Starting with the largest editor file makes the project harder to understand than it needs to be.

**Observed:** this is not one perfectly uniform plugin system. Newer standalone controllers coexist with an older file handler, a small `toolLogic` map, shared mutable state, and tool-specific state. [B3] [B4] [B5] [B31]

**Lesson:** copy the responsibility boundaries you understand. A folder name alone does not guarantee that every function inside follows the same architecture.

## 4. Which engine does which job

| Engine or library | Observed role | What to learn |
| --- | --- | --- |
| PDF.js | Page rendering, thumbnail previews, document inspection and text-related paths. | Build the viewing layer separately from PDF transformations. |
| pdf-lib with fontkit | Create PDFs, copy/embed pages, draw content, embed fonts, assemble outputs. | Many everyday page operations do not need the heaviest engine. |
| CoherentPDF / CPDF | Advanced merge/range handling, bookmarks/page labels, attachments, PDF/JSON operations. | Preserve document structures beyond visible page pixels. |
| qpdf WASM | Encryption/permissions, repair/rewrite, compatibility preprocessing. | Opening difficult PDFs may need an engine different from the editor. |
| PyMuPDF wrapper | Image-aware compression, extraction and conversions such as PDF-to-DOCX. | Select an engine based on document semantics. |
| Ghostscript WASM | PDF/A conversion and font outlining; configured alongside the PyMuPDF loader. | Specialized export targets require specialized processing. |
| LibreOffice WASM | Office-to-PDF conversion through a browser worker converter. | Word/Excel/PowerPoint layout is a substantial subsystem. |
| Tesseract.js | Recognize text in images. | Scanned pages require recognition before text operations. |
| Vendored PDFium engine and viewer | Annotation/viewing and original-content editing. | Editing uploaded PDFs requires document models and font handling. |
| JSZip | Package batch outputs. | Output handling should support more than one PDF. |
| Rete and Lit | Workflow graph editing and execution. | Build workflows around reusable operations. |

These mappings come from dependencies and the actual controllers/loaders, not simply a feature list. [B1] [B6] [B8] [B10] [B11] [B12] [B13]

**Proposed for us:** select the smallest engine set that supports our chosen features. A basic merge/page-organization foundation can build on our existing pdf-lib implementation; adopting CPDF is a separate decision about preservation requirements, reliability, and licensing.

## 5. Follow a merge from click to download

Read these files together:

1. `src/pages/merge-pdf.html`: the controls and module entry points. [B7]
2. `src/js/logic/merge-pdf-page.ts`: the interaction controller. [B6]
3. `public/workers/merge.worker.js`: the worker's processing path. [B8]
4. `src/js/utils/merge-cpdf.ts`: a reusable wrapper used by workflows. [B9]

### Step A: collect and identify inputs

The controller maintains original buffers, loaded PDF.js documents, file/page merge modes, sortable instances, and rendering/cache state. File order and page order become explicit inputs to the operation.

**Lesson:** two different files can have the same name. Give files stable IDs; use display names for display. Any engine requiring filesystem-style names should receive unique job-local names.

### Step B: show enough preview to make the decision

PDF.js supplies previews. The rendering helper can create placeholders and progressively render pages, using IntersectionObserver for nearby content. Sortable handles arrangement. [B14]

**Lesson:** the preview helps the user choose; it is not the output file itself. Keep the original PDF data so exporting does not accidentally turn thumbnail images into the final document.

### Step C: translate the interface into a merge specification

The worker accepts jobs describing whole documents, single pages, or ranges. That is the boundary between interaction state and document processing.

For our design, an ordered selection could be described conceptually as:

```text
Output page 1 = source A, page 1
Output page 2 = source B, page 3
Output page 3 = source A, page 2
```

This is more reusable than asking the engine to inspect DOM elements.

### Step D: process in the worker

The worker loads CPDF, opens inputs, translates page ranges, merges, serializes the result, and sends output bytes back. Its successful path releases engine documents. The reusable wrapper terminates its worker after success or error.

**Lesson:** an engine wrapper should own initialization, execution, error translation, and cleanup. A reusable operation should return bytes and result metadata; it should not open a toast or click a download link.

### Step E: validate, then offer the result

For our implementation, reopen the result and confirm page count/order before presenting success. Engine success is useful evidence, but a file that opens correctly is the outcome the user needs.

An operation shared with GST filing prep could return the same merged bytes. The filing feature could then add labels, measure size, or split outputs without repeating the merge UI.

## 6. What compression actually means

Our `optimize` operation now has levels: *lossless* rewrites the structure only, while *balanced* and *strong* resample and re-encode images using BentoPDF's image preset values (see [compression](merge-worker-milestone.md)). BentoPDF's PDF-level engine, `hyper-compress-wasm`, is AGPL-3.0 and was not adopted. Read [our current implementation](../lib/document-runtime/engines/pdf-lib-page-tools.ts) alongside BentoPDF's compression helper. [B10]

| Approach | What changes | Main benefit | Main tradeoff |
| --- | --- | --- | --- |
| Structural optimization | PDF representation and redundant overhead. | Preserves the visible document without deliberately lowering image quality. | Scanned/image-heavy files may shrink little, or not at all. |
| Image-aware compression | Embedded images, their resolution/encoding, optionally fonts and metadata. | Can meaningfully reduce image-heavy documents. | Quality depends on settings and engine behavior. |
| Whole-page rasterization | Pages become compressed images in a new PDF. | A simpler route to aggressively shrinking some files. | Original live text/vector/form structures are not preserved. |

BentoPDF calls its image-aware route **Condense** and its rasterized route **Photon**. Condense includes quality/resolution presets and fallback behavior. Photon renders each page and embeds a JPEG in a fresh PDF. The page controller and shared helper contain similar implementations with some different fallback conditions. [B10] [B15]

### Applying the lesson to our product

Use plain choices describing the result: preserve document structure, reduce image quality, or create an image-only copy. Keep more detailed settings available when needed.

Measure the final byte size. Do not promise a target size or show a reduction that did not happen. If a result grows, the user should be able to keep the original.

For GST filing prep, our current splitting works on page groups. A single oversized page cannot be reduced by splitting it further at page boundaries. Image-aware compression would address a different part of that problem. The current portal presets are application settings, not independently verified statements about current filing rules.

**Exercise question:** if a PDF is already mostly compressed JPEGs, why might structural optimization make almost no difference?

## 7. Understand the two editors

### Generated-document editing

Our GST invoice and POS preview edit structured business data. We know the customer, items, addresses, totals, and output layout. A field changes the data model, and the exported PDF is generated from it.

That is a useful product capability. It does not imply that arbitrary uploaded PDF paragraphs can be edited the same way.

### Annotation and viewing

BentoPDF's general editor dynamically imports a packaged viewer, initializes its container/plugins, enables document management, and points it at a shared engine binary. [B11]

This subsystem covers interactions such as viewing and annotations. It owns more of its own interface than a small processing helper does, so integrating it may require a larger compatibility and styling evaluation.

### Editing original content

The separate content editor uses a `PdfEngine` wrapper around native exports. It models paragraphs, resolves fonts, manages edits and undo/redo, renders results, and saves changed PDF data. Eligible saves can try targeted content-stream changes; other cases fall back to an engine save. [B12]

PDF text may be stored as positioned glyphs rather than clean paragraphs. Embedded fonts may cover only existing characters. A longer replacement can affect layout. Some documents contain outlined letters or images instead of editable text. Those are implementation constraints, not issues that a text input alone solves.

**Lesson:** evaluate annotation, original-content editing, and form filling as distinct capabilities with their own acceptance tests.

For our future preview, a document session needs revision tracking. A changed model should invalidate the appropriate render and export caches. When the user downloads after another edit, the output must correspond to the latest committed revision. An older asynchronous render should not overwrite a newer one.

## 8. OCR, fonts, and Office conversion

### OCR

The observed OCR path renders pages with PDF.js, recognizes them with Tesseract, and builds output with pdf-lib and language-aware fonts. It reports progress and handles recognition timeouts. [B13]

The fonts are part of correctness. Recognizing a Hindi or Arabic character is not enough if the exported PDF cannot render/search the recognized text appropriately. BentoPDF has font selection and fallback helpers; its font loader uses an in-memory cache and an IndexedDB font store. [B16]

**Lesson:** an OCR result should be checked for recognized text, its placement, searchable output, and script/font behavior. A visible page image alone cannot demonstrate OCR success.

For annexures, a possible future pipeline is index text extraction, optional OCR when no useful text exists, candidate label/page-range parsing, and user review before stamping. Our current annexure code accepts manual label/page mappings; automatic index detection would be new work.

### Office conversion

The LibreOffice wrapper fetches compressed engine/data assets, decompresses when required, initializes a worker converter, and reuses the converter instance within that page session. Office controllers pass it local files. [B17]

First use includes loading an engine, not merely opening a small screen. This requires meaningful loading feedback and testing on the devices we intend to support.

PDF-to-Word uses a different route through the PyMuPDF wrapper. Office-to-PDF and PDF-to-Word are not simply one function operating in reverse. [B18]

**Lesson:** measure actual output layout, fonts, tables, and pagination with representative documents before making conversion-quality claims.

## 9. Understand the workflow engine

A workflow is a saved graph of operations. A node represents input, transformation, or output. Connections carry typed document data.

```mermaid
flowchart LR
    INPUT[PDF input] --> MERGE[Merge]
    MERGE --> NUMBER[Add page numbers]
    NUMBER --> COMPRESS[Compress]
    COMPRESS --> DOWNLOAD[Download]
```

The observed runner finds relevant upstream nodes, determines an execution order, detects cycles, updates execution status, and asks the dataflow engine for results. It also checks constraints such as placing encryption immediately before output rather than another processing node. [B19]

The node base class supplies common metadata/behavior. Each implementation has controls and a `data()` function. The registry constructs nodes by type. PDF, image, and multiple-PDF values are represented separately. [B20]

Saved workflows contain node types, controls, positions, and connections. Templates use localStorage and can be exported/imported as JSON. That recipe is different from a persistent copy of the user's selected input files. [B21]

### What to take from this

Our current workflow builder saves a scan recipe and launches the scanner. An expanded workflow needs a real execution model, but it does not initially need a visual graph editor.

**Proposed:** start with an ordered list that calls the same operations as individual tools. Add branches and a graph canvas only when user tasks justify them. Resolve versioning, input requirements, error handling, and memory cleanup before expanding the visual editor.

For example, if users already rely on a saved `merge` recipe, changing what its defaults mean can silently change outputs. Version operation schemas and define how older recipes load.

## 10. Files, memory, caching, and privacy

### Model the different lifetimes

| Data | Observed/reference behavior | Proposed ownership in our app |
| --- | --- | --- |
| Original local file | File objects and buffers in memory. | Session owns a stable ID and original source. |
| Loaded engine document | Shared and per-tool engine state. | Worker/engine adapter owns it and releases it. |
| Rendered thumbnail | Progressive/cached page previews. | Preview cache keyed by document revision and page. |
| Output Blob | Download/preview result. | Job/session owns it until replacement or disposal. |
| Object URL | Temporary preview/download reference. | Explicit owner revokes it after use. |
| Workflow recipe | localStorage and JSON export. | Versioned settings without implicit source-file persistence. |
| OCR fonts | Memory and IndexedDB cache. | Asset cache, separate from user document storage. |
| Engine/application assets | Service-worker and browser caches. | Versioned assets with defined offline behavior. |

File bytes and parsed documents can occupy much more memory than the source file size suggests. Rendering also adds pixel buffers. In workflows, retaining every intermediate output increases the total further.

**Proposed:** begin with one heavy document job at a time. Increase concurrency only after measuring representative devices and confirming that engines/filesystems are safe to use that way. Some WASM wrappers use fixed temporary paths; concurrent jobs must not overwrite one another's engine files.

### Transfer ownership deliberately

This is an illustrative worker-message pattern, not installed application code:

```ts
// `worker` is an already-created dedicated worker.
// Keep original input bytes intact for preview/retry.
const ownedBytes = originalBytes.slice();

worker.postMessage(
  { kind: "run", jobId, input: ownedBytes.buffer },
  [ownedBytes.buffer]
);

// ownedBytes' buffer has been transferred. Do not use it here again.
```

A transfer avoids another copy during messaging, but the deliberate `slice()` above is still a copy with a memory cost. Retaining a File and reading a separate job buffer is another possible ownership policy. Decide who owns each copy.

Pass plain messages, buffers, and supported file/blob data across worker boundaries. Do not try to transfer a React component, callback, DOM node, or live `PDFDocument` class instance. The worker should construct its own engine state.

### Caching and offline operation

The service worker caches eligible assets and uses different strategies for some HTML/translations. Engine loading can use configured CDN URLs. Offline operation requires the needed pages, binaries, language data, and fonts to be present. [B22] [B23]

The repository also includes an air-gap preparation script. Its service-worker registration skips local/custom-port environments, so a simple local development visit is not a complete test of production offline behavior. [B24]

For us, identify cached assets by full versioned identity. Do not treat the same filename as proof of the same engine build. Document caches additionally need document ID/revision, page, render scale, and relevant options.

### Privacy wording

Local document processing can coexist with network requests for engines, fonts, language models, and certificate/timestamp services. Distinguish file processing from asset delivery. Describe external services when a requested feature actually uses them.

The inspected digital-signing code contains optional CORS-proxy handling for certificate and timestamp requests. That is a different requirement from a local merge operation. [B25]

## 11. What our app has today

This table describes the checked-in source at `c171dba`, not the text on dashboard cards.

| Area | Current implementation | Useful next lesson |
| --- | --- | --- |
| Application shell | Next.js/React workspace, themes, navigation, tool discovery. | Preserve the product interface while adding processing below it. |
| Page management | Ten dispatched routes using pdf-lib/JSZip operations. | Share operation contracts and add workers/previews. |
| Compression | Object-stream rewriting without image resampling. | Add a separately evaluated image-aware path. |
| Scan | Camera/image collection and PDF generation. | Evaluate OCR as a separate capability. |
| Workflow | Locally saved scan recipes and scanner navigation. | Build an executor for reusable operations. |
| GST invoice | Structured editor, editable generated preview, PDF export. | Protect current-revision export and layout behavior. |
| POS | Product/bill state, receipt preview and PDF output. | Preserve the business experience during infrastructure changes. |
| GST filing prep | Merge/select, numbering, page-group splitting, manual annexure labels. | Reuse processing, improve compression, evaluate reviewed index extraction. |
| Edit/conversion/security/AI/collaboration category routes | Generic workspace fallback in the current route dispatcher. | Treat these as capability gaps, not completed tools. |

Source entry points: [route dispatcher](../app/(workspace)/_components/workspace-page.tsx), [page operations](../lib/document-runtime/engines/pdf-lib-page-tools.ts), [workflow builder](../features/workflows/components/workflow-builder-page.tsx), [scan](../features/scan/components/scan-document-page.tsx), [GST filing operations](../lib/document-runtime/engines/pdf-lib-filing.ts), [invoice](../features/gst-invoice/components/gst-invoice-page.tsx), and [POS](../features/pos-billing/components/pos-billing-page.tsx).

The architecture work should make those existing working tools more consistent while giving us a reliable way to implement the remaining categories.

## 12. Ways we can use what we learn

| Approach | What it involves | When it makes sense | Main responsibility |
| --- | --- | --- | --- |
| Learn and independently implement patterns | Study boundaries, operations, tests, and UX; write our own implementation. | Shared architecture and product behavior. | Implement and verify our own engine integration. |
| Adopt selected underlying libraries | Add a chosen engine directly with our own adapter. | A specific capability with a suitable engine/API/license. | Dependency terms, compatibility, loading and output quality. |
| Reuse a defined BentoPDF module | Adapt actual code after resolving its terms and dependencies. | A module with clear inputs/outputs and acceptable coupling. | Attribution/licensing, modifications, maintenance and tests. |
| Evaluate a separate deployment or fork | Run the reference application in an isolated environment. | Fast hands-on comparison of features and outputs. | A separate product/deployment and its licensing/branding requirements. |

These are different choices. Learning a worker/adapter pattern does not require importing their tool controller. Selecting an underlying library does not mean the surrounding BentoPDF integration code is available under that library's license.

**Recommendation:** start with independent architecture and our existing operations. Use small engine experiments to answer quality and compatibility questions before deciding on substantial code reuse.

For any candidate module, answer: can it accept bytes plus options and return data, or does it assume specific element IDs, global state, alerts, and download buttons? The first shape is easier to integrate; the second needs an extraction/adaptation step.

## 13. A proposed architecture for our app

Everything in this section is a proposal. None of these new folders or runtime contracts were installed by creating this guide.

For the detailed project-specific design, read [Hell Yeah PDF: proposed browser document architecture](hell-yeah-pdf-target-architecture.md). It expands this section into the Next.js boundary, target folder tree, document ownership models, worker protocol, preview/export sequences, storage, tests and a migration mapped to our current files.

The central design is to preserve our current UI and introduce a shared browser runtime. Uploaded PDFs, generated invoices/receipts and captured images keep explicit source/editing models while sharing jobs, rendering, output artifacts and export handling.

```text
features/                         Feature-owned React screens, controllers and models
components/                       Shared workspace/theme/UI components
lib/document-runtime/
  contracts.ts                    Input/output, options, errors and events
  operations/                     Engine-independent operation definitions
  engines/                        pdf-lib, renderer and optional engine adapters
  jobs/                           Scheduling, worker messaging, cancellation
  sessions/                       Source files, revisions, results, disposal
  assets/                         Engine versions and asset availability
  workflows/                      Recipes composed from registered operations
workers/                          Worker entry points
```

### 13.1 Keep five responsibilities distinct

| Layer | Owns | Should not own |
| --- | --- | --- |
| React screen | Fields, buttons, readable status, preview interaction. | WASM temporary-file paths or engine internals. |
| Session | Input identity, source references, revisions and result lifetime. | Tool-specific toast text. |
| Operation | What merge/compress/rotate means, option validation, output contract. | DOM inspection or clicking downloads. |
| Job runner | Scheduling, progress/events, cancellation, stale-job protection. | Document-layout implementation details. |
| Engine adapter | Initialization, engine calls, binary output, engine-resource cleanup. | User-facing navigation. |

For rendering and exporting, the screen reads the same logical document/session revision. A filename alone is not enough to identify its current state.

### 13.2 An illustrative operation contract

This TypeScript is an original design sketch. It describes the boundary and is not a complete runtime implementation.

```ts
type OperationOptions = {
  "pdf.merge": { preservePageLabels: boolean };
  "pdf.rotate": { angle: 90 | 180 | 270 };
  "pdf.optimize": { mode: "structural" };
};

type InputBytes = {
  fileId: string;
  name: string;
  data: ArrayBuffer;
};

type JobRequest = {
  [K in keyof OperationOptions]: {
    jobId: string;
    revision: number;
    operation: K;
    inputs: InputBytes[];
    options: OperationOptions[K];
  };
}[keyof OperationOptions];

type ResultFile = {
  name: string;
  mediaType: string;
  data: ArrayBuffer;
  pageCount?: number;
};

type JobEvent =
  | {
      jobId: string;
      revision: number;
      kind: "progress";
      phase: string;
      completed?: number;
      total?: number;
    }
  | {
      jobId: string;
      revision: number;
      kind: "complete";
      outputs: ResultFile[];
    }
  | {
      jobId: string;
      revision: number;
      kind: "error";
      code: string;
      message: string;
    }
  | { jobId: string; revision: number; kind: "cancelled" };
```

The mapped request type keeps each operation associated with its own options. TypeScript does not validate a received worker message at runtime: the receiver must also validate message shape, operation ID, options, input count, and data limits.

Progress can describe stages such as loading engine, processing page 8 of 25, or writing output. Display a percentage only when there is a meaningful total. Engine loading and document processing can have separate progress.

### 13.3 Cancellation and stale results

```mermaid
stateDiagram-v2
    [*] --> Queued
    Queued --> Running
    Queued --> Cancelled
    Running --> Completed
    Running --> Failed
    Running --> Cancelled
    Completed --> [*]
    Failed --> [*]
    Cancelled --> [*]
```

Each job must settle once. If a user changes input while a job runs, its late completion must not replace the new session's result. Match job ID and revision before accepting events.

Cancellation needs an execution-specific strategy. A page-by-page operation can check cancellation between pages. A synchronous native call occupying a dedicated worker may require terminating that worker; posting a cancel message alone cannot interrupt code that never yields. Reinitialization and retry must begin with preserved original inputs.

### 13.4 Cleanup is part of the contract

Release engine handles and temporary files, stop render tasks/observers, terminate dedicated workers where appropriate, remove event handlers, and revoke object URLs when their consumers are finished. Do this on failure and cancellation as well as success.

A successful download should not permanently disable editing. Keep the session editable; a later change creates a newer revision and a later download exports that revision.

### 13.5 Next.js integration

Keep browser work behind the client boundary and initialize browser-only runtimes when the browser is available. The installed Next.js guides explain that Client Components can still be prerendered; `'use client'` is not permission to access `window` during server rendering.

Dynamic imports can defer client libraries. Vite-specific constructs such as `import.meta.env.BASE_URL`, `?worker&url`, and Vite ignore comments need deliberate adaptation rather than direct copying. Verify worker URLs and WASM paths in both our development and production builds.

The relevant installed guides were read for this document: `node_modules/next/dist/docs/01-app/03-api-reference/01-directives/use-client.md` and `node_modules/next/dist/docs/01-app/02-guides/lazy-loading.md`. No framework code changes are included.

## 14. A sensible implementation sequence

These phases are a proposal for later work, not authorization to perform a migration while writing documentation.

| Phase | Deliverable | Evidence required before moving on |
| --- | --- | --- |
| 0. Capability and dependency inventory | Distinguish working routes from placeholders; choose candidate libraries and terms. | A feature-to-operation/engine map with unresolved decisions recorded. |
| 1. Shared contracts and worker proof | Inputs/results, job IDs, revisions, error/progress conventions, and one existing merge operation in a worker. | Merge works without a React dependency; cancellation, retry and repeated execution recover. |
| 2. Preview foundation | PDF.js renderer, lazy thumbnails, session ownership. | Small and large sample PDFs render; switching inputs leaves no stale preview. |
| 3. Expand worker processing | Move the remaining supported pdf-lib transformations and GST primitives behind shared jobs. | Outputs retain expected semantics; cancellation and repeat execution recover. |
| 4. Compression | Evaluate and add the selected quality-aware engine/path. | Measured size/quality outcomes, including files that cannot meet a target. |
| 5. Editing | Evaluate annotation first, then original-content editing if required. | Edit, save, reopen; changed text and fonts survive export. |
| 6. OCR/conversion | Add selected capabilities with deliberate asset loading. | Searchable multilingual OCR and representative Office layouts are validated. |
| 7. Workflows | Execute a saved operation sequence using the same runtime. | Equivalent standalone and workflow operations produce equivalent results. |
| 8. Offline packaging | Version/cache the approved assets. | Documented cold/warm/offline behavior and cache upgrade tests. |

We can learn and prototype before committing to every phase. The architecture should support adding one capability at a time.

For GST filing prep, the same merge, page-selection, numbering, labeling, optimization, and splitting primitives could serve the filing workflow. Readability and correct output ordering remain more important than a green readiness indicator.

## 15. Licensing and dependency decisions

The observed root package declares `AGPL-3.0-only`. BentoPDF's official licensing page offers an alternative commercial license for its own code and says separate third-party engine terms still apply. This document records those declarations; it does not determine the legal boundary of a future combined application. [B1] [B26] [W4]

The pinned viewer artifact declares MIT. The separate bundled `bentopdf-pdfium` artifact declares AGPL-3.0, and the update workflow explicitly writes that declaration. The checkout also includes engine archives while higher-level documentation emphasizes externally loaded engines. Inventory actual files and packages, not just a README sentence. [B27]

Before reusing a component, record its exact version/source, license, any modification, how it is delivered, and which rights are needed for our intended distribution. Do not assume a CDN changes those terms or that one purchase covers unrelated engines.

| Candidate | Decision to record |
| --- | --- |
| Our own operation/session architecture | Which patterns we independently implement. |
| Existing pdf-lib/JSZip operations | What already works and what preservation requirements they satisfy. |
| New underlying engine | Its own license, API, version, asset hosting and upkeep. |
| BentoPDF application code | Applicable reuse terms, attribution and modifications. |
| Viewer plus native editor engine | Terms and compatibility of both components, including their upstream builds. |
| Fonts/OCR models | Asset licenses, language coverage and delivery. |

There is no need to purchase or integrate anything just to complete the reading and exercises. Where an intended reuse depends on uncertain rights, get the relevant terms clarified before shipping that component.

## 16. How to judge whether a PDF tool works

A success toast means the program reached a success path. The meaningful test is that the exported artifact performs as expected after reopening.

| Journey | What to verify |
| --- | --- |
| Merge two marked documents | Page count, requested order, dimensions, visible content, and required bookmarks/page labels. |
| Rotate/crop | Saved page geometry and orientation in a second viewer. |
| Compress | Actual bytes saved, readability at normal zoom, page count, and intended text/vector preservation. |
| Edit an original paragraph | Replacement survives save/reopen; untouched content stays correct; fonts/layout are acceptable. |
| Annotate | Desired appearance and whether annotations stay editable or are intentionally flattened. |
| OCR | Recognized text is searchable/copyable and corresponds to visible page content. |
| Encrypt | Correct-password reopen, wrong-password failure, and the intended permissions behavior. |
| Redact | Selected information cannot be recovered through supported text/content extraction checks. |
| Batch with duplicate filenames | Every result survives with an unambiguous name and correct contents. |
| Cancel, change input, retry | Interface recovers; no cancelled/stale output appears as the new result. |
| Edit after downloading | A second download includes the subsequent edit. |
| Revisit offline | Features clearly distinguish available cached assets from missing dependencies. |

For redaction, evaluate the exact path. The older `logic/redact.ts` draws rectangles, while the workflow node calls actual engine redaction methods. I did not establish the old helper as an active current tool route; it is not evidence that every redaction feature has that behavior. [B28]

For our own implementation, a black rectangle alone is not sufficient evidence that underlying content was removed. Also treat rewriting digitally signed documents as a separate preservation decision rather than promising existing signatures survive arbitrary edits.

### A small sample collection

Use synthetic or non-sensitive documents: a short selectable-text PDF, a scan, a mixed-size/rotation document, a multilingual sample, a form, a password-protected file with a known password, a file with bookmarks/page labels, duplicate-named inputs, and a longer document.

Define expected results before running the tool. Compare semantic content and page order rather than expecting byte-for-byte equality when an engine legitimately rewrites metadata or object order.

BentoPDF's tests include helper/operation regressions and tests that edit, save, and reopen through the vendored engine. CI runs TypeScript and the test runner. I inspected these; I did not run them or verify a coverage percentage. [B29] [B32]

## 17. A hands-on learning path

Work in a separate learning branch or folder. Each exercise should produce a small explanation, diagram, or experiment result you can review. Reading speed matters less than being able to explain one operation without guessing.

### Optional: run the reference application locally

The clone used for this review is currently at `/tmp/bentopdf-reference-FpLzer/bentopdf`. `/tmp` is temporary storage; keep the pinned GitHub links in this guide as the durable source references.

The following are optional commands for you to run in that reference checkout. They were not executed as part of this review:

```bash
cd /tmp/bentopdf-reference-FpLzer/bentopdf
git rev-parse HEAD
node --version
npm ci
npm run dev
```

Open the local address printed by Vite. Use a Node version supported by the checked-in dependency lockfile; for this snapshot, Node 22.12 or later on the Node 22 line is a suitable choice. The lockfile's Vite requirement is more specific than simply “Node 20.” [B33]

Installing dependencies can run package lifecycle scripts and needs network access. Do this in the reference checkout, separately from our app. The engine code may make additional asset downloads when you open a feature.

To inspect verification/build behavior after installation, these scripts are defined in the reference project:

```bash
npx tsc --noEmit
npm run test:run
npm run build
```

These commands are ways to investigate, not a claim that the snapshot passes on your machine. A development visit also does not establish that the production service worker is working; compare a suitably hosted production build when studying offline behavior.

### Lesson 1: separate the screen from the operation

**Read:** `config/tools.ts`, `pages/merge-pdf.html`, and the beginning of `logic/merge-pdf-page.ts`. [B3] [B6] [B7]

**Do:** write a four-column table: interface element, event handler, processing input, processing output. Follow the merge button and file input.

**Check your understanding:** can you explain what must change to add a setting without rewriting the file-picker logic? Can you identify code that should not be called from a workflow because it changes the DOM?

### Lesson 2: follow document bytes

**Read:** the merge controller, merge worker, and `utils/merge-cpdf.ts`. [B6] [B8] [B9]

**Do:** mark each place that reads bytes, copies a buffer, transfers ownership, opens an engine document, or creates an output. Draw the lifetime of the original File separately from the worker's buffer.

**Check your understanding:** after transferring a buffer, which context can still use it? If the worker fails, where do the bytes for a retry come from?

### Lesson 3: compare compression strategies

**Read:** our `compressPdf` implementation and BentoPDF's `utils/compress.ts`. [B10]

**Do:** compare a selectable-text PDF and a scanned PDF. Record input/output size, text selection, and visual quality for the paths you actually run. Label unperformed paths as untested.

**Check your understanding:** explain why a visually similar PDF can have different search/edit behavior. Explain why no reduction is a valid outcome for a well-compressed input.

### Lesson 4: make the interface respond during work

**Read:** the merge wrapper and the worker documentation. [B9] [W1]

**Do:** in an isolated experiment, move a small document operation into a dedicated worker. Keep UI actions outside it. Add explicit success/error messages and test a forced failure.

**Check your understanding:** a spinner is not the experiment's success criterion. Can you interact with the page while processing? Does the job settle and clean up after failure?

### Lesson 5: understand preview cost

**Read:** `utils/render-utils.ts` and its use in the merge controller. [B14] [B6]

**Do:** record which pages render initially and which render after scrolling. Compare that with eagerly rendering every page on the same sample.

**Check your understanding:** why should a thumbnail cache include document revision and render scale? What needs to stop when the user replaces the file?

### Lesson 6: distinguish editing capabilities

**Read:** `logic/edit-pdf-page.ts`, `editcore/engine-loader.js`, `editcore/core.js`, and the engine smoke test. [B11] [B12] [B29]

**Do:** describe three separate operations: add text over a page, change existing text, and flatten an annotation. If running an editor, save and reopen one changed paragraph; record font/layout differences.

**Check your understanding:** why does our invoice field editing not automatically solve arbitrary uploaded-PDF text editing? What happens when the embedded font lacks a new character?

### Lesson 7: build a three-step recipe

**Read:** workflow node base/types, the merge node, serialization, and runner. [B19] [B20] [B21]

**Do:** describe an ordered recipe: merge, number pages, download. Keep operation options independent of screen elements. Save the recipe as JSON without file bytes.

**Check your understanding:** what must a user supply after loading that recipe again? Which settings need validation? What should happen if an operation type no longer exists?

### Lesson 8: test local-processing and offline claims

**Read:** WASM provider, service worker, service-worker registration, and font loader. [B22] [B23] [B24] [B16]

**Do:** use the browser Network panel to distinguish application assets, engine assets, fonts/models, and feature-specific external services. Compare first visit, repeated visit, and an offline attempt in an environment where the service worker actually runs.

**Check your understanding:** which dependencies were already cached? Can you explain an asset download without claiming the document was uploaded? Which features inherently require a remote authority?

### Lesson 9: measure a quality claim

**Read:** one operation's tests and our output-quality table in section 16. [B29]

**Do:** choose a claim such as “merged pages preserve order” or “download after editing includes the latest change.” Create inputs where the claim can clearly fail and verify the exported result.

**Check your understanding:** could a test pass while the real file is wrong? If so, the test is checking the wrong boundary.

### Lesson 10: propose one improvement to our app

**Read:** our route dispatcher, page operations, and filing-prep operations.

**Do:** write one page containing the current behavior, the desired behavior, the relevant source files, the engine choice, the data boundary, and how you would verify the output. Keep the first proposal small enough to review without a complete migration.

**Check your understanding:** can the same operation serve two screens? Have you described errors/cancellation and preserved the original input? Is every external dependency decision explicit?

### A suggested study rhythm

For each lesson: read one path, draw it, explain it in your own words, try one change in isolation, and reopen the output. Then compare your explanation with the source again. Keep a short note of assumptions that turned out to be wrong.

## 18. Build and deployment lessons

BentoPDF builds multiple static HTML entries. Its scripts additionally generate/enhance content, translated pages, sitemap metadata, and security-header configuration. Docker builds the distribution and serves it through Nginx; other static-hosting configurations are included. [B2] [B30]

**Lesson:** the hosted page, workers, binaries, fonts, and headers together form the runnable product. A tool's controller file alone is not the feature.

For our Next.js app, verify that any selected worker/binary can be served from its intended production path, has the right response/content type, and loads under the deployed content security policy. Engines using shared memory may require cross-origin isolation; ordinary workers do not universally require enabling those headers. Select headers based on the actual engine and test their effect on the rest of the app.

Treat engine upgrades as versioned changes with representative output checks. BentoPDF's viewer update workflow tracks a separate engine/viewer repository and packages compatible artifacts, avoiding a second bundled engine copy. This is evidence that upstream engine upkeep is its own responsibility. [B27]

**Proposed:** keep an engine asset manifest documenting version, source, paths, integrity/provenance, license, and feature dependencies. Cache upgrades should not combine incompatible old wrappers and new binaries.

## 19. Questions to answer before integration

These are design decisions for later discussion, not questions blocking completion of this guide.

1. Which real user journey should improve first: page previews, compression, annotation, or original-content editing?
2. Which document structures must each operation preserve: forms, bookmarks, page labels, searchable text, or existing signatures?
3. What device range will we validate, particularly for heavy Office/OCR engines?
4. Which reuse/licensing approach fits our intended distribution?
5. Will we host approved engine assets ourselves, use selected external sources, or support both?
6. What does “offline available” mean for each feature, and how will the interface explain missing assets?
7. Should documents disappear when the session closes, or should users explicitly opt into saved projects?
8. Which three output journeys will be our first regression checks?

My recommended first learning milestone is to trace and independently wrap one existing merge/rotate operation, then prove its output and cancellation behavior through a worker. Follow with PDF.js previews and a separate compression evaluation. That gives us practical evidence before selecting a large editor integration.

## 20. Source references and reading order

All BentoPDF repository links below are pinned to the reviewed commit, so the guide stays tied to its evidence. External documentation can change; use the versions applicable when implementing.

| Reference | Source | Read it for |
| --- | --- | --- |
| B1 | [package.json][B1] | Stack, dependency declarations, scripts and root license metadata. |
| B2 | [vite.config.ts][B2] | Multi-page build, templates, assets and worker/header configuration. |
| B3 | [config/tools.ts][B3] | Tool navigation/catalog model. |
| B4 | [main.ts][B4] | Shared app initialization, settings, search and shortcuts. |
| B5 | [fileHandler.ts][B5] | Shared file handling and controller coupling. |
| B6 | [merge-pdf-page.ts][B6] | A complete tool interaction path. |
| B7 | [merge-pdf.html][B7] | Markup, control IDs and module entry points. |
| B8 | [merge.worker.js][B8] | CPDF merge execution and byte transport. |
| B9 | [merge-cpdf.ts][B9] | Reusable worker wrapper. |
| B10 | [utils/compress.ts][B10] | Condense/Photon strategies. |
| B11 | [edit-pdf-page.ts][B11] | Viewer/plugin integration. |
| B12 | [editcore/core.js][B12] | Original-content editing, fonts and saving. |
| B13 | [utils/ocr.ts][B13] | Recognition and searchable-output assembly. |
| B14 | [render-utils.ts][B14] | Progressive and lazy page rendering. |
| B15 | [compress-pdf-page.ts][B15] | UI compression path and duplicate/fallback behavior. |
| B16 | [font-loader.ts][B16] | Font selection, fetching, memory cache and IndexedDB. |
| B17 | [libreoffice-loader.ts][B17] | Worker converter and compressed Office assets. |
| B18 | [pdf-to-word-page.ts][B18] | The distinct PDF-to-DOCX conversion route. |
| B19 | [workflow/engine.ts][B19] | Ordering, cycle detection, status and execution. |
| B20 | [workflow/types.ts][B20] | Document data, recipes and operation-node concepts. |
| B21 | [workflow/serialization.ts][B21] | Saved/exported recipe format. |
| B22 | [public/sw.js][B22] | Cache behavior and asset fallback. |
| B23 | [wasm-provider.ts][B23] | Engine locations, defaults and provider configuration. |
| B24 | [sw-register.ts][B24] | Registration conditions and updates. |
| B25 | [digital-sign-pdf.ts][B25] | Certificate/timestamp networking and proxy handling. |
| B26 | [LICENSE][B26] | Root license text. |
| B27 | [viewer/engine update workflow][B27] | Separate upstream builds and artifact metadata. |
| B28 | [workflow redaction node][B28] | Applying redactions through the engine. |
| B29 | [editcore-smoke.test.ts][B29] | Edit/save/reopen as an outcome check. |
| B30 | [Dockerfile][B30] | Build-stage versus static-serving-stage responsibilities. |
| B31 | [state.ts][B31] | The shared document/file state. |
| B32 | [test CI workflow][B32] | What verification actually runs in CI. |
| B33 | [package-lock.json][B33] | Resolved dependency versions and engine requirements. |
| W1 | [MDN: using workers][W1] | Browser worker basics. |
| W2 | [MDN: transferable objects][W2] | Buffer ownership and detachment. |
| W3 | [PDF.js official examples][W3] | Document/page/render basics. |
| W4 | [BentoPDF official licensing][W4] | Publisher's current licensing explanation. |

Read B3 → B7 → B6 → B9 → B8 first. Then choose compression (B10/B15), previews (B14), or workflows (B19/B20/B21). Save B12 for a focused study of original-content editing.

[B1]: https://github.com/alam00000/bentopdf/blob/167b7e8f90adcd7db37bc98b3ed1ece80ae72872/package.json
[B2]: https://github.com/alam00000/bentopdf/blob/167b7e8f90adcd7db37bc98b3ed1ece80ae72872/vite.config.ts
[B3]: https://github.com/alam00000/bentopdf/blob/167b7e8f90adcd7db37bc98b3ed1ece80ae72872/src/js/config/tools.ts
[B4]: https://github.com/alam00000/bentopdf/blob/167b7e8f90adcd7db37bc98b3ed1ece80ae72872/src/js/main.ts
[B5]: https://github.com/alam00000/bentopdf/blob/167b7e8f90adcd7db37bc98b3ed1ece80ae72872/src/js/handlers/fileHandler.ts
[B6]: https://github.com/alam00000/bentopdf/blob/167b7e8f90adcd7db37bc98b3ed1ece80ae72872/src/js/logic/merge-pdf-page.ts
[B7]: https://github.com/alam00000/bentopdf/blob/167b7e8f90adcd7db37bc98b3ed1ece80ae72872/src/pages/merge-pdf.html
[B8]: https://github.com/alam00000/bentopdf/blob/167b7e8f90adcd7db37bc98b3ed1ece80ae72872/public/workers/merge.worker.js
[B9]: https://github.com/alam00000/bentopdf/blob/167b7e8f90adcd7db37bc98b3ed1ece80ae72872/src/js/utils/merge-cpdf.ts
[B10]: https://github.com/alam00000/bentopdf/blob/167b7e8f90adcd7db37bc98b3ed1ece80ae72872/src/js/utils/compress.ts
[B11]: https://github.com/alam00000/bentopdf/blob/167b7e8f90adcd7db37bc98b3ed1ece80ae72872/src/js/logic/edit-pdf-page.ts
[B12]: https://github.com/alam00000/bentopdf/blob/167b7e8f90adcd7db37bc98b3ed1ece80ae72872/src/js/editcore/core.js
[B13]: https://github.com/alam00000/bentopdf/blob/167b7e8f90adcd7db37bc98b3ed1ece80ae72872/src/js/utils/ocr.ts
[B14]: https://github.com/alam00000/bentopdf/blob/167b7e8f90adcd7db37bc98b3ed1ece80ae72872/src/js/utils/render-utils.ts
[B15]: https://github.com/alam00000/bentopdf/blob/167b7e8f90adcd7db37bc98b3ed1ece80ae72872/src/js/logic/compress-pdf-page.ts
[B16]: https://github.com/alam00000/bentopdf/blob/167b7e8f90adcd7db37bc98b3ed1ece80ae72872/src/js/utils/font-loader.ts
[B17]: https://github.com/alam00000/bentopdf/blob/167b7e8f90adcd7db37bc98b3ed1ece80ae72872/src/js/utils/libreoffice-loader.ts
[B18]: https://github.com/alam00000/bentopdf/blob/167b7e8f90adcd7db37bc98b3ed1ece80ae72872/src/js/logic/pdf-to-word-page.ts
[B19]: https://github.com/alam00000/bentopdf/blob/167b7e8f90adcd7db37bc98b3ed1ece80ae72872/src/js/workflow/engine.ts
[B20]: https://github.com/alam00000/bentopdf/blob/167b7e8f90adcd7db37bc98b3ed1ece80ae72872/src/js/workflow/types.ts
[B21]: https://github.com/alam00000/bentopdf/blob/167b7e8f90adcd7db37bc98b3ed1ece80ae72872/src/js/workflow/serialization.ts
[B22]: https://github.com/alam00000/bentopdf/blob/167b7e8f90adcd7db37bc98b3ed1ece80ae72872/public/sw.js
[B23]: https://github.com/alam00000/bentopdf/blob/167b7e8f90adcd7db37bc98b3ed1ece80ae72872/src/js/utils/wasm-provider.ts
[B24]: https://github.com/alam00000/bentopdf/blob/167b7e8f90adcd7db37bc98b3ed1ece80ae72872/src/js/sw-register.ts
[B25]: https://github.com/alam00000/bentopdf/blob/167b7e8f90adcd7db37bc98b3ed1ece80ae72872/src/js/logic/digital-sign-pdf.ts
[B26]: https://github.com/alam00000/bentopdf/blob/167b7e8f90adcd7db37bc98b3ed1ece80ae72872/LICENSE
[B27]: https://github.com/alam00000/bentopdf/blob/167b7e8f90adcd7db37bc98b3ed1ece80ae72872/.github/workflows/update-bentopdf-viewer.yml
[B28]: https://github.com/alam00000/bentopdf/blob/167b7e8f90adcd7db37bc98b3ed1ece80ae72872/src/js/workflow/nodes/redact-node.ts
[B29]: https://github.com/alam00000/bentopdf/blob/167b7e8f90adcd7db37bc98b3ed1ece80ae72872/src/tests/editcore-smoke.test.ts
[B30]: https://github.com/alam00000/bentopdf/blob/167b7e8f90adcd7db37bc98b3ed1ece80ae72872/Dockerfile
[B31]: https://github.com/alam00000/bentopdf/blob/167b7e8f90adcd7db37bc98b3ed1ece80ae72872/src/js/state.ts
[B32]: https://github.com/alam00000/bentopdf/blob/167b7e8f90adcd7db37bc98b3ed1ece80ae72872/.github/workflows/tests.yml
[B33]: https://github.com/alam00000/bentopdf/blob/167b7e8f90adcd7db37bc98b3ed1ece80ae72872/package-lock.json
[W1]: https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Using_web_workers
[W2]: https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Transferable_objects
[W3]: https://mozilla.github.io/pdf.js/examples/
[W4]: https://www.bentopdf.com/licensing
