/**
 * Traces pixels into an SVG with imagetracerjs (public domain), one colour layer at a time so progress can be
 * reported and the worker can be stopped between layers. No DOM: runs in the trace worker and in Node tests.
 */

import ImageTracer from "imagetracerjs"

import type { Size } from "../model/geometry.ts"
import { backgroundIndex, buildPalette, BW_PALETTE, finishSvg, preparePixels, tracerOptions, type TraceSettings } from "../model/trace.ts"
import type { Progress } from "./one-shot-worker.ts"
import type { TracePixels } from "./trace-input.ts"

export type TraceRequest = {
  file: Blob
  settings: TraceSettings
  /** Pixels already read on the page, for browsers whose workers have no OffscreenCanvas. */
  pixels?: TracePixels
}

export type TraceResult = {
  svg: string
  /** The size the image was traced at, and the original's. */
  traced: Size
  source: Size
  colors: number
  paths: number
  /** The background colour that was left out, as CSS, when removing it. */
  removed?: string
}

/** Palette entries this transparent are invisible: they're never drawn. */
const INVISIBLE_ALPHA = 8

export function traceToSvg(pixels: TracePixels, settings: TraceSettings, progress: Progress = () => {}): TraceResult {
  const options = tracerOptions(settings)
  const traced = { width: pixels.width, height: pixels.height }
  progress(0.1, "Finding colours")
  const data = preparePixels(pixels.data, settings.palette)
  const pal = settings.palette === "bw" ? BW_PALETTE.map((color) => ({ ...color })) : buildPalette(data, options.numberofcolors)
  const indexed = ImageTracer.colorquantization({ width: pixels.width, height: pixels.height, data }, { ...options, pal })
  const colors = indexed.palette.length
  const background = settings.removeBackground ? backgroundIndex(indexed.array, colors) : -1
  const layers: unknown[][] = []
  let drawn = 0
  for (let color = 0; color < colors; color++) {
    progress(0.3 + (0.65 * color) / colors, `Tracing colour ${color + 1} of ${colors}`)
    if (color === background || indexed.palette[color].a < INVISIBLE_ALPHA) {
      layers.push([])
      continue
    }
    const layer = ImageTracer.batchtracepaths(
      ImageTracer.internodes(ImageTracer.pathscan(ImageTracer.layeringstep(indexed, color), options.pathomit), options),
      options.ltres,
      options.qtres,
    )
    layers.push(layer)
    if (layer.length) drawn++
  }
  progress(0.97, "Writing the SVG")
  const raw = ImageTracer.getsvgstring({ layers, palette: indexed.palette, width: pixels.width, height: pixels.height }, options)
  const svg = finishSvg(raw, traced, pixels.source)
  const removed = background >= 0 ? indexed.palette[background] : undefined
  return {
    svg,
    traced,
    source: pixels.source,
    colors: drawn,
    paths: svg.split("<path ").length - 1,
    removed: removed ? `rgb(${removed.r}, ${removed.g}, ${removed.b})` : undefined,
  }
}
