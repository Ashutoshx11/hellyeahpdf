# Compression to a size target

Compress PDF can aim for a size ("Target size"), and GST filing prep shrinks each part only as far as the portal limit needs ("Fit limit", the default). Both use the same engine in [pdf-lib-compress.ts](../lib/document-runtime/engines/pdf-lib-compress.ts).

## How it works

1. `LADDER` lists every lossy image setting, best to worst: quality 85% at most 3500 px on the long side, then 75%/2500, 60%/2000 and 50%/1500. Balanced and Strong are rungs of the same ladder, so there is one list to tune.
2. `measureImages` decodes each photo or scan once and encodes it at every rung. A rung is kept only if it saves at least 10% on the original and is smaller than the rung before, so file size never grows as you go down the ladder. Images we can't decode exactly stay as they are, as with Balanced and Strong.
3. `fitToBytes` saves the file as it is first. If that already fits, nothing changes. Otherwise it tries the last rung; if even that is too big, it returns that smallest readable file and says the target wasn't met. Otherwise it binary searches the ladder with real saves and keeps the mildest rung that fits.

The search measures the saved PDF, not an estimate, so text, fonts and drawings are counted too. They are never changed, which is why some targets can't be reached.

For filing, Fit limit first checks whether the whole file is already within the limit. If not, it plans the split with every image at the last rung, so there are as few parts as possible, then gives each part the mildest rung that still fits. A single page that is over the limit even at the last rung is named in the result, with advice to rescan it.

## Why the ladder stops at 50% / 1500 px

`scripts/compression-benchmark.ts` draws an A4 invoice page as a scanner would save it (slight blur, grain and skew, JPEG 92%), encodes it at each setting in Chrome (the same encoder the worker uses) and reads it back with Tesseract. Run it with:

```bash
PLAYWRIGHT_CHROMIUM_EXECUTABLE="/path/to/chrome" node --experimental-strip-types scripts/compression-benchmark.ts
```

It reads the ladder from the engine, then two settings below it.

| Scan | Setting | Bytes | Of original | Words read | Numbers read |
| --- | --- | ---: | ---: | ---: | ---: |
| 300 dpi, 10 pt | scanner original (JPEG 92%) | 1,832,611 | 100% | 100% | 100% |
| 300 dpi, 10 pt | 50%, 1500 px | 36,160 | 2% | 100% | 100% |
| 300 dpi, 10 pt | 45%, 1240 px | 25,204 | 1% | 99% | 94% |
| 300 dpi, 10 pt | 40%, 1000 px | 17,073 | 1% | 88% | 83% |
| 300 dpi, 8 pt | scanner original (JPEG 92%) | 1,802,367 | 100% | 99% | 94% |
| 300 dpi, 8 pt | 50%, 1500 px | 28,192 | 2% | 97% | 94% |
| 300 dpi, 8 pt | 45%, 1240 px | 19,925 | 1% | 87% | 83% |
| 300 dpi, 8 pt | 40%, 1000 px | 13,001 | 1% | 64% | 61% |
| 200 dpi, 8 pt | scanner original (JPEG 92%) | 812,681 | 100% | 99% | 94% |
| 200 dpi, 8 pt | 50%, 1500 px | 31,174 | 4% | 97% | 94% |
| 200 dpi, 8 pt | 45%, 1240 px | 21,397 | 3% | 93% | 83% |
| 200 dpi, 8 pt | 40%, 1000 px | 13,115 | 2% | 49% | 56% |

At 50% / 1500 px, OCR reads as much as it does on the original. One step lower, 8 pt figures such as amounts and GSTINs start to go wrong, and that is the text a filing reviewer needs. The full table, every rung included, is what the script prints.

These are drawn pages, not real scans. Real scans with faint stamps or handwriting may need a higher floor; if so, change the last rung and rerun the script.

## Tests

- `tests/document-runtime/compress.test.ts` covers the ladder (sizes never grow, `apply` can run in any order, failed decodes, no upscaling), `fitToBytes`, and reachable and impossible targets.
- `tests/document-runtime/filing.test.ts` covers Fit limit: a file that already fits, the fewest parts, a page that can't fit, and browsers without an image encoder.
- `tests/browser/compress.spec.ts` and `tests/browser/gst-filing-worker.spec.ts` run both in Chrome on generated scans and check the downloaded sizes.
