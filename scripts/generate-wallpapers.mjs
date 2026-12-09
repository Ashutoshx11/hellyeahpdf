// Renders the desktop wallpapers (Screenshot Studio, Screen Recorder, Device Mockups, Video Editor) into public/wallpapers/.
//
// Original artwork, made only from the maths below: soft colour fields, layered wave sheets with a lit rim and
// a soft shadow, translucent silk ribbons and dune ridges (Layers), lit satin folds (Silk), glowing light trails
// (Glow), colour auras, iridescent rings and a starfield (Aura), and marbled flowing colour (Fluid), finished with fine grain. Each wallpaper is a list
// of layers drawn back to front in linear light; colours are mixed in Oklab so gradients stay clean.
// Deterministic: the same script always writes the same pixels.
//
//   node scripts/generate-wallpapers.mjs            every wallpaper, 2560×1600, plus 320×200 thumbnails
//   node scripts/generate-wallpapers.mjs tide dune  only these
//   SCALE=0.25 node scripts/generate-wallpapers.mjs a quick small draft (written to /tmp, not public/)

import { mkdir } from "node:fs/promises"
import { join } from "node:path"
import { tmpdir } from "node:os"
import sharp from "sharp"

const SCALE = Number(process.env.SCALE ?? 1)
const W = Math.round(2560 * SCALE)
const H = Math.round(1600 * SCALE)
const OUT = SCALE === 1 ? join(import.meta.dirname, "..", "public", "wallpapers") : (process.env.OUT ?? join(tmpdir(), "wallpaper-drafts"))

/* ------------------------------------------------------------------ colour */

const srgbToLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const linearToSrgb = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)
const hex = (value) => [1, 3, 5].map((i) => srgbToLinear(parseInt(value.slice(i, i + 2), 16) / 255))

function toOklab([r, g, b]) {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s]
}
function fromOklab([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s].map((v) => Math.max(0, v))
}

/** A colour ramp (evenly spaced hex stops, or [position, hex] pairs) as a 1024-entry lookup in linear RGB. */
function ramp(stops) {
  const pairs = stops.map((stop, index) => (Array.isArray(stop) ? [stop[0], toOklab(hex(stop[1]))] : [index / Math.max(1, stops.length - 1), toOklab(hex(stop))]))
  const lut = new Float32Array(1024 * 3)
  for (let i = 0; i < 1024; i++) {
    const t = i / 1023
    let k = 0
    while (k < pairs.length - 2 && t > pairs[k + 1][0]) k++
    const [t0, c0] = pairs[k]
    const [t1, c1] = pairs[Math.min(k + 1, pairs.length - 1)]
    const f = t1 > t0 ? Math.min(1, Math.max(0, (t - t0) / (t1 - t0))) : 0
    const e = f * f * (3 - 2 * f)
    const rgb = fromOklab([0, 1, 2].map((j) => c0[j] + (c1[j] - c0[j]) * e))
    lut.set(rgb, i * 3)
  }
  return (t, out) => {
    const i = Math.round(Math.min(1, Math.max(0, t)) * 1023) * 3
    out[0] = lut[i]; out[1] = lut[i + 1]; out[2] = lut[i + 2]
    return out
  }
}

/* ------------------------------------------------------------------ noise */

function hash(x, y, seed) {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 2147483647)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295
}
/** Smooth value noise in [-1, 1]. */
function noise(x, y, seed) {
  const xi = Math.floor(x), yi = Math.floor(y)
  const xf = x - xi, yf = y - yi
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf)
  const a = hash(xi, yi, seed), b = hash(xi + 1, yi, seed), c = hash(xi, yi + 1, seed), d = hash(xi + 1, yi + 1, seed)
  return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1
}
const fbm = (x, y, seed) => noise(x, y, seed) * 0.65 + noise(x * 2.1, y * 2.1, seed + 7) * 0.35

/* ------------------------------------------------------------------ layers */

const ASPECT = W / H
/** A curve across the frame: y (fraction of height) at x (fraction of width). */
const curve = ({ y, tilt = 0, terms = [] }) => (x) => terms.reduce((sum, [amp, freq, phase]) => sum + amp * Math.sin(Math.PI * 2 * (freq * x + phase)), y + tilt * (x - 0.5))

/** Per column: the curve's y in pixels and the factor that turns vertical distance into distance along the normal. */
function columns(fn) {
  const ys = new Float32Array(W), normal = new Float32Array(W), slope = new Float32Array(W)
  for (let x = 0; x < W; x++) {
    const u = x / (W - 1)
    const y0 = fn(u) * H
    const dy = (fn(u + 0.001) - fn(u - 0.001)) / 0.002 / ASPECT // dy/dx in pixels per pixel
    ys[x] = y0
    slope[x] = dy
    normal[x] = 1 / Math.sqrt(1 + dy * dy)
  }
  return { ys, normal, slope }
}

const mixInto = (buf, i, c, a) => {
  buf[i] += (c[0] - buf[i]) * a
  buf[i + 1] += (c[1] - buf[i + 1]) * a
  buf[i + 2] += (c[2] - buf[i + 2]) * a
}

/** The base: a gradient along `angle` (degrees, 0 = top to bottom), gently warped, with soft colour clouds. */
function field(buf, { stops, angle = 0, warp = 0.08, clouds = [], seed = 1 }) {
  const color = ramp(stops)
  const lights = clouds.map((cloud) => ({ ...cloud, rgb: hex(cloud.color) }))
  const rad = (angle * Math.PI) / 180
  const dx = Math.sin(rad), dy = Math.cos(rad)
  const span = Math.abs(dx) * ASPECT + Math.abs(dy)
  const c = [0, 0, 0]
  for (let y = 0; y < H; y++) {
    const v = y / H
    for (let x = 0; x < W; x++) {
      const u = x / W
      const wu = u + warp * fbm(u * 2.2, v * 2.2, seed)
      const wv = v + warp * fbm(u * 2.2 + 9, v * 2.2 + 3, seed + 3)
      const t = (((wu - 0.5) * ASPECT * dx + (wv - 0.5) * dy) / span) + 0.5
      color(t, c)
      const i = (y * W + x) * 3
      buf[i] = c[0]; buf[i + 1] = c[1]; buf[i + 2] = c[2]
      for (const light of lights) {
        const ex = (wu - light.x) * ASPECT / (light.rx ?? light.r), ey = (wv - light.y) / (light.ry ?? light.r)
        const a = (light.alpha ?? 0.85) * Math.exp(-(ex * ex + ey * ey) * 2.2)
        if (a > 0.002) mixInto(buf, i, light.rgb, a)
      }
    }
  }
}

/**
 * A sheet filling everything below (or above) a curve: its colour runs along `stops` with depth, a lit rim
 * runs along its edge, and it lays a soft shadow on whatever is behind, just past the edge.
 */
function sheet(buf, { edge, above = false, stops, depth = 0.35, rim = 0.35, rimSize = 0.012, shadow = 0.35, shadowSize = 0.05, opacity = 1, sun = 0, sunX = 0.5, seed = 0 }) {
  const { ys, normal, slope } = columns(curve(edge))
  const color = ramp(stops)
  const depthPx = depth * H, rimPx = rimSize * H, shadowPx = shadowSize * H
  const c = [0, 0, 0]
  const white = [1, 1, 1]
  for (let x = 0; x < W; x++) {
    const n = normal[x]
    // Dune-style light: faces turned towards the sun are lighter.
    const lit = sun ? 1 + sun * Math.tanh(slope[x] * 3) * Math.tanh((x / W - sunX) * 6) : 1
    for (let y = 0; y < H; y++) {
      const d = (above ? ys[x] - y : y - ys[x]) * n
      const i = (y * W + x) * 3
      if (d < -0.5) {
        const dark = shadow * Math.exp(d / shadowPx)
        if (dark > 0.002) {
          const keep = 1 - dark * opacity
          buf[i] *= keep; buf[i + 1] *= keep; buf[i + 2] *= keep
        }
        continue
      }
      const cover = Math.min(1, d + 0.5) * opacity
      const grainy = seed ? 0.04 * fbm(x / H * 40, y / H * 6, seed) : 0
      color(d / depthPx + grainy, c)
      c[0] *= lit; c[1] *= lit; c[2] *= lit
      const glow = rim * Math.exp(-d / rimPx)
      if (glow > 0.002) { c[0] += (white[0] - c[0]) * glow; c[1] += (white[1] - c[1]) * glow; c[2] += (white[2] - c[2]) * glow }
      mixInto(buf, i, c, cover)
    }
  }
}

/**
 * A translucent ribbon of silk along a centre curve: `width` (fraction of height) swells and narrows where it
 * twists, its colour runs along `stops` from left to right, and a fold of light runs along it.
 */
function ribbon(buf, { centre, width = 0.18, twist = [], stops, opacity = 0.85, gloss = 0.45, shade = 0.35, shadow = 0.25, shadowSize = 0.06 }) {
  const { ys, normal } = columns(curve(centre))
  const color = ramp(stops)
  const c = [0, 0, 0]
  const white = [1, 1, 1]
  const shadowPx = shadowSize * H
  for (let x = 0; x < W; x++) {
    const u = x / (W - 1)
    const turn = twist.reduce((sum, [freq, phase]) => sum * Math.cos(Math.PI * 2 * (freq * u + phase)), 1)
    const half = Math.max(1.5, (width * H * (0.18 + 0.82 * Math.abs(turn))) / 2)
    // Which way the silk faces: the fold of light slides across and fades out where it turns edge-on.
    const face = Math.max(-1, Math.min(1, turn * 1.8))
    const n = normal[x]
    color(u, c)
    const base = [c[0], c[1], c[2]]
    for (let y = 0; y < H; y++) {
      const d = (y - ys[x]) * n
      const s = d / half
      const i = (y * W + x) * 3
      // Shadow below the ribbon.
      if (s > 1) {
        const dark = shadow * Math.exp(-(d - half) / shadowPx) * opacity
        if (dark > 0.002) { const keep = 1 - dark; buf[i] *= keep; buf[i + 1] *= keep; buf[i + 2] *= keep }
        continue
      }
      if (s < -1 - 1 / half) continue
      const cover = Math.min(1, (1 - Math.abs(s)) * half + 0.5) * opacity
      const f = s * face
      const light = 1 - shade * (0.5 + 0.5 * f) * (0.5 + 0.5 * f)
      c[0] = base[0] * light; c[1] = base[1] * light; c[2] = base[2] * light
      const g = gloss * Math.exp(-(((f + 0.42) / 0.22) ** 2)) * (0.35 + 0.65 * Math.abs(turn))
      if (g > 0.002) { c[0] += (white[0] - c[0]) * g; c[1] += (white[1] - c[1]) * g; c[2] += (white[2] - c[2]) * g }
      mixInto(buf, i, c, cover)
    }
  }
}

/** A soft round glow (a low sun, a lamp behind the sheets), added in light. */
function glow(buf, { x: gx, y: gy, r, color, strength = 0.6 }) {
  const rgb = hex(color)
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const dx = (x / W - gx) * ASPECT, dy = y / H - gy
      const a = strength * Math.exp(-(dx * dx + dy * dy) / (r * r))
      if (a < 0.002) continue
      const i = (y * W + x) * 3
      buf[i] += rgb[0] * a; buf[i + 1] += rgb[1] * a; buf[i + 2] += rgb[2] * a
    }
  }
}

/** Darker towards the corners. */
function vignette(buf, strength) {
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const dx = (x / W - 0.5) * 2, dy = (y / H - 0.5) * 2
      const keep = 1 - strength * Math.min(1, (dx * dx + dy * dy) / 2) ** 1.5
      const i = (y * W + x) * 3
      buf[i] *= keep; buf[i + 1] *= keep; buf[i + 2] *= keep
    }
  }
}

/**
 * Satin: a sheet of silk lit from the top left. A height field of a few long, gently warped folds gives each pixel
 * a surface normal; the colour runs along `stops` across the frame (and a little with the height), shaded by the
 * light, with a soft sheen on the crests and a tight highlight where a fold faces the light.
 */
function satin(buf, { stops, angle = 120, folds, warp = 0.035, light = [-0.45, -0.65, 0.62], relief = 1.2, sheen = 0.25, gloss = 0.5, shine = 45, ambient = 0.25, tint = 0.18, opacity = 1, seed = 21 }) {
  const color = ramp(stops)
  const rad = (angle * Math.PI) / 180
  const gx = Math.sin(rad), gy = -Math.cos(rad)
  const span = Math.abs(gx) * ASPECT + Math.abs(gy)
  const L = Math.hypot(...light), lx = light[0] / L, ly = light[1] / L, lz = light[2] / L
  // Half vector between the light and a viewer straight ahead.
  const hl = Math.hypot(lx, ly, lz + 1), hx = lx / hl, hy = ly / hl, hz = (lz + 1) / hl
  const waves = folds.map(([amp, freq, dir, phase]) => { const r = (dir * Math.PI) / 180; return [amp, freq * Math.PI * 2, Math.cos(r), Math.sin(r), phase * Math.PI * 2] })
  const height = (x, y) => {
    const wx = x + warp * fbm(x * 1.3, y * 1.3, seed), wy = y + warp * fbm(x * 1.3 + 7, y * 1.3 + 3, seed + 5)
    let h = 0
    for (const [amp, freq, dx, dy, phase] of waves) h += amp * Math.sin((wx * dx + wy * dy) * freq + phase)
    return h
  }
  const c = [0, 0, 0]
  const e = 1 / H
  for (let y = 0; y < H; y++) {
    const v = y / H
    for (let x = 0; x < W; x++) {
      const px = (x / W) * ASPECT
      const h = height(px, v)
      const sx = (height(px + e, v) - h) / e * relief, sy = (height(px, v + e) - h) / e * relief
      const nl = Math.hypot(sx, sy, 1), nx = -sx / nl, ny = -sy / nl, nz = 1 / nl
      const t = ((px - ASPECT / 2) * gx + (v - 0.5) * gy) / span + 0.5 + tint * h
      color(t, c)
      const diffuse = Math.max(0, nx * lx + ny * ly + nz * lz)
      const shade = ambient + (1 - ambient) * diffuse
      const spec = gloss * Math.max(0, nx * hx + ny * hy + nz * hz) ** shine
      const crest = sheen * Math.max(0, h) * diffuse
      const i = (y * W + x) * 3
      const lift = Math.min(1, spec + crest * 0.5)
      for (let k = 0; k < 3; k++) {
        // Highlights take the silk's own colour, brightened, so they shine rather than turn milky.
        const glint = Math.min(1, c[k] * 2.2 + 0.18)
        const lit = c[k] * shade + (glint - c[k] * shade) * lift
        buf[i + k] += (lit - buf[i + k]) * opacity
      }
    }
  }
}

/**
 * Light trails: glowing ribbons of colour sweeping across a dark field, each a soft halo round a bright core,
 * added in light so where they cross they bloom. `paths` are curves (as for sheets) with a width and colour.
 */
function trails(buf, { paths, core = 0.6, halo = 1, opacity = 1 }) {
  for (const { line, width = 0.06, color: tone, glow = 3, strength = 1 } of paths) {
    const { ys, normal } = columns(curve(line))
    const rgb = hex(tone)
    const half = width * H / 2
    for (let x = 0; x < W; x++) {
      const n = normal[x]
      // Fades in from the left edge of the curve's span, like a ribbon of light coming out of the dark.
      for (let y = 0; y < H; y++) {
        const d = Math.abs(y - ys[x]) * n
        const inner = Math.exp(-((d / half) ** 2))
        const outer = Math.exp(-d / (half * glow))
        const a = strength * opacity * (core * inner + halo * 0.35 * outer)
        if (a < 0.001) continue
        const i = (y * W + x) * 3
        buf[i] += rgb[0] * a; buf[i + 1] += rgb[1] * a; buf[i + 2] += rgb[2] * a
        // The very centre runs hot, towards white.
        const hot = strength * opacity * core * 0.35 * inner ** 4
        if (hot > 0.001) { buf[i] += hot; buf[i + 1] += hot; buf[i + 2] += hot }
      }
    }
  }
}

/** Soft tone mapping: keeps added light (trails, glows) from clipping into flat white. */
function tonemap(buf, { exposure = 1 } = {}) {
  for (let i = 0; i < buf.length; i++) {
    const v = buf[i] * exposure
    buf[i] = v / (1 + v * 0.35) * 1.35
  }
}

/**
 * Holo: an iridescent ring, colour sweeping round a centre (a conic ramp over `stops`) and fading softly in and out
 * across `radius`, like light caught in a soap film. Added over the base with `strength`.
 */
function holo(buf, { x: cx, y: cy, radius = 0.4, width = 0.22, stops, turn = 0, strength = 1, inner = 0.15 }) {
  const color = ramp(stops)
  const c = [0, 0, 0]
  for (let y = 0; y < H; y++) {
    const v = y / H
    for (let x = 0; x < W; x++) {
      const dx = (x / W - cx) * ASPECT, dy = v - cy
      const r = Math.hypot(dx, dy)
      const ring = Math.exp(-(((r - radius) / width) ** 2)) + inner * Math.exp(-((r / radius) ** 2) * 2)
      if (ring < 0.002) continue
      const a = ((Math.atan2(dy, dx) / (Math.PI * 2) + 1 + turn) % 1)
      // Wrap the ramp round the circle without a seam: out and back.
      color(a < 0.5 ? a * 2 : 2 - a * 2, c)
      const k = Math.min(1, ring * strength)
      const i = (y * W + x) * 3
      mixInto(buf, i, c, k)
    }
  }
}

/** Stars: a deterministic scatter of small points, a few of them brighter with a soft glow. */
function stars(buf, { count = 900, seed = 3, bright = 0.9 }) {
  for (let n = 0; n < count; n++) {
    const sx = hash(n, 1, seed) * W, sy = hash(n, 2, seed) * H
    const size = (0.6 + hash(n, 3, seed) ** 6 * 2.4) * (H / 1600)
    const level = bright * (0.25 + 0.75 * hash(n, 4, seed) ** 2)
    const tint = hash(n, 5, seed)
    const rgb = tint < 0.2 ? [0.75, 0.85, 1] : tint > 0.9 ? [1, 0.85, 0.7] : [1, 1, 1]
    const reach = Math.ceil(size * 4)
    for (let y = Math.max(0, Math.floor(sy - reach)); y < Math.min(H, sy + reach); y++) {
      for (let x = Math.max(0, Math.floor(sx - reach)); x < Math.min(W, sx + reach); x++) {
        const d2 = ((x - sx) ** 2 + (y - sy) ** 2) / (size * size)
        const a = level * (Math.exp(-d2 * 1.5) + 0.12 * Math.exp(-d2 * 0.15))
        if (a < 0.002) continue
        const i = (y * W + x) * 3
        buf[i] += rgb[0] * a; buf[i + 1] += rgb[1] * a; buf[i + 2] += rgb[2] * a
      }
    }
  }
}

/**
 * Fluid: flowing colour, like inks marbled in water and lit from the top left. A height field is noise warped by
 * noise warped by noise (each layer of `fbm3` feeding the next), pulled towards a diagonal gradient along `angle` by
 * `flow` so the colours still travel across the frame. The colour runs along `stops` with that height; its slope
 * gives the surface a normal, so the folds are shaded, with a soft sheen and a tight gloss where they face the light.
 */
const fbm3 = (x, y, seed) => noise(x, y, seed) * 0.62 + noise(x * 2.03, y * 2.03, seed + 11) * 0.28 + noise(x * 4.01, y * 4.01, seed + 23) * 0.1
function fluid(buf, { stops, scale = 0.7, warp = 0.5, flow = 0.5, angle = 135, relief = 0.18, light = [-0.5, -0.6, 0.62], ambient = 0.6, sheen = 0.2, gloss = 0.28, shine = 24, opacity = 1, seed = 5 }) {
  const color = ramp(stops)
  const rad = (angle * Math.PI) / 180
  const gx = Math.sin(rad), gy = -Math.cos(rad)
  const span = Math.abs(gx) * ASPECT + Math.abs(gy)
  const height = new Float32Array(W * H)
  for (let y = 0; y < H; y++) {
    const v = y / H
    for (let x = 0; x < W; x++) {
      const u = x / W
      const px = u * ASPECT * scale, py = v * scale
      const qx = fbm3(px, py, seed), qy = fbm3(px + 5.2, py + 1.3, seed + 1)
      const rx = fbm3(px + warp * 4 * qx + 1.7, py + warp * 4 * qy + 9.2, seed + 2)
      const ry = fbm3(px + warp * 4 * qx + 8.3, py + warp * 4 * qy + 2.8, seed + 3)
      const n = fbm3(px + warp * 4 * rx, py + warp * 4 * ry, seed + 4)
      const along = ((u - 0.5) * ASPECT * gx + (v - 0.5) * gy) / span + 0.5
      height[y * W + x] = along * flow + (n * 0.5 + 0.5 + (rx - ry) * 0.25) * (1 - flow)
    }
  }
  // Stretch the heights to the full ramp, ignoring the outer 1 % so a few extremes don't wash it out.
  const sorted = height.filter((_, index) => index % 97 === 0).sort()
  const low = sorted[Math.floor(sorted.length * 0.01)], high = sorted[Math.floor(sorted.length * 0.99)]
  const range = Math.max(1e-6, high - low)
  const [lx, ly, lz] = light
  const ll = Math.hypot(lx, ly, lz)
  const hx = lx / ll, hy = ly / ll, hz = lz / ll + 1
  const hl = Math.hypot(hx, hy, hz)
  const c = [0, 0, 0]
  const k = relief * Math.min(W, H) * 0.9
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x
      const t = (height[i] - low) / range
      const dx = (height[Math.min(W - 1, x + 1) + y * W] - height[Math.max(0, x - 1) + y * W]) / range * k / 2
      const dy = (height[x + Math.min(H - 1, y + 1) * W] - height[x + Math.max(0, y - 1) * W]) / range * k / 2
      const nl = Math.hypot(dx, dy, 1)
      const nx = -dx / nl, ny = -dy / nl, nz = 1 / nl
      const diffuse = Math.max(0, (nx * lx + ny * ly + nz * lz) / ll)
      const spec = Math.max(0, (nx * hx + ny * hy + nz * hz) / hl) ** shine
      color(t, c)
      const lit = ambient + (1 - ambient) * diffuse
      const o = i * 3
      for (let ch = 0; ch < 3; ch++) {
        // The gloss takes the colour under it (plus a little white), so dark inks shine instead of going grey.
        const value = c[ch] * lit + sheen * diffuse * diffuse * c[ch] + gloss * spec * (c[ch] * 1.6 + 0.12)
        buf[o + ch] += (value - buf[o + ch]) * opacity
      }
    }
  }
}

const LAYERS = { field, sheet, ribbon, glow, satin, trails, holo, stars, fluid, tonemap, vignette: (buf, layer) => vignette(buf, layer.strength) }

/* ------------------------------------------------------------------ wallpapers */

// Light and dark, varied: layered sheets, silk ribbons, dunes and colour fields.
export const ART = {
  // Indigo sky falling into violet, rose and amber sheets that sweep up to the right: the default.
  horizon: [
    { type: "field", stops: ["#1a1d5c", "#3d2a8a", "#8a3f9e", "#e9786c"], angle: 20, clouds: [{ x: 0.85, y: 0.1, r: 0.35, color: "#6a5ae0", alpha: 0.45 }] },
    { type: "glow", x: 0.7, y: 0.45, r: 0.3, color: "#ff9d7a", strength: 0.3 },
    { type: "sheet", edge: { y: 0.36, tilt: -0.42, terms: [[0.08, 0.55, 0.1], [0.02, 1.7, 0.4]] }, stops: ["#8c5ce0", "#5a33a8", "#24175e"], depth: 0.55, rim: 0.3, shadow: 0.4, shadowSize: 0.07 },
    { type: "sheet", edge: { y: 0.55, tilt: -0.46, terms: [[0.09, 0.5, 0.45], [0.02, 1.5, 0.2]] }, stops: ["#ff7fb0", "#c7418f", "#4d1866"], depth: 0.5, rim: 0.32, shadow: 0.45, shadowSize: 0.07 },
    { type: "sheet", edge: { y: 0.72, tilt: -0.44, terms: [[0.08, 0.6, 0.75], [0.018, 1.9, 0.1]] }, stops: ["#ffaa7c", "#ee5f6f", "#701c50"], depth: 0.4, rim: 0.34, shadow: 0.45, shadowSize: 0.06 },
    { type: "sheet", edge: { y: 0.9, tilt: -0.4, terms: [[0.07, 0.55, 0.25], [0.015, 2.2, 0.6]] }, stops: ["#ffd59c", "#ff8c5a", "#a32f48"], depth: 0.3, rim: 0.36, shadow: 0.45, shadowSize: 0.06 },
    { type: "vignette", strength: 0.22 },
  ],
  // Deep ocean blues, layered like swell seen from above.
  tide: [
    { type: "field", stops: ["#0a1846", "#123689", "#1d68cc"], angle: 20, clouds: [{ x: 0.2, y: 0.15, r: 0.4, color: "#2a59c9", alpha: 0.5 }] },
    { type: "sheet", edge: { y: 0.24, tilt: 0.38, terms: [[0.1, 0.5, 0.15], [0.025, 1.6, 0.3]] }, stops: ["#2f7de8", "#1846a8", "#0b2466"], depth: 0.6, rim: 0.22, shadow: 0.42, shadowSize: 0.07 },
    { type: "sheet", edge: { y: 0.44, tilt: 0.36, terms: [[0.11, 0.45, 0.4], [0.025, 1.4, 0.7]] }, stops: ["#3fa8f5", "#1d64cc", "#0d2e7a"], depth: 0.55, rim: 0.26, shadow: 0.45, shadowSize: 0.07 },
    { type: "sheet", edge: { y: 0.63, tilt: 0.34, terms: [[0.1, 0.55, 0.65], [0.02, 1.8, 0.1]] }, stops: ["#6fd0ff", "#2a8be6", "#103c92"], depth: 0.45, rim: 0.3, shadow: 0.45, shadowSize: 0.07 },
    { type: "sheet", edge: { y: 0.82, tilt: 0.3, terms: [[0.08, 0.6, 0.9], [0.018, 2.1, 0.5]] }, stops: ["#b0ecff", "#4cb2f0", "#1a56b0"], depth: 0.35, rim: 0.34, shadow: 0.45, shadowSize: 0.06 },
    { type: "vignette", strength: 0.2 },
  ],
  // Pale morning: cream, blush and apricot sheets with a lilac haze.
  daybreak: [
    { type: "field", stops: ["#fbf4ee", "#f5dfd8", "#eccbd3"], angle: 0, clouds: [{ x: 0.85, y: 0.12, r: 0.4, color: "#e2d6f6", alpha: 0.75 }, { x: 0.12, y: 0.18, r: 0.35, color: "#fff4e2", alpha: 0.75 }] },
    { type: "sheet", edge: { y: 0.4, tilt: 0.36, terms: [[0.09, 0.5, 0.2], [0.02, 1.6, 0.6]] }, stops: ["#f3cfd6", "#e6a9b8", "#c98aa6"], depth: 0.55, rim: 0.5, shadow: 0.13, shadowSize: 0.07 },
    { type: "sheet", edge: { y: 0.58, tilt: 0.38, terms: [[0.1, 0.45, 0.65], [0.02, 1.4, 0.1]] }, stops: ["#fad6c0", "#f0ab98", "#d98289"], depth: 0.5, rim: 0.55, shadow: 0.15, shadowSize: 0.07 },
    { type: "sheet", edge: { y: 0.76, tilt: 0.34, terms: [[0.09, 0.55, 0.35], [0.018, 1.9, 0.8]] }, stops: ["#ffe5c9", "#f8bf98", "#ea9680"], depth: 0.4, rim: 0.6, shadow: 0.16, shadowSize: 0.06 },
    { type: "sheet", edge: { y: 0.93, tilt: 0.3, terms: [[0.06, 0.6, 0.1]] }, stops: ["#fff2e3", "#fcd5b4"], depth: 0.25, rim: 0.55, shadow: 0.15, shadowSize: 0.05 },
  ],
  // Cool silk ribbons in periwinkle and lilac over a near-white field.
  mist: [
    { type: "field", stops: ["#f6f7fc", "#eaedf8", "#e1e4f4"], angle: 30, clouds: [{ x: 0.2, y: 0.85, r: 0.4, color: "#dbe6fb", alpha: 0.8 }, { x: 0.85, y: 0.15, r: 0.35, color: "#efe6f9", alpha: 0.8 }] },
    { type: "ribbon", centre: { y: 0.34, tilt: 0.5, terms: [[0.13, 0.42, 0.12], [0.025, 1.2, 0.3]] }, width: 0.3, twist: [[0.4, 0.1]], stops: ["#a9bdf5", "#8fa4ee", "#b6a3ee"], opacity: 0.9, gloss: 0.6, shade: 0.32, shadow: 0.12, shadowSize: 0.07 },
    { type: "ribbon", centre: { y: 0.66, tilt: 0.46, terms: [[0.14, 0.4, 0.5], [0.025, 1.1, 0.8]] }, width: 0.36, twist: [[0.44, 0.36]], stops: ["#8fb2f5", "#7c93ea", "#a58ee8"], opacity: 0.9, gloss: 0.65, shade: 0.34, shadow: 0.14, shadowSize: 0.08 },
  ],
  // Warm sand dunes under a pale sky, lit from the left.
  dune: [
    { type: "field", stops: [[0, "#e6edf5"], [0.42, "#f5ebdf"], [1, "#f1d1af"]], angle: 0, warp: 0.03, clouds: [{ x: 0.25, y: 0.28, r: 0.3, color: "#fff8ee", alpha: 0.8 }] },
    { type: "sheet", edge: { y: 0.48, tilt: 0.06, terms: [[0.05, 0.8, 0.3], [0.02, 2.4, 0.1]] }, stops: ["#ebc7a3", "#e0b18a"], depth: 0.3, rim: 0.3, rimSize: 0.005, shadow: 0.06, sun: 0.08, sunX: 0.3, seed: 3 },
    { type: "sheet", edge: { y: 0.58, tilt: -0.08, terms: [[0.08, 0.6, 0.6], [0.025, 1.9, 0.4]] }, stops: ["#e7b689", "#d69a69"], depth: 0.35, rim: 0.32, rimSize: 0.005, shadow: 0.08, sun: 0.12, sunX: 0.45, seed: 5 },
    { type: "sheet", edge: { y: 0.7, tilt: 0.1, terms: [[0.09, 0.55, 0.15], [0.025, 1.7, 0.7]] }, stops: ["#e1a674", "#c47b4e"], depth: 0.35, rim: 0.32, rimSize: 0.005, shadow: 0.1, sun: 0.16, sunX: 0.6, seed: 7 },
    { type: "sheet", edge: { y: 0.85, tilt: -0.08, terms: [[0.07, 0.7, 0.45], [0.02, 2, 0.2]] }, stops: ["#d6925f", "#ad633b"], depth: 0.3, rim: 0.32, rimSize: 0.005, shadow: 0.12, sun: 0.18, sunX: 0.35, seed: 9 },
  ],
  // A soft pastel colour field, peach, rose and lilac, with two pale veils drifting across it.
  bloom: [
    { type: "field", stops: ["#fde6e0", "#f6cfe3", "#dccff7"], angle: 120, warp: 0.18, seed: 4, clouds: [
      { x: 0.12, y: 0.18, r: 0.36, color: "#ffc6a2", alpha: 0.95 },
      { x: 0.72, y: 0.22, r: 0.32, color: "#f2a3cc", alpha: 0.85 },
      { x: 0.42, y: 0.86, r: 0.42, color: "#b7acf2", alpha: 0.9 },
      { x: 0.94, y: 0.88, r: 0.3, color: "#a4d0f5", alpha: 0.8 },
    ] },
    { type: "sheet", edge: { y: 0.52, tilt: -0.4, terms: [[0.1, 0.45, 0.2], [0.02, 1.4, 0.6]] }, stops: ["#fbe3f0", "#efc4e2", "#d2b8f0"], depth: 0.6, rim: 0.55, rimSize: 0.02, shadow: 0.08, shadowSize: 0.09, opacity: 0.6 },
    { type: "sheet", edge: { y: 0.76, tilt: -0.36, terms: [[0.09, 0.5, 0.65], [0.02, 1.7, 0.1]] }, stops: ["#f9e4ff", "#d9c6f6", "#b9a8ee"], depth: 0.45, rim: 0.6, rimSize: 0.02, shadow: 0.1, shadowSize: 0.08, opacity: 0.65 },
  ],
  // Mint and teal sheets on a pale aqua field.
  seafoam: [
    { type: "field", stops: ["#f0fbf7", "#dbf3ee", "#c9ece7"], angle: 0, clouds: [{ x: 0.8, y: 0.12, r: 0.35, color: "#e8f8ff", alpha: 0.8 }] },
    { type: "sheet", edge: { y: 0.38, tilt: -0.34, terms: [[0.09, 0.5, 0.2], [0.02, 1.7, 0.5]] }, stops: ["#bfeadf", "#99d9cc", "#76c4bb"], depth: 0.5, rim: 0.45, shadow: 0.1, shadowSize: 0.07 },
    { type: "sheet", edge: { y: 0.56, tilt: -0.38, terms: [[0.1, 0.45, 0.55], [0.02, 1.5, 0.2]] }, stops: ["#9fe0d2", "#5cc0b4", "#2e9a99"], depth: 0.45, rim: 0.48, shadow: 0.13, shadowSize: 0.07 },
    { type: "sheet", edge: { y: 0.73, tilt: -0.36, terms: [[0.09, 0.55, 0.85], [0.02, 1.9, 0.3]] }, stops: ["#7fd3c6", "#3eaaa6", "#1d7a86"], depth: 0.4, rim: 0.48, shadow: 0.15, shadowSize: 0.06 },
    { type: "sheet", edge: { y: 0.9, tilt: -0.3, terms: [[0.06, 0.65, 0.4]] }, stops: ["#5cc0b9", "#228b93", "#145f74"], depth: 0.3, rim: 0.48, shadow: 0.16, shadowSize: 0.05 },
  ],
  // Glossy blue and violet silk on near-black.
  silk: [
    { type: "field", stops: ["#06070e", "#0c0f22", "#110b24"], angle: 40, clouds: [{ x: 0.7, y: 0.45, r: 0.45, color: "#1a1c4a", alpha: 0.7 }] },
    { type: "ribbon", centre: { y: 0.24, tilt: 0.55, terms: [[0.15, 0.42, 0.15], [0.03, 1.2, 0.3]] }, width: 0.34, twist: [[0.42, 0.12]], stops: ["#1e3ba8", "#3a5ff0", "#7a5cf0"], opacity: 0.85, gloss: 0.55, shade: 0.6, shadow: 0.5, shadowSize: 0.08 },
    { type: "ribbon", centre: { y: 0.52, tilt: 0.5, terms: [[0.16, 0.38, 0.5], [0.03, 1.1, 0.8]] }, width: 0.42, twist: [[0.46, 0.36]], stops: ["#2a50d8", "#5a6cf5", "#b06cf2"], opacity: 0.88, gloss: 0.6, shade: 0.6, shadow: 0.55, shadowSize: 0.08 },
    { type: "ribbon", centre: { y: 0.8, tilt: 0.46, terms: [[0.13, 0.45, 0.8], [0.03, 1.4, 0.2]] }, width: 0.3, twist: [[0.4, 0.66]], stops: ["#1a3cb8", "#3f6cf0", "#8d5cf0"], opacity: 0.85, gloss: 0.55, shade: 0.6, shadow: 0.5, shadowSize: 0.08 },
    { type: "vignette", strength: 0.3 },
  ],
  // Dusk over dark dunes: plum sky, a low orange sun.
  canyon: [
    { type: "field", stops: [[0, "#1a1033"], [0.38, "#4a1d4f"], [0.6, "#c04d5a"], [1, "#2a0f1f"]], angle: 0, warp: 0.03 },
    { type: "glow", x: 0.66, y: 0.48, r: 0.2, color: "#ffa05a", strength: 0.6 },
    { type: "sheet", edge: { y: 0.53, tilt: -0.06, terms: [[0.045, 0.8, 0.3], [0.015, 2.4, 0.1]] }, stops: ["#7a2c4a", "#5a1f3c"], depth: 0.3, rim: 0.22, rimSize: 0.004, shadow: 0.22, sun: 0.14, sunX: 0.66, seed: 3 },
    { type: "sheet", edge: { y: 0.64, tilt: 0.08, terms: [[0.07, 0.6, 0.6], [0.02, 1.8, 0.4]] }, stops: ["#5c1f3d", "#3e142e"], depth: 0.3, rim: 0.22, rimSize: 0.004, shadow: 0.3, sun: 0.18, sunX: 0.6, seed: 5 },
    { type: "sheet", edge: { y: 0.77, tilt: -0.1, terms: [[0.08, 0.55, 0.15], [0.025, 1.6, 0.7]] }, stops: ["#3f1530", "#280c22"], depth: 0.3, rim: 0.22, rimSize: 0.004, shadow: 0.34, sun: 0.22, sunX: 0.7, seed: 7 },
    { type: "sheet", edge: { y: 0.9, tilt: 0.06, terms: [[0.05, 0.7, 0.45], [0.018, 2, 0.2]] }, stops: ["#261020", "#150812"], depth: 0.25, rim: 0.16, rimSize: 0.004, shadow: 0.36, sun: 0.22, sunX: 0.5, seed: 9 },
  ],
  // Teal and green light ribbons over a polar night.
  polar: [
    { type: "field", stops: ["#03101a", "#06212b", "#041519"], angle: 10, clouds: [{ x: 0.3, y: 0.35, r: 0.45, color: "#0c3a44", alpha: 0.7 }] },
    { type: "ribbon", centre: { y: 0.3, tilt: -0.5, terms: [[0.15, 0.38, 0.1], [0.035, 1.1, 0.6]] }, width: 0.38, twist: [[0.42, 0.22]], stops: ["#1fd1a3", "#19b6c9", "#2a7fe0"], opacity: 0.7, gloss: 0.5, shade: 0.65, shadow: 0.4, shadowSize: 0.08 },
    { type: "ribbon", centre: { y: 0.56, tilt: -0.46, terms: [[0.16, 0.42, 0.45], [0.03, 1.3, 0.2]] }, width: 0.44, twist: [[0.46, 0.56]], stops: ["#5be3a0", "#22c4b8", "#1d8fd6"], opacity: 0.72, gloss: 0.55, shade: 0.65, shadow: 0.45, shadowSize: 0.08 },
    { type: "ribbon", centre: { y: 0.82, tilt: -0.4, terms: [[0.12, 0.45, 0.8]] }, width: 0.28, twist: [[0.4, 0.9]], stops: ["#18a487", "#138fa6", "#1a63b8"], opacity: 0.7, gloss: 0.5, shade: 0.65, shadow: 0.4, shadowSize: 0.08 },
    { type: "vignette", strength: 0.3 },
  ],
  // Wine and rose sheets with a warm glow behind.
  velvet: [
    { type: "field", stops: ["#1c0712", "#3d0d24", "#5e1431"], angle: 160, clouds: [{ x: 0.3, y: 0.3, r: 0.4, color: "#7a1a3c", alpha: 0.55 }] },
    { type: "glow", x: 0.3, y: 0.3, r: 0.3, color: "#ff5a7a", strength: 0.16 },
    { type: "sheet", edge: { y: 0.34, tilt: -0.5, terms: [[0.09, 0.45, 0.15], [0.025, 1.5, 0.45]] }, stops: ["#a3264f", "#6b143a", "#3a0a22"], depth: 0.55, rim: 0.2, shadow: 0.5, shadowSize: 0.07 },
    { type: "sheet", edge: { y: 0.53, tilt: -0.48, terms: [[0.1, 0.4, 0.5], [0.025, 1.3, 0.1]] }, stops: ["#d94a6e", "#962248", "#4a0c2a"], depth: 0.5, rim: 0.24, shadow: 0.55, shadowSize: 0.07 },
    { type: "sheet", edge: { y: 0.71, tilt: -0.46, terms: [[0.09, 0.5, 0.85], [0.02, 1.7, 0.6]] }, stops: ["#f27c8c", "#c23a5c", "#621134"], depth: 0.4, rim: 0.28, shadow: 0.55, shadowSize: 0.07 },
    { type: "sheet", edge: { y: 0.89, tilt: -0.42, terms: [[0.07, 0.55, 0.3]] }, stops: ["#ffa8a0", "#e0606f", "#7d1840"], depth: 0.3, rim: 0.32, shadow: 0.55, shadowSize: 0.06 },
    { type: "vignette", strength: 0.25 },
  ],
  // Quiet neutral greys for when the work should be the only colour.
  graphite: [
    { type: "field", stops: ["#15171b", "#202329", "#2a2d34"], angle: 0, clouds: [{ x: 0.75, y: 0.2, r: 0.4, color: "#353841", alpha: 0.6 }] },
    { type: "sheet", edge: { y: 0.4, tilt: 0.36, terms: [[0.09, 0.5, 0.2], [0.02, 1.6, 0.6]] }, stops: ["#3a3e46", "#2a2d33", "#1b1d21"], depth: 0.55, rim: 0.12, shadow: 0.55, shadowSize: 0.08 },
    { type: "sheet", edge: { y: 0.6, tilt: 0.38, terms: [[0.1, 0.45, 0.6], [0.02, 1.4, 0.1]] }, stops: ["#4a4e57", "#33363d", "#1e2024"], depth: 0.5, rim: 0.14, shadow: 0.6, shadowSize: 0.08 },
    { type: "sheet", edge: { y: 0.8, tilt: 0.34, terms: [[0.08, 0.55, 0.35], [0.018, 1.9, 0.8]] }, stops: ["#5b606a", "#3d4048", "#23252a"], depth: 0.4, rim: 0.16, shadow: 0.6, shadowSize: 0.07 },
    { type: "vignette", strength: 0.3 },
  ],
  // Night over a mountain range: deep blue sky, violet and teal ridges rising to the right.
  ridge: [
    { type: "field", stops: ["#070b24", "#142a66", "#3b3f9e"], angle: 15, clouds: [{ x: 0.75, y: 0.15, r: 0.4, color: "#4b4fc4", alpha: 0.4 }] },
    { type: "glow", x: 0.78, y: 0.32, r: 0.22, color: "#8fb4ff", strength: 0.25 },
    { type: "sheet", edge: { y: 0.42, tilt: -0.3, terms: [[0.07, 0.7, 0.2], [0.025, 2.1, 0.5]] }, stops: ["#5a5fd8", "#3a3a9e", "#1a1a52"], depth: 0.55, rim: 0.28, shadow: 0.45, shadowSize: 0.07 },
    { type: "sheet", edge: { y: 0.58, tilt: -0.34, terms: [[0.08, 0.6, 0.55], [0.025, 1.8, 0.1]] }, stops: ["#7a4fd0", "#4a2c96", "#20124e"], depth: 0.5, rim: 0.3, shadow: 0.5, shadowSize: 0.07 },
    { type: "sheet", edge: { y: 0.74, tilt: -0.3, terms: [[0.07, 0.65, 0.85], [0.02, 2, 0.3]] }, stops: ["#2fb5c9", "#1e6f9e", "#0f2f5a"], depth: 0.4, rim: 0.34, shadow: 0.5, shadowSize: 0.06 },
    { type: "sheet", edge: { y: 0.9, tilt: -0.26, terms: [[0.05, 0.7, 0.4]] }, stops: ["#1d7e9a", "#0f4466", "#071a33"], depth: 0.3, rim: 0.3, shadow: 0.5, shadowSize: 0.05 },
    { type: "vignette", strength: 0.25 },
  ],
  // Rolling spring hills: pale sky, lime, green and teal slopes.
  meadow: [
    { type: "field", stops: ["#e8f3fb", "#d6ecf5", "#eef6e4"], angle: 0, clouds: [{ x: 0.2, y: 0.15, r: 0.35, color: "#ffffff", alpha: 0.85 }, { x: 0.8, y: 0.1, r: 0.3, color: "#dcefff", alpha: 0.8 }] },
    { type: "sheet", edge: { y: 0.46, tilt: 0.18, terms: [[0.07, 0.6, 0.3], [0.02, 1.8, 0.6]] }, stops: ["#c9e98a", "#9fd26a", "#6fb055"], depth: 0.45, rim: 0.5, shadow: 0.12, shadowSize: 0.07 },
    { type: "sheet", edge: { y: 0.6, tilt: -0.16, terms: [[0.08, 0.55, 0.7], [0.02, 1.6, 0.2]] }, stops: ["#93d47a", "#5cb46a", "#2f8a5e"], depth: 0.45, rim: 0.5, shadow: 0.14, shadowSize: 0.07 },
    { type: "sheet", edge: { y: 0.75, tilt: 0.14, terms: [[0.07, 0.6, 0.15], [0.02, 2, 0.8]] }, stops: ["#5fc39a", "#2f9a82", "#16705f"], depth: 0.4, rim: 0.48, shadow: 0.16, shadowSize: 0.06 },
    { type: "sheet", edge: { y: 0.9, tilt: -0.1, terms: [[0.05, 0.7, 0.5]] }, stops: ["#3aa58f", "#1a7a6c", "#0d5249"], depth: 0.3, rim: 0.45, shadow: 0.16, shadowSize: 0.05 },
  ],
  // Glowing orange and red silk curling across black.
  flare: [
    { type: "field", stops: ["#050304", "#120607", "#1a0807"], angle: 30, clouds: [{ x: 0.6, y: 0.5, r: 0.45, color: "#3a0f0a", alpha: 0.6 }] },
    { type: "ribbon", centre: { y: 0.3, tilt: 0.45, terms: [[0.16, 0.4, 0.1], [0.03, 1.2, 0.4]] }, width: 0.36, twist: [[0.42, 0.2]], stops: ["#ff9a3c", "#ff5a1f", "#c4161c"], opacity: 0.9, gloss: 0.6, shade: 0.6, shadow: 0.55, shadowSize: 0.08 },
    { type: "ribbon", centre: { y: 0.6, tilt: 0.4, terms: [[0.17, 0.38, 0.55], [0.03, 1.1, 0.1]] }, width: 0.44, twist: [[0.46, 0.5]], stops: ["#ffc14a", "#ff7a2a", "#e0262a"], opacity: 0.9, gloss: 0.65, shade: 0.6, shadow: 0.55, shadowSize: 0.08 },
    { type: "ribbon", centre: { y: 0.86, tilt: 0.36, terms: [[0.12, 0.45, 0.85]] }, width: 0.28, twist: [[0.4, 0.8]], stops: ["#ff6a3a", "#d92f2f", "#7a0e1e"], opacity: 0.85, gloss: 0.55, shade: 0.6, shadow: 0.5, shadowSize: 0.08 },
    { type: "vignette", strength: 0.3 },
  ],
  // Lavender and pink waves on a soft lilac field.
  lilac: [
    { type: "field", stops: ["#f6f0fc", "#ebe0f8", "#f7e4f0"], angle: 20, clouds: [{ x: 0.15, y: 0.2, r: 0.4, color: "#ffffff", alpha: 0.8 }, { x: 0.85, y: 0.8, r: 0.35, color: "#f3d6ec", alpha: 0.8 }] },
    { type: "sheet", edge: { y: 0.42, tilt: -0.36, terms: [[0.1, 0.48, 0.2], [0.02, 1.6, 0.5]] }, stops: ["#e2cdf6", "#c9a8ee", "#a988de"], depth: 0.5, rim: 0.55, shadow: 0.12, shadowSize: 0.07 },
    { type: "sheet", edge: { y: 0.6, tilt: -0.38, terms: [[0.1, 0.44, 0.6], [0.02, 1.5, 0.15]] }, stops: ["#f0c6e6", "#dc9ed2", "#b679c2"], depth: 0.45, rim: 0.55, shadow: 0.14, shadowSize: 0.07 },
    { type: "sheet", edge: { y: 0.78, tilt: -0.34, terms: [[0.08, 0.55, 0.9], [0.02, 1.9, 0.35]] }, stops: ["#f8d8ea", "#eab0d2", "#cf8ab8"], depth: 0.4, rim: 0.58, shadow: 0.15, shadowSize: 0.06 },
  ],
  // Navy depths falling into cyan shallows.
  abyss: [
    { type: "field", stops: ["#020818", "#061a3a", "#0a2a52"], angle: 180, clouds: [{ x: 0.5, y: 0.1, r: 0.5, color: "#0e3a6a", alpha: 0.5 }] },
    { type: "sheet", edge: { y: 0.3, tilt: 0.1, terms: [[0.08, 0.5, 0.2], [0.02, 1.6, 0.6]] }, stops: ["#0f3a7a", "#0a2654", "#041430"], depth: 0.6, rim: 0.2, shadow: 0.5, shadowSize: 0.08 },
    { type: "sheet", edge: { y: 0.5, tilt: -0.12, terms: [[0.09, 0.45, 0.55], [0.02, 1.5, 0.1]] }, stops: ["#1764a8", "#0d3d78", "#061e44"], depth: 0.55, rim: 0.24, shadow: 0.5, shadowSize: 0.08 },
    { type: "sheet", edge: { y: 0.7, tilt: 0.1, terms: [[0.08, 0.5, 0.85], [0.02, 1.8, 0.3]] }, stops: ["#22a0d0", "#13679e", "#08335e"], depth: 0.45, rim: 0.3, shadow: 0.5, shadowSize: 0.07 },
    { type: "sheet", edge: { y: 0.88, tilt: -0.08, terms: [[0.06, 0.6, 0.4]] }, stops: ["#4fd3e8", "#1e93c0", "#0b4a7a"], depth: 0.35, rim: 0.35, shadow: 0.5, shadowSize: 0.06 },
    { type: "vignette", strength: 0.25 },
  ],
  // Lemon, apricot and coral sheets in warm light.
  citrus: [
    { type: "field", stops: ["#fff8e6", "#ffefcc", "#ffe0c2"], angle: 0, clouds: [{ x: 0.8, y: 0.15, r: 0.35, color: "#fffbe8", alpha: 0.85 }] },
    { type: "sheet", edge: { y: 0.38, tilt: 0.36, terms: [[0.09, 0.5, 0.3], [0.02, 1.6, 0.7]] }, stops: ["#ffe28a", "#ffcb5a", "#f2a63a"], depth: 0.5, rim: 0.55, shadow: 0.12, shadowSize: 0.07 },
    { type: "sheet", edge: { y: 0.56, tilt: 0.38, terms: [[0.1, 0.45, 0.65], [0.02, 1.4, 0.2]] }, stops: ["#ffc27a", "#ff9e56", "#ea7440"], depth: 0.45, rim: 0.55, shadow: 0.14, shadowSize: 0.07 },
    { type: "sheet", edge: { y: 0.74, tilt: 0.34, terms: [[0.09, 0.55, 0.15], [0.018, 1.9, 0.5]] }, stops: ["#ffa98a", "#fb7a68", "#de4f5a"], depth: 0.4, rim: 0.55, shadow: 0.15, shadowSize: 0.06 },
    { type: "sheet", edge: { y: 0.91, tilt: 0.3, terms: [[0.06, 0.6, 0.6]] }, stops: ["#ff8a7a", "#ec5d64", "#c23a52"], depth: 0.3, rim: 0.5, shadow: 0.15, shadowSize: 0.05 },
  ],
  // Magenta and violet silk on deep plum.
  orchid: [
    { type: "field", stops: ["#12041a", "#240833", "#2e0a3a"], angle: 140, clouds: [{ x: 0.3, y: 0.6, r: 0.45, color: "#4a0f5a", alpha: 0.6 }] },
    { type: "ribbon", centre: { y: 0.28, tilt: -0.5, terms: [[0.15, 0.4, 0.2], [0.03, 1.2, 0.5]] }, width: 0.36, twist: [[0.42, 0.3]], stops: ["#e04fd0", "#a23ae0", "#5a2ad0"], opacity: 0.85, gloss: 0.6, shade: 0.6, shadow: 0.5, shadowSize: 0.08 },
    { type: "ribbon", centre: { y: 0.58, tilt: -0.46, terms: [[0.16, 0.42, 0.6], [0.03, 1.1, 0.15]] }, width: 0.44, twist: [[0.46, 0.66]], stops: ["#ff6ab8", "#d040d8", "#7a2ee0"], opacity: 0.88, gloss: 0.62, shade: 0.6, shadow: 0.55, shadowSize: 0.08 },
    { type: "ribbon", centre: { y: 0.86, tilt: -0.4, terms: [[0.12, 0.45, 0.9]] }, width: 0.28, twist: [[0.4, 0.95]], stops: ["#c83ab8", "#8a2ad0", "#4a1aa0"], opacity: 0.85, gloss: 0.55, shade: 0.6, shadow: 0.5, shadowSize: 0.08 },
    { type: "vignette", strength: 0.3 },
  ],
  // Ice: white, pale blue and steel sheets.
  glacial: [
    { type: "field", stops: ["#f7fbff", "#e8f2fc", "#dce9f6"], angle: 0, clouds: [{ x: 0.25, y: 0.15, r: 0.4, color: "#ffffff", alpha: 0.9 }] },
    { type: "sheet", edge: { y: 0.4, tilt: -0.3, terms: [[0.08, 0.55, 0.25], [0.02, 1.7, 0.5]] }, stops: ["#dceaf8", "#bcd5ee", "#98b8dc"], depth: 0.5, rim: 0.6, shadow: 0.1, shadowSize: 0.07 },
    { type: "sheet", edge: { y: 0.58, tilt: -0.34, terms: [[0.09, 0.5, 0.6], [0.02, 1.5, 0.1]] }, stops: ["#c4ddf5", "#9cc2ea", "#7299cc"], depth: 0.45, rim: 0.6, shadow: 0.12, shadowSize: 0.07 },
    { type: "sheet", edge: { y: 0.76, tilt: -0.3, terms: [[0.08, 0.55, 0.9], [0.02, 1.9, 0.4]] }, stops: ["#a8cdf0", "#7aa8dc", "#5078b4"], depth: 0.4, rim: 0.6, shadow: 0.14, shadowSize: 0.06 },
    { type: "sheet", edge: { y: 0.92, tilt: -0.26, terms: [[0.05, 0.65, 0.3]] }, stops: ["#8cb8e6", "#5f8cc8", "#3c5e9a"], depth: 0.3, rim: 0.55, shadow: 0.14, shadowSize: 0.05 },
  ],
  // Deep forest greens rising into jade.
  emerald: [
    { type: "field", stops: ["#020f0a", "#06261a", "#0a3324"], angle: 20, clouds: [{ x: 0.7, y: 0.2, r: 0.4, color: "#0f4a34", alpha: 0.55 }] },
    { type: "sheet", edge: { y: 0.36, tilt: 0.4, terms: [[0.09, 0.5, 0.15], [0.025, 1.6, 0.45]] }, stops: ["#1f8a5e", "#11603f", "#063222"], depth: 0.55, rim: 0.22, shadow: 0.5, shadowSize: 0.07 },
    { type: "sheet", edge: { y: 0.55, tilt: 0.42, terms: [[0.1, 0.45, 0.5], [0.025, 1.4, 0.1]] }, stops: ["#2fb07a", "#178a5a", "#0a4a30"], depth: 0.5, rim: 0.26, shadow: 0.55, shadowSize: 0.07 },
    { type: "sheet", edge: { y: 0.73, tilt: 0.4, terms: [[0.09, 0.5, 0.85], [0.02, 1.7, 0.6]] }, stops: ["#5fd6a0", "#25a878", "#0f5e42"], depth: 0.4, rim: 0.3, shadow: 0.55, shadowSize: 0.07 },
    { type: "sheet", edge: { y: 0.9, tilt: 0.36, terms: [[0.07, 0.55, 0.3]] }, stops: ["#9ae8c0", "#3fc08e", "#167050"], depth: 0.3, rim: 0.34, shadow: 0.55, shadowSize: 0.06 },
    { type: "vignette", strength: 0.25 },
  ],
  // Sunrise over the coast: rose sky, a warm sun, dusky blue headlands.
  sunrise: [
    { type: "field", stops: [[0, "#ffd9c2"], [0.4, "#ffb3a8"], [0.7, "#e88aa8"], [1, "#6a5a9e"]], angle: 0, warp: 0.04 },
    { type: "glow", x: 0.3, y: 0.42, r: 0.22, color: "#fff0c2", strength: 0.6 },
    { type: "sheet", edge: { y: 0.55, tilt: 0.08, terms: [[0.06, 0.7, 0.3], [0.02, 2.2, 0.1]] }, stops: ["#9a7ab8", "#7a5a9e"], depth: 0.3, rim: 0.3, rimSize: 0.005, shadow: 0.18, sun: 0.14, sunX: 0.3, seed: 3 },
    { type: "sheet", edge: { y: 0.67, tilt: -0.1, terms: [[0.08, 0.6, 0.6], [0.02, 1.8, 0.4]] }, stops: ["#6e5a9a", "#4e3e7e"], depth: 0.3, rim: 0.3, rimSize: 0.005, shadow: 0.22, sun: 0.16, sunX: 0.35, seed: 5 },
    { type: "sheet", edge: { y: 0.8, tilt: 0.1, terms: [[0.08, 0.55, 0.15], [0.025, 1.6, 0.7]] }, stops: ["#4a3e78", "#2e265a"], depth: 0.3, rim: 0.28, rimSize: 0.005, shadow: 0.26, sun: 0.18, sunX: 0.4, seed: 7 },
    { type: "sheet", edge: { y: 0.92, tilt: -0.06, terms: [[0.05, 0.7, 0.45]] }, stops: ["#2c2452", "#1a1538"], depth: 0.25, rim: 0.22, rimSize: 0.004, shadow: 0.3, sun: 0.18, sunX: 0.3, seed: 9 },
  ],
  // Blue and violet silk with a starlit glow.
  nebula: [
    { type: "field", stops: ["#03040e", "#0a0a24", "#140a2e"], angle: 60, clouds: [{ x: 0.3, y: 0.3, r: 0.4, color: "#1a1050", alpha: 0.7 }, { x: 0.8, y: 0.7, r: 0.4, color: "#0a2050", alpha: 0.6 }] },
    { type: "glow", x: 0.55, y: 0.5, r: 0.3, color: "#7a6cff", strength: 0.22 },
    { type: "ribbon", centre: { y: 0.36, tilt: 0.3, terms: [[0.18, 0.36, 0.25], [0.03, 1.2, 0.6]] }, width: 0.4, twist: [[0.44, 0.4]], stops: ["#38c8ff", "#4a6cf5", "#8a4cf0"], opacity: 0.8, gloss: 0.6, shade: 0.6, shadow: 0.5, shadowSize: 0.08 },
    { type: "ribbon", centre: { y: 0.66, tilt: 0.26, terms: [[0.16, 0.4, 0.7], [0.03, 1.1, 0.2]] }, width: 0.36, twist: [[0.42, 0.8]], stops: ["#b45cf5", "#6a4cf0", "#2a5ae0"], opacity: 0.82, gloss: 0.6, shade: 0.6, shadow: 0.5, shadowSize: 0.08 },
    { type: "vignette", strength: 0.32 },
  ],
  // Pastel sorbet: mint, peach and butter yellow with soft veils.
  sorbet: [
    { type: "field", stops: ["#c9f5e0", "#ffe2bf", "#ffc9da"], angle: 60, warp: 0.18, seed: 6, clouds: [
      { x: 0.15, y: 0.2, r: 0.38, color: "#8fe6c0", alpha: 0.9 },
      { x: 0.75, y: 0.15, r: 0.32, color: "#ffe680", alpha: 0.85 },
      { x: 0.45, y: 0.85, r: 0.4, color: "#ffa894", alpha: 0.9 },
      { x: 0.92, y: 0.75, r: 0.3, color: "#f5a3d0", alpha: 0.85 },
    ] },
    { type: "sheet", edge: { y: 0.55, tilt: 0.38, terms: [[0.1, 0.45, 0.3], [0.02, 1.4, 0.7]] }, stops: ["#ffe9c8", "#ffc4a8", "#ff9fae"], depth: 0.55, rim: 0.6, rimSize: 0.02, shadow: 0.1, shadowSize: 0.09, opacity: 0.7 },
    { type: "sheet", edge: { y: 0.78, tilt: 0.34, terms: [[0.09, 0.5, 0.75], [0.02, 1.7, 0.2]] }, stops: ["#d2fbe6", "#9fe8c6", "#6fd0ae"], depth: 0.45, rim: 0.6, rimSize: 0.02, shadow: 0.12, shadowSize: 0.08, opacity: 0.75 },
  ],
  // Silk: satin folds, lit from the top left.
  // Violet into magenta and a hot coral edge.
  amethyst: [
    { type: "satin", stops: ["#1b0f5c", "#4a1fb8", "#b02ac9", "#ff4f8b", "#ff9a5c"], angle: 115, folds: [[0.12, 0.45, 32, 0.1], [0.05, 1.0, 40, 0.4], [0.015, 1.9, 28, 0.7]] },
  ],
  // Deep navy through electric blue to ice.
  sapphire: [
    { type: "satin", stops: ["#04223f", "#0a4fa3", "#1a8de0", "#5fd0f5", "#c9f4ff"], angle: 140, folds: [[0.12, 0.45, 148, 0.3], [0.05, 1.0, 140, 0.1], [0.015, 2.0, 155, 0.5]], light: [0.5, -0.6, 0.62] },
  ],
  // Pale peach, rose and lilac, softly lit.
  blush: [
    { type: "satin", stops: ["#fde7d9", "#ffc1a8", "#ff8fa3", "#c77dff", "#7b8cff"], angle: 100, folds: [[0.11, 0.5, 28, 0.6], [0.045, 1.1, 36, 0.2], [0.015, 2.0, 22, 0.9]], ambient: 0.55, gloss: 0.4 },
  ],
  // Emerald and teal with a mint sheen.
  jade: [
    { type: "satin", stops: ["#02241f", "#045d4f", "#0c9a7a", "#3fd6a5", "#b8f7d4"], angle: 130, folds: [[0.12, 0.45, 38, 0.75], [0.05, 1.05, 30, 0.35], [0.015, 2.0, 45, 0.15]], seed: 33 },
  ],
  // Graphite silk with a silver sheen.
  noir: [
    { type: "satin", stops: ["#07080b", "#15171d", "#2a2e38", "#4a5060", "#8a93a6"], angle: 120, folds: [[0.12, 0.45, 145, 0.55], [0.05, 1.0, 152, 0.25], [0.015, 2.0, 138, 0.8]], light: [0.5, -0.6, 0.62], gloss: 0.6, seed: 41 },
  ],
  // Gold to tangerine to crimson.
  saffron: [
    { type: "satin", stops: ["#3d0710", "#9c1b25", "#e8492c", "#ff9a2e", "#ffd76a"], angle: 110, folds: [[0.12, 0.45, 24, 0.45], [0.05, 1.05, 32, 0.05], [0.015, 2.0, 18, 0.6]], seed: 52 },
  ],
  // Light: glowing ribbons sweeping out of the dark.
  neon: [
    { type: "field", stops: ["#05030f", "#0d0726", "#14092e"], angle: 20 },
    { type: "trails", paths: [
      { line: { y: 0.8, tilt: -0.75, terms: [[0.13, 0.42, 0.05]] }, width: 0.05, color: "#3d8bff", glow: 5 },
      { line: { y: 0.74, tilt: -0.7, terms: [[0.12, 0.45, 0.1]] }, width: 0.07, color: "#7b3cff", glow: 4 },
      { line: { y: 0.66, tilt: -0.62, terms: [[0.1, 0.5, 0.25]] }, width: 0.055, color: "#ff3d9a", glow: 4 },
      { line: { y: 0.58, tilt: -0.55, terms: [[0.09, 0.55, 0.4]] }, width: 0.045, color: "#ff8a3d", glow: 4 },
    ] },
    { type: "tonemap" },
    { type: "vignette", strength: 0.3 },
  ],
  // Cyan and blue ribbons arcing over midnight blue.
  comet: [
    { type: "field", stops: ["#020617", "#06133a", "#0a1f52"], angle: 160 },
    { type: "trails", paths: [
      { line: { y: 0.3, tilt: 0.55, terms: [[0.14, 0.4, 0.6]] }, width: 0.06, color: "#2563ff", glow: 5 },
      { line: { y: 0.38, tilt: 0.6, terms: [[0.13, 0.42, 0.55]] }, width: 0.05, color: "#22d3ee", glow: 4 },
      { line: { y: 0.46, tilt: 0.65, terms: [[0.12, 0.45, 0.5]] }, width: 0.035, color: "#a5f3fc", glow: 4, strength: 0.8 },
      { line: { y: 0.22, tilt: 0.5, terms: [[0.15, 0.38, 0.65]] }, width: 0.03, color: "#8b5cf6", glow: 5 },
    ] },
    { type: "tonemap" },
    { type: "vignette", strength: 0.3 },
  ],
  // Warm amber and rose ribbons over deep plum.
  afterglow: [
    { type: "field", stops: ["#12030f", "#24061c", "#3a0a24"], angle: 0 },
    { type: "trails", paths: [
      { line: { y: 0.55, tilt: -0.2, terms: [[0.16, 0.5, 0.2], [0.03, 1.4, 0.5]] }, width: 0.07, color: "#ff2d6f", glow: 4 },
      { line: { y: 0.6, tilt: -0.18, terms: [[0.15, 0.52, 0.25], [0.03, 1.3, 0.1]] }, width: 0.05, color: "#ff7a2d", glow: 4 },
      { line: { y: 0.66, tilt: -0.15, terms: [[0.14, 0.55, 0.3]] }, width: 0.035, color: "#ffc857", glow: 4, strength: 0.9 },
      { line: { y: 0.48, tilt: -0.22, terms: [[0.17, 0.48, 0.15]] }, width: 0.03, color: "#c026d3", glow: 5 },
    ] },
    { type: "tonemap" },
    { type: "vignette", strength: 0.3 },
  ],
  // Aura: big soft colour glows with fine grain.
  // Pastel lilac, sky and peach on white.
  halo: [
    { type: "field", stops: ["#f4f1ff", "#eee9ff"], angle: 0, warp: 0.06, seed: 8, clouds: [
      { x: 0.05, y: 0.1, r: 0.6, color: "#b49cff", alpha: 1 },
      { x: 0.95, y: 0.05, r: 0.55, color: "#8cc8ff", alpha: 1 },
      { x: 0.8, y: 0.95, r: 0.6, color: "#ffadc8", alpha: 1 },
      { x: 0.1, y: 1.0, r: 0.5, color: "#ffd29c", alpha: 1 },
    ] },
  ],
  // Saturated magenta, electric blue and orange melting together.
  prism: [
    { type: "field", stops: ["#2a0e63", "#3a1080"], angle: 0, warp: 0.06, seed: 12, clouds: [
      { x: 0.0, y: 0.0, r: 0.65, color: "#ff2db4", alpha: 1 },
      { x: 1.0, y: 0.1, r: 0.6, color: "#2a6bff", alpha: 1 },
      { x: 0.65, y: 1.05, r: 0.6, color: "#ff8a2a", alpha: 1 },
      { x: 0.1, y: 1.0, r: 0.45, color: "#9b3dff", alpha: 0.9 },
    ] },
    { type: "vignette", strength: 0.15 },
  ],
  // Indigo and violet glows on near black, like a screen at night.
  midnight: [
    { type: "field", stops: ["#030312", "#07071f"], angle: 0, warp: 0.06, seed: 15, clouds: [
      { x: 0.8, y: 0.85, r: 0.55, color: "#3b2bd6", alpha: 0.85 },
      { x: 0.2, y: 0.95, r: 0.4, color: "#7a1fd6", alpha: 0.7 },
      { x: 0.55, y: 0.6, r: 0.3, color: "#1f6bff", alpha: 0.55 },
    ] },
    { type: "vignette", strength: 0.2 },
  ],
  // More silk.
  // Champagne and rose gold, softly lit.
  champagne: [
    { type: "satin", stops: ["#f7e6d4", "#efc9a8", "#e2a58a", "#c9837c", "#a86a78"], angle: 120, folds: [[0.12, 0.45, 30, 0.2], [0.05, 1.0, 38, 0.55], [0.015, 2.0, 24, 0.3]], ambient: 0.5, gloss: 0.55, seed: 61 },
  ],
  // Pearl: near white with lilac and ice-blue shadows.
  pearl: [
    { type: "satin", stops: ["#f4f2fb", "#e4e2f5", "#cfd4f2", "#d9c9ef", "#f3eefc"], angle: 135, folds: [[0.12, 0.45, 150, 0.4], [0.05, 1.0, 142, 0.1], [0.015, 2.0, 158, 0.7]], light: [0.5, -0.6, 0.62], ambient: 0.62, gloss: 0.5, seed: 67 },
  ],
  // Plum: aubergine and wine, almost black in the folds.
  plum: [
    { type: "satin", stops: ["#0d0410", "#2a0a2e", "#56124f", "#8d1f6b", "#c2407f"], angle: 125, folds: [[0.12, 0.45, 36, 0.85], [0.05, 1.0, 44, 0.45], [0.015, 2.0, 30, 0.1]], gloss: 0.6, seed: 71 },
  ],
  // Aqua: turquoise into cyan with white light on the crests.
  aqua: [
    { type: "satin", stops: ["#013440", "#03707f", "#08aeb8", "#3fe0d0", "#bffcf1"], angle: 115, folds: [[0.12, 0.45, 150, 0.65], [0.05, 1.0, 140, 0.15], [0.015, 2.0, 160, 0.4]], light: [0.5, -0.6, 0.62], seed: 73 },
  ],
  // Cherry: deep red into hot pink.
  cherry: [
    { type: "satin", stops: ["#1f0208", "#5c0716", "#a3102e", "#e8285a", "#ff7ca3"], angle: 110, folds: [[0.12, 0.45, 26, 0.3], [0.05, 1.0, 34, 0.7], [0.015, 2.0, 20, 0.5]], seed: 79 },
  ],
  // Mint: pale mint and sky, very light.
  mint: [
    { type: "satin", stops: ["#eefcf5", "#c9f3e2", "#a2e6d6", "#9fd3f0", "#d6e8ff"], angle: 100, folds: [[0.12, 0.45, 32, 0.15], [0.05, 1.0, 40, 0.6], [0.015, 2.0, 26, 0.85]], ambient: 0.6, gloss: 0.45, seed: 83 },
  ],
  // More light.
  // Green and teal curtains of light over a night sky.
  borealis: [
    { type: "field", stops: ["#010a0d", "#03161c", "#052028"], angle: 0 },
    { type: "trails", paths: [
      { line: { y: 0.42, tilt: -0.3, terms: [[0.14, 0.5, 0.3], [0.04, 1.3, 0.1]] }, width: 0.09, color: "#16d98a", glow: 5 },
      { line: { y: 0.36, tilt: -0.28, terms: [[0.13, 0.52, 0.35], [0.04, 1.2, 0.6]] }, width: 0.05, color: "#2be0d0", glow: 5 },
      { line: { y: 0.5, tilt: -0.32, terms: [[0.15, 0.48, 0.25]] }, width: 0.04, color: "#7c4dff", glow: 6, strength: 0.7 },
    ] },
    { type: "stars", count: 500, seed: 9, bright: 0.6 },
    { type: "tonemap" },
    { type: "vignette", strength: 0.3 },
  ],
  // Pink and cyan ribbons crossing over deep violet.
  vapor: [
    { type: "field", stops: ["#0b0320", "#1a0640", "#2a0a52"], angle: 180 },
    { type: "trails", paths: [
      { line: { y: 0.35, tilt: 0.5, terms: [[0.12, 0.45, 0.2]] }, width: 0.06, color: "#ff3fd1", glow: 4 },
      { line: { y: 0.62, tilt: -0.5, terms: [[0.12, 0.45, 0.7]] }, width: 0.06, color: "#2ee6ff", glow: 4 },
      { line: { y: 0.48, tilt: 0.05, terms: [[0.1, 0.6, 0.45]] }, width: 0.03, color: "#b08cff", glow: 5, strength: 0.8 },
    ] },
    { type: "tonemap" },
    { type: "vignette", strength: 0.3 },
  ],
  // A dawn sky: gold and coral ribbons rising from the bottom.
  solstice: [
    { type: "field", stops: ["#0c0718", "#2a1030", "#5a1a3a"], angle: 0 },
    { type: "trails", paths: [
      { line: { y: 0.9, tilt: -0.1, terms: [[0.12, 0.4, 0.6], [0.03, 1.5, 0.2]] }, width: 0.08, color: "#ff5a3c", glow: 4 },
      { line: { y: 0.84, tilt: -0.12, terms: [[0.11, 0.42, 0.65]] }, width: 0.05, color: "#ffb03a", glow: 4 },
      { line: { y: 0.78, tilt: -0.14, terms: [[0.1, 0.45, 0.7]] }, width: 0.03, color: "#ffe28a", glow: 5, strength: 0.8 },
    ] },
    { type: "tonemap" },
    { type: "vignette", strength: 0.28 },
  ],
  // Aura.
  // Soft lavender, periwinkle and pink.
  lavender: [
    { type: "field", stops: ["#f3efff", "#ebe4ff"], angle: 0, warp: 0.06, seed: 18, clouds: [
      { x: 0.1, y: 0.05, r: 0.6, color: "#c4a8ff", alpha: 1 },
      { x: 0.95, y: 0.3, r: 0.55, color: "#a6b8ff", alpha: 1 },
      { x: 0.5, y: 1.05, r: 0.6, color: "#f6b5e6", alpha: 1 },
    ] },
  ],
  // Peach, coral and butter yellow.
  peony: [
    { type: "field", stops: ["#fff3ea", "#ffe9dc"], angle: 0, warp: 0.06, seed: 22, clouds: [
      { x: 0.0, y: 0.0, r: 0.6, color: "#ffb199", alpha: 1 },
      { x: 1.0, y: 0.0, r: 0.5, color: "#ffd98a", alpha: 1 },
      { x: 0.8, y: 1.0, r: 0.6, color: "#ff8fab", alpha: 1 },
      { x: 0.15, y: 1.0, r: 0.45, color: "#ffc3a0", alpha: 1 },
    ] },
  ],
  // Deep space: violet and blue nebula glow and a field of stars.
  cosmos: [
    { type: "field", stops: ["#02020a", "#050418"], angle: 0, warp: 0.1, seed: 25, clouds: [
      { x: 0.75, y: 0.35, r: 0.45, color: "#3a1c8f", alpha: 0.75 },
      { x: 0.3, y: 0.7, r: 0.4, color: "#0f3a8f", alpha: 0.6 },
      { x: 0.6, y: 0.55, r: 0.2, color: "#a33cc9", alpha: 0.45 },
    ] },
    { type: "stars", count: 1400, seed: 4, bright: 0.9 },
    { type: "tonemap" },
    { type: "vignette", strength: 0.25 },
  ],
  // Iris: an iridescent ring glowing on black.
  iris: [
    { type: "field", stops: ["#040407", "#08080f"], angle: 0 },
    { type: "holo", x: 0.5, y: 0.5, radius: 0.36, width: 0.08, stops: ["#ff4fa3", "#ffb54d", "#5cffc8", "#3d8bff", "#b04dff"], strength: 0.4, inner: 0 },
    { type: "holo", x: 0.5, y: 0.5, radius: 0.33, width: 0.045, stops: ["#ff4fa3", "#ffb54d", "#5cffc8", "#3d8bff", "#b04dff"], strength: 1, inner: 0 },
    { type: "holo", x: 0.5, y: 0.5, radius: 0.33, width: 0.012, stops: ["#ffd1e8", "#fff0c9", "#d4fff0", "#cfe0ff", "#ecd4ff"], strength: 0.8, inner: 0 },
    { type: "vignette", strength: 0.3 },
  ],
  // Opal: the same iridescence, pale, on white.
  opal: [
    { type: "field", stops: ["#fbfbfe", "#f3f3fa"], angle: 0 },
    { type: "holo", x: 0.66, y: 0.45, radius: 0.4, width: 0.25, stops: ["#ffb3d6", "#ffd9a0", "#aef5d6", "#a9c8ff", "#d6b3ff"], strength: 0.45, inner: 0, turn: 0.2 },
    { type: "holo", x: 0.66, y: 0.45, radius: 0.4, width: 0.07, stops: ["#ff9cc9", "#ffc97a", "#86eec0", "#86adff", "#c495ff"], strength: 0.9, inner: 0, turn: 0.2 },
  ],
  // Fluid.
  // Molten: black into wine, red, orange and gold, like lava cooling.
  molten: [{ type: "fluid", stops: ["#0a0204", "#3b0613", "#9c1b25", "#f0532a", "#ffb547"], angle: 140, seed: 101 }, { type: "vignette", strength: 0.2 }],
  // Indigo: navy and violet with a rose edge.
  indigo: [{ type: "fluid", stops: ["#050820", "#14206b", "#3f2fb8", "#8a49e6", "#f08bd0"], angle: 120, seed: 103 }, { type: "vignette", strength: 0.2 }],
  // Ultraviolet: electric magenta and blue.
  ultraviolet: [{ type: "fluid", stops: ["#12002e", "#4a0bb0", "#c21fe0", "#ff4fa8", "#3d7bff"], angle: 160, flow: 0.45, seed: 107 }, { type: "vignette", strength: 0.18 }],
  // Reef: deep teal, cyan and a little lime.
  reef: [{ type: "fluid", stops: ["#01161c", "#04474f", "#0b8f93", "#2fd4c1", "#c4f58a"], angle: 150, seed: 109 }, { type: "vignette", strength: 0.2 }],
  // Sunset: plum into pink, coral and amber.
  sunset: [{ type: "fluid", stops: ["#1c0a3a", "#5b1a6e", "#c23a7a", "#ff7a59", "#ffd08a"], angle: 180, flow: 0.6, seed: 113 }, { type: "vignette", strength: 0.15 }],
  // Obsidian: black glass with silver light, for when the work should be the only colour.
  obsidian: [{ type: "fluid", stops: ["#050506", "#141518", "#2c2e34", "#5a5d66", "#b9bcc6"], angle: 130, gloss: 0.5, sheen: 0.25, seed: 127 }, { type: "vignette", strength: 0.25 }],
  // Cotton: pale pink, baby blue and lilac.
  cotton: [{ type: "fluid", stops: ["#fff6f2", "#ffd3e2", "#d8c8ff", "#b8dcff", "#f4fbff"], angle: 120, ambient: 0.75, gloss: 0.2, seed: 131 }],
  // Sherbet: peach, tangerine, pink and butter.
  sherbet: [{ type: "fluid", stops: ["#fff4e0", "#ffd28a", "#ffa36c", "#ff7fa1", "#ffe8f0"], angle: 140, ambient: 0.72, gloss: 0.22, seed: 137 }],
  // Pistachio: mint, lime and cream with a little sky.
  pistachio: [{ type: "fluid", stops: ["#f7fbe9", "#d6f3b4", "#9fe0b0", "#8fd3e8", "#eefaf4"], angle: 110, ambient: 0.74, gloss: 0.2, seed: 139 }],
  // Frost: white, ice blue and lavender.
  frost: [{ type: "fluid", stops: ["#ffffff", "#e6f0ff", "#c3d6ff", "#d9c9ff", "#f6f4ff"], angle: 135, ambient: 0.78, gloss: 0.25, seed: 149 }],
}

/* ------------------------------------------------------------------ output */

function render(layers) {
  const buf = new Float32Array(W * H * 3)
  for (const layer of layers) LAYERS[layer.type](buf, layer)
  // Fine monochrome grain (with dithering, so gradients never band), then 8-bit sRGB.
  const out = new Uint8Array(W * H * 3)
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 3
      const grain = (hash(x, y, 77) + hash(x, y, 91) - 1) * 4.2
      for (let k = 0; k < 3; k++) out[i + k] = Math.max(0, Math.min(255, Math.round(linearToSrgb(Math.min(1, buf[i + k])) * 255 + grain)))
    }
  }
  return out
}

await mkdir(join(OUT, "thumbs"), { recursive: true })
const only = process.argv.slice(2)
for (const [id, layers] of Object.entries(ART)) {
  if (only.length && !only.includes(id)) continue
  const started = performance.now()
  const pixels = render(layers)
  const image = sharp(pixels, { raw: { width: W, height: H, channels: 3 } })
  const full = await image.clone().webp({ quality: 90, effort: 6, smartSubsample: true }).toFile(join(OUT, `${id}.webp`))
  await image.clone().resize(320, 200).webp({ quality: 82 }).toFile(join(OUT, "thumbs", `${id}.webp`))
  console.log(`${id}: ${(full.size / 1024).toFixed(0)} KB in ${((performance.now() - started) / 1000).toFixed(1)} s`)
}
