import assert from "node:assert/strict"
import { test } from "node:test"

import { formatBytes, gifNote, isGif, keepFormat, outputName, sizeChange, sniffFormat, stemOf, uniqueNames } from "../../../features/image-tools/model/formats.ts"
import { canvasLimitError, centeredCrop, clampRect, moveRect, planResize, resizeRect, toPixels, toRelative } from "../../../features/image-tools/model/geometry.ts"
import { outputFormatFor, planJob, suffixFor } from "../../../features/image-tools/model/jobs.ts"

const photo = { width: 4000, height: 3000 }
const out = (plan: { width: number; height: number }) => [plan.width, plan.height]

test("resize by percentage, and never larger unless enlarging is allowed", () => {
  assert.deepEqual(out(planResize(photo, { mode: "percent", percent: 50, allowUpscale: false })), [2000, 1500])
  assert.deepEqual(out(planResize(photo, { mode: "percent", percent: 200, allowUpscale: false })), [4000, 3000])
  assert.deepEqual(out(planResize(photo, { mode: "percent", percent: 200, allowUpscale: true })), [8000, 6000])
  assert.deepEqual(out(planResize({ width: 3, height: 3 }, { mode: "percent", percent: 1, allowUpscale: false })), [1, 1], "at least 1 px")
})

test("resize by the longest side works for portrait and landscape", () => {
  assert.deepEqual(out(planResize(photo, { mode: "longest", size: 1920, allowUpscale: false })), [1920, 1440])
  assert.deepEqual(out(planResize({ width: 3000, height: 4000 }, { mode: "longest", size: 1000, allowUpscale: false })), [750, 1000])
  assert.deepEqual(out(planResize({ width: 800, height: 600 }, { mode: "longest", size: 1920, allowUpscale: false })), [800, 600])
  assert.deepEqual(out(planResize({ width: 800, height: 600 }, { mode: "longest", size: 1600, allowUpscale: true })), [1600, 1200])
})

test("resize to a width and height: fit inside, fill and crop, or exact", () => {
  const box = { width: 1000, height: 1000 }
  assert.deepEqual(out(planResize(photo, { mode: "exact", ...box, fit: "inside", allowUpscale: false })), [1000, 750])
  const fill = planResize(photo, { mode: "exact", ...box, fit: "fill", allowUpscale: false })
  assert.deepEqual(out(fill), [1000, 1000])
  assert.deepEqual(fill.source, { x: 500, y: 0, width: 3000, height: 3000 }, "the middle square")
  assert.deepEqual(out(planResize(photo, { mode: "exact", ...box, fit: "stretch", allowUpscale: false })), [1000, 1000])
  // One side left empty follows the image's shape.
  assert.deepEqual(out(planResize(photo, { mode: "exact", width: 400, fit: "stretch", allowUpscale: false })), [400, 300])
  assert.deepEqual(out(planResize(photo, { mode: "exact", height: 300, fit: "inside", allowUpscale: false })), [400, 300])
  assert.deepEqual(out(planResize(photo, { mode: "exact", fit: "inside", allowUpscale: false })), [4000, 3000])
})

test("a small image isn't enlarged to fill a bigger box; it keeps the box's shape instead", () => {
  const small = { width: 800, height: 600 }
  assert.deepEqual(out(planResize(small, { mode: "exact", width: 2000, height: 1000, fit: "inside", allowUpscale: false })), [800, 600])
  const fill = planResize(small, { mode: "exact", width: 1000, height: 1000, fit: "fill", allowUpscale: false })
  assert.deepEqual(out(fill), [600, 600])
  assert.deepEqual(out(planResize(small, { mode: "exact", width: 1000, height: 1000, fit: "fill", allowUpscale: true })), [1000, 1000])
  assert.deepEqual(out(planResize(small, { mode: "exact", width: 1000, height: 300, fit: "stretch", allowUpscale: false })), [800, 300])
})

test("centred crops are the largest box of that shape", () => {
  assert.deepEqual(centeredCrop(photo, 1), { x: 500, y: 0, width: 3000, height: 3000 })
  assert.deepEqual(centeredCrop(photo, 16 / 9), { x: 0, y: 375, width: 4000, height: 2250 })
  assert.deepEqual(centeredCrop(photo, 9 / 16), { x: 1156, y: 0, width: 1688, height: 3000 })
  assert.deepEqual(centeredCrop(photo, null), { x: 0, y: 0, width: 4000, height: 3000 })
  assert.deepEqual(centeredCrop({ width: 1, height: 1 }, 16 / 9), { x: 0, y: 0, width: 1, height: 1 })
})

test("crop boxes survive the trip through fractions and stay inside the image", () => {
  const box = { x: 100, y: 200, width: 1000, height: 800 }
  assert.deepEqual(toPixels(toRelative(box, photo), photo), box)
  assert.deepEqual(toPixels({ x: 0.9, y: 0.9, width: 0.5, height: 0.5 }, photo), { x: 3600, y: 2700, width: 400, height: 300 })
  assert.deepEqual(clampRect({ x: -50, y: 2900, width: 500, height: 500 }, photo), { x: 0, y: 2500, width: 500, height: 500 })
})

test("moving a crop box stops at the edges", () => {
  const box = { x: 100, y: 100, width: 1000, height: 1000 }
  assert.deepEqual(moveRect(box, -500, 50, photo), { x: 0, y: 150, width: 1000, height: 1000 })
  assert.deepEqual(moveRect(box, 5000, 5000, photo), { x: 3000, y: 2000, width: 1000, height: 1000 })
})

test("resizing a crop box from a corner keeps the opposite corner, its shape and its minimum size", () => {
  const box = { x: 1000, y: 1000, width: 1000, height: 1000 }
  assert.deepEqual(resizeRect(box, "se", 200, 0, photo, null), { x: 1000, y: 1000, width: 1200, height: 1000 })
  assert.deepEqual(resizeRect(box, "nw", -200, -100, photo, null), { x: 800, y: 900, width: 1200, height: 1100 })
  assert.deepEqual(resizeRect(box, "se", 500, 0, photo, 1), { x: 1000, y: 1000, width: 1500, height: 1500 })
  // Growing past the image's edge stops there, still square.
  const big = resizeRect(box, "se", 9000, 9000, photo, 1)
  assert.equal(big.width, big.height)
  assert.ok(big.y + big.height <= photo.height && big.x + big.width <= photo.width)
  assert.deepEqual(resizeRect(box, "ne", -5000, 0, photo, null, 16), { x: 1000, y: 1000, width: 16, height: 1000 })
  const wide = resizeRect(box, "sw", -300, 0, photo, 16 / 9)
  assert.ok(Math.abs(wide.width / wide.height - 16 / 9) < 1e-9)
  assert.equal(wide.x + wide.width, 2000, "the right edge stays put")
})

test("canvas limits are explained before the browser fails", () => {
  assert.equal(canvasLimitError({ width: 8000, height: 6000 }), null)
  assert.match(canvasLimitError({ width: 40000, height: 100 })!, /larger than a browser/)
  assert.match(canvasLimitError({ width: 20000, height: 20000 })!, /larger than a browser/)
})

test("a GIF in the list gets a note that it's saved as a still image", () => {
  assert.equal(isGif({ name: "dance.gif", type: "" }), true)
  assert.equal(isGif({ name: "dance", type: "image/gif" }), true)
  assert.equal(isGif({ name: "photo.png", type: "image/png" }), false)
  assert.equal(gifNote("keep"), "GIFs are saved as a still PNG of their first frame; animation isn’t kept.")
  assert.match(gifNote("webp"), /still WebP/)
})

test("formats are read from the bytes, not the name", () => {
  const bytes = (...values: (number | string)[]) => new Uint8Array(values.flatMap((value) => (typeof value === "string" ? [...value].map((char) => char.charCodeAt(0)) : [value])))
  assert.equal(sniffFormat(bytes(0xff, 0xd8, 0xff, 0xe0)), "jpeg")
  assert.equal(sniffFormat(bytes(0x89, "PNG\r\n", 0x1a, "\n")), "png")
  assert.equal(sniffFormat(bytes("RIFF", 0, 0, 0, 0, "WEBPVP8 ")), "webp")
  assert.equal(sniffFormat(bytes("GIF89a")), "gif")
  assert.equal(sniffFormat(bytes("BM", 0, 0)), "bmp")
  assert.equal(sniffFormat(bytes(0, 0, 0, 0x1c, "ftypavif", 0, 0, 0, 0, "mif1miaf")), "avif")
  assert.equal(sniffFormat(bytes(0, 0, 0, 0x18, "ftypheic", 0, 0, 0, 0, "mif1heic")), "heic")
  assert.equal(sniffFormat(bytes(0, 0, 0, 0x18, "ftypmif1", 0, 0, 0, 0, "mif1heic")), "heic")
  assert.equal(sniffFormat(bytes("<?xml version='1.0'?><svg xmlns='x'>")), "svg")
  assert.equal(sniffFormat(bytes("hello")), "unknown")
})

test("keeping the format falls back to one the browser can save", () => {
  const all = new Set(["jpeg", "png", "webp", "avif"] as const)
  const basic = new Set(["jpeg", "png"] as const)
  assert.equal(keepFormat("webp", all), "webp")
  assert.equal(keepFormat("webp", basic), "png")
  assert.equal(keepFormat("avif", basic), "png")
  assert.equal(keepFormat("gif", all), "png")
  assert.equal(keepFormat("bmp", all), "png")
  assert.equal(keepFormat("jpeg", basic), "jpeg")
  assert.equal(keepFormat("heic", all), "jpeg")
})

test("output names say what happened and keep names apart in a ZIP", () => {
  assert.equal(stemOf("Holiday.photo.JPG"), "Holiday.photo")
  assert.equal(stemOf(".jpg"), ".jpg")
  assert.equal(outputName("IMG_001.JPG", "compressed", "webp"), "IMG_001-compressed.webp")
  assert.equal(outputName("scan.png", "resized", "jpeg"), "scan-resized.jpg")
  assert.equal(outputName("logo.png", "", "jpeg"), "logo.jpg")
  assert.deepEqual(uniqueNames(["a.jpg", "A.jpg", "a.jpg", "b.png", "a (2).jpg"]), ["a.jpg", "A (2).jpg", "a (3).jpg", "b.png", "a (2) (2).jpg"])
  assert.equal(suffixFor("convert", "png", "jpeg"), "")
  assert.equal(suffixFor("convert", "jpeg", "jpeg"), "converted")
  assert.equal(suffixFor("strip", "jpeg", "jpeg"), "clean")
  assert.equal(suffixFor("crop", "png", "png"), "cropped")
})

test("sizes read naturally", () => {
  assert.equal(formatBytes(512), "512 B")
  assert.equal(formatBytes(150 * 1024), "150 KB")
  assert.equal(formatBytes(2.5 * 1024 * 1024), "2.5 MB")
  assert.equal(sizeChange(1000, 400), "−60%")
  assert.equal(sizeChange(1000, 1100), "+10%")
})

test("jobs pick their output format and the part of the image to draw", () => {
  const all = new Set(["jpeg", "png", "webp"] as const)
  assert.equal(outputFormatFor({ kind: "compress", quality: 0.8, format: "keep" }, "png", all), "png")
  assert.equal(outputFormatFor({ kind: "compress", quality: 0.8, format: "webp" }, "jpeg", all), "webp")
  assert.equal(outputFormatFor({ kind: "convert", format: "jpeg", quality: 0.9, background: "#fff" }, "png", all), "jpeg")
  assert.equal(outputFormatFor({ kind: "strip" }, "gif", all), "png")
  const crop = planJob({ kind: "crop", crop: { aspect: 1 }, format: "keep", quality: 0.9 }, photo)
  assert.deepEqual(crop, { source: { x: 500, y: 0, width: 3000, height: 3000 }, width: 3000, height: 3000 })
  const placed = planJob({ kind: "crop", crop: { aspect: 1, box: { x: 0, y: 0, width: 0.25, height: 0.5 } }, format: "keep", quality: 0.9 }, photo)
  assert.deepEqual(placed, { source: { x: 0, y: 0, width: 1000, height: 1500 }, width: 1000, height: 1500 })
  assert.deepEqual(out(planJob({ kind: "compress", quality: 0.8, format: "keep" }, photo)), [4000, 3000])
})
