# Full target architecture: build-in-public post

Here’s the bigger picture behind the Hell Yeah PDF updates: the full architecture I’m building toward.

I’m keeping the Next.js/React workspace and building a shared browser document runtime underneath it. PDF tools, invoices, POS, scans and GST preparation keep their own editing models, but can reuse the infrastructure around them.

A tool requests an operation. The runtime captures its inputs and revision, validates the request, then schedules the work through a browser worker. Engine adapters keep processing separate from the interface, starting with pdf-lib and evaluating other engines as needed.

Results become versioned artifacts. Preview and export are separate consumers: the preview follows the current revision, while a download gets the revision that was actually requested. Editing and exporting again should remain a normal part of the same session.

Workflows and batch processing will compose those same operations. A filing recipe should be able to merge, label and split without maintaining another set of PDF helpers.

The plan also covers local persistence and safe migrations, explicitly saved projects, approved engine assets, bounded rendering caches and eventual offline readiness. Asset hosting delivers the app and engines; document processing stays local by default.

Cancellation, recovery, memory limits, cleanup and output tests are part of that foundation.

The part I want to get right: adding a tool shouldn’t mean rebuilding its engine loading, job handling and export lifecycle.

I’m implementing this in slices. The merge worker is the first working slice; the diagram shows the complete direction.

#BuildInPublic

---

Full graphic: [complete-architecture-build-in-public.png](complete-architecture-build-in-public.png)

Source of architectural decisions: [complete target architecture blueprint](../hell-yeah-pdf-target-architecture.md). Current implementation status: [project structure](../project-structure.md) and [merge milestone](../merge-worker-milestone.md).

This caption and image describe the complete TARGET system, not a claim every subsystem has shipped.

Alt text: Full Hell Yeah PDF target architecture poster using the project's red and white document-flame logo and dark UI palette. Inside a user's-browser boundary, a Next.js/React workspace leads through feature-owned PDF, invoice/POS and scan models, a runtime provider/API, session/source storage, an operation registry shared with filing workflows and batch, a scheduler/worker client, and a transformation worker with operation execution, engine adapters and approved engines. Results return to a main-thread versioned artifact store, then branch independently into preview/render-worker and export/download/print/ZIP consumers. Supporting rails cover local persistence/migrations and approved asset loading with planned offline caching. Cross-cutting validation, errors, cancellation, memory and cleanup sit inside the runtime. Testing is outside the browser boundary. The entire graphic is marked as a target blueprint in progress.

Brand sources: [existing logo](../../public/images/hell_yeah_pdf_flame_logo.png), [UI tokens](../../app/globals.css), [dashboard accents](../../features/dashboard/components/dashboard-page.tsx).

Generated with the built-in image generation tool via the imagegen skill. [Exact final image prompt](complete-architecture-image-prompt.md). The final poster uses a numbered main spine and textual side-rail dependencies to keep relationships clear.
