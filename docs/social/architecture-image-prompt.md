# Social architecture graphic: generation record

Tool: built-in `image_gen` through the imagegen skill. No CLI fallback.

Asset: [architecture-build-in-public.png](architecture-build-in-public.png)

Transparent background: false.

## Exact prompt

```text
Use case: infographic-diagram.
Asset type: a polished, shareable build-in-public social media image for the real browser-first project Hell Yeah PDF. Create one landscape image, approximately 3:2, with exceptionally readable typography.

Primary request: Show the architecture of the IMPLEMENTED Merge PDFs feature, with an honest note that the larger refactor is ongoing. The visual should feel like an independent developer's carefully composed architecture sketch, not a generic AI SaaS advertisement.

Style: minimal monochrome technical editorial graphic; charcoal-black background matching a tasteful dark-mode PDF workspace; warm white main text, medium-light gray supporting text, thin gray borders, tiny restrained white highlights. Very subtle paper/chalk texture, mostly crisp modern sans-serif typography, small monospace technical labels. A few gently hand-drawn connector arrows give it human character, but boxes and typography remain precise. Generous negative space and consistent spacing. No purple, neon, rainbow gradients, glossy 3D, mascots, fake application screenshots, code walls, stickers, stock photography, external brand logos, invented product logo, or watermarks.

Composition and text:
Top-left small wordmark rendered exactly: "HELL YEAH PDF"
Top-right small label: "BUILDING IN PUBLIC"
Large clear headline below: "A clearer foundation."
Supporting sentence: "One feature at a time. Starting with Merge PDFs."

The main diagram occupies the middle, inside a broad subtle boundary labelled "In your browser".
Arrange a simple accurate architecture, left to right:
1. A plain outlined rectangle labelled "Merge screen".
2. A rectangle labelled "Controller".
3. A larger outlined group labelled "Browser worker", containing two small vertically stacked boxes: "Operation" above "pdf-lib adapter".
Draw an arrow from Merge screen to Controller, and a rightward arrow from Controller to the worker's Operation. Draw a downward arrow from Operation to pdf-lib adapter. Draw a separate return arrow from the worker back to Controller labelled "Validated PDF".
Under Controller, place a small outlined box labelled "Session model", connected to Controller to show state updates.
Below that central flow, add a final small rectangle labelled "Download", with an arrow going from Controller to Download. It must be visibly clear the worker RETURNS an artifact to the controller, not that the UI directly calls the engine or that the worker directly downloads files.

Below diagram, a fine divider and three short readable phrases on one line, separated by subtle dots:
"Cancel safely" · "Keep originals" · "Invalidate stale results"

At the bottom in smaller but legible gray text:
"Merge path implemented. Invoice and POS internals still being untangled."

Constraints: Render all specified text accurately and only once, with correct spelling. Favor reading order and unambiguous arrows over decoration. This is a social graphic about an implemented browser-worker slice, not a claim the whole app uses a complete shared runtime. Do not add metrics, performance promises, cloud servers, databases, or additional architectural components. Keep all text safely inside generous margins.
```
