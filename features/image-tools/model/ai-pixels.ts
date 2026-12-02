/**
 * Pixel and tensor plumbing for the AI image tools: canvas RGBA (interleaved, row by row) to and from the
 * planar NCHW tensors the models take, plus resizing, blurring and compositing of single channels. Pure
 * functions over typed arrays, so the worker and the Node tests share them.
 */

export type Normalize = { mean: [number, number, number]; std: [number, number, number] }

/** Pixel values divided by 255, nothing else (Real-ESRGAN). */
export const UNIT: Normalize = { mean: [0, 0, 0], std: [1, 1, 1] }

/** ISNet: (value − 128) ÷ 256, i.e. 0–1 values centred on 0.5. */
export const ISNET: Normalize = { mean: [0.5, 0.5, 0.5], std: [1, 1, 1] }

/** RGBA (alpha ignored) → float32 [3, height, width], each channel `(value / 255 − mean) / std`. */
export function rgbaToPlanar(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number, normalize: Normalize = UNIT) {
  const plane = width * height
  const out = new Float32Array(3 * plane)
  const [mr, mg, mb] = normalize.mean
  const [sr, sg, sb] = normalize.std
  for (let index = 0; index < plane; index++) {
    const offset = index * 4
    out[index] = (rgba[offset] / 255 - mr) / sr
    out[plane + index] = (rgba[offset + 1] / 255 - mg) / sg
    out[2 * plane + index] = (rgba[offset + 2] / 255 - mb) / sb
  }
  return out
}

/** Float32 [3, height, width] in 0–1 → RGBA bytes, clamped and rounded. Alpha is 255 unless a plane is given. */
export function planarToRgba(planar: Float32Array, width: number, height: number, alpha?: Uint8Array | Uint8ClampedArray) {
  const plane = width * height
  if (planar.length < 3 * plane) throw new RangeError(`Expected ${3 * plane} values, got ${planar.length}`)
  const out = new Uint8ClampedArray(4 * plane)
  for (let index = 0; index < plane; index++) {
    const offset = index * 4
    // Uint8ClampedArray clamps and rounds to nearest on assignment.
    out[offset] = planar[index] * 255
    out[offset + 1] = planar[plane + index] * 255
    out[offset + 2] = planar[2 * plane + index] * 255
    out[offset + 3] = alpha ? alpha[index] : 255
  }
  return out
}

/** RGBA → uint8 [3, height, width] (MI-GAN takes bytes). */
export function rgbaToPlanarBytes(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number) {
  const plane = width * height
  const out = new Uint8Array(3 * plane)
  for (let index = 0; index < plane; index++) {
    out[index] = rgba[index * 4]
    out[plane + index] = rgba[index * 4 + 1]
    out[2 * plane + index] = rgba[index * 4 + 2]
  }
  return out
}

/** Uint8 [3, height, width] → opaque RGBA. */
export function planarBytesToRgba(planar: Uint8Array, width: number, height: number) {
  const plane = width * height
  const out = new Uint8ClampedArray(4 * plane)
  for (let index = 0; index < plane; index++) {
    out[index * 4] = planar[index]
    out[index * 4 + 1] = planar[plane + index]
    out[index * 4 + 2] = planar[2 * plane + index]
    out[index * 4 + 3] = 255
  }
  return out
}

/** One channel out of RGBA (0 = R … 3 = alpha). */
export function channel(rgba: Uint8ClampedArray | Uint8Array, index: number) {
  const out = new Uint8Array(rgba.length / 4)
  for (let pixel = 0; pixel < out.length; pixel++) out[pixel] = rgba[pixel * 4 + index]
  return out
}

/** Whether any pixel is less than fully opaque. */
export function hasTransparency(rgba: Uint8ClampedArray | Uint8Array) {
  for (let offset = 3; offset < rgba.length; offset += 4) if (rgba[offset] !== 255) return true
  return false
}

/**
 * Bilinear resize of one channel, sampling pixel centres (the way canvases scale). Works for any pair of sizes;
 * used to bring the model's 1024 × 1024 mask back to the photo's size and to scale alpha for upscaling.
 */
export function resizePlane<T extends Float32Array | Uint8ClampedArray = Float32Array>(
  source: ArrayLike<number>, sourceWidth: number, sourceHeight: number, width: number, height: number,
  /** Multiplies every value: 255 turns a 0–1 mask into bytes. */
  scale = 1,
  /** Where to write: a Uint8ClampedArray rounds and clamps, and takes a quarter of the memory. */
  out: T = new Float32Array(width * height) as T,
): T {
  const xRatio = sourceWidth / width
  const yRatio = sourceHeight / height
  const x0s = new Int32Array(width)
  const x1s = new Int32Array(width)
  const xFractions = new Float32Array(width)
  for (let x = 0; x < width; x++) {
    const sx = Math.min(sourceWidth - 1, Math.max(0, (x + 0.5) * xRatio - 0.5))
    x0s[x] = Math.floor(sx)
    x1s[x] = Math.min(sourceWidth - 1, x0s[x] + 1)
    xFractions[x] = sx - x0s[x]
  }
  for (let y = 0; y < height; y++) {
    const sy = Math.min(sourceHeight - 1, Math.max(0, (y + 0.5) * yRatio - 0.5))
    const y0 = Math.floor(sy)
    const y1 = Math.min(sourceHeight - 1, y0 + 1)
    const fy = sy - y0
    const row0 = y0 * sourceWidth
    const row1 = y1 * sourceWidth
    for (let x = 0; x < width; x++) {
      const fx = xFractions[x]
      const top = source[row0 + x0s[x]] * (1 - fx) + source[row0 + x1s[x]] * fx
      const bottom = source[row1 + x0s[x]] * (1 - fx) + source[row1 + x1s[x]] * fx
      out[y * width + x] = (top * (1 - fy) + bottom * fy) * scale
    }
  }
  return out
}

/** Float 0–1 → bytes 0–255. */
export function toBytes(plane: Float32Array, scale = 255) {
  const out = new Uint8Array(plane.length)
  for (let index = 0; index < plane.length; index++) out[index] = Math.max(0, Math.min(255, Math.round(plane[index] * scale)))
  return out
}

/**
 * Softens one channel: three box blurs of `radius`, close to a Gaussian, in time independent of the radius.
 * Used for the soft-edge setting and to feather inpainting masks.
 */
export function blurPlane(plane: Uint8Array, width: number, height: number, radius: number) {
  const r = Math.floor(radius)
  if (r < 1) return plane.slice()
  // Bytes between passes (rounding each time costs under one level) keep a 40-megapixel mask at 80 MB.
  const current = new Uint8ClampedArray(plane)
  const scratch = new Uint8ClampedArray(plane.length)
  for (let pass = 0; pass < 3; pass++) {
    boxBlurRows(current, scratch, width, height, r)
    boxBlurColumns(scratch, current, width, height, r)
  }
  return new Uint8Array(current.buffer)
}

// Running sums with the edge pixel repeated, so edges don't fade toward black.
function boxBlurRows(source: Uint8ClampedArray, target: Uint8ClampedArray, width: number, height: number, r: number) {
  const size = 2 * r + 1
  for (let y = 0; y < height; y++) {
    const row = y * width
    let sum = 0
    for (let k = -r; k <= r; k++) sum += source[row + Math.min(width - 1, Math.max(0, k))]
    for (let x = 0; x < width; x++) {
      target[row + x] = sum / size
      sum += source[row + Math.min(width - 1, x + r + 1)] - source[row + Math.max(0, x - r)]
    }
  }
}

function boxBlurColumns(source: Uint8ClampedArray, target: Uint8ClampedArray, width: number, height: number, r: number) {
  const size = 2 * r + 1
  for (let x = 0; x < width; x++) {
    let sum = 0
    for (let k = -r; k <= r; k++) sum += source[Math.min(height - 1, Math.max(0, k)) * width + x]
    for (let y = 0; y < height; y++) {
      target[y * width + x] = sum / size
      sum += source[Math.min(height - 1, y + r + 1) * width + x] - source[Math.max(0, y - r) * width + x]
    }
  }
}

/**
 * Puts the cut-out on its background. `alpha` is the subject (255) to background (0); the photo's own alpha is
 * kept too. With no colour the result is transparent; with one it's flattened onto that colour.
 */
export function applyCutout(rgba: Uint8ClampedArray, alpha: Uint8Array, background: [number, number, number] | null) {
  for (let pixel = 0; pixel < alpha.length; pixel++) {
    const offset = pixel * 4
    const a = (alpha[pixel] * rgba[offset + 3]) / 255
    if (!background) {
      rgba[offset + 3] = a
      continue
    }
    const t = a / 255
    rgba[offset] = rgba[offset] * t + background[0] * (1 - t)
    rgba[offset + 1] = rgba[offset + 1] * t + background[1] * (1 - t)
    rgba[offset + 2] = rgba[offset + 2] * t + background[2] * (1 - t)
    rgba[offset + 3] = 255
  }
  return rgba
}

/** "#1a2b3c" → [26, 43, 60]; anything else → null. */
export function parseHex(color: string): [number, number, number] | null {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color)
  return match ? [parseInt(match[1], 16), parseInt(match[2], 16), parseInt(match[3], 16)] : null
}

/**
 * Halves an RGBA image exactly by averaging each 2 × 2 block. Upscaling ×2 runs the ×4 model and halves each
 * tile with this, the way Real-ESRGAN's own `--outscale 2` works; tiles are multiples of 4, so seams line up.
 */
export function halve(rgba: Uint8ClampedArray, width: number, height: number) {
  if (width % 2 || height % 2) throw new RangeError("halve needs even sizes")
  const w = width / 2
  const h = height / 2
  const out = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const a = ((2 * y) * width + 2 * x) * 4
      const b = a + 4
      const c = a + width * 4
      const d = c + 4
      const o = (y * w + x) * 4
      for (let k = 0; k < 4; k++) out[o + k] = (rgba[a + k] + rgba[b + k] + rgba[c + k] + rgba[d + k]) / 4
    }
  }
  return out
}

/** Crops a rectangle out of an RGBA buffer. */
export function cropRgba(rgba: Uint8ClampedArray, width: number, rect: { x: number; y: number; width: number; height: number }) {
  const out = new Uint8ClampedArray(rect.width * rect.height * 4)
  for (let row = 0; row < rect.height; row++) {
    const start = ((rect.y + row) * width + rect.x) * 4
    out.set(rgba.subarray(start, start + rect.width * 4), row * rect.width * 4)
  }
  return out
}
