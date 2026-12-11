# LaTeX engine files

`npm run assets:latex` (run by predev and prebuild) builds `public/latex/<version>/` from the pinned
[texlyre-busytex](https://github.com/TeXlyre/texlyre-busytex) release. Downloads are kept in
`node_modules/.cache/hellyeah-latex/`, which CI caches, so a machine fetches them once.

1. **Engine.** `busytex-assets.tar.gz` (about 500 MB, SHA-256 pinned). Its engine files and Biber are copied
   unmodified; `busytex.wasm` is gzipped.
2. **Preloaded TeX files** (`texlive-hellyeah-<n>`, about 28 MB gzipped). The files `bundle.txt` lists, read from
   the release's `texlive-extra` package (LZ4-compressed by Emscripten's file packager, decoded by
   `emscripten-package.mjs`), with kpathsea's `ls-R` indexes rebuilt for them and written as one data file that the
   worker preloads.
3. **XeLaTeX** (`texlive-hellyeah-xetex-<n>`, about 27 MB gzipped). The XeLaTeX format, ICU's data and the OpenType
   fonts in `XETEX_FILES`, loaded only by the XeLaTeX engine. XeTeX finds fonts on disk, not through the on-demand
   files below.
4. **Everything else, on demand** (`tl/`). Every other file of `texlive-extra`, one per name, plus the packages in
   `extra-packages.json`. When TeX asks for a file the preloaded set doesn't have, kpathsea requests
   `tl/<format>/<name>` from this site (next.config.ts rewrites it to `tl/<name>`; font metrics and `\input` without
   `.tex` have their own copies under `tl/3/` and `tl/26/`).

## What `bundle.txt` holds

The packages, classes and fonts that a test set of 189 small documents needed: mostly one document per popular
package (amsmath, TikZ, pgfplots, hyperref, geometry, enumitem, titlesec, fontawesome5, listings, BibTeX and so on),
plus moderncv resumes, letters, beamer slides, KOMA-Script, memoir and exam. Anything else still works, a little
slower the first time, from `tl/`. Moving a package here only saves those requests.

## `extra-packages.json`

Popular packages `texlive-extra` doesn't have, from the frozen TeX Live 2025 archive (stable URLs on several
mirrors, each archive checked against TeX Live's own sha512). Only packages with no file in `texlive-extra` belong
here, so versions never mix. Font packages list their `maps`, which are added to `pdftex.map` as updmap would.
Fonts that exist only as METAFONT sources (bbm, for one) can't be used: the engine can't run METAFONT.

To add one, look it up in TeX Live 2025's `texlive.tlpdb` (`tlnet-final/tlpkg/`) and copy its revision, licence,
`containerchecksum` (as `sha512`) and any `addMap`/`addMixedMap` names. Then run `npm run assets:latex` and compile
a document that uses it.

After changing `bundle.txt`, `XETEX_FILES` or how the bundles are built, bump `BUNDLE` or `XETEX_BUNDLE` in
`scripts/sync-latex-assets.mjs` (and in `lib/document-runtime/convert/latex.ts`): files under `/latex/<version>/` are
cached for a year.
