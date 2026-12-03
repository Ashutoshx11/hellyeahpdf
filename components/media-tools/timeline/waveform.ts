/**
 * Clip waveforms in the OpenScreen style: a smooth filled shape standing on the clip's bottom edge, under a thin line,
 * rather than a row of bars that reads as a barcode. Drawn on a canvas so it stays cheap on long recordings.
 *
 * The curve is a Catmull-Rom spline through the samples, adapted from OpenScreen's `waveformPaths`
 * (src/components/ai-edition/v4/V4Timeline.tsx). Copyright (c) Siddharth Vaddem and OpenScreen contributors,
 * MIT License (see NOTICE.md).
 */

export type WaveformStyle = { ink: string; fill: number; stroke: number }

/**
 * Traces `levels` (0–1, one per `step` pixels from `x`) as a closed area standing on `baseline`, `height` pixels tall at
 * full scale. Control points are held inside the box, and a Bézier stays inside its control points, so no part of the
 * curve rises above full scale or dips under the baseline.
 */
function trace(context: CanvasRenderingContext2D, levels: ArrayLike<number>, x: number, step: number, baseline: number, height: number, close: boolean) {
  const count = levels.length
  const y = (index: number) => baseline - Math.min(1, Math.max(0, levels[Math.min(count - 1, Math.max(0, index))] ?? 0)) * height
  const inBox = (value: number) => Math.min(baseline, Math.max(baseline - height, value))
  if (close) {
    context.moveTo(x, baseline)
    context.lineTo(x, y(0))
  } else context.moveTo(x, y(0))
  for (let index = 0; index < count - 1; index++) {
    const c1 = inBox(y(index) + (y(index + 1) - y(index - 1)) / 6)
    const c2 = inBox(y(index + 1) - (y(index + 2) - y(index)) / 6)
    context.bezierCurveTo(x + (index + 1 / 6) * step, c1, x + (index + 1 - 1 / 6) * step, c2, x + (index + 1) * step, y(index + 1))
  }
  if (close) {
    context.lineTo(x + (count - 1) * step, baseline)
    context.closePath()
  }
}

/** Draws one clip's levels: the area, then the line over it. */
export function drawLevels(context: CanvasRenderingContext2D, levels: ArrayLike<number>, options: { x: number; step: number; baseline: number; height: number; style: WaveformStyle }) {
  if (levels.length < 2) return
  const { x, step, baseline, height, style } = options
  context.beginPath()
  trace(context, levels, x, step, baseline, height, true)
  context.save()
  context.fillStyle = style.ink
  context.strokeStyle = style.ink
  context.globalAlpha = style.fill
  context.fill()
  context.beginPath()
  trace(context, levels, x, step, baseline, height, false)
  context.globalAlpha = style.stroke
  context.lineWidth = 1.25
  context.lineJoin = "round"
  context.stroke()
  context.restore()
}

/** The waveform colours, read from the theme: the clips' dark ink, faint for the area and stronger for the line. */
export function waveformStyle(element: Element): WaveformStyle {
  const ink = getComputedStyle(element).getPropertyValue("--timeline-ink").trim() || "#1e2430"
  return { ink, fill: 0.2, stroke: 0.55 }
}
