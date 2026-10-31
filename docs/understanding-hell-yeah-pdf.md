# Understanding Hell Yeah PDF, together

A friendly walkthrough of what we have, how it works, why we want a shared document runtime, and how you can help build it without getting lost.

Written 18 October 2026. Current application source checked at `2cc5ab3`.

**Update, 19 October 2026:** the first worker-backed merge milestone is now implemented. Read the [implementation and testing guide](merge-worker-milestone.md) for the new path. This walkthrough's “Today” observations describe the source snapshot above; its broader architectural explanations remain useful, but merge is no longer entirely on the legacy path.

**Where the code lives now:** the subsequent organization pass grouped tool code in `features/` and separated reusable UI from the runtime. Links below follow those moved files. Start with the [current structure and ownership map](project-structure.md) if you are finding your way through the repository.

**Preview update, 19 October 2026:** Merge now also uses a lazy PDF.js renderer for actual original/result pages, navigation and bounded thumbnails. The [preview milestone](pdf-preview-milestone.md) explains the implementation in plain language. Renderer proposals later in this historical walkthrough are no longer the current installation status.

## Before we start

Hey—this is the guide to read when the README makes sense at a high level, but words like “adapter,” “artifact,” and “revision-aware export” still feel abstract.

We will unpack those ideas using things you already understand: selecting two PDFs, changing a customer's name, completing a sale, or downloading an invoice twice. You don't need to memorize a framework vocabulary first.

Our goal is not to make the project sound complicated. It is to make its important decisions understandable enough that you can explain them yourself, find the relevant code, and make a useful change.

Three labels matter throughout this document:

- **Today:** behavior found in the current source. This is not a claim that every edge case has been tested.
- **Proposed:** the architecture we want to build. Writing about it does not implement it.
- **Example:** a simplified illustration or optional exercise, not production-ready code or an executed test.

The [README](../README.md) is the contributor's front door. The [target architecture blueprint](hell-yeah-pdf-target-architecture.md) is the detailed engineering plan. The [BentoPDF learning guide](bentopdf-learning-guide.md) explains the reference project and its lessons. This document is the patient explanation connecting them.

### How to read this

If you are new to the project, read chapters 1–12 first. If you already understand the screens but want the architecture, start at 13. If you want to contribute this week, read 25–29 after the basics.

Take it in a few sittings. Being able to trace one complete feature is more useful than recognizing every term without knowing how the pieces connect.

## Chapters

### First, understand the app we have

1. [What are we actually building?](#1-what-are-we-actually-building)
2. [What is a PDF, really?](#2-what-is-a-pdf-really)
3. [What does in the browser mean?](#3-what-does-in-the-browser-mean)
4. [What does each technology do?](#4-what-does-each-technology-do)
5. [A tour from the URL to the screen](#5-a-tour-from-the-url-to-the-screen)
6. [State and the source of truth](#6-state-and-the-source-of-truth)
7. [Follow a real merge from click to download](#7-follow-a-real-merge-from-click-to-download)
8. [How our invoice editor works](#8-how-our-invoice-editor-works)
9. [Why POS needs drafts and finalized receipts](#9-why-pos-needs-drafts-and-finalized-receipts)
10. [How scanning turns images into a PDF](#10-how-scanning-turns-images-into-a-pdf)
11. [What GST filing prep does and does not do](#11-what-gst-filing-prep-does-and-does-not-do)
12. [What a workflow should mean](#12-what-a-workflow-should-mean)

### Then, understand the architecture we want

13. [Why change the architecture at all?](#13-why-change-the-architecture-at-all)
14. [The layers, explained without the jargon](#14-the-layers-explained-without-the-jargon)
15. [Sessions, sources, revisions and artifacts](#15-sessions-sources-revisions-and-artifacts)
16. [Operations, contracts and the registry](#16-operations-contracts-and-the-registry)
17. [Engines, adapters and lazy loading](#17-engines-adapters-and-lazy-loading)
18. [Workers and why async is not enough](#18-workers-and-why-async-is-not-enough)
19. [A job from start to finish](#19-a-job-from-start-to-finish)
20. [Previews and editing directly on the page](#20-previews-and-editing-directly-on-the-page)
21. [The download problem, properly explained](#21-the-download-problem-properly-explained)
22. [Where data lives and how saving works](#22-where-data-lives-and-how-saving-works)
23. [Memory, caches and cleaning up](#23-memory-caches-and-cleaning-up)
24. [Compression, OCR, fonts and conversion](#24-compression-ocr-fonts-and-conversion)

### Finally, understand how we build it well

25. [Our design philosophy is part of the system](#25-our-design-philosophy-is-part-of-the-system)
26. [How we know a feature actually works](#26-how-we-know-a-feature-actually-works)
27. [Local development, Git and deployment](#27-local-development-git-and-deployment)
28. [The migration, one safe step at a time](#28-the-migration-one-safe-step-at-a-time)
29. [How you can start helping](#29-how-you-can-start-helping)
30. [Questions you might be thinking](#30-questions-you-might-be-thinking)
31. [A plain-English glossary](#31-a-plain-english-glossary)
32. [Your reading map and the whole idea in one page](#32-your-reading-map-and-the-whole-idea-in-one-page)

## 1. What are we actually building?

We are building a workspace for document tasks, not just a collection of buttons with PDF-related names.

Someone might arrive with two files they want to merge. Someone else might be a shopkeeper preparing a bill. Another person might need to organize a filing set, label annexures, and keep each output below a selected size cap.

Those people share some needs: clear controls, useful feedback, correct output, and a way to recover when something fails. But their editing experiences are different. A cashier should not have to think about PDF page coordinates. Someone rotating a scanned page should not have to fill in invoice fields.

That gives us two sides of the product:

**The experience:** the workspace, guided forms, product search, preview, buttons and readable messages.

**The document work:** calculating an invoice, copying PDF pages, preparing images, generating output bytes, and delivering the right file.

We want the experience to feel coherent while the document work is reliable and reusable underneath it.

A useful measure of progress is: “Can a person finish this task and get the right file?” Counting dashboard cards is much less useful. Today, some cards lead to implemented screens and others to placeholders. We should keep that distinction visible.

## 2. What is a PDF, really?

A PDF is not automatically a Word document, and it is not automatically a photograph of a page either.

Think of it as a package describing pages: text positioned in particular places, fonts, images, drawings, and possibly forms, annotations, links and other structures. A scanned PDF may contain mostly page images. A digitally generated invoice may contain text and vector lines.

That explains why several apparently similar features require different work:

- Displaying a page means interpreting the PDF and drawing it on screen.
- Adding a note means adding an annotation or new visible content.
- Changing original text may require understanding text placement, fonts and neighboring content.
- Extracting searchable text from a scan requires recognizing letters in an image.
- Making a file smaller may mean reorganizing its structure, recompressing images, or deliberately changing quality.

Showing a page on a canvas does not give us a complete text editor. Painting a black rectangle over confidential text does not prove the underlying information was removed. Copying visible pages does not prove bookmarks or signatures were preserved.

This is why we talk about **capabilities**: exactly what an implementation can do and preserve. “Supports PDFs” is too broad to tell a user much.

For our own invoices, the situation is easier: we already know the customer, items and amounts as structured data. We can change that data and generate a new PDF. That is different from reverse-engineering someone else's uploaded document.

## 3. What does in the browser mean?

When you open a website, your browser downloads application code and assets. That code can then do work on your device.

In our existing document tools, the browser reads selected files and performs transformations or generates PDFs locally. There is no document-processing API endpoint receiving every input as part of these current flows.

Here are the basic objects you will see:

| Object | Think of it as | Where it appears |
| --- | --- | --- |
| `File` | A file the user selected, with a name, size and contents. | The original PDF or photo. |
| `Blob` | A container of binary data. | A generated PDF or ZIP before download. |
| `ArrayBuffer` | A block of raw byte memory. | Data read for an engine. |
| `Uint8Array` | A way to view that memory as individual bytes. | A common PDF library input/output. |
| Object URL | A temporary browser address pointing to a Blob. | Previewing or downloading local output. |

The object URL does not upload a Blob. It lets the browser refer to data already available locally. It also needs cleanup when no consumer needs it anymore.

However, local processing is not the same as zero networking. The app itself needs delivery, engine assets may need downloading, and our root layout currently includes Vercel Analytics. “The selected PDF is processed here” and “the entire website never contacts a server” are different claims.

Local processing is also not infinite processing. A low-memory device can struggle with a large PDF or many high-resolution photos. Browser-first architecture needs a memory plan, not an “any size” promise.

### Why not process everything on a server?

A server-side processor can be useful when a task needs resources or software that are impractical on a user's device. But uploading documents introduces other responsibilities: authorization, transport, storage/retention, operating costs and recovery when a connection fails.

Our current direction favors local processing for tasks we can support well in the browser. That is a product choice with tradeoffs, not a claim that servers are always wrong. A future hybrid feature could use an explicitly disclosed service where justified. It should never silently upload a document just because the local path failed.

## 4. What does each technology do?

You do not need to master every dependency before making a useful contribution. First, understand their jobs.

**Next.js** organizes routes, layouts and application delivery. In this project it helps decide what appears at `/dashboard` or `/tools/gst-invoice`.

**React** builds the interactive interface from components. A component can describe a form, a preview, or a product list. When relevant state changes, React can update the displayed result.

**TypeScript** lets us describe the shapes of data and catch many mismatches while developing. For example, an invoice item has a quantity and rate. A type can catch passing the wrong shape to a helper. It cannot prove that a PDF is valid, that an imported JSON record is trustworthy, or that a tax policy is correct.

**Tailwind CSS** supplies styling utilities. Our global stylesheet also defines shared theme tokens such as `background`, `foreground`, `muted` and `border`.

**Radix and our local UI components** provide reusable controls and interaction patterns. They do not automatically make every screen accessible; labels, focus order and usage still matter.

**Phosphor icons**, imported through `react-icons/pi`, are the intended icon vocabulary for new product UI. Some older files still use Lucide.

**pdf-lib** does current PDF creation and page-level work. **JSZip** packages outputs into ZIP archives. Neither is the whole product; our code still has to supply the correct inputs, options, layout and lifecycle.

**next-themes** manages theme selection, and **Sonner** displays toast messages. A toast announces a result; it does not validate the file's contents.

Exact dependencies belong in [package.json](../package.json) and its lockfile. New renderers, OCR engines and the shared runtime are not installed just because the architecture mentions them.

## 5. A tour from the URL to the screen

Let's open `/tools/gst-invoice` and follow the source.

The root [app/page.tsx](../app/page.tsx) handles `/` by redirecting to `/dashboard`. Tool paths are handled by [the workspace catch-all route](<../app/(workspace)/[...slug]/page.tsx>). A catch-all route collects the URL segments, so that route can resolve multiple known workspace paths.

[workspace-routes.ts](../lib/navigation/workspace-routes.ts) contains the route metadata: paths, titles, descriptions and sections. Think of it as the address book, not the implementation.

The route uses that address book to look up a known entry. Its `generateStaticParams` lists known paths, and `dynamicParams = false` prevents unknown paths from being treated as supported workspace routes.

[WorkspacePage](../app/(workspace)/_components/workspace-page.tsx) then chooses the screen. For the invoice route it renders `GstInvoicePage`. For various unimplemented destinations it renders a generic fallback.

Meanwhile, [the workspace layout](<../app/(workspace)/layout.tsx>) wraps the content with [WorkspaceShell](../components/workspace/workspace-shell.tsx). That shell supplies the common sidebar and workspace surface, so every tool does not build its own navigation from scratch.

![Current app architecture, showing routing, the workspace shell, tool screens and feature-owned processing.](images/current-architecture.svg)

One Next.js detail is important: Server Components and Client Components have different responsibilities. Interactive tool screens need the client boundary, but `'use client'` does not mean that any browser API is safe to call at module initialization or during prerendering. Browser-only initialization belongs where the browser actually exists.

For framework changes, read [AGENTS.md](../AGENTS.md) and the relevant installed Next.js guides. This project explicitly asks us not to assume that an old framework example matches its installed version.

## 6. State and the source of truth

**State** is the information the application currently remembers: the customer name, selected products, uploaded files, current step, or whether an export is busy.

Not all state has the same importance. The name on an invoice is document data. Whether a dropdown is open is interface state. Losing the dropdown position is annoying; losing the invoice is much more serious.

The **source of truth** is the authoritative data from which other views are derived.

Imagine three places storing a customer name separately:

1. The form says “Asha.”
2. The preview has its own copy saying “Mira.”
3. The download function uses an older saved value saying “Customer.”

Each part can look reasonable alone, but the product is broken because they disagree.

For a generated invoice, we want one canonical invoice model. The form and preview update that model. The calculator derives totals from it. The PDF writer uses a captured version of that model and its consistent totals.

This simplified JSON is an **example of selected fields**, not a complete `GstInvoiceData` object:

```json
{
  "buyer": { "tradeName": "Asha Studio" },
  "items": [
    { "description": "Desk lamp", "quantity": 2, "rate": 500 }
  ]
}
```

If quantity changes, the displayed amount should be recalculated. We should not independently type the resulting total into another state variable and hope it stays synchronized.

Derived values can be cached for efficiency, but they still come from the same authoritative inputs. That is the idea behind our existing invoice/POS calculation helpers.

## 7. Follow a real merge from click to download

**Today:** open [use-merge-pdfs.ts](../features/merge-pdfs/hooks/use-merge-pdfs.ts), [execute-pdf-job.ts](../lib/document-runtime/operations/execute-pdf-job.ts) and [pdf-lib-adapter.ts](../lib/document-runtime/engines/pdf-lib-adapter.ts). Search for `addFiles`, `merge`, `executePdfJob` and `mergePdfSources`.

Here is the journey in ordinary language:

1. You select two PDFs. The screen checks that they look like supported PDF inputs and checks its file-size limit.
2. It reads each file into bytes and opens it with pdf-lib. This discovers the page count and rejects inputs it cannot open.
3. The screen keeps input records in component state. Today those records include the original `File`, bytes, page count and a live `PDFDocument` object.
4. You arrange the files. Their order in the input list determines the merge order.
5. Clicking the action calls `processFiles`. It sets busy/progress state and dynamically imports the processing module.
6. `processPageTool` selects the merge implementation.
7. `mergePdfs` creates a new output document, copies each source's pages in order, and saves the result.
8. The result is returned as a Blob, filename and explanatory detail. The screen records it and initiates a browser download.
9. The screen clears busy state in a `finally` block, so the cleanup runs on success or failure.

For a simple fixture, source A has pages marked A1 and A2; source B has B1. The expected output is A1, A2, B1. That sounds obvious, but opening the exported file and checking those labels is much stronger evidence than seeing “3 pages merged.”

This implementation is useful, but it also shows what we want to improve. The screen knows about live engine objects, and heavy processing still happens in browser main-thread code. The proposed worker boundary moves execution without changing what the user expects merge to mean.

## 8. How our invoice editor works

**Today:** [gst-invoice.ts](../features/gst-invoice/model/gst-invoice.ts) defines seller, buyer, invoice configuration, item and charge data. It also owns the calculation helpers. [gst-invoice-page.tsx](../features/gst-invoice/components/gst-invoice-page.tsx) contains the screen, interactive preview and current PDF writer.

The guided steps are Details, Items, Payment and Review. Those steps organize the user's attention; they are not four separate invoices.

The screen keeps `data` as its invoice state. It derives `totals` using `calculateGstInvoice(data)`. Helpers such as `updateBuyer` and `updateItem` update parts of that model. The preview receives editing callbacks, so an on-page edit can change the same data as the form.

That is the foundation we want to preserve. Moving PDF generation into another module or worker should not make the preview maintain a separate invoice copy.

### What happens when you download?

The screen copies the current invoice (`structuredClone`) at the moment you click, passes that snapshot to [`buildInvoicePdf`](../features/gst-invoice/lib/invoice-pdf.ts), and hands the result to the shared `deliverPdf` helper. The writer recalculates totals from the same snapshot, so the PDF cannot disagree with it, and edits made while it renders belong to the next download. If a print tab is blocked, the PDF downloads instead.

There are two separate correctness questions:

- Did the writer receive the right values and consistent totals?
- Did it lay them out correctly, including wrapping, fonts and page breaks?

The HTML preview and PDF writer are different rendering paths today. Matching data does not automatically make their line wrapping or pagination identical.

Another practical limitation: the current writer has a `pdfSafe` text helper that replaces unsupported characters outside its chosen printable range. So a name looking right in a browser field does not prove every language will export correctly. Proper multilingual font support needs deliberate work and tests.

Local draft saving and templates are useful conveniences, but they are not cloud backup. We will unpack saving later.

## 9. Why POS needs drafts and finalized receipts

**Today:** the POS domain lives in [pos-billing.ts](../features/pos-billing/model/pos-billing.ts), and the experience lives in [pos-billing-page.tsx](../features/pos-billing/components/pos-billing-page.tsx).

There are three different things to keep clear:

**The catalog** describes products available now: names, prices, categories and related fields.

**The draft bill** describes a sale being prepared: cart lines, quantities, discounts, customer fields and payment information. You can still edit it or hold it for later.

**The finalized receipt** records a completed sale. The current `completeSale` path copies shop/product information and the draft/cart into a receipt snapshot before saving it to history.

Suppose you sell a lamp for 499 today and change its catalog price to 649 tomorrow. Downloading yesterday's receipt should still show yesterday's sale. If historical receipts look up all their values from the current catalog, history silently changes.

That is why the snapshot matters. It is not unnecessary duplicate state; it preserves a different point in time with a different business meaning.

The proposed architecture should keep that distinction. A live receipt preview can reflect the editable draft; downloading a selected historical receipt must use that receipt's finalized data.

Selecting “Card” or “UPI” in the current UI records a payment method. It does not itself prove that a bank or payment gateway processed funds. Recording a sale and integrating real payments are separate systems.

When you contribute to POS, protect the sale → payment → receipt flow and held-bill behavior. A PDF export refactor should not casually change those business transitions.

## 10. How scanning turns images into a PDF

**Today:** [scan-document-page.tsx](../features/scan/components/scan-document-page.tsx) collects image files through selection or a camera-capable input. Camera behavior depends on the browser and device; the same input does not guarantee the same capture interface everywhere.

Each scan page keeps an image source, a preview URL and rotation. When exporting, the code prepares images with browser image/canvas APIs, applies the chosen adjustments, and embeds the resulting images into PDF pages.

A canvas is like a drawable sheet in browser memory. Rotating an image changes how it is drawn. Grayscale or black-and-white processing changes pixel values. Image encoding choices can change size and appearance.

None of that automatically makes text searchable. A photo of a printed paragraph is still an image of letters until an OCR process recognizes those letters and creates useful text information.

The architecture proposal keeps camera permissions and browser interaction in the interface layer. It can move suitable image processing or PDF assembly into a worker later, but not by blindly moving DOM code. A worker does not have the same `document` or HTML elements as the page. Capabilities such as OffscreenCanvas need detection and an appropriate fallback.

Also remember the memory cost: a compressed image file can expand dramatically when decoded into pixels. Several phone photos can be harder on memory than their file sizes suggest. Sequential processing and releasing temporary resources are part of making scanning dependable.

## 11. What GST filing prep does and does not do

**Today:** [gst-filing-prep-page.tsx](../features/gst-filing-prep/components/gst-filing-prep-page.tsx) handles the workflow UI, and the worker runs the processing in [pdf-lib-filing.ts](../lib/document-runtime/engines/pdf-lib-filing.ts).

The modes have distinct purposes:

- **Single:** prepare one filing set, optionally combining inputs and selecting pages.
- **Batch:** prepare inputs independently rather than merging them all into one document.
- **Annexure:** apply user-entered labels to specified page ranges in the combined document.

The code can number pages and split page groups against a configured output byte cap. The current splitting strategy checks saved groups and divides oversized groups further when splitting is enabled. This is page grouping, not a magic way to make every individual page smaller.

If a single page remains above the cap, it may require a different compression strategy or user action. The product should show that clearly instead of displaying an unconditional readiness claim.

Annexure labeling is currently manual. Reading an index automatically, detecting labels and mapping them to document pages would be an additional feature. Even if we add recognition, the mappings should be reviewable before stamping.

There is also a page-reference question: does “page 7” mean the seventh page in a particular source, the merged file, or a selected output? A clear operation contract must define that. Otherwise a technically successful stamp can land on the wrong page.

The SCN/APL settings in our source are application presets, not a verified statement of current portal rules. This tool prepares documents; it does not submit a filing or certify compliance. This guide does not give tax or legal advice.

## 12. What a workflow should mean

Imagine doing the same sequence every week: combine documents, add labels, optimize if appropriate, split to a selected cap, download the outputs.

A workflow saves that sequence as reusable instructions. You supply new source files when you run it again.

**Today:** [workflow-builder-page.tsx](../features/workflows/components/workflow-builder-page.tsx) saves scan recipes locally and opens the scanner with an active recipe. It is not yet a general executor for all PDF operations.

**Proposed:** a workflow runner calls the same registered operations that individual tool screens use. Merge should not have one implementation for its own screen, a second for filing prep, and a third for workflows.

The recipe stores intent: operation IDs, options, connections and logical input slots. The execution stores actual source IDs, jobs and results for this particular run.

That separation matters. Saving the temporary ID of this tab's uploaded file does not make the recipe reusable next week. A logical slot such as “supporting documents” can be bound to new files when the user starts a run.

Batch processing is related but different: it applies work to independent inputs. A batch may have one failed input and several successful ones. We should preserve and expose successful outputs instead of treating the whole batch as a mysterious failure.

Our first general workflow runner should be sequential. We do not need a complex branching graph scheduler before a three-step operation sequence is correct, reviewable and recoverable.

## 13. Why change the architecture at all?

The current code already does useful work. The question is how to grow it without asking each screen to solve the same difficult problems independently.

Consider adding cancellation to page tools, GST preparation and invoice generation. If each owns its own processing lifecycle, we have several places to decide what “cancelled” means, clear busy state, preserve input and ignore late results.

Or consider a PDF engine upgrade. If low-level engine assumptions spread through screens, changing the engine can affect navigation, preview and unrelated business UI. It becomes hard to tell what a change is supposed to preserve.

The proposal is to draw clearer boundaries around those responsibilities. We keep the screens and their useful behavior while sharing the parts that genuinely have common rules.

A **runtime**, in this document, means the browser-side coordination code that manages document sessions, execution, results and resource lifetimes. It is not a new server, operating system or programming language.

The benefit is concrete: merge can be requested from multiple places; jobs recover consistently; preview and download can identify their version; engines load only where needed.

There is a cost too. More boundaries mean more contracts and more lifecycle decisions. We should earn that complexity with one working example first. A large folder tree full of empty abstractions is not the goal.

![Proposed runtime architecture: existing screens call a shared browser runtime, heavy work runs behind worker/adapter boundaries, and versioned artifacts feed preview and export.](images/target-architecture.svg)

Everything in the diagram is a proposed responsibility split. The current app has not acquired these modules by us drawing them.

## 14. The layers, explained without the jargon

Let's use one analogy: a small print shop.

A customer talks to the counter, the shop records the order, jobs wait for a machine, the machine produces the output, and the customer checks or collects it. The counter does not need to know how the machine manages its internal memory.

Our proposed layers have a similar division:

| Project part | Print-shop analogy | Actual responsibility |
| --- | --- | --- |
| Screen | Counter and order form. | Help the person choose and edit the task. |
| Domain model | The actual invoice/order details. | Represent business meaning and calculations. |
| Session | The working order folder. | Remember sources, the current version and active results. |
| Operation | A precise service request. | Say what work is required and validate its options. |
| Scheduler/job client | The queue and tracking desk. | Start work, identify events and settle its outcome. |
| Adapter/engine | Machine interface and machinery. | Execute the request with a chosen implementation. |
| Artifact | A produced output associated with an order/version. | Hold output bytes and provenance. |
| Preview/export | Proof checking and collection. | Display or deliver the appropriate result. |

Here is what that changes in practice. An engine adapter should return output data, not show a toast or click a download link. The same output might be needed by a preview, another workflow step, or a ZIP. The caller decides what to do with it.

Likewise, an invoice calculation helper should not open a print window. It should calculate from its inputs. That makes it easier to test and reuse without a browser.

Folders help express this division, but folders alone do not enforce it. If an “engine adapter” starts reading customer fields directly from the DOM, the boundary has already leaked. Look at what a module imports and owns, not just what it is named.

## 15. Sessions, sources, revisions and artifacts

These four words explain a large part of the design. Let's make each one concrete.

### A session is one working context

An invoice draft can have a session. A merge workspace can have another. This is a document session, not a login session.

It answers: “Which piece of work are these inputs, jobs and results associated with?”

### A source is an original input

Two different uploads can both be named `invoice.pdf`. They need different identities because their contents and role may differ. A source ID identifies the selected input, not just its display name.

Keep a recoverable original `File` or `Blob`. A temporary engine object should not become the only surviving copy of the user's document.

### A revision is a version within that session

Imagine an invoice at revision 12. Changing the buyer name creates revision 13. Changing an item quantity creates revision 14.

The revision helps answer: “Was this result produced from the data I am looking at now?” Revisions are scoped to a session; invoice revision 14 and merge revision 14 are not the same document.

### An artifact is produced output

The PDF generated from invoice revision 12 is an artifact. The PDF generated from revision 13 is another. We treat produced artifacts as immutable: new work makes a new result instead of silently changing the meaning of an existing one.

An artifact records its source/session revision, operation/options, relevant engine/layout build and output metadata. That lets a consumer decide whether it is appropriate to display or export.

### Why all four?

Imagine a worker finishes after you switch documents. A filename and “success” are not enough to know whether it belongs on the current screen. A session ID, revision and job ID make that decision possible.

The proposed session/source/artifact stores are ordinary ownership modules. We do not have to adopt a large state library just to give these concepts explicit identities.

## 16. Operations, contracts and the registry

An **operation** describes work independently of the button that requested it.

“Merge these sources in this order” is an operation. “Show the Items step” is screen navigation. Keeping those separate lets a workflow call merge without pretending to be a user clicking through its screen.

A **contract** describes the operation's inputs, options, output and limitations. For example:

- Which input types does it accept?
- Are page numbers entered starting at 1 and normalized internally?
- Does requested page order preserve repetitions?
- Can it preserve bookmarks or forms, or only the tested page content?
- Does it produce one PDF, several PDFs, or a ZIP?
- What happens when it cannot satisfy an option?

Our existing page-selection helpers do not all have identical semantics. That is precisely why extraction needs tests, not a blanket assumption that every “range parser” can be replaced by one function.

The **registry** is a lookup of supported operation definitions. A tool might request `pdf.merge` or `pdf.rotate`; an invoice export might request `business.invoice.export`. The registry finds the validated operation and its execution path.

The **tool catalog** is different. It helps navigation discover titles, categories and routes. A catalog entry can exist while execution is still missing; our current placeholders demonstrate that. Future capability status should make that distinction explicit.

TypeScript can connect each operation ID with the right input/options type. Runtime validation is still required for worker messages, saved recipes and imported data. A TypeScript annotation does not inspect external data for you.

The registry should start with built-in operations we actually support. It does not need arbitrary user-installed scripts or a universal plugin marketplace.

## 17. Engines, adapters and lazy loading

An **engine** is a library or runtime that actually performs some document work. Today pdf-lib is one of ours. A renderer, OCR system or native-content editor could be other engines if selected later.

An **adapter** is our wrapper around an engine. It translates our operation's expectations into that engine's API, converts its output into our result shape, and cleans up resources it created.

Why not call every engine directly from every screen? Because engines differ. One may accept bytes and return bytes; another may need initialization, temporary files, native handles or several supporting assets. We want to manage that complexity once at a defined boundary.

But an adapter does not make an engine capable of something it cannot do. If an engine cannot preserve a requested document structure, the adapter must report the limitation rather than pretend the contract was satisfied.

### What is WASM?

WebAssembly, often shortened to WASM, is a format browsers can execute for compiled code. It can let a document engine built from another language run locally. It does not automatically mean a remote service, and it does not automatically mean low memory use or support for every PDF feature.

### What is lazy loading?

It means loading an implementation when its feature is needed instead of loading every possible engine at the dashboard.

Opening merge should not require downloading Office conversion and OCR models first. Keep route metadata lightweight, and load approved engines/assets through explicit client-side loaders.

Initialization also needs its own lifecycle: idle, loading, ready or failed. Concurrent requests can share one initialization attempt. A failure needs a retry path; keeping a rejected promise forever would make the feature fail for the rest of that tab session.

Exact wrapper versions, binary builds, asset paths and license/provenance belong in a reviewed manifest. “It worked from a CDN once” is not a maintenance strategy.

### Loading code is a trust decision

An engine script is executable code, not just a decorative asset. An arbitrary engine URL could introduce code into the same document-processing environment. Start with reviewed, versioned implementations and approved asset locations instead of accepting arbitrary executable URLs from ordinary settings.

Likewise, a worker is not a complete security guarantee for processing untrusted files. It gives us an execution/ownership boundary, but engines still need maintenance, input handling and resource limits. Do not put private credentials into frontend configuration; shipped browser code is inspectable.

## 18. Workers and why async is not enough

The browser's **main thread** handles much of the interface's JavaScript and rendering coordination. Long uninterrupted calculations there can delay clicks, typing and painting.

`async` and `await` are useful for waiting on asynchronous work. They do not automatically move a CPU-heavy loop onto another thread. A function can be `async` and still spend a long time running synchronous calculations on the main thread.

A **dedicated worker** is a separate execution context where supported work can run. It exchanges messages with the page. The main interface can remain more responsive while the worker processes bytes.

The intended boundary looks like this:

```text
Screen / runtime                   Worker
    |                                |
    | -- validated request + data --> |
    | <-- progress / result / error --|
    |                                |
```

The worker does not have React components or ordinary DOM elements. It should not call a screen's state setter or find an input with `document.querySelector`.

Our current `PageToolInput` includes a live `PDFDocument`. The new boundary should not try to send that engine instance and expect its methods to survive. Send suitable data, then construct the engine handle inside the worker that owns it.

`File`/`Blob` objects can be passed using structured cloning. Byte buffers can also be transferred deliberately. Transferring an `ArrayBuffer` changes ownership: the sender's view may become unusable. Preserve the recoverable source and transfer working data with care.

A worker is not unlimited parallel processing. It still uses the device's CPU and memory. Starting one worker per page or file could make the application less reliable. Our proposed starting policy is one heavy transformation job at a time, with bounded preview work handled separately.

## 19. A job from start to finish

A **job** is one execution attempt. Merge is an operation; this particular request to merge these sources is a job.

Let's walk through the proposed lifecycle:

1. The user commits their settings and starts the action.
2. The runtime captures the relevant source/domain revision and validates the request.
3. It creates a unique job ID and queues the job.
4. The scheduler starts it when the required resources are available.
5. The worker loads the necessary engine if needed, opens inputs and runs the operation.
6. Progress events describe actual work or stages.
7. Output data returns to the main runtime and becomes registered artifacts.
8. The requesting consumer accepts the matching result, and the job settles.
9. Temporary resources and busy state are released in every terminal path.

This **illustrative metadata** shows how a request can identify its work. It is not the complete wire protocol or an API currently installed in the app:

```json
{
  "jobId": "job-merge-1",
  "sessionId": "session-merge-1",
  "revision": 3,
  "operation": "pdf.merge",
  "operationVersion": 1,
  "inputSourceIds": ["source-A", "source-B"],
  "options": { "pageSelection": "all" }
}
```

The runtime must resolve those source IDs to actual data before dispatching. IDs alone do not give a worker magical access to a main-thread source store. Invoice and image operations also need their own typed payloads, not a PDF-only input format forced onto everything.

### Progress should be honest

“Processing page 8 of 20” is meaningful if that is measured work. “Loading engine” can be an indeterminate stage when there is no useful total. An animated percentage invented from elapsed time does not tell the user how much is actually done.

### What about errors and cancellation?

A job must finish as completed, failed or cancelled exactly once. A timeout or crashed worker must not leave its promise unresolved and its button busy forever.

Some operations can check cancellation between pages. A synchronous engine call that never yields cannot read a queued cancellation message until it is done. For that case, a dedicated worker may need termination and fresh initialization on retry.

The original inputs must survive. Resetting execution machinery should not ask the user to recover a document we discarded.

Late messages also need protection. Match the job/session/revision and worker generation before changing state. A retired worker's failure must not overwrite the status of a newer successful attempt.

## 20. Previews and editing directly on the page

“Preview” can mean two different things in our product.

**Generated-document preview:** our own invoice or receipt rendered as interactive HTML from known domain data.

**PDF preview:** pages rendered from actual PDF bytes by an appropriate PDF renderer. PDF.js is a proposed candidate, not installed infrastructure in this project today.

### Editing our invoice directly

Clicking the buyer name should focus or expose an accessible editor for that field. Committing the edit updates the canonical buyer model. The form, totals where relevant, and subsequent export all derive from that updated model.

Computed fields need different behavior. A grand total is the result of quantities, prices, discounts and tax settings. Letting someone type an unrelated total directly would bypass those rules. A click could instead reveal the responsible inputs.

An editable preview needs keyboard focus, labels and clear hover/focus cues. It should not depend on someone discovering invisible mouse-only click targets. Different input types also need proper controls: dates are not arbitrary strings, and quantities need validation.

### Matching the exported file

The current HTML preview and PDF writer can wrap text differently. Browser fonts, PDF fonts, measurements and pagination are not automatically identical.

For stronger fidelity later, we can evaluate a shared layout model or render the actual generated PDF with mapped editable overlays. Those are choices with different interaction and implementation costs. First, keep values synchronized and test the actual output.

### Long documents

A fixed-height white rectangle is not a pagination system. Many items should create readable additional pages or a properly flowing receipt, with all content reachable in the preview.

Likewise, the editor's continue/back controls must not disappear beyond an inaccessible scroll area. Give editor and preview deliberate scroll ownership, reserve room for actions, and test small/short viewports. Scaling everything until it fits can make it technically visible but practically unreadable.

## 21. The download problem, properly explained

This deserves its own chapter because it connects the data model, workers and preview behavior.

Suppose you click Download at revision 12, then edit another field while generation is running. The editor is now at revision 13. What should happen when revision 12 finishes?

| Event | Current editor | Requested export | Correct behavior |
| --- | --- | --- | --- |
| First click | Revision 12. | Capture revision 12. | Generate from that consistent snapshot. |
| Another edit | Revision 13. | First request still owns 12. | Keep current UI on 13. |
| First output arrives | Revision 13. | Artifact for 12. | Fulfill the explicit request for 12; do not replace the live preview with it. |
| Second click | Revision 13. | Capture revision 13. | Export the new values. |

An old result is not universally useless. It is stale for the current live preview, but it may still be exactly right for the earlier explicit download request.

This is why each **consumer** needs an acceptance rule. The preview wants its current revision. An export intent wants the captured revision that particular click requested.

### The steps we want

Commit pending field edits, validate, capture a consistent snapshot, calculate from that snapshot, generate or reuse a fully matching artifact, deliver it, and clear busy state. Keep editing usable after completion.

A reusable artifact must match all relevant inputs, options and implementation/layout/font identities, not only an invoice number. If an output contains a date or other generated value, that value also needs an explicit place in the captured intent/cache identity rather than being hidden changing state.

Avoid comparing exported files only byte-for-byte in tests: PDF IDs/timestamps and other metadata may vary while the meaningful contents stay the same. Test the values, order and layout the user actually depends on.

### Printing is related, but not identical

Browsers may block a popup opened after a long asynchronous task because it no longer belongs directly to the click gesture. Our current business screens already create a print window before awaiting generation. Preserve and test that behavior during extraction.

If the popup or print handoff fails, retain the generated artifact and offer a recoverable download alternative. A delivery problem should not erase completed document work.

## 22. Where data lives and how saving works

“Saved” can mean several things. We need to say which one.

**Component state** remembers what the current interface is using. It is fast and temporary. It is not automatically restored after reload.

**Runtime memory**, in the proposal, holds active sessions, source references, jobs and artifacts across the mounted workspace. It still disappears when the tab ends unless something is intentionally persisted.

**LocalStorage** stores strings in the browser. Several current features serialize drafts, settings, held bills or recipes there. It is convenient for small records, but not an unbounded document archive.

**IndexedDB**, if adopted, can support larger structured/binary local projects. It requires versioning, failure handling and a user-visible saving policy. It is not installed just because it would be useful.

**CacheStorage**, if adopted for offline delivery, is for managed application/engine assets in this plan. Caching an engine and archiving someone's documents are different product decisions.

### Autosave needs evidence

Our current invoice saving is debounced: it waits briefly after changes before writing. That avoids writing every intermediate keystroke. But a successful state update is not proof that persistence succeeded.

A future reliable save indicator should reflect a confirmed write and show failures honestly. Browser quota, restricted storage, malformed records and clearing site data are real possibilities.

### What happens when the format changes?

A migration is a controlled conversion from an old saved format to a new one. Read and validate the old value, convert it, write the new version, and verify it can be read. Keep the original recoverable until success is established.

Do not call an empty reset a successful migration. Losing held bills or receipt history would be a serious regression even if the new architecture is cleaner.

Opening a file also should not silently mean storing it indefinitely. Explicit saved projects need understandable retention, export and deletion controls. Local data is not automatically cloud sync or a durable backup.

## 23. Memory, caches and cleaning up

A 20 MB file does not imply a 20 MB memory cost. While processing, we might hold original bytes, decoded page images, engine structures, render canvases, result bytes and a ZIP buffer simultaneously.

For intuition, an uncompressed 4,000 × 3,000 pixel image with four one-byte color channels needs about 48 million bytes just for that pixel array. That is before other buffers and browser overhead. The compressed photo on disk can be much smaller.

This is why our initial plan is conservative: one heavy transformation at a time, sequential batches, visible-page rendering plus a small nearby buffer, and lazy specialist engines. Actual limits should come from measurements on target devices, not a universal number we invent.

A **cache** remembers work so it can be reused. It is only safe when its key identifies what produced the result. A render cache may need document/artifact identity, revision, page, scale, rotation and renderer build. A transformation cache also needs options and engine identity.

Same filename does not mean same document. Same page number does not mean same revision. Same engine filename does not mean same build.

### Who cleans up?

The part that owns a resource needs a defined release rule:

- A preview cancels obsolete render tasks and releases unneeded canvases/images.
- An adapter closes its engine handles and temporary files on success, failure and cancellation.
- A worker client resets crashed or terminated workers and settles waiting requests.
- An object URL is revoked after its consumer has finished, not before the browser can use it.
- An artifact store releases unreferenced results without removing originals still needed by another job.

Cleanup should be safe to run more than once. Cancellation and an error event can race; that should not settle a job twice or delete data another consumer still needs.

## 24. Compression, OCR, fonts and conversion

These are useful capabilities, but each has its own engineering problem. We should not treat them as one “advanced PDF engine” checkbox.

### Compression

Structural optimization reorganizes how a PDF is stored. Image-aware compression changes how images are encoded, possibly changing resolution or quality. Our current page-tool compression is structural; it does not resample all images to a target quality.

An already optimized file may not shrink. A size target might be impossible without a quality tradeoff. Report actual output bytes and evaluate readability instead of promising a percentage reduction for every input.

### OCR

OCR recognizes text in images. Searchable PDF output also needs a useful relationship between recognized text and the visible page. Detection accuracy, language models, orientation and text placement matter.

Running recognition once does not prove a good multilingual document. Test search/copy behavior and representative languages. Large language assets also affect loading and offline readiness.

### Fonts

A font includes the shapes needed to draw characters. Browsers and PDF writers may have different fonts available. Exporting multilingual text can require embedding suitable licensed fonts and supporting the relevant layout behavior.

“Replace unsupported characters with spaces” is a fallback limitation, not international text support. Test actual exported names and text, not just the HTML preview.

### Office conversion and native editing

Office conversion must interpret layouts, fonts, tables and other document structures. Native PDF editing must save changes without unexpectedly damaging surrounding content. Both need evaluation with realistic fixtures.

### What we learned from BentoPDF

The reference study shows a product coordinating specialist engines rather than solving every document problem with a single library. We can learn that pattern without copying its whole app or assuming all its components share one license.

For any candidate, record fidelity, memory, browser support, version/build, asset hosting and actual terms before adopting it. See the [source-based learning guide](bentopdf-learning-guide.md) for the detailed engine discussion; those integrations are not part of our current app merely because we studied them.

## 25. Our design philosophy is part of the system

Design is not just the final coat of paint after processing works. It helps people understand what the system is doing and what they can safely do next.

Our direction is restrained: familiar typography, neutral light/dark surfaces, readable contrast, clear hierarchy and subtle interaction feedback. A workspace should give the document room instead of competing with it.

### Why use theme tokens?

If one control hard-codes white text and another assumes a white surface, switching themes can make one unreadable. Semantic tokens describe roles such as background, foreground, muted text and border. Their values change with the theme.

That doesn't remove the need to inspect contrast. A field, dropdown, disabled button or help text can still become hard to read. Test actual states in both themes, including native controls and keyboard focus.

### Pill effect is not pill shape

The soft-pill treatment we discussed is about subtle surface lighting, borders, shadows and press feedback. It does not mean changing every control into a capsule. Preserve the established geometry and use the existing components intentionally.

Primary actions such as Download need a clear hierarchy. Quiet secondary actions should remain legible without competing with them. New product icons should use Phosphor rather than introducing another icon style.

### Why avoid a card around everything?

Repeated nested cards can obscure the actual workflow: what is one task, what is a section, and what is merely a field? A guided editor can often use spacing, section titles and restrained dividers instead.

Likewise, an empty preview should explain what will appear there. A failure should keep the responsible inputs visible. An oversized result should explain the next action. These are architectural states made understandable through design.

Use [app/globals.css](../app/globals.css) and existing shared controls as references. A contribution should fit the workspace's language, not arrive with its own font, accent palette and unrelated button system.

## 26. How we know a feature actually works

Let's separate four kinds of evidence.

**Type checking** asks whether our TypeScript code is consistent with its declared types.

**Linting** checks configured code rules and catches certain patterns or mistakes.

**A production build** checks that the application can compile and be packaged through its production path.

**Outcome tests** ask whether a person can perform the task and get the right result.

All four are useful. None replaces the others. A successfully built merge screen can still put pages in the wrong order. A beautiful invoice screenshot can still export stale text.

### What a useful test looks like

For merge, create small synthetic PDFs with unmistakable page labels. Combine A1/A2 with B1 and reopen the output. Check count, order, dimensions and visible content. If preserving bookmarks is a requirement, inspect that separately.

For invoice export, change the buyer name, download, change it again and download again. Open both files. Check the second has the new value, the totals belong to the same data, and editing remains usable.

For POS history, complete a sale, change a product price in the current catalog, then export the old receipt. The old sale must remain unchanged.

For long documents, use wrapped descriptions, many items and long terms. Verify every page, the final summary and reachable controls—not just the first screenful.

For a new worker path, test cancellation, failure, retry, input replacement and late messages. “Happy path finished once” is not enough evidence for a reusable job system.

### Unit, integration and browser tests

A **unit test** can exercise a pure calculation or range parser with known inputs and expected outputs. An **integration test** checks parts working together, such as an adapter producing a PDF that reopens. A **browser journey** checks interactions such as clicking Download, popup handling, focus and layout.

The repository currently has no configured `npm test` script or committed CI workflow. A future small test harness should support useful fixtures; we should not claim an automated suite exists yet.

Performance tests also need evidence: time taken, peak resource behavior where measurable, fixture details and target device/browser. “Fast” is not a substitute for recording what was tested.

Never commit real customer documents as fixtures. Use synthetic, redacted or properly licensed samples, and report what remains unverified.

## 27. Local development, Git and deployment

These are three different stages, and understanding that helps avoid a lot of confusion.

### Local development

Install dependencies from the committed lockfile with `npm ci`, then run `npm run dev`. The browser opens the app served by your development environment. These current core document tools do not need a database or document-processing API key to run.

Before changing code, check `git status` so you know what work is already present. Read the relevant files and framework instructions rather than changing unrelated code while exploring.

The available checks are:

```bash
npm run typecheck
npm run lint
npm run build
```

These are instructions, not a report that this document ran them or that the baseline is clean. For documentation-only work, link/anchor/example checks are directly relevant; an application build is not a substitute for those.

### Git records and shares changes

Your working tree contains local edits. Staging selects what goes into a commit. A commit records a snapshot. Pushing sends commits to a remote repository such as GitHub.

Those are separate actions. An edited README on disk does not appear on GitHub until it is committed and pushed. When contributing, use a focused branch and review exactly what is staged. Avoid committing secrets, temporary renders or unrelated user work.

An example contribution sequence is: create a branch, make one change, verify it, inspect the diff, stage the intended paths, commit, push the branch and open a pull request. The exact paths and branch name depend on the task; do not copy placeholders without thinking.

### Deployment serves a built application

A deployment is another step. A push may trigger a connected hosting pipeline, but the existence of a GitHub commit does not prove that the deployment completed successfully or that its output works.

When deploying processing changes, verify actual production worker and asset URLs. The dev server can hide assumptions that break after bundling or hosting.

Next.js still has application-serving/build responsibilities even when document processing stays local. “No PDF backend required” does not mean “there is no application host.” We do not need to add a file-upload service just to use Next.js routing.

## 28. The migration, one safe step at a time

A **migration** here means moving existing behavior behind better boundaries without losing what users can already do. We are not proposing to replace every screen at once.

### Step A: prove the boundary with merge

Introduce the smallest useful contracts, source/session identities and worker client. Extract one merge operation, construct its engine handles in the worker, return an artifact, and connect the existing screen.

Verify output, cancel/retry, replaced inputs, late completion and repeated runs. Keep the visible merge experience familiar. That proves the boundary with real work before building a general platform around it.

### Step B: establish PDF rendering

Evaluate and integrate a renderer behind a clear adapter. Add revision-aware pages and bounded thumbnails. Verify that switching inputs cannot show an old page and that long documents stay readable/reachable.

### Step C: migrate shared PDF primitives

Move supported page operations in small slices and compose GST preparation from those operations. Preserve intentional range/order semantics and oversize warnings. Do not silently replace every helper because their names look similar.

### Step D: make business exports consistent

Extract invoice and receipt writers. Capture explicit snapshots for export and preserve current domain calculations and finalized receipts. Verify form/preview/export agreement and repeated downloads.

### Step E: adopt specialist capabilities deliberately

Choose one evidence-backed compression/editor/OCR/conversion capability at a time. Document quality, memory, assets, browser support and terms. This can include small earlier feasibility experiments without installing an engine everywhere.

### Step F: durable workflows and offline delivery

Add compatible versioned recipes/projects, explicit saving and complete engine asset caching when needed. Test partial failures, storage migrations and upgrades—not just first-run success.

### What if a step fails?

Rollback should be scoped to the migrated operation where possible. Keep original sources and compatible saved data. A temporary legacy path can help compare outputs during migration, but maintaining two unrelated implementations indefinitely creates another maintenance problem.

This sequence is a proposal, not a deadline. Creating this guide does not authorize installing every engine or deploying a runtime rewrite. The [blueprint's migration section](hell-yeah-pdf-target-architecture.md#20-file-by-file-migration-map) maps the work to individual current files.

## 29. How you can start helping

You do not need to begin with workers or native PDF internals. Start with a question small enough that you can trace it all the way through.

### Exercise 1: follow one visible field

Open the invoice screen code and find the buyer name field. Find its update callback, the model field it changes, the preview's use of that field, and the PDF writer's use of it.

Write down the path in your own words. The goal is to understand where the truth lives, not to memorize component names.

### Exercise 2: check a page-order promise

Create two tiny synthetic PDFs with clear labels. Use the merge tool in both source orders. Open both outputs. Compare the actual result to the request.

If something fails, report the smallest reproducing case. Don't “fix” page ordering in several tools before you understand which semantics each one promises.

### Exercise 3: test a long document

Prepare an invoice with many items, long descriptions and long terms. Check the editor, preview and exported PDF. Note whether a problem is a hidden control, clipped HTML, missing PDF page break, unsupported character, or stale data.

Those have different causes and different fixes. A precise report is already a useful contribution.

### Exercise 4: improve one control

Pick a hard-to-read secondary control. Inspect existing theme tokens and shared button treatment. Improve only the relevant contrast/focus behavior while preserving geometry and checking both themes.

This is a good small PR because you can explain its scope and provide before/after evidence.

### Exercise 5: write a one-page implementation proposal

Choose an architectural step and answer:

1. What can the user do better afterward?
2. Which current files change?
3. What state/resources does each part own?
4. What can fail, and how does the user recover?
5. How will we verify outputs and avoid losing existing data?
6. What is explicitly not part of this change?

Then discuss it before adding a large engine or persistence system. Clear reasoning reduces rework and helps another contributor review the result.

The README has a [contribution map](../README.md#choose-a-useful-starting-point) and [PR checklist](../README.md#pull-request-checklist). Start with the smallest complete improvement, not the largest unfinished subsystem.

## 30. Questions you might be thinking

### Do we need a backend for the proposed document runtime?

Not for the local processing described here. It is browser coordination code. A backend could become relevant for explicitly chosen features such as account sync or shared collaboration, but those would add separate authorization, persistence and privacy requirements.

### Why not put all document data in one global store?

We want clear ownership, not unlimited global state. A runtime store can own sessions/jobs while local components own menus and focus, and domain models own business meaning. Putting everything together does not automatically solve stale results or resource lifetime.

### Why not copy BentoPDF and change the colors?

We have a different application structure and existing business workflows. Copying a whole app would bring its framework assumptions, dependencies, maintenance and licensing decisions. We can learn its patterns and evaluate selected engines without discarding our own product boundaries.

### Can one engine do every future feature?

Maybe a candidate supports several tasks, but that does not prove it satisfies all our quality, memory, editing or preservation requirements. Evaluate the needed capability and the actual build, not just a broad feature list.

### Does adding a worker guarantee the app never freezes?

No. Input preparation, rendering, messaging, main-thread code and overall memory pressure still matter. Workers isolate supported execution; they do not remove resource limits.

### Is an HTML preview inaccurate by definition?

No. It can be an excellent interactive representation of our own business data. But its visual fidelity to a separately generated PDF needs deliberate layout work and tests. Correct values and matching pagination are separate questions.

### Why not export the browser screenshot as a PDF?

That could be an explicit image-based export choice, but it has tradeoffs: text search, accessibility, resolution, file size and pagination can differ. It does not automatically preserve a high-quality structured document. Choose the output model intentionally.

### Does image-to-PDF mean searchable PDF?

No. Packaging an image in a PDF does not recognize its words. OCR is additional processing.

### Can changing the filename fix stale downloads?

No. Filenames help people identify outputs; they do not establish what data produced them. Revisions and explicit export snapshots address the underlying problem.

### Can we keep every preview page rendered so scrolling is instant?

That can become expensive for large documents. Render nearby pages, keep a bounded cache and measure the tradeoff. Smoothness and memory safety need to be balanced.

### Does local saving mean the data cannot be lost?

No. Browser storage can fail or be cleared. Saved-state messaging, explicit project export and recovery policies matter. Do not treat it as a guaranteed backup.

### Can we say a filing set is compliant when every file fits the cap?

No. Size is one technical condition. It does not establish current portal requirements, document sufficiency, tax correctness or legal compliance.

### If there is no root license, is the public repository free to reuse however we want?

Do not make that assumption. Clarify intended permissions with the maintainer, and separately record third-party components and their actual terms. This document is an engineering explanation, not a grant of rights or legal advice.

### Is this architecture now implemented because the documents are on GitHub?

No. The documentation describes the current app and a proposed direction. Real implementation requires code changes, output tests and a deliberate rollout. Keep those statuses separate in discussions and PRs.

## 31. A plain-English glossary

You do not need to learn this list in order. Use it when a term interrupts your reading.

| Term | Meaning here |
| --- | --- |
| Adapter | Our wrapper translating an operation into an engine's API and handling its cleanup. |
| Artifact | A produced output with an identity and information about the work that created it. |
| Asset | A delivered file such as a font, worker script, WASM binary or OCR model. |
| Batch | Independent inputs processed under a defined configuration; not necessarily merged. |
| Blob | A browser container for binary data. |
| Browser-first | Document work is intended to happen on the user's device by default. |
| Cache | Stored reusable work, safe only when identified and invalidated correctly. |
| Capability | An actual supported behavior, including its limits and preservation requirements. |
| Catalog | Lightweight metadata used to discover tools/routes. |
| Client Component | A React client entry point for interactivity; not permission to assume browser APIs exist during prerendering. |
| Consumer | Something that uses a result, such as a preview, download or later workflow step. |
| Contract | The agreed input, options, result and limitation rules for an operation. |
| Debounce | Wait briefly after changes before performing a repeated action such as saving. |
| Domain | The product meaning of data and rules, such as invoices or finalized sales. |
| Engine | A library/runtime that performs rendering, generation, editing or other document work. |
| Export intent | One request to deliver a defined document snapshot in a requested format. |
| File | A selected input with a name, size and readable contents. |
| Fixture | A controlled test sample with known expected behavior. |
| Hydration | React attaching interactive behavior/state to previously rendered application markup. |
| Immutable | Treated as unchanged after creation; a change makes a new version/result. |
| Job | One execution attempt of an operation with identified inputs/options. |
| Lazy loading | Load a feature's implementation/assets when needed instead of loading everything initially. |
| Main thread | The browser execution context doing much of the interface's JavaScript/rendering coordination. |
| Migration | A controlled move to a new implementation or stored data format. |
| Object URL | A temporary browser address for local Blob data; not an upload destination. |
| OCR | Recognition of text in images, with further work needed for useful searchable output. |
| Operation | A defined task such as merge, rotate or generate an invoice. |
| Pagination | Dividing flowing content into appropriate document pages. |
| Persistence | Keeping selected data beyond the current temporary view or memory session. |
| Provenance | Where code/assets came from, including their version/build and applicable terms. |
| Recipe | Saved reusable instructions for a workflow, separate from one run's actual files. |
| Registry | The lookup of executable operation definitions and their execution requirements. |
| Render | Turn document/layout information into visible output. |
| Revision | An identified version within one document session. |
| Runtime | The proposed browser-side coordination of sessions, execution, results and lifetimes. |
| Scheduler | The part deciding when queued work can run under resource limits. |
| Session | One working document context, not necessarily an authenticated user session. |
| Snapshot | A captured, consistent version of data for an export or historical record. |
| Source of truth | The authoritative data from which other views/results derive. |
| Stale result | A result no longer appropriate for a particular consumer's current requested version. |
| Structured clone | The browser mechanism for passing supported data between execution contexts. |
| Transfer | Moving ownership of a supported resource, such as a byte buffer, rather than assuming the sender keeps a usable copy. |
| Validation | Checking data and requests against actual rules at runtime. |
| WASM | WebAssembly: a browser-executable compiled-code format used by some specialist engines. |
| Worker | A separate browser execution context communicating with the page through messages. |

## 32. Your reading map and the whole idea in one page

If you want to connect the explanation back to the code, follow these paths.

### Start with the application skeleton

Read [app/page.tsx](../app/page.tsx), [the workspace route](<../app/(workspace)/[...slug]/page.tsx>), [workspace-routes.ts](../lib/navigation/workspace-routes.ts), [workspace-page.tsx](../app/(workspace)/_components/workspace-page.tsx), then [workspace-shell.tsx](../components/workspace/workspace-shell.tsx).

Explain how a path becomes a particular screen before studying its internal layout.

### Follow one complete document journey

For uploaded PDFs, read [page-management-tool-page.tsx](../features/page-management/components/page-management-tool-page.tsx) with [pdf-lib-page-tools.ts](../lib/document-runtime/engines/pdf-lib-page-tools.ts).

For business documents, start with [gst-invoice.ts](../features/gst-invoice/model/gst-invoice.ts) or [pos-billing.ts](../features/pos-billing/model/pos-billing.ts), then follow the corresponding [invoice](../features/gst-invoice/components/gst-invoice-page.tsx) or [POS](../features/pos-billing/components/pos-billing-page.tsx) screen from state update to preview to export.

For image preparation, read [scan-document-page.tsx](../features/scan/components/scan-document-page.tsx). For composed filing behavior, read [gst-filing-prep-page.tsx](../features/gst-filing-prep/components/gst-filing-prep-page.tsx) with [pdf-lib-filing.ts](../lib/document-runtime/engines/pdf-lib-filing.ts).

### Then move into the architectural plan

Use the [target blueprint](hell-yeah-pdf-target-architecture.md) for exact proposed folders, worker protocol, ownership rules, tests and per-file migration. Use the [BentoPDF study](bentopdf-learning-guide.md) when you want to understand the reference implementation and compare engine approaches.

The framework explanations in this guide were checked against the installed `use-client.md` and `lazy-loading.md` guides under `node_modules/next/dist/docs/`, not assumed from an older Next.js tutorial. For code changes, recheck the relevant installed guides at that time.

### The short version you should be able to explain to a friend

Hell Yeah PDF has a shared workspace and several real browser-side document tools. Today, each feature still owns much of its processing and output lifecycle. Some navigation destinations are placeholders.

We want to keep the product experience and move reusable processing behind a small shared runtime. Screens own interaction. Domain models own business meaning. Sessions identify work and revisions. Operations describe tasks. Jobs manage execution. Adapters wrap engines. Artifacts record produced outputs. Preview and export consume the version they actually need.

Uploaded PDFs, structured business documents and scanned images keep their own editing models. They share infrastructure without pretending they are the same kind of data.

We preserve originals, make cancellation/retry recoverable, bound memory, report limitations honestly, and make repeated edits/exports work. Local processing does not remove networking, storage, engine, licensing or device constraints.

We build this one verified operation at a time, starting with merge—not by replacing the whole app or creating a giant unused framework. A feature is done when the person can finish the task and the exported document is right.

If that paragraph now feels understandable instead of abstract, you have the mental model. The rest is following one path through the source and checking that each part keeps its promise.
