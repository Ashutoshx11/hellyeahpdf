import assert from "node:assert/strict"
import { test } from "node:test"

import {
  applyAdjust, describeTurn, FILTER_PRESETS, isNoAdjust, markCentres, markFontSize, markLogoSize, matchingPreset, NO_ADJUST, turnBy, turnedSize, watermarkProblem,
  WATERMARK_DEFAULTS,
} from "../../../features/image-tools/model/effects.ts"
import { planJob, suffixFor } from "../../../features/image-tools/model/jobs.ts"

const photo = { width: 4000, height: 3000 }

test("rotate: quarter turns wrap round and swap the sides; flips keep the size", () => {
  assert.equal(turnBy(0, -90), 270)
  assert.equal(turnBy(270, 90), 0)
  assert.equal(turnBy(90, 90), 180)
  assert.deepEqual(turnedSize(photo, 90), { width: 3000, height: 4000 })
  assert.deepEqual(turnedSize(photo, 180), photo)
  const plan = planJob({ kind: "rotate", turn: { turn: 270, flipH: true, flipV: false }, format: "keep", quality: 0.9 }, photo)
  assert.deepEqual([plan.width, plan.height], [3000, 4000])
  assert.deepEqual(plan.source, { x: 0, y: 0, ...photo }, "the whole picture is drawn")
  assert.equal(describeTurn({ turn: 90, flipH: true, flipV: false }), "Turned 90° right, flipped left to right.")
  assert.match(describeTurn({ turn: 0, flipH: false, flipV: false }), /^Upright/)
  assert.equal(suffixFor("rotate", "jpeg", "jpeg"), "rotated")
})

test("watermark: a corner mark sits a margin in from the edges; centre is the middle", () => {
  const mark = { width: 400, height: 100 }
  const margin = 3000 * 0.03
  assert.deepEqual(markCentres(photo, mark, "bottom-right"), [{ x: 4000 - margin - 200, y: 3000 - margin - 50 }])
  assert.deepEqual(markCentres(photo, mark, "top-left"), [{ x: margin + 200, y: margin + 50 }])
  assert.deepEqual(markCentres(photo, mark, "center"), [{ x: 2000, y: 1500 }])
  assert.deepEqual(markCentres(photo, mark, "top"), [{ x: 2000, y: margin + 50 }])
  assert.deepEqual(markCentres(photo, mark, "right"), [{ x: 4000 - margin - 200, y: 1500 }])
})

test("watermark: tiling covers the whole picture, and copies never touch, flat or at a slant", () => {
  const mark = { width: 300, height: 60 }
  for (const angle of [0, 30, -45, 90]) {
    const centres = markCentres(photo, mark, "tile", angle)
    assert.ok(centres.length >= 20, `${angle}°: ${centres.length} copies`)
    const radians = (angle * Math.PI) / 180
    // In the mark's own frame (u along the text, v across it), two copies overlap only if both gaps are small.
    for (const [index, a] of centres.entries()) {
      for (const b of centres.slice(index + 1)) {
        const dx = b.x - a.x, dy = b.y - a.y
        const u = Math.abs(dx * Math.cos(radians) - dy * Math.sin(radians))
        const v = Math.abs(dx * Math.sin(radians) + dy * Math.cos(radians))
        assert.ok(u >= mark.width - 2 || v >= mark.height - 2, `${angle}°: copies at ${JSON.stringify(a)} and ${JSON.stringify(b)} overlap`)
      }
    }
    // Every part of the picture has a copy nearby.
    for (let y = 0; y <= 3000; y += 500) {
      for (let x = 0; x <= 4000; x += 500) {
        const nearest = Math.min(...centres.map((centre) => Math.hypot(centre.x - x, centre.y - y)))
        assert.ok(nearest < 420, `${angle}°: nothing near ${x},${y} (${Math.round(nearest)} px)`)
      }
    }
  }
  const flat = markCentres(photo, mark, "tile", 0)
  const rows = [...new Set(flat.map((centre) => centre.y))].sort((a, b) => a - b)
  const firstX = (y: number) => Math.min(...flat.filter((centre) => centre.y === y).map((centre) => centre.x))
  assert.notEqual(firstX(rows[1]), firstX(rows[2]), "rows are offset like bricks")
})

test("watermark: sizes follow the picture, so small and large photos look alike", () => {
  assert.equal(markFontSize(photo, 6), 180)
  assert.equal(markFontSize({ width: 400, height: 300 }, 6), 18)
  assert.equal(markFontSize({ width: 40, height: 30 }, 6), 6, "never unreadably small")
  assert.equal(markFontSize(photo, 500), 900, "capped at 30%")
  assert.deepEqual(markLogoSize(photo, { width: 200, height: 100 }, 20), { width: 800, height: 400 })
  assert.equal(watermarkProblem(WATERMARK_DEFAULTS), null)
  assert.match(watermarkProblem({ ...WATERMARK_DEFAULTS, text: "  " })!, /Type/)
  assert.match(watermarkProblem({ ...WATERMARK_DEFAULTS, kind: "logo" })!, /logo/)
})

const pixel = (r: number, g: number, b: number, a = 255) => new Uint8ClampedArray([r, g, b, a])

test("filters: nothing changed leaves the pixels alone", () => {
  const data = pixel(10, 120, 240, 77)
  applyAdjust(data, NO_ADJUST)
  assert.deepEqual([...data], [10, 120, 240, 77])
  assert.ok(isNoAdjust(NO_ADJUST))
  assert.ok(!isNoAdjust(FILTER_PRESETS.vivid.spec))
})

test("filters: brightness lifts, contrast spreads from mid-grey, and alpha is kept", () => {
  const bright = pixel(100, 100, 100, 40)
  applyAdjust(bright, { ...NO_ADJUST, brightness: 50 })
  assert.deepEqual([...bright], [164, 164, 164, 40])
  const contrast = new Uint8ClampedArray([200, 200, 200, 255, 60, 60, 60, 255])
  applyAdjust(contrast, { ...NO_ADJUST, contrast: 50 })
  assert.ok(contrast[0] > 200 && contrast[4] < 60)
  const flat = new Uint8ClampedArray([200, 200, 200, 255])
  applyAdjust(flat, { ...NO_ADJUST, contrast: -100 })
  assert.ok(Math.abs(flat[0] - 128) < 25, "−100 flattens toward grey")
})

test("filters: black & white is grey, sepia is brown, saturation −100 removes colour, warmth shifts red against blue", () => {
  const bw = pixel(255, 0, 0)
  applyAdjust(bw, { ...NO_ADJUST, look: "bw" })
  assert.equal(bw[0], bw[1])
  assert.equal(bw[1], bw[2])
  const sepia = pixel(120, 120, 120)
  applyAdjust(sepia, { ...NO_ADJUST, look: "sepia" })
  assert.ok(sepia[0] > sepia[1] && sepia[1] > sepia[2], "red > green > blue")
  const grey = pixel(200, 40, 90)
  applyAdjust(grey, { ...NO_ADJUST, saturation: -100 })
  assert.ok(Math.abs(grey[0] - grey[1]) <= 1 && Math.abs(grey[1] - grey[2]) <= 1)
  const warm = pixel(128, 128, 128)
  applyAdjust(warm, { ...NO_ADJUST, warmth: 50 })
  assert.ok(warm[0] > 128 && warm[2] < 128)
})

test("filters: presets are recognised, and hand changes aren't a preset", () => {
  assert.equal(matchingPreset(FILTER_PRESETS.sepia.spec), "sepia")
  assert.equal(matchingPreset(NO_ADJUST), "original")
  assert.equal(matchingPreset({ ...FILTER_PRESETS.warm.spec, contrast: 99 }), null)
  assert.equal(suffixFor("adjust", "png", "png"), "edited")
  assert.equal(suffixFor("watermark", "png", "png"), "watermarked")
})
