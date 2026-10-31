# Stamping, page edits and clean-up tools

Eleven tools added to close the gap with BentoPDF. All run in the PDF worker; ten use the shared page-tool screen ([page-management-tool-page.tsx](../features/page-management/components/page-management-tool-page.tsx)).

## Text on pages: watermark, page numbers, header & footer, Bates

One worker job, `pdf.stamp-text` ([pdf-lib-annotate.ts](../lib/document-runtime/engines/pdf-lib-annotate.ts)), takes a list of `TextStamp`s (text, position, size, colour, opacity, angle, font) and the pages to write on. Each tool only builds a different list (`toolStamps` in [page-tool-request.ts](../features/page-management/model/page-tool-request.ts)).

- Tokens: `{n}` counts the chosen pages from the start number, `{n:6}` pads it with zeros (Bates), plus `{page}`, `{total}`, `{date}` and `{file}`.
- Positions are worked out on the page as displayed and then mapped into the page's own coordinates, so a page saved with `/Rotate` still gets its footer along the visible bottom, reading level.
- Text uses the standard PDF fonts when they can show it, which adds nothing to the file. Otherwise `fontPicker` embeds DejaVu Sans (regular or bold, from `/fonts/dejavu/<version>/`, copied by `scripts/sync-font-assets.mjs`) with only the glyphs used. That covers ₹, Greek, Cyrillic and extended Latin. Characters it lacks get a clear error instead of empty boxes.
- Why DejaVu and not Noto: @pdf-lib/fontkit's subsetter corrupted the Noto Sans build we tried; whole runs of glyphs vanished, Latin included. A unit test now opens the embedded subset and checks that every glyph used has an outline.
- Hindi and other Indian scripts are refused with an explanation. Their glyphs exist in Noto, but correct text needs shaping, such as moving ि before its consonant and forming half letters, and pdf-lib's layout gets this visibly wrong. Supporting them properly needs a real shaper, such as HarfBuzz compiled to WebAssembly.
- fontkit's prebuilt subsetter needs a global `regeneratorRuntime`, so the engine imports `regenerator-runtime` first.

## Delete, extract and reverse pages

`pdf.delete-pages` removes pages in place, so links and form fields on the remaining pages survive. `pdf.extract-pages` and `pdf.reverse` reuse the organize copy path.

## Flatten and remove annotations

`pdf.flatten` flattens form fields with pdf-lib, then draws each visible annotation's normal appearance into the page, mapping its BBox (after its Matrix) onto its Rect per ISO 32000-1 §12.5.5. Links keep working; hidden annotations and those without an appearance are left alone. `pdf.remove-annotations` drops everything except form widgets, and links when "Keep links" is on.

## Repair

`pdf.repair` ([qpdf-security.ts](../lib/document-runtime/engines/qpdf-security.ts)) rewrites with qpdf first, which keeps encryption. The qpdf WebAssembly build can't rebuild a broken cross-reference table (it stops with "expected n n obj"), so unencrypted files that qpdf rejects are rebuilt by pdf-lib, which finds objects by scanning the file. The result says whether problems were found.

## Text to PDF and Edit Metadata

`pdf.from-text` ([pdf-lib-text.ts](../lib/document-runtime/engines/pdf-lib-text.ts)) is the one job without a source PDF. It wraps lines at word boundaries, breaks over-long words, keeps blank lines, treats a form feed as a new page and picks fonts with the same `fontPicker`. `pdf.read-metadata` returns the information fields; `pdf.set-metadata` writes them as UTF-16 text, deletes empty ones, and always drops the XMP stream so viewers can't show stale values from it. With `clear` it empties the Info dictionary. The Workflow Builder gains steps for Delete pages, Reverse, Watermark, Page numbers, Flatten, Remove annotations, Repair and Remove metadata.

## PDF to Text

`/tools/pdf-to-text` is the PDF to Word page with `format="txt"`. It uses the same reading and paragraph detection, and writes paragraphs separated by blank lines and pages by a form feed.
