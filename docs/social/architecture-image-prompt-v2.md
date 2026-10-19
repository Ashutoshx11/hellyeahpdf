# Branded architecture image: generation record

Mode: built-in image generation and image editing via the imagegen skill. No CLI fallback.

Final asset: [architecture-build-in-public-v2.png](architecture-build-in-public-v2.png)

Source logo: [hell_yeah_pdf_flame_logo.png](../../public/images/hell_yeah_pdf_flame_logo.png)

The logo is an existing project asset, not a newly designed identity. The neutral UI colors and muted dashboard accents were inspected in the repository before generation. The refinement removes decorative doodles and generated pictograms so the final aligns more closely with the product’s restrained design.

Transparent background: false.

## Initial generation prompt

```text
Use case: infographic-diagram / compositing.
Asset type: one landscape, roughly 3:2 build-in-public social graphic showing the architecture of the real project Hell Yeah PDF while it is still being built.

Input image 1 is the project's actual existing logo asset, a supporting BRAND INSERT: a white folded PDF/document with a red flame/checkmark and sparkles, plus the italic HELL YEAH PDF wordmark. Incorporate this actual identity into a compact top-left brand lockup. Preserve the distinctive document/flame/check silhouette and the red-and-white brand treatment. Do not invent a new logo or replace it with a generic PDF icon. The source image is not the architecture layout; expand into a fresh editorial graphic around its existing brand.

Visual style: tasteful, minimal, legible technical editorial layout matching the project's UI, with a little human sketch character in connectors. Actual palette: dark background #0d0d0d, charcoal surfaces #171717, borders #363636, primary text #f7f7f7 and secondary text #adadad. Use the existing dashboard category accents sparingly: muted amber #c58b3b for Merge PDFs, muted copper #ba7447 for Invoice / POS, muted teal #3996a2 for Scan. Keep the logo's own red accent. These are restrained line/tab/label accents, not large bright backgrounds. Arial/Helvetica-like sans-serif text, tiny monospace labels only where useful. Subtle texture, generous whitespace, precise alignment, very readable phone-sized typography. No neon, no unrelated purple, no glow, no 3D, no app screenshots, no clip art.

Content and composition, render all quoted text verbatim:
At the top-left integrate the provided existing logo with its own wordmark; at top-right use small "BUILDING IN PUBLIC".
A large headline beside or below the brand: "Same PDF format."
Second headline line: "Different sources of truth."
A small status label nearby: "ARCHITECTURE IN PROGRESS".

The main diagram begins with a full-width outlined horizontal strip labelled "Next.js workspace" and, as a smaller second line, "Routes · Shared UI · Theme".
Three simple arrows descend from that strip into three equal-width, color-coded vertical feature lanes.

LEFT lane, amber:
Title "Merge PDFs".
First box: "Original PDFs + file order".
Arrow down to "Controller + session".
Arrow down into a clearly bounded subgroup labelled "Browser worker", containing "Inspect / merge" then a downward arrow to "pdf-lib adapter".
A small readable label at the outgoing bottom arrow says "Validated artifact".

MIDDLE lane, copper:
Title "Invoice / POS".
First box: "Structured business data".
Arrow down to a box reading "Live preview + PDF writer".
Small secondary annotation below it: "Feature-owned today".
This lane must NOT enter the worker subgroup.

RIGHT lane, teal:
Title "Scan".
First box: "Images + adjustments".
Arrow down to a box reading "Canvas + PDF export".
Small secondary annotation below it: "Feature-owned today".
This lane must NOT enter the worker subgroup.

All three processing lanes end in a shared bottom outcome strip labelled "PDF output" with the smaller subtitle "Download · Print where supported".
Draw clean, unambiguous connectors; do not let arrows overlap labels or cross through unrelated boxes. Keep processing in the browser. The browser worker subgroup belongs only to the merge lane.

Below a fine divider, a clear honest footer:
"Merge worker path implemented. Broader runtime still in progress."

Correctness constraints: this is a representative CURRENT architecture overview, not a claim that invoice/POS/scan already use the shared worker runtime. No cloud, no server processing, no database or login nodes. Do not add unimplemented schedulers, OCR engines, universal PDF editors, performance promises or test counts. The original brand logo must be clearly visible and recognizable, not a tiny illegible watermark. No extra product tagline or invented text. Keep every element inside generous safe margins.
```

## Final refinement prompt

Image 1: the initial generated architecture poster.
Image 2: the existing project logo linked above.

```text
Edit image 1, the architecture poster. Image 2 is the original official Hell Yeah PDF logo asset for brand fidelity.

Make one targeted cleanup: remove decorative illustration and non-brand icon clutter.
- Completely remove the cartoon person/laptop/doodle and red motion marks in the top-right. Leave clean dark negative space there.
- Remove every small decorative pictogram beside box labels, lane titles, the workspace header, output header and footer (file icons, camera icon, gear, magnifying glass, browser pictogram and crossed tools). Keep every text label in those locations and align it neatly after removing its icon.
- Keep the actual Hell Yeah PDF document/flame logo and wordmark at the top left. It must retain the distinctive original red-and-white identity from image 2, not become a generic icon.

Preserve the rest of image 1: all architecture boxes, diagram arrow connections, three feature lanes, existing overall layout, headline, palette, typography hierarchy, all source-of-truth explanations, and current-versus-in-progress status. Do not add people, clip art, illustrations, new icons, new components or new words.

Ensure the small footer is correctly and clearly spelled exactly:
"Merge worker path implemented. Broader runtime still in progress."

Result: the same branded architecture poster, cleaner and more restrained, with only the real brand logo as a pictorial element.
```
