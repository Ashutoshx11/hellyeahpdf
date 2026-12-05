import assert from "node:assert/strict"
import { test } from "node:test"

import { canvasSize, cellRects, cellRadius, COLLAGE_LAYOUTS, fillCells, getLayout, styleInPixels, swapCells } from "../../../features/image-tools/model/collage.ts"
import {
  adjustFilter, adjustPixels, adjustTable, clampCustom, customPreset, enlargement, formatSize, headGuide, lengthToPixels, mmToPixels, mmToPoints,
  PASSPORT_MAX_ENLARGE, PASSPORT_PRESETS, presetMillimetres, presetPixels, readJpegDpi, setJpegDpi, SHEETS, tileSheet,
} from "../../../features/image-tools/model/passport.ts"
import { clampPlacement, CENTERED, COVER_LIMITS, panPlacement, placedRect, zoomPlacement } from "../../../features/image-tools/model/placement.ts"
import {
  backgroundIndex, buildPalette, BW_PALETTE, colorCount, finishSvg, preparePixels, tooSmallMessage, TRACE_DEFAULTS, TRACE_MAX_PIXELS, traceSize, tracerOptions,
} from "../../../features/image-tools/model/trace.ts"

const preset = (id: string) => PASSPORT_PRESETS.find((item) => item.id === id)!

/* --------------------------------------------------------------- passport */

test("passport presets print at their exact size at 300 dpi", () => {
  assert.deepEqual(presetPixels(preset("india")), { width: 413, height: 531 })
  assert.deepEqual(presetPixels(preset("us")), { width: 600, height: 600 })
  assert.deepEqual(presetPixels(preset("uk-eu")), { width: 413, height: 531 })
  assert.deepEqual(presetPixels(preset("canada")), { width: 591, height: 827 })
  assert.deepEqual(presetPixels(preset("china")), { width: 390, height: 567 })
  assert.deepEqual(presetPixels(preset("japan")), { width: 413, height: 531 })
  assert.equal(lengthToPixels(1, "in", 600), 600)
  assert.equal(lengthToPixels(25.4, "mm"), 300)
  assert.deepEqual(presetMillimetres(preset("us")), { width: 50.8, height: 50.8 })
  assert.equal(formatSize(preset("canada")), "50 × 70 mm")
  assert.equal(formatSize(preset("us")), "2 × 2 in")
})

test("a small photo enlarged to fill a passport frame is noticed", () => {
  const frame = presetPixels(preset("india"))
  // 120 × 160 fills 413 × 531 only by being enlarged about 3.4×.
  assert.ok(Math.abs(enlargement({ width: 120, height: 160 }, frame, CENTERED) - 3.44) < 0.01)
  assert.ok(enlargement({ width: 120, height: 160 }, frame, CENTERED) > PASSPORT_MAX_ENLARGE)
  // A phone photo isn't enlarged at zoom 1, and zooming in on its face enlarges it by the zoom.
  assert.ok(enlargement({ width: 3000, height: 4000 }, frame, CENTERED) < 1)
  assert.ok(Math.abs(enlargement({ width: 3000, height: 4000 }, frame, { zoom: 6 }) - 6 * 413 / 3000) < 1e-9)
})

test("custom passport sizes stay within sensible bounds in either unit", () => {
  assert.deepEqual(clampCustom({ width: 2, height: 500, unit: "mm" }), { width: 10, height: 150, unit: "mm" })
  assert.deepEqual(clampCustom({ width: Number.NaN, height: 1.5, unit: "in" }), { width: 0.4, height: 1.5, unit: "in" })
  const custom = customPreset({ width: 40, height: 50, unit: "mm" })
  assert.deepEqual(presetPixels(custom), { width: 472, height: 591 })
  assert.equal(custom.region, "40 mm × 50 mm")
})

test("the head guide sits inside the photo with the eyes between crown and chin", () => {
  for (const item of [...PASSPORT_PRESETS, customPreset({ width: 1.5, height: 2, unit: "in" })]) {
    const guide = headGuide(item)
    assert.ok(guide.crown > 0 && guide.chin < 1 && guide.crown < guide.eyes && guide.eyes < guide.chin, item.id)
    assert.ok(guide.oval.x > 0 && guide.oval.x + guide.oval.width < 1, item.id)
    const head = (guide.chin - guide.crown) * item.height
    assert.ok(head >= item.head[0] - 1e-9 && head <= item.head[1] + 1e-9, `${item.id} head ${head} in range`)
  }
  // US: eyes 1 1/8 to 1 3/8 in from the bottom.
  const us = headGuide(preset("us"))
  const eyesFromBottom = (1 - us.eyes) * 2
  assert.ok(eyesFromBottom >= 1.125 && eyesFromBottom <= 1.375, String(eyesFromBottom))
})

test("print sheets fit as many copies as possible, centred, with cut lines on every edge", () => {
  const india = presetMillimetres(preset("india"))
  const small = tileSheet(SHEETS["4x6"], india)
  assert.equal(small.landscape, true, "4 × 6 turned sideways fits more 35 × 45 photos")
  assert.equal(small.columns * small.rows, 8)
  assert.deepEqual([small.width, small.height], [152.4, 101.6])
  for (const cell of small.cells) {
    assert.ok(cell.x >= 3 - 1e-9 && cell.y >= 3 - 1e-9 && cell.x + cell.width <= small.width - 3 + 1e-9 && cell.y + cell.height <= small.height - 3 + 1e-9)
  }
  const left = small.cells[0].x
  const right = small.width - (small.cells.at(-1)!.x + small.cells.at(-1)!.width)
  assert.ok(Math.abs(left - right) < 1e-9, "centred")
  assert.equal(small.cuts.x.length, small.columns * 2)
  assert.equal(small.cuts.y.length, small.rows * 2)

  const a4 = tileSheet(SHEETS.a4, india)
  assert.equal(a4.landscape, false)
  assert.equal(a4.columns, 5)
  assert.equal(a4.rows, 6)
  assert.equal(a4.cells.length, 30)

  const us = tileSheet(SHEETS["4x6"], presetMillimetres(preset("us")))
  assert.equal(us.cells.length, 2, "two 2 × 2 in photos on 4 × 6 in, after margins")
  assert.equal(tileSheet(SHEETS["4x6"], presetMillimetres(preset("canada"))).cells.length, 2)
  assert.equal(tileSheet({ width: 30, height: 30 }, india).cells.length, 0, "nothing fits")
  assert.equal(mmToPixels(SHEETS["4x6"].width), 1200)
  assert.equal(mmToPixels(SHEETS["4x6"].height), 1800)
  assert.ok(Math.abs(mmToPoints(SHEETS.a4.width) - 595.28) < 0.01)
})

test("brightness and contrast match the CSS filter used for the preview", () => {
  assert.equal(adjustFilter(0, 0), undefined)
  assert.equal(adjustFilter(10, -20), "brightness(1.1) contrast(0.8)")
  const flat = adjustTable(0, 0)
  for (let value = 0; value < 256; value++) assert.equal(flat[value], value)
  const brighter = adjustTable(20, 0)
  assert.equal(brighter[100], 120)
  assert.equal(brighter[250], 255)
  const contrast = adjustTable(0, 50)
  assert.equal(contrast[128], 128)
  assert.ok(contrast[200] > 200 && contrast[50] < 50)
  const pixels = new Uint8ClampedArray([100, 100, 100, 77])
  adjustPixels(pixels, 20, 0)
  assert.deepEqual([...pixels], [120, 120, 120, 77], "alpha untouched")
})

test("JPEGs get 300 dpi in their JFIF header, or a JFIF header when they have none", () => {
  const jfif = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9])
  const set = setJpegDpi(jfif, 300)
  assert.equal(set.length, jfif.length)
  assert.equal(readJpegDpi(set), 300)
  assert.equal(readJpegDpi(jfif), null)
  const bare = new Uint8Array([0xff, 0xd8, 0xff, 0xdb, 0, 2, 0xff, 0xd9])
  const inserted = setJpegDpi(bare, 300)
  assert.equal(inserted.length, bare.length + 18)
  assert.equal(readJpegDpi(inserted), 300)
  assert.deepEqual([...inserted.subarray(20)], [0xff, 0xdb, 0, 2, 0xff, 0xd9])
  assert.throws(() => setJpegDpi(new Uint8Array([1, 2, 3]), 300))
})

/* ------------------------------------------------------------- placement */

test("a photo placed in a frame covers it at zoom 1 and can't leave gaps when it must cover", () => {
  const photo = { width: 4000, height: 3000 }
  const frame = { width: 400, height: 500 }
  const rect = placedRect(photo, frame, CENTERED)
  assert.ok(Math.abs(rect.height - 500) < 1e-9, "the taller side fills")
  assert.ok(rect.x < 0 && Math.abs(rect.x + rect.width / 2 - 200) < 1e-9, "centred")
  // Pan right as far as possible: the photo's left edge stops at the frame's.
  const panned = panPlacement(CENTERED, 10_000, 0, photo, frame, COVER_LIMITS)
  assert.ok(Math.abs(placedRect(photo, frame, panned).x) < 1e-9)
  // Vertically there's nothing to pan at zoom 1.
  assert.equal(panPlacement(CENTERED, 0, 50, photo, frame, COVER_LIMITS).cy, 0.5)
  const zoomed = zoomPlacement(CENTERED, 2, photo, frame, COVER_LIMITS)
  assert.equal(zoomed.zoom, 2)
  assert.equal(zoomPlacement(CENTERED, 0.2, photo, frame, COVER_LIMITS).zoom, 1, "never smaller than cover")
  assert.equal(zoomPlacement(CENTERED, 100, photo, frame, COVER_LIMITS).zoom, 5)
  // Free placement (passport): the photo can shrink and move, so the background shows round it.
  const free = clampPlacement({ zoom: 0.5, cx: 0.9, cy: 0.1 }, photo, frame, { minZoom: 0.3, maxZoom: 4, cover: false })
  assert.deepEqual(free, { zoom: 0.5, cx: 0.9, cy: 0.1 })
  assert.deepEqual(clampPlacement({ zoom: Number.NaN, cx: 2, cy: -1 }, photo, frame, COVER_LIMITS), { zoom: 1, cx: 0.7, cy: 0.5 }, "clamped so the photo still covers")
})

/* ---------------------------------------------------------------- collage */

test("there are collage layouts for every count from 2 to 9, and their cells tile the grid exactly", () => {
  const counts = new Set(COLLAGE_LAYOUTS.map((layout) => layout.cells.length))
  for (let count = 2; count <= 9; count++) assert.ok(counts.has(count), `a layout for ${count}`)
  assert.equal(new Set(COLLAGE_LAYOUTS.map((layout) => layout.id)).size, COLLAGE_LAYOUTS.length)
  for (const layout of COLLAGE_LAYOUTS) {
    const covered = new Array(layout.columns * layout.rows).fill(0)
    for (const [column, row, spanColumns, spanRows] of layout.cells) {
      assert.ok(Number.isInteger(column) && Number.isInteger(spanColumns) && column + spanColumns <= layout.columns && row + spanRows <= layout.rows, layout.id)
      for (let y = row; y < row + spanRows; y++) for (let x = column; x < column + spanColumns; x++) covered[y * layout.columns + x]++
    }
    assert.ok(covered.every((count) => count === 1), `${layout.id} covers every grid square once`)
  }
  assert.ok(COLLAGE_LAYOUTS.some((layout) => layout.cells.some(([, , w, h]) => w !== layout.cells[0][2] || h !== layout.cells[0][3])), "some layouts are uneven")
})

test("collage cells keep equal spacing round the edge and between photos", () => {
  const canvas = canvasSize(1, 1080)
  assert.deepEqual(canvas, { width: 1080, height: 1080 })
  const cells = cellRects(getLayout("2x2"), canvas, 20)
  assert.deepEqual(cells[0], { x: 20, y: 20, width: 510, height: 510 })
  assert.deepEqual(cells[3], { x: 550, y: 550, width: 510, height: 510 })
  const uneven = cellRects(getLayout("1-3-right"), { width: 1600, height: 900 }, 10)
  assert.equal(uneven[0].height, 880, "the big photo spans every row")
  assert.ok(Math.abs(uneven[1].height * 3 + 20 - 880) < 1e-9)
  assert.ok(Math.abs(uneven[1].x - (uneven[0].x + uneven[0].width + 10)) < 1e-9)
  const none = cellRects(getLayout("3x3"), canvas, 0)
  assert.equal(none[8].x + none[8].width, 1080)
  // Absurd spacing still leaves room for every photo.
  for (const cell of cellRects(getLayout("3x3"), canvas, 10_000)) assert.ok(cell.width > 0 && cell.height > 0)
  assert.deepEqual(canvasSize(9 / 16, 1920), { width: 1080, height: 1920 })
  assert.deepEqual(canvasSize(16 / 9, 4096), { width: 4096, height: 2304 })
  assert.deepEqual(canvasSize(210 / 297, 3508), { width: 2480, height: 3508 })
  assert.deepEqual(styleInPixels({ width: 1000, height: 2000 }, { spacing: 2, radius: 5 }), { spacing: 20, radius: 50 })
  assert.equal(cellRadius({ x: 0, y: 0, width: 40, height: 100 }, 50), 20)
})

test("collage cells swap and fill with waiting photos in order", () => {
  assert.deepEqual(swapCells(["a", "b", "c"], 0, 2), ["c", "b", "a"])
  assert.deepEqual(swapCells(["a", "b"], 0, 5), ["a", "b"])
  const make = (photo: string) => ({ photo })
  assert.deepEqual(fillCells([], 3, ["p1", "p2"], make), [{ photo: "p1" }, { photo: "p2" }, null])
  assert.deepEqual(fillCells([{ photo: "p2" }, null], 3, ["p1", "p2", "p3"], make), [{ photo: "p2" }, { photo: "p1" }, { photo: "p3" }])
  assert.deepEqual(fillCells([{ photo: "a" }, { photo: "b" }, { photo: "c" }], 2, ["a", "b", "c"], make), [{ photo: "a" }, { photo: "b" }])
})

/* ------------------------------------------------------------------ trace */

test("tracer options follow the detail, smoothing and palette settings", () => {
  const base = tracerOptions(TRACE_DEFAULTS)
  assert.equal(base.numberofcolors, 8)
  assert.equal(base.layering, 0)
  assert.equal(base.viewbox, true)
  const fine = tracerOptions({ ...TRACE_DEFAULTS, detail: 5 })
  const coarse = tracerOptions({ ...TRACE_DEFAULTS, detail: 1 })
  assert.ok(fine.pathomit < base.pathomit && base.pathomit < coarse.pathomit)
  assert.ok(fine.ltres < coarse.ltres && fine.qtres < coarse.qtres)
  const smooth = tracerOptions({ ...TRACE_DEFAULTS, smoothing: 5 })
  assert.equal(smooth.blurradius, 5)
  assert.equal(smooth.rightangleenhance, false)
  assert.equal(smooth.linefilter, true)
  assert.equal(tracerOptions({ ...TRACE_DEFAULTS, smoothing: 0 }).blurradius, 0)
  assert.equal(tracerOptions({ ...TRACE_DEFAULTS, palette: "bw", colors: 20 }).numberofcolors, 2)
  assert.equal(colorCount({ ...TRACE_DEFAULTS, colors: 99 }), 32)
  assert.equal(colorCount({ ...TRACE_DEFAULTS, colors: 0 }), 2)
  assert.equal(tracerOptions({ ...TRACE_DEFAULTS, detail: 42 }).pathomit, fine.pathomit, "out-of-range values are clamped")
})

test("big images are traced at a capped size and huge ones are refused", () => {
  assert.deepEqual(traceSize({ width: 800, height: 600 }), { width: 800, height: 600, scaled: false })
  const scaled = traceSize({ width: 4000, height: 3000 })!
  assert.equal(scaled.scaled, true)
  assert.ok(scaled.width * scaled.height <= TRACE_MAX_PIXELS)
  assert.ok(Math.abs(scaled.width / scaled.height - 4 / 3) < 0.01)
  assert.equal(traceSize({ width: 20_000, height: 100 }), null)
  assert.equal(traceSize({ width: 12_000, height: 12_000 }), null)
  assert.equal(traceSize({ width: 0, height: 10 }), null)
})

test("images too small to trace are turned down with their size", () => {
  assert.equal(tooSmallMessage({ width: 8, height: 8 }), null)
  assert.equal(tooSmallMessage({ width: 800, height: 600 }), null)
  assert.equal(tooSmallMessage({ width: 1, height: 1 }), "1 × 1 px is too small to trace. Use an image at least 8 px on each side.")
  assert.match(tooSmallMessage({ width: 400, height: 7 })!, /^400 × 7 px is too small/)
})

test("palettes: greys, black and white, and median cut finds small distinct colours", () => {
  const pixels = new Uint8ClampedArray([255, 0, 0, 255, 10, 10, 10, 100])
  preparePixels(pixels, "grayscale")
  assert.deepEqual([...pixels], [54, 54, 54, 255, 10, 10, 10, 100])
  const bw = new Uint8ClampedArray([200, 200, 200, 255, 20, 20, 20, 50])
  preparePixels(bw, "bw")
  assert.deepEqual([...bw], [255, 255, 255, 255, 0, 0, 0, 0])
  assert.equal(BW_PALETTE.length, 2)

  // 990 white pixels and 10 red: a 2-colour palette must find both.
  const image = new Uint8ClampedArray(1000 * 4)
  for (let pixel = 0; pixel < 1000; pixel++) image.set(pixel < 10 ? [220, 20, 30, 255] : [255, 255, 255, 255], pixel * 4)
  const palette = buildPalette(image, 2)
  assert.equal(palette.length, 2)
  assert.ok(palette.some((color) => color.r === 220 && color.g === 20))
  assert.ok(palette.some((color) => color.r === 255 && color.g === 255))
  assert.equal(buildPalette(new Uint8ClampedArray([1, 2, 3, 255]), 4).length, 4, "padded to the count asked for")
})

test("the background is the colour most often on the edge, and the SVG gets a clean header", () => {
  // A 4 × 3 image: index 1 all round the edge, 0 in the middle, inside the tracer's -1 border.
  const indexed = [
    [-1, -1, -1, -1, -1, -1],
    [-1, 1, 1, 1, 1, -1],
    [-1, 1, 0, 0, 1, -1],
    [-1, 1, 1, 1, 1, -1],
    [-1, -1, -1, -1, -1, -1],
  ]
  assert.equal(backgroundIndex(indexed, 2), 1)
  const svg = finishSvg('<svg viewBox="0 0 10 5" version="1.1" xmlns="http://www.w3.org/2000/svg" desc="x" ><path d="M 0 0 L 1 1 Z" /></svg>', { width: 10, height: 5 }, { width: 100, height: 50 })
  assert.ok(svg.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" version="1.1" width="100" height="50" viewBox="0 0 10 5">'))
  assert.ok(svg.endsWith("<path d=\"M 0 0 L 1 1 Z\" /></svg>"))
  assert.ok(!svg.includes("desc="))
  assert.throws(() => finishSvg("nope", { width: 1, height: 1 }, { width: 1, height: 1 }))
})

test("tracing a red square on white gives red and white shapes, and removing the background drops the white", async () => {
  const { traceToSvg } = await import("../../../features/image-tools/lib/trace.ts")
  const make = () => {
    const width = 60
    const height = 40
    const data = new Uint8ClampedArray(width * height * 4)
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const inside = x >= 20 && x < 40 && y >= 10 && y < 30
      data.set(inside ? [220, 20, 30, 255] : [255, 255, 255, 255], (y * width + x) * 4)
    }
    return { width, height, data, source: { width: 600, height: 400 } }
  }
  const stages: number[] = []
  const full = traceToSvg(make(), { ...TRACE_DEFAULTS, colors: 2, smoothing: 0 }, (value) => stages.push(value))
  assert.ok(full.svg.includes('width="600" height="400" viewBox="0 0 60 40"'))
  assert.ok(full.svg.includes('fill="rgb(220,20,30)"'))
  assert.ok(full.svg.includes('fill="rgb(255,255,255)"'))
  assert.equal(full.colors, 2)
  assert.ok(full.paths >= 2)
  assert.equal(full.removed, undefined)
  assert.ok(stages.every((value, index) => index === 0 || value >= stages[index - 1]), "progress only goes forward")

  const cut = traceToSvg(make(), { ...TRACE_DEFAULTS, colors: 2, smoothing: 0, removeBackground: true })
  assert.ok(cut.svg.includes('fill="rgb(220,20,30)"'))
  assert.ok(!cut.svg.includes('fill="rgb(255,255,255)"'))
  assert.equal(cut.removed, "rgb(255, 255, 255)")
  assert.equal(cut.colors, 1)
})
