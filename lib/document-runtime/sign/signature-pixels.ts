// Pixel work for signature pictures: finding where the ink is, and lifting a signature off white paper.

/** The smallest rectangle holding every pixel with some ink (alpha above `threshold`), or null if empty. */
export function inkBounds(pixels: Uint8ClampedArray, width: number, height: number, threshold = 8) {
  let [left, top, right, bottom] = [width, height, -1, -1]
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (pixels[(y * width + x) * 4 + 3] <= threshold) continue
      if (x < left) left = x
      if (x > right) right = x
      if (y < top) top = y
      if (y > bottom) bottom = y
    }
  }
  return right < 0 ? null : { x: left, y: top, width: right - left + 1, height: bottom - top + 1 }
}

/**
 * Makes paper transparent in a photo or scan of a signature, in place. Light pixels fade out and dark ones
 * stay, with a soft edge between so strokes don't look cut out. Ink keeps its own colour.
 */
export function liftFromPaper(pixels: Uint8ClampedArray, paper = 200, ink = 120) {
  for (let index = 0; index < pixels.length; index += 4) {
    const light = 0.299 * pixels[index] + 0.587 * pixels[index + 1] + 0.114 * pixels[index + 2]
    const keep = light >= paper ? 0 : light <= ink ? 1 : (paper - light) / (paper - ink)
    pixels[index + 3] = Math.round(pixels[index + 3] * keep)
  }
  return pixels
}
