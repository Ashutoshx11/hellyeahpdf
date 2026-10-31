# Compare PDFs

Two versions of a document, compared on this device: their words, and how each pair of pages looks.

## Words

- **Reading the words.** [compare-documents.ts](../lib/document-runtime/compare/compare-documents.ts) reads every page's text with pdf.js. `runWords` ([words.ts](../lib/document-runtime/compare/words.ts)) splits each text run into words, each with a box twice over: on the page as shown (for the on-screen highlights) and in the page's own coordinates (for the marked-up PDF). Where a word starts within its run is found by measuring the text in the run's font family on a canvas. Counting characters, the fallback, puts boxes visibly off with proportional fonts.
- **Finding the differences.** The two documents' words are diffed as one sequence each with Myers' O(ND) algorithm ([diff.ts](../lib/document-runtime/compare/diff.ts)), after trimming the shared start and end. So text that moves to the next page is not reported as a change. Curly and straight quotes, dash variants and ligatures compare as equal.
- **Grouping into changes.** A removal next to an addition is one change ("Changed “30” to “45”"). Beyond 3,000 differing words the comparison stops and says the files are too different to compare word by word. The search history keeps only the diagonals each step can reach, so its memory grows with the number of differences, not with the length of the documents.

## Pictures and layout

Pages are paired by number. Each pair that has no word changes is rendered 240 px wide and compared pixel by pixel; more than 0.4% of pixels differing marks the page as "looks different". That catches changed logos, photos, stamps, drawings and moved content. Pages that only one file has are listed too, such as an added blank or scanned page. Scans have no words, so only this check applies to them, and the page suggests running OCR PDF first.

## On screen

The two versions are shown side by side, page by page, each page drawn when it scrolls into view. Removed words are marked in red on the original and new ones in green on the revision. The list of changes jumps to its page. Both files come back after a reload and are compared again. Each file slot uses its own worker, so both can be added at once.

## Downloads

- **Marked-up copy** (`pdf.mark-changes`, [pdf-lib-markup.ts](../lib/document-runtime/engines/pdf-lib-markup.ts)): the revised PDF with real annotations, which any reader can show, reply to or delete:
  - New words get a Highlight, one per line of new words. It has its own appearance stream, multiplied over the text so it stays readable, because some viewers don't draw highlights that come without one.
  - Removed words get a closed sticky note just after the word they followed. It holds the removed text.
- **List of changes** as a .txt file.
