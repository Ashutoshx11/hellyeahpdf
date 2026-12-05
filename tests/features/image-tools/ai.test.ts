import assert from "node:assert/strict"
import { readFileSync, statSync } from "node:fs"
import { test } from "node:test"

import { addStroke, blendMasked, EMPTY_HISTORY, planInpaint, redoStroke, strokeBounds, toModelMask, undoStroke, type Stroke } from "../../../features/image-tools/model/ai-mask.ts"
import { AI_MODELS, megabytes, ORT_VERSION, RUNTIME_FILES, runtimeFiles } from "../../../features/image-tools/model/ai-models.ts"
import { applyCutout, blurPlane, channel, cropRgba, halve, hasTransparency, ISNET, parseHex, planarBytesToRgba, planarToRgba, resizePlane, rgbaToPlanar, rgbaToPlanarBytes, toBytes } from "../../../features/image-tools/model/ai-pixels.ts"
import { planTiles, sizeLimit, TILE, upscaleLimit, upscaledSize } from "../../../features/image-tools/model/ai-tiling.ts"
import { cutoutFormatAllowed } from "../../../features/image-tools/model/ai-jobs.ts"

/* ---------------------------------------------------------------- tiling */

function coverage(width: number, height: number, tiles: ReturnType<typeof planTiles>) {
  const hits = new Uint8Array(width * height)
  for (const { core } of tiles) for (let y = core.y; y < core.y + core.height; y++) for (let x = core.x; x < core.x + core.width; x++) hits[y * width + x]++
  return hits
}

test("tile cores cover every pixel exactly once, and each read stays inside the image and the tile size", () => {
  for (const [width, height] of [[1, 1], [7, 5], [256, 256], [257, 129], [1000, 750], [4096, 33]]) {
    for (const { tile, overlap } of [TILE.wasm, TILE.webgpu, { tile: 64, overlap: 8 }]) {
      const tiles = planTiles({ width, height }, tile, overlap)
      assert.ok(coverage(width, height, tiles).every((count) => count === 1), `${width}×${height} @ ${tile}`)
      for (const { read, core } of tiles) {
        assert.ok(read.x >= 0 && read.y >= 0 && read.x + read.width <= width && read.y + read.height <= height)
        assert.ok(read.width <= tile && read.height <= tile, "never larger than a tile")
        assert.ok(read.x <= core.x && read.y <= core.y && read.x + read.width >= core.x + core.width && read.y + read.height >= core.y + core.height, "read contains core")
        // Context on every side that isn't the image edge.
        if (core.x > 0) assert.equal(core.x - read.x, overlap)
        if (core.y > 0) assert.equal(core.y - read.y, overlap)
        if (core.x + core.width < width) assert.equal(read.x + read.width - core.x - core.width, overlap)
      }
    }
  }
})

test("tile cores start on multiples of 4, so a ×4 result halves cleanly for ×2", () => {
  const tiles = planTiles({ width: 1001, height: 603 }, 192, 12)
  assert.equal(tiles[1].core.x, 168)
  for (const { core } of tiles) assert.equal(core.x % 4 + core.y % 4, 0)
  assert.throws(() => planTiles({ width: 10, height: 10 }, 20, 10))
})

test("upscale limits: 8192 px a side and 36 megapixels out", () => {
  assert.deepEqual(upscaledSize({ width: 300, height: 200 }, 4), { width: 1200, height: 800 })
  assert.equal(upscaleLimit({ width: 1500, height: 1500 }, 4), null)
  assert.match(upscaleLimit({ width: 2049, height: 100 }, 4)!, /Too large for 4×: the result would be 8196 × 400/)
  assert.match(upscaleLimit({ width: 3000, height: 3000 }, 4)!, /choose 2×/)
  assert.equal(upscaleLimit({ width: 3000, height: 3000 }, 2), null)
  assert.match(upscaleLimit({ width: 4000, height: 3000 }, 2)!, /longest side can be up to about 3464 px/)
  assert.match(upscaleLimit({ width: 4000, height: 3000 }, 2)!, /resize it to 3464 px or less first\.$/)
  // 2× is only suggested when 2× would fit too.
  const both = upscaleLimit({ width: 6000, height: 4000 }, 4)!
  assert.doesNotMatch(both, /2×/)
  assert.match(both, /resize it to \d+ px or less first\.$/)
  assert.equal(sizeLimit({ width: 6000, height: 4000 }), null)
  assert.match(sizeLimit({ width: 9000, height: 6000 })!, /54 megapixels; the limit is 40/)
})

/* -------------------------------------------------------- tensor layout */

test("RGBA becomes planar NCHW, normalised per channel, and comes back unchanged", () => {
  // Two pixels: red-ish and blue-ish.
  const rgba = new Uint8ClampedArray([255, 0, 51, 255, 0, 102, 255, 128])
  const unit = rgbaToPlanar(rgba, 2, 1)
  assert.deepEqual([...unit].map((value) => +value.toFixed(3)), [1, 0, 0, 0.4, 0.2, 1])
  const isnet = rgbaToPlanar(rgba, 2, 1, ISNET)
  assert.deepEqual([...isnet].map((value) => +value.toFixed(3)), [0.5, -0.5, -0.5, -0.1, -0.3, 0.5])
  assert.deepEqual([...planarToRgba(unit, 2, 1)], [255, 0, 51, 255, 0, 102, 255, 255], "alpha defaults to opaque")
  assert.deepEqual([...planarToRgba(unit, 2, 1, new Uint8Array([10, 20]))].filter((_, index) => index % 4 === 3), [10, 20])
  assert.throws(() => planarToRgba(new Float32Array(5), 2, 1))
})

test("model output is clamped and rounded into bytes", () => {
  const out = planarToRgba(new Float32Array([-0.2, 1.3, 0.5, 0.4999, 0.002, 0.998]), 2, 1)
  assert.deepEqual([...out], [0, 128, 1, 255, 255, 127, 254, 255])
})

test("uint8 planar round trip for MI-GAN", () => {
  const rgba = new Uint8ClampedArray([1, 2, 3, 9, 4, 5, 6, 9, 7, 8, 9, 9])
  const planar = rgbaToPlanarBytes(rgba, 3, 1)
  assert.deepEqual([...planar], [1, 4, 7, 2, 5, 8, 3, 6, 9])
  assert.deepEqual([...planarBytesToRgba(planar, 3, 1)], [1, 2, 3, 255, 4, 5, 6, 255, 7, 8, 9, 255])
  assert.deepEqual([...channel(rgba, 3)], [9, 9, 9])
  assert.equal(hasTransparency(rgba), true)
  assert.equal(hasTransparency(planarBytesToRgba(planar, 3, 1)), false)
})

test("bilinear resize keeps constants constant and maps corners to corners", () => {
  const flat = resizePlane(new Float32Array(16).fill(0.25), 4, 4, 7, 3)
  assert.ok(flat.every((value) => Math.abs(value - 0.25) < 1e-6))
  // A 2×1 ramp (0, 1) doubled: ends stay at the ends, the middle blends.
  assert.deepEqual([...resizePlane([0, 1], 2, 1, 4, 1)], [0, 0.25, 0.75, 1])
  assert.deepEqual([...toBytes(resizePlane([0, 1], 2, 1, 1, 1))], [128])
  // The 1024² mask back to a photo's shape.
  assert.equal(resizePlane(new Float32Array(1024 * 1024), 1024, 1024, 300, 200).length, 60_000)
  // Straight into bytes: scaled, rounded and clamped, at a quarter of the memory.
  const bytes = resizePlane([0, 0.5, 1.2], 3, 1, 3, 1, 255, new Uint8ClampedArray(3))
  assert.ok(bytes instanceof Uint8ClampedArray)
  assert.deepEqual([...bytes], [0, 128, 255])
})

test("feathering softens an edge without moving it or darkening the borders", () => {
  const width = 21
  const plane = new Uint8Array(width * 5)
  for (let y = 0; y < 5; y++) for (let x = 0; x < width; x++) plane[y * width + x] = x < 10 ? 255 : 0
  const soft = blurPlane(plane, width, 5, 3)
  const row = [...soft.subarray(2 * width, 3 * width)]
  assert.equal(row[0], 255, "far side untouched; edges aren't pulled toward black")
  assert.equal(row[20], 0)
  assert.ok(row[9] < 255 && row[9] > 128 && row[10] < 128 && row[10] > 0, `soft edge: ${row.slice(6, 14)}`)
  for (let x = 1; x < width; x++) assert.ok(row[x] <= row[x - 1], "still monotonic")
  assert.deepEqual(blurPlane(plane, width, 5, 0), plane, "radius 0 is a copy")
})

test("cut-outs: transparent keeps colour and multiplies alpha; a background colour flattens", () => {
  const pixels = () => new Uint8ClampedArray([200, 100, 50, 255, 200, 100, 50, 128])
  const alpha = new Uint8Array([255, 0])
  assert.deepEqual([...applyCutout(pixels(), alpha, null)], [200, 100, 50, 255, 200, 100, 50, 0])
  assert.deepEqual([...applyCutout(pixels(), new Uint8Array([128, 255]), null)].filter((_, index) => index % 4 === 3), [128, 128])
  assert.deepEqual([...applyCutout(pixels(), alpha, [255, 255, 255])], [200, 100, 50, 255, 255, 255, 255, 255])
  assert.deepEqual(parseHex("#FF8000"), [255, 128, 0])
  assert.equal(parseHex("red"), null)
  assert.equal(cutoutFormatAllowed("jpeg", null), false)
  assert.equal(cutoutFormatAllowed("jpeg", "#ffffff"), true)
  assert.equal(cutoutFormatAllowed("png", null), true)
})

test("halving averages 2 × 2 blocks; cropping copies rows", () => {
  const rgba = new Uint8ClampedArray([0, 0, 0, 255, 4, 8, 12, 255, 8, 16, 24, 255, 12, 24, 36, 255])
  assert.deepEqual([...halve(rgba, 2, 2)], [6, 12, 18, 255])
  assert.throws(() => halve(rgba, 1, 4))
  const four = new Uint8ClampedArray(4 * 3 * 4).map((_, index) => index)
  assert.deepEqual([...cropRgba(four, 4, { x: 1, y: 1, width: 2, height: 1 })], [20, 21, 22, 23, 24, 25, 26, 27])
})

/* ------------------------------------------------------- inpaint masks */

const stroke = (radius: number, ...points: [number, number][]): Stroke => ({ radius, points })

test("stroke bounds include the brush radius and are clamped to the image", () => {
  assert.deepEqual(strokeBounds([stroke(10, [50, 60], [80, 65])], { width: 200, height: 100 }), { x: 40, y: 50, width: 50, height: 25 })
  assert.deepEqual(strokeBounds([stroke(10, [5, 95])], { width: 200, height: 100 }), { x: 0, y: 85, width: 15, height: 15 })
  assert.equal(strokeBounds([], { width: 10, height: 10 }), null)
  assert.equal(strokeBounds([stroke(5, [-50, -50])], { width: 10, height: 10 }), null, "painted entirely outside")
})

test("the inpaint crop adds context, stays in the image, and shrinks big areas for the model", () => {
  const photo = { width: 4000, height: 3000 }
  const small = planInpaint({ x: 1000, y: 1000, width: 40, height: 20 }, photo)
  assert.deepEqual(small, { crop: { x: 952, y: 952, width: 136, height: 116 }, scale: 1, width: 136, height: 116 }, "at least 48 px each side, never enlarged")
  const corner = planInpaint({ x: 0, y: 2900, width: 100, height: 100 }, photo)
  assert.deepEqual(corner.crop, { x: 0, y: 2850, width: 150, height: 150 })
  const big = planInpaint({ x: 1000, y: 500, width: 1600, height: 1200 }, photo)
  assert.deepEqual(big.crop, { x: 200, y: 0, width: 3200, height: 2500 })
  assert.equal(big.scale, 1024 / 3200)
  assert.deepEqual([big.width, big.height], [1024, 800])
})

test("mask polarity, undo/redo and blending", () => {
  assert.deepEqual([...toModelMask(new Uint8Array([0, 1, 255]))], [255, 0, 0])
  let history = addStroke(addStroke(EMPTY_HISTORY, stroke(4, [1, 1])), stroke(6, [2, 2]))
  history = undoStroke(history)
  assert.deepEqual(history.strokes.map((item) => item.radius), [4])
  history = redoStroke(history)
  assert.deepEqual(history.strokes.map((item) => item.radius), [4, 6])
  assert.equal(redoStroke(history), history, "nothing to redo")
  history = addStroke(undoStroke(history), stroke(8, [3, 3]))
  assert.deepEqual([history.strokes.length, history.undone.length], [2, 0], "a new stroke clears redo")
  assert.equal(undoStroke(EMPTY_HISTORY), EMPTY_HISTORY)

  const base = new Uint8ClampedArray([10, 10, 10, 255, 10, 10, 10, 255, 10, 10, 10, 255])
  const filled = new Uint8ClampedArray([200, 200, 200, 255, 200, 200, 200, 255, 200, 200, 200, 255])
  assert.deepEqual([...blendMasked(base, filled, new Uint8Array([0, 255, 128]))], [10, 10, 10, 255, 200, 200, 200, 255, 105, 105, 105, 255])
})

/* ---------------------------------------------------------- the models */

test("every model is pinned to a commit and a checksum, with a permissive licence", () => {
  for (const model of Object.values(AI_MODELS)) {
    assert.match(model.url, /^https:\/\/huggingface\.co\/[\w.-]+\/[\w.-]+\/resolve\/[0-9a-f]{40}\//, model.name)
    assert.match(model.sha256!, /^[0-9a-f]{64}$/)
    assert.ok(["MIT", "Apache-2.0", "BSD-3-Clause"].includes(model.license), model.name)
    assert.ok(model.url.startsWith(model.source), "the file is from the listed source")
  }
  assert.equal(megabytes(88_152_708), "88 MB")
  assert.equal(megabytes(4_866_420), "4.9 MB")
})

test("the runtime matches the installed onnxruntime-web, file for file", () => {
  const ortPackage = JSON.parse(readFileSync(new URL("../../../node_modules/onnxruntime-web/package.json", import.meta.url), "utf8"))
  assert.equal(ortPackage.version, ORT_VERSION)
  const ours = JSON.parse(readFileSync(new URL("../../../package.json", import.meta.url), "utf8"))
  assert.equal(ours.dependencies["onnxruntime-web"], ORT_VERSION, "pinned exactly, so the copied files match")
  for (const files of Object.values(RUNTIME_FILES)) {
    for (const [name, bytes] of Object.values(files)) {
      assert.equal(statSync(new URL(`../../../node_modules/onnxruntime-web/dist/${name}`, import.meta.url)).size, bytes, name)
    }
  }
  assert.equal(runtimeFiles("wasm", "https://x.test").wasm.url, `https://x.test/onnxruntime/${ORT_VERSION}/ort-wasm-simd-threaded.wasm`)
})
