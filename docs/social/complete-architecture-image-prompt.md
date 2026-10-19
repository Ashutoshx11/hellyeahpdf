# Complete target architecture: final graphic generation

Mode: built-in image generation through the imagegen skill; no CLI fallback.

Selected final asset: [complete-architecture-build-in-public.png](complete-architecture-build-in-public.png)

Reference image: [original Hell Yeah PDF logo](../../public/images/hell_yeah_pdf_flame_logo.png), used as a supporting brand insert. The logo was inspected before generation.

Architectural authority: [full target blueprint](../hell-yeah-pdf-target-architecture.md), including runtime, sessions/revisions, catalog/registry, jobs, workers, adapters, preview/export, workflow/batch, persistence, assets, memory, recovery and testing. This graphic is not the earlier current-state three-feature overview.

Transparent background: false.

## Exact selected generation prompt

```text
Create a fresh COMPLETE target-architecture poster for Hell Yeah PDF using image 1 ONLY as the real logo/brand reference to incorporate. Preserve its recognizable red/white document-flame-check logo and wordmark. This is a large portrait technical infographic, about 2048x3072, covering the WHOLE planned architecture. Do not make a current-state merge-only graphic.

Main title: "The full architecture I'm building toward."
Status: "TARGET BLUEPRINT · WORK IN PROGRESS"
Small label: "BUILDING IN PUBLIC"

Use dark #0d0d0d background, charcoal #171717 modules, #363636 borders, white #f7f7f7 text, gray #adadad supporting text. Restrained amber #c58b3b, copper #ba7447, teal #3996a2 accents, plus original logo red. Arial/Helvetica typography. Flat precise editorial diagram. No decorative icons, people, clip art, glow or 3D. Keep labels large and readable and ALL the following components present.

IMPORTANT LAYOUT STRATEGY: a SIMPLE TOP-TO-BOTTOM central spine and two supporting side rails. Complex crossing connectors are forbidden. Only draw the main flow arrows explicitly specified below. Describe side-rail dependencies in short TEXT rather than extra long arrows. Completeness comes from including every layer, NOT from drawing every dependency.

Inside a boundary labelled "USER'S BROWSER", draw this numbered CENTRAL SPINE, vertically arranged:

01 "Next.js / React workspace"
Subtitle "Routes · Shared UI · Themes · Tool catalog + lazy loaders"

DOWN ARROW

02 "Feature-owned editing models"
Three compact labelled subdivisions:
"PDF tools: original files + edits"
"Invoice / POS: typed data + finalized receipts"
"Scan: images + adjustments"

DOWN ARROW

03 "DocumentRuntimeProvider + Runtime API"
Subtitle "Subscriptions · Typed requests · Capability status"

DOWN ARROW

04 "Session + source store"
Subtitle "Session IDs · Source IDs · Revisions · Recoverable originals"

DOWN ARROW

05 "Operation registry"
Subtitle "Validated intent · Options · Operation versions"
WITHIN THIS SAME layer, a clearly separated inset labelled:
"Workflow runner + sequential batch"
Inset explanation: "GST filing prep and recipes compose the same registered operations."
Do NOT draw any separate workflow-to-scheduler arrow.

DOWN ARROW

06 "Job scheduler + worker client"
Subtitle "One heavy transform · Progress · Cancel / retry · Timeout"

DOWN ARROW labelled "Captured job + source data"

07 a distinct dashed-boundary group labelled "TRANSFORM WORKER"
Inside it draw exactly this single left-to-right execution chain:
"Operation execution" → "Engine adapters" → "Approved engines"
Under approved engines: "pdf-lib first"
Below the chain: "Evaluate later: compression · native editing · OCR · conversion"
Small return-status note INSIDE this group: "Progress / result / error returns to runtime"
Do not draw an additional returning arrow; the text is enough.

DOWN ARROW labelled "Output bytes return to main thread"

08 "Versioned artifact store (main thread)"
Subtitle "Session · Revision · Source identity · Engine build"
Small note: "Updates session state; intermediate artifacts can feed workflows."

FROM THIS ARTIFACT STORE draw TWO simple downward branch arrows, one to EACH of these independent consumers:

09A "Preview coordinator"
Subtitle "Current revision · Visible pages · Bounded cache"
Within the same preview group below: "Renderer adapter + render worker"
Smaller "PDF.js candidate · Separate from transform worker"

09B "Export controller"
Subtitle "Captured revision · Repeat exports"
Within the same export group below: "Download / Print / ZIP"

No preview-to-export arrow. No direct worker-to-download arrow. No direct asset-loader-to-artifact or asset-loader-to-download arrow.

SUPPORTING SIDE RAIL A, inside browser, with NO connecting arrows:
"Local persistence"
"LocalStorage: preferences + compatible drafts"
"IndexedDB: explicit saved projects (planned)"
"Versioned migrations + recovery"
Dependency note: "Synchronizes saved session data; not automatic document archiving."

SUPPORTING SIDE RAIL B, inside browser, with NO connecting arrows:
"Engine manifest + asset loader"
"Versions · Capabilities · License / provenance"
"Loads approved assets for engine adapters and renderer"
"CacheStorage / offline readiness (planned)"
Above the browser boundary near this rail, place a small EXTERNAL box:
"App + approved asset hosting"
"Delivers application / engine assets, not user documents."
Draw only ONE short DOWN arrow from this external host box into the asset-loader rail. Do not draw a long asset bus.

At the BOTTOM INSIDE the browser boundary, one cross-cutting strip:
"Validation · Stable errors · Cancellation · Memory budgets · Cleanup"

OUTSIDE the browser boundary, directly below it, a testing strip:
"Testing: domain + contract tests · PDF / adapter fixtures · Browser journeys"
"Repeated exports · Storage migrations · Asset / offline upgrades"

FOOTER:
"Complete target design. Implemented incrementally."
"Working first slice: feature boundaries + merge worker jobs."

Accuracy constraints: all numbered layers and both supporting rails are mandatory. The entire poster is the TARGET system, clearly not all shipped. The three editing models remain distinct while sharing processing infrastructure. Workflow and filing preparation reuse the registry. Main-thread state, transform worker and renderer worker are distinct. Approved hosting delivers code/assets rather than document uploads. Optional engines, IndexedDB and offline readiness are planned or evaluated, not already installed. Do not add cloud processing, auth, a backend database, payment processor, performance claims or extra graph edges. Favor this clear numbered vertical architecture over complicated tangles.
```
