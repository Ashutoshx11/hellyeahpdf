/**
 * GIF encoding with gifenc (MIT): each frame gets its own 256-colour palette from PnnQuant quantisation, which
 * keeps gradients and skin tones far better than one fixed palette.
 */

import { applyPalette, GIFEncoder, quantize, type Palette } from "gifenc"

import { MediaReadError } from "../model/errors.ts"
import type { GifPlan } from "../model/types.ts"

export async function encodeGif(plan: GifPlan, frames: AsyncIterable<OffscreenCanvas | null>, report: (value: number) => void) {
  const gif = GIFEncoder()
  let index = 0
  let written = 0
  type Frame = { indexed: Uint8Array; palette: Palette }
  let previous: Frame | null = null
  for await (const canvas of frames) {
    const delay = plan.delays[index] ?? plan.delays.at(-1) ?? 100
    let frame: Frame | null = previous
    if (canvas) {
      const context = canvas.getContext("2d", { willReadFrequently: true }) as OffscreenCanvasRenderingContext2D
      const { data } = context.getImageData(0, 0, plan.width, plan.height)
      const palette = quantize(data, 256)
      frame = { indexed: applyPalette(data, palette), palette }
    }
    // A timestamp with no frame of its own (a gap in the video) repeats the last one.
    if (frame) {
      gif.writeFrame(frame.indexed, plan.width, plan.height, { palette: frame.palette, delay, ...(written === 0 ? { repeat: plan.repeat } : {}) })
      written++
      previous = frame
    }
    index++
    report(index / plan.timestamps.length)
  }
  if (!written) throw new MediaReadError("No frames could be read from this video.")
  gif.finish()
  return { blob: new Blob([gif.bytesView().slice()], { type: "image/gif" }), frames: written }
}
