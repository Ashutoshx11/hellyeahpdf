# LaTeX engine files

`npm run assets:latex` (run by predev and prebuild) builds `public/latex/<version>/` from the pinned
[texlyre-busytex](https://github.com/TeXlyre/texlyre-busytex) release:

1. Downloads `busytex-assets.tar.gz` once (about 500 MB), checks its SHA-256 and keeps it in
   `node_modules/.cache/hellyeah-latex/`. CI caches that folder.
2. Copies the engine (`busytex.js`, `busytex_pipeline.js`, `busytex_worker.js`) unmodified and gzips `busytex.wasm`.
3. Reads the release's `texlive-extra` package (326 MB, LZ4-compressed by Emscripten's file packager, decoded by
   `emscripten-package.mjs`), keeps only the files listed in `bundle.txt`, rebuilds kpathsea's `ls-R` indexes, and
   writes them as one gzipped data file (about 28 MB) with a small loader the worker preloads.

## What `bundle.txt` holds

The packages, classes and fonts that a test set of 189 small documents needed: mostly one document per popular
package (amsmath, TikZ, pgfplots, hyperref, geometry, enumitem, titlesec, fontawesome5, listings, BibTeX and so on),
plus moderncv resumes, letters, beamer slides, KOMA-Script, memoir and exam. Each of the 160 that compile against the
full `texlive-extra` set also compiles against this subset. The rest need packages that set doesn't have.

## Adding a package

1. Find its folders in the full set, for example `texmf-dist/tex/latex/<package>/`, plus any fonts it loads under
   `texmf-dist/fonts/`. Only packages in the release's `texlive-extra` set can be added.
2. Add them to `bundle.txt` (a line ending in `/` takes the whole folder) and bump `BUNDLE` in
   `scripts/sync-latex-assets.mjs`, so browsers fetch the new data file instead of a cached one.
3. Run `npm run assets:latex`, then compile a document that uses the package in the LaTeX Editor.
   A missing file shows up as `! LaTeX Error: File '<name>' not found` in the error list.
