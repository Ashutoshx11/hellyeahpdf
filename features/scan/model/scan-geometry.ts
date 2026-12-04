// Page clean-up for photographed documents, on plain RGBA pixels so it runs (and is tested) anywhere:
// find the sheet's four corners, flatten the perspective, straighten skewed text and binarise unevenly lit pages.

export type Pixels = { width: number; height: number; data: Uint8ClampedArray }
export type Point = { x: number; y: number }
/** Corners in order: top-left, top-right, bottom-right, bottom-left. */
export type Quad = [Point, Point, Point, Point]

const luminance = (data: Uint8ClampedArray, offset: number) => data[offset] * 0.299 + data[offset + 1] * 0.587 + data[offset + 2] * 0.114

/** Area-averaged grayscale copy no larger than `maxSide`, with the factor back to full size. */
export function grayscaleThumbnail(image: Pixels, maxSide: number) {
  const scale = Math.min(1, maxSide / Math.max(image.width, image.height))
  const width = Math.max(1, Math.round(image.width * scale))
  const height = Math.max(1, Math.round(image.height * scale))
  const sums = new Float64Array(width * height)
  const counts = new Uint32Array(width * height)
  for (let y = 0; y < image.height; y += 1) {
    const row = Math.min(height - 1, Math.floor(y * scale)) * width
    for (let x = 0; x < image.width; x += 1) {
      const index = row + Math.min(width - 1, Math.floor(x * scale))
      sums[index] += luminance(image.data, (y * image.width + x) * 4)
      counts[index] += 1
    }
  }
  const gray = new Float32Array(width * height)
  for (let index = 0; index < gray.length; index += 1) gray[index] = counts[index] ? sums[index] / counts[index] : 0
  return { width, height, gray, factor: image.width / width }
}

/** Otsu's threshold: the gray level that best splits the histogram into two classes. */
export function otsuThreshold(gray: ArrayLike<number>) {
  const histogram = new Float64Array(256)
  for (let index = 0; index < gray.length; index += 1) histogram[Math.max(0, Math.min(255, Math.round(gray[index])))] += 1
  let total = 0
  for (let level = 0; level < 256; level += 1) total += level * histogram[level]
  let background = 0
  let backgroundSum = 0
  let best = 0
  let threshold = 127
  for (let level = 0; level < 256; level += 1) {
    background += histogram[level]
    if (!background) continue
    const foreground = gray.length - background
    if (!foreground) break
    backgroundSum += level * histogram[level]
    const meanBackground = backgroundSum / background
    const meanForeground = (total - backgroundSum) / foreground
    const between = background * foreground * (meanBackground - meanForeground) ** 2
    if (between > best) { best = between; threshold = level }
  }
  return threshold
}

const polygonArea = (quad: Quad) => Math.abs(quad.reduce((sum, point, index) => {
  const next = quad[(index + 1) % 4]
  return sum + point.x * next.y - next.x * point.y
}, 0)) / 2

function convex(quad: Quad) {
  let sign = 0
  for (let index = 0; index < 4; index += 1) {
    const [a, b, c] = [quad[index], quad[(index + 1) % 4], quad[(index + 2) % 4]]
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)
    if (Math.abs(cross) < 1e-9) return false
    if (sign && Math.sign(cross) !== sign) return false
    sign = Math.sign(cross)
  }
  return true
}

/**
 * Finds a light sheet of paper on a darker background: the largest bright region after Otsu thresholding,
 * reduced to its four extreme corners. Returns null when there's no clear sheet, or it already fills the frame.
 */
export function detectPageQuad(image: Pixels): Quad | null {
  const { width, height, gray, factor } = grayscaleThumbnail(image, 360)
  const threshold = otsuThreshold(gray)
  const bright = new Uint8Array(width * height)
  let brightSum = 0
  let darkSum = 0
  let brightCount = 0
  for (let index = 0; index < gray.length; index += 1) {
    if (gray[index] > threshold) { bright[index] = 1; brightSum += gray[index]; brightCount += 1 } else darkSum += gray[index]
  }
  // Paper and background must differ clearly, or the "edges" are just shading.
  if (!brightCount || brightCount === gray.length || brightSum / brightCount - darkSum / (gray.length - brightCount) < 40) return null

  // Largest 4-connected bright region.
  const label = new Int32Array(width * height).fill(-1)
  const stack = new Int32Array(width * height)
  let bestLabel = -1
  let bestSize = 0
  let next = 0
  for (let start = 0; start < bright.length; start += 1) {
    if (!bright[start] || label[start] >= 0) continue
    let size = 0
    let top = 0
    stack[top++] = start
    label[start] = next
    while (top) {
      const index = stack[--top]
      size += 1
      const x = index % width
      const neighbours = [x > 0 ? index - 1 : -1, x < width - 1 ? index + 1 : -1, index - width, index + width]
      for (const neighbour of neighbours) {
        if (neighbour < 0 || neighbour >= bright.length || !bright[neighbour] || label[neighbour] >= 0) continue
        label[neighbour] = next
        stack[top++] = neighbour
      }
    }
    if (size > bestSize) { bestSize = size; bestLabel = next }
    next += 1
  }
  if (bestSize < width * height * 0.15) return null

  const corners = { tl: { x: 0, y: 0, score: Infinity }, tr: { x: 0, y: 0, score: -Infinity }, br: { x: 0, y: 0, score: -Infinity }, bl: { x: 0, y: 0, score: Infinity } }
  for (let index = 0; index < label.length; index += 1) {
    if (label[index] !== bestLabel) continue
    const x = index % width
    const y = (index - x) / width
    if (x + y < corners.tl.score) corners.tl = { x, y, score: x + y }
    if (x + y > corners.br.score) corners.br = { x: x + 1, y: y + 1, score: x + y }
    if (x - y > corners.tr.score) corners.tr = { x: x + 1, y, score: x - y }
    if (x - y < corners.bl.score) corners.bl = { x, y: y + 1, score: x - y }
  }
  const quad = [corners.tl, corners.tr, corners.br, corners.bl].map(({ x, y }) => ({ x: x * factor, y: y * factor })) as Quad
  const area = polygonArea(quad)
  const frame = image.width * image.height
  // A sheet that's nearly the whole frame needs no crop; a region far from four-sided isn't a sheet.
  if (!convex(quad) || area > frame * 0.94 || area < frame * 0.15) return null
  if (bestSize * factor * factor < area * 0.7) return null
  return quad
}

/** Solves the 8 unknowns of the homography taking each `from` point to its `to` point. */
function homography(from: Quad, to: Quad) {
  const rows: number[][] = []
  for (let index = 0; index < 4; index += 1) {
    const { x, y } = from[index]
    const { x: u, y: v } = to[index]
    rows.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u])
    rows.push([0, 0, 0, x, y, 1, -v * x, -v * y, v])
  }
  for (let column = 0; column < 8; column += 1) {
    let pivot = column
    for (let row = column + 1; row < 8; row += 1) if (Math.abs(rows[row][column]) > Math.abs(rows[pivot][column])) pivot = row
    ;[rows[column], rows[pivot]] = [rows[pivot], rows[column]]
    for (let row = 0; row < 8; row += 1) {
      if (row === column) continue
      const ratio = rows[row][column] / rows[column][column]
      for (let entry = column; entry < 9; entry += 1) rows[row][entry] -= ratio * rows[column][entry]
    }
  }
  return [...rows.map((row, index) => row[8] / row[index]), 1]
}

const distance = (first: Point, second: Point) => Math.hypot(first.x - second.x, first.y - second.y)

/** The output size for a flattened sheet: its longest edges, kept below `maxSide`. */
export function flattenedSize(quad: Quad, maxSide = 4000) {
  const width = Math.max(distance(quad[0], quad[1]), distance(quad[3], quad[2]))
  const height = Math.max(distance(quad[0], quad[3]), distance(quad[1], quad[2]))
  const scale = Math.min(1, maxSide / Math.max(width, height))
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

/** Maps the quad onto an upright rectangle (perspective correction), sampling bilinearly. */
export function warpPerspective(image: Pixels, quad: Quad, maxSide = 4000): Pixels {
  const { width, height } = flattenedSize(quad, maxSide)
  const target: Quad = [{ x: 0, y: 0 }, { x: width, y: 0 }, { x: width, y: height }, { x: 0, y: height }]
  const [a, b, c, d, e, f, g, h] = homography(target, quad)
  const data = new Uint8ClampedArray(width * height * 4)
  const source = image.data
  const maxX = image.width - 1
  const maxY = image.height - 1
  for (let v = 0; v < height; v += 1) {
    for (let u = 0; u < width; u += 1) {
      const cu = u + 0.5
      const cv = v + 0.5
      const w = g * cu + h * cv + 1
      const sx = Math.max(0, Math.min(maxX, (a * cu + b * cv + c) / w - 0.5))
      const sy = Math.max(0, Math.min(maxY, (d * cu + e * cv + f) / w - 0.5))
      const x0 = Math.floor(sx)
      const y0 = Math.floor(sy)
      const x1 = Math.min(maxX, x0 + 1)
      const y1 = Math.min(maxY, y0 + 1)
      const fx = sx - x0
      const fy = sy - y0
      const out = (v * width + u) * 4
      for (let channel = 0; channel < 4; channel += 1) {
        const top = source[(y0 * image.width + x0) * 4 + channel] * (1 - fx) + source[(y0 * image.width + x1) * 4 + channel] * fx
        const bottom = source[(y1 * image.width + x0) * 4 + channel] * (1 - fx) + source[(y1 * image.width + x1) * 4 + channel] * fx
        data[out + channel] = top * (1 - fy) + bottom * fy
      }
    }
  }
  return { width, height, data }
}

/**
 * The angle, in degrees, the text lines are tilted by (clockwise positive on screen). Rotating the page
 * by minus this straightens it. 0 when there's too little text to judge or no angle is clearly better.
 */
export function estimateSkew(image: Pixels, maxAngle = 10) {
  const { width, height, gray } = grayscaleThumbnail(image, 900)
  const threshold = Math.min(otsuThreshold(gray), 160)
  const ink: number[] = []
  for (let index = 0; index < gray.length; index += 1) if (gray[index] < threshold) ink.push(index)
  if (ink.length < gray.length * 0.002 || ink.length > gray.length * 0.4) return 0
  const step = Math.max(1, Math.floor(ink.length / 30_000))
  const xs: number[] = []
  const ys: number[] = []
  for (let index = 0; index < ink.length; index += step) { xs.push(ink[index] % width); ys.push(Math.floor(ink[index] / width)) }
  const bins = new Float64Array(height + width + 2)
  const score = (degrees: number) => {
    const radians = (degrees * Math.PI) / 180
    const sin = Math.sin(radians)
    const cos = Math.cos(radians)
    bins.fill(0)
    for (let index = 0; index < xs.length; index += 1) bins[Math.round(ys[index] * cos - xs[index] * sin + width)] += 1
    let total = 0
    for (const count of bins) total += count * count
    return total
  }
  let best = 0
  let bestScore = score(0)
  const flat = bestScore
  for (let degrees = -maxAngle; degrees <= maxAngle + 1e-9; degrees += 0.5) {
    const value = score(degrees)
    if (value > bestScore) { bestScore = value; best = degrees }
  }
  for (let degrees = best - 0.4; degrees <= best + 0.4 + 1e-9; degrees += 0.1) {
    const value = score(degrees)
    if (value > bestScore) { bestScore = value; best = degrees }
  }
  return bestScore > flat * 1.1 ? Math.round(best * 10) / 10 : 0
}

/**
 * Black and white that survives shadows and uneven light: each pixel is compared with the average of its
 * neighbourhood (Bradley–Roth) instead of one fixed level for the whole page.
 */
export function adaptiveThreshold(image: Pixels, sensitivity = 0.15): Pixels {
  const { width, height, data } = image
  const radius = Math.max(8, Math.round(Math.min(width, height) / 32))
  const stride = width + 1
  const integral = new Float64Array(stride * (height + 1))
  for (let y = 0; y < height; y += 1) {
    let row = 0
    for (let x = 0; x < width; x += 1) {
      row += luminance(data, (y * width + x) * 4)
      integral[(y + 1) * stride + x + 1] = integral[y * stride + x + 1] + row
    }
  }
  const output = new Uint8ClampedArray(data.length)
  for (let y = 0; y < height; y += 1) {
    const y0 = Math.max(0, y - radius)
    const y1 = Math.min(height, y + radius + 1)
    for (let x = 0; x < width; x += 1) {
      const x0 = Math.max(0, x - radius)
      const x1 = Math.min(width, x + radius + 1)
      const sum = integral[y1 * stride + x1] - integral[y0 * stride + x1] - integral[y1 * stride + x0] + integral[y0 * stride + x0]
      const mean = sum / ((x1 - x0) * (y1 - y0))
      const offset = (y * width + x) * 4
      const value = luminance(data, offset) < mean * (1 - sensitivity) ? 0 : 255
      output[offset] = value
      output[offset + 1] = value
      output[offset + 2] = value
      output[offset + 3] = 255
    }
  }
  return { width, height, data: output }
}
