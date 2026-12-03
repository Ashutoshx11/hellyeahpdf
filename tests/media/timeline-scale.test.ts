import assert from "node:assert/strict"
import { test } from "node:test"

import { clampTo, rulerTicks, sliderToZoom, zoomAroundPoint, zoomToSlider } from "../../lib/media/model/timeline-scale.ts"

test("timeline zoom: the slider moves in equal ratios and round-trips, and zooming keeps the anchored time still", () => {
  const range = { min: 4, max: 800 }
  assert.equal(zoomToSlider(4, range), 0)
  assert.equal(zoomToSlider(800, range), 1000)
  assert.equal(zoomToSlider(1, range), 0)
  for (const zoom of [4, 10, 60, 333, 800]) assert.ok(Math.abs(sliderToZoom(zoomToSlider(zoom, range), range) / zoom - 1) < 0.01)
  // Halfway along the slider is the geometric middle.
  assert.ok(Math.abs(sliderToZoom(500, range) - Math.sqrt(4 * 800)) < 0.01)

  // 10 s sits 100 px into the view at 60 px/s; after zooming to 120 px/s it still does.
  const { zoom, scrollLeft } = zoomAroundPoint(60, 120, 500, 100)
  assert.equal(zoom, 120)
  assert.equal((scrollLeft + 100) / zoom, 10)
  assert.equal(zoomAroundPoint(60, 6, 0, 300).scrollLeft, 0)

  assert.equal(clampTo(Number.NaN, range, 60), 60)
  assert.equal(clampTo(9000, range, 60), 800)
  assert.ok(rulerTicks(0, 10, 60).ticks.some((tick) => tick.major && tick.time === 2))
})
