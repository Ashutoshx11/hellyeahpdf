# Hindi text in PDFs

Stamps (watermark, page numbers, header and footer, Bates), Text to PDF and the OCR layer can write Hindi and other Devanagari text, mixed with Latin, digits and ₹.

## Why pdf-lib alone gets it wrong

Devanagari has to be *shaped*. A vowel sign such as ि is typed after its consonant but drawn before it (कि). A virama joins consonants into half forms (स्त) and conjuncts (क्ष, त्र). A र before a consonant becomes a reph drawn on top (र्म). pdf-lib lays text out one character at a time, so all of that comes out visibly wrong.

## Shaping with HarfBuzz

[harfbuzz.ts](../lib/document-runtime/shaping/harfbuzz.ts) runs HarfBuzz, the shaper browsers, LibreOffice and Android use, through harfbuzzjs's two WebAssembly builds:

- **No glue code.** Both builds are loaded as plain WebAssembly and called through HarfBuzz's C API, without the Emscripten glue, so the same code runs in the PDF worker and in Node tests. The shaper needs only five small imports, and the subsetter none.
- **Shaping:** text in, positioned glyphs out. Text goes in as UTF-16, so each glyph's cluster is an index into the JavaScript string.
- **Subsetting:** with `RETAIN_GIDS`, the font keeps only the glyphs used and every glyph keeps its id. A typical stamp embeds a few kilobytes of the 217 KB font.

The font is Noto Sans Devanagari (OFL), which also has Latin, digits, punctuation and ₹. So text with any Hindi is set entirely in it, and Text to PDF uses it for the whole document.

## Writing it into the PDF

[shaped-font.ts](../lib/document-runtime/shaping/shaped-font.ts) embeds the font as a CID-keyed TrueType font (Type0, Identity-H) and places every glyph with its own text matrix, exactly where HarfBuzz put it, including on rotated stamps.

Searching and copying need more care, because the glyphs aren't in typed order. Each piece of text gets its own CID: a glyph paired with the letters it should copy as. A CIDToGIDMap turns CIDs into glyphs and a ToUnicode map turns them into letters. Then:

- **Typed order.** A cluster's letters (a letter with its vowel signs and marks, or a conjunct) are handed out over its glyphs in typed order, with each mark kept with its letter. So कि copies as "कि" although ि is drawn first, and glyphs are still drawn left to right.
- **Working around pdf.js.** pdf.js treats any text containing a non-spacing mark (such as ्, ़ or ं) as zero-width, so it would put spaces inside words. Such marks ride on invisible, zero-width CIDs (drawn with the blank space glyph) placed just before or after their glyph.
- **ActualText.** Each run is also marked with its real text (ActualText) for readers that use it.

Tests check, among other things:

- HarfBuzz's reordering and conjuncts.
- That the embedded subset has outlines for every glyph drawn.
- That pdf.js reads back exactly what was typed for hard cases: nukta, reph, conjuncts, Devanagari digits and mixed Latin. Poppler's `pdftotext` gives the same.

## Assets

`scripts/sync-font-assets.mjs` copies the fonts (with the full OFL text) and the two `.wasm` files to `/fonts/noto-devanagari/<version>/` and `/harfbuzz/<version>/`, so nothing is fetched from elsewhere. They are loaded only when text needs them: about 1.1 MB of WebAssembly and 217 KB per font weight, cached by the browser.
