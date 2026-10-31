# Page layout: pages per sheet, booklets, blank pages and halves

Four tools for printing and scans. All of them run in the PDF worker ([pdf-lib-page-tools.ts](../lib/document-runtime/engines/pdf-lib-page-tools.ts)) and share the page-tool screen. Pages are placed as vector drawings, so text stays sharp and selectable.

## Pages as they are shown

Every layout works on a page as a viewer shows it: only what is inside its crop box, turned by its `/Rotate`. `embedShown` embeds the crop box. `drawFitted` scales the page to fit a cell, centres it, and turns it back upright. pdf-lib turns a drawing about its bottom-left corner, so the drawing starts from whichever corner ends up bottom-left. Without this, a landscape page that was saved portrait with `/Rotate 90` would appear on its side. The shared `displayedPage` helper now lives in [pdf-lib-adapter.ts](../lib/document-runtime/engines/pdf-lib-adapter.ts), because both the stamps and the layouts use it.

## Pages per sheet

`pdf.pages-per-sheet` takes 2, 4, 6, 9 or 16 pages a sheet, on A4 or US Letter, with an optional thin border. It tries both sheet orientations and both ways round the grid (3×2 or 2×3, for example), and keeps the layout that shows the first page largest. That puts 2-up on a landscape sheet and 4-up on a portrait one. Pages fill rows left to right, top to bottom. Older requests that carry only `perSheet` still work: A4, no border.

## Booklet

`pdf.booklet` arranges the pages for saddle stitching. The page count is padded to a multiple of four with blank pages. Each sheet carries four pages: on the front, the last page sits beside the first; on the back, the second sits beside the second-to-last, and so on inwards (`bookletOrder`). Sheets are landscape, two pages a side. Print double-sided, flipping on the short edge, then fold the stack and staple it. Right binding mirrors each side for books read right to left.

## Add blank pages

`pdf.insert-blank` inserts pages in place, so links, form fields and bookmarks survive. Blanks can go at the start, at the end, after the listed pages, or after every N pages, 1 to 50 at a time. Each blank takes the size and orientation of the page before it; one at the start takes the size of the first page.

## Split pages in half

`pdf.split-halves` copies each page twice and gives each copy half of the page, by setting its MediaBox and CropBox; it removes any Bleed, Trim or Art box. Nothing is redrawn. "Down the middle" gives the left half, then the right; "across" gives the top, then the bottom. Halves are measured on the page as shown, so a spread stored with `/Rotate` is cut where it looks like it should be.

## Workflow Builder

New steps: Make a booklet, Add blank pages (start, end or every N pages), and Split pages in half. Pages per sheet gains 6, 9 and 16, and a paper choice.
