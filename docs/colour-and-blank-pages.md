# Grayscale, Invert Colours and Remove Blank Pages

## Grayscale and Invert, with the text kept

BentoPDF turns each page into a picture and recolours the pixels, which makes text unselectable and files larger. `pdf.recolor` ([pdf-lib-color.ts](../lib/document-runtime/engines/pdf-lib-color.ts)) uses PDF blend modes instead (ISO 32000-1 §11.3.5):

- **What each page gets.** A white sheet is drawn under the page's own content, and a white rectangle over it in a graphics state with a blend mode.
- **Grayscale** uses `Saturation`. Blending with a colourless source keeps each colour's lightness and drops its colour.
- **Invert** uses `Difference`. Against white, every colour becomes its opposite, so the paper turns black and black text turns white.
- **Why the sheet underneath.** It makes the paper opaque. Viewers that start from a transparent page would otherwise blend against nothing and leave the paper white when inverting.
- **The page's own state is contained.** Its content stays wrapped in `q`/`Q`, so changes it makes to the graphics state can't leak into the layer on top.

Limits, stated in the tool:
- The original colours are still in the file, because the change applies to how the page is shown and printed.
- Comments and form fields are drawn on top of the page, so they keep their colours. Flatten the PDF first to include them.

Tests check the structure and the text left in the file. A browser test checks the colours that this app's pdf.js actually draws. Poppler draws the same.

## Remove Blank Pages

How it works:
- **Measuring.** [scan-pages.ts](../lib/document-runtime/analysis/scan-pages.ts) renders each page about 300 px wide in the tab and measures the share of pixels darker than paper (`inkCoverage` in [blank-pages.ts](../lib/document-runtime/analysis/blank-pages.ts)).
- **Sensitivity** sets how much ink still counts as blank:
  - Strict: 0.02% of the page, which allows a lone page number.
  - Normal: 0.3%.
  - Scans: 1.5%, which allows dust and edge shadows.
- **Checking by hand.** Every page is shown, and you can click any page to keep it or remove it. The removal itself is the existing `pdf.delete-pages` job, so links and form fields on the pages you keep stay as they are.
- **After a reload,** the file and the sensitivity come back and the pages are looked at again. Pages you ticked by hand are not kept.

The Workflow Builder gains Grayscale and Invert steps. Remove Blank Pages has no step yet, because it needs to render pages in the tab.
