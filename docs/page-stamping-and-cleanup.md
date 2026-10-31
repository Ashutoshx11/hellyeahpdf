# Stamping, page edits and clean-up tools

Eleven tools added to close the gap with BentoPDF. All run in the PDF worker; ten use the shared page-tool screen ([page-management-tool-page.tsx](../features/page-management/components/page-management-tool-page.tsx)).

## Text on pages: watermark, page numbers, header & footer, Bates

One worker job, `pdf.stamp-text` ([pdf-lib-annotate.ts](../lib/document-runtime/engines/pdf-lib-annotate.ts)), takes a list of `TextStamp`s (text, position, size, colour, opacity, angle, font) and the pages to write on. Each tool only builds a different list (`toolStamps` in [page-tool-request.ts](../features/page-management/model/page-tool-request.ts)).

- Tokens: `{n}` counts the chosen pages from the start number, `{n:6}` pads it with zeros (Bates), plus `{page}`, `{total}`, `{date}` and `{file}`.
- Positions are worked out on the page as displayed and then mapped into the page's own coordinates, so a page saved with `/Rotate` still gets its footer along the visible bottom, reading level.
- Text uses the 14 standard PDF fonts, which only cover Latin text (WinAnsi). Other characters, such as ₹ or Devanagari, get a clear error rather than a broken file. Embedding a Unicode font would need fontkit and a bundled font.

## Delete, extract and reverse pages

`pdf.delete-pages` removes pages in place, so links and form fields on the remaining pages survive. `pdf.extract-pages` and `pdf.reverse` reuse the organize copy path.

## Flatten and remove annotations

`pdf.flatten` flattens form fields with pdf-lib, then draws each visible annotation's normal appearance into the page, mapping its BBox (after its Matrix) onto its Rect per ISO 32000-1 §12.5.5. Links keep working; hidden annotations and those without an appearance are left alone. `pdf.remove-annotations` drops everything except form widgets, and links when "Keep links" is on.

## Repair

`pdf.repair` ([qpdf-security.ts](../lib/document-runtime/engines/qpdf-security.ts)) rewrites with qpdf first, which keeps encryption. The qpdf WebAssembly build can't rebuild a broken cross-reference table (it stops with "expected n n obj"), so unencrypted files that qpdf rejects are rebuilt by pdf-lib, which finds objects by scanning the file. The result says whether problems were found.

## PDF to Text

`/tools/pdf-to-text` is the PDF to Word page with `format="txt"`. It uses the same reading and paragraph detection, and writes paragraphs separated by blank lines and pages by a form feed.
