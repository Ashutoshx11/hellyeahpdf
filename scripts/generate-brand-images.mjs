// Renders the share image and the app icons from the brand mark (app/icon.svg) into public/brand/.
// Run once after the mark or the wording changes, and commit the PNGs: nothing here runs at build time.
//
//   node scripts/generate-brand-images.mjs
//
// The text is set in Noto Sans from @embedpdf/fonts-latin, found through a fontconfig file made just for this
// run, so the output doesn't depend on the fonts installed on the machine.

import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

const root = join(import.meta.dirname, "..")
const out = join(root, "public", "brand")
const fonts = join(root, "node_modules", "@embedpdf", "fonts-latin", "fonts")

const fontconfig = await mkdtemp(join(tmpdir(), "brand-fonts-"))
await writeFile(join(fontconfig, "fonts.conf"), `<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "fonts.dtd"><fontconfig><dir>${fonts}</dir><cachedir>${fontconfig}/cache</cachedir></fontconfig>`)
// sharp's SVG renderer reads this when it first sets text, so it must be set before sharp loads.
process.env.FONTCONFIG_FILE = join(fontconfig, "fonts.conf")
const { default: sharp } = await import("sharp")

/** The app's dark background (--background in .dark) and the brand red. */
const BACKGROUND = "#0d0d0d"
const RED = "#e5263b"

// The mark's own drawing, without its <svg> wrapper, and the area it's drawn in.
const icon = await readFile(join(root, "app", "icon.svg"), "utf8")
const [viewX, viewY, viewWidth, viewHeight] = icon.match(/viewBox="([^"]+)"/)[1].split(/\s+/).map(Number)
const markBody = icon.replace(/^[\s\S]*?<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "").replace(/<title>[\s\S]*?<\/title>/, "")

/** The mark fitted into a box `size` wide, its top-left corner at x, y. */
function mark(x, y, size) {
  const scale = size / viewWidth
  return `<g transform="translate(${x} ${y}) scale(${scale}) translate(${-viewX} ${-viewY})">${markBody}</g>`
}
const markHeight = (size) => (size * viewHeight) / viewWidth

const glow = `<radialGradient id="glow" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="${RED}" stop-opacity="0.32"/><stop offset="1" stop-color="${RED}" stop-opacity="0"/></radialGradient>`

/** A square icon: the mark centred on the dark background, taking up `share` of the width. */
function squareIcon(size, share, { rounded = false } = {}) {
  const width = size * share
  const radius = rounded ? size * 0.22 : 0
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
    <defs>${glow}</defs>
    <rect width="${size}" height="${size}" rx="${radius}" fill="${BACKGROUND}"/>
    <rect width="${size}" height="${size}" rx="${radius}" fill="url(#glow)"/>
    ${mark((size - width) / 2, (size - markHeight(width)) / 2, width)}
  </svg>`
}

const OG = { width: 1200, height: 630 }
const ogMark = 360
const shareImage = `<svg xmlns="http://www.w3.org/2000/svg" width="${OG.width}" height="${OG.height}" viewBox="0 0 ${OG.width} ${OG.height}">
  <defs>${glow}</defs>
  <rect width="100%" height="100%" fill="${BACKGROUND}"/>
  <ellipse cx="270" cy="315" rx="420" ry="420" fill="url(#glow)"/>
  ${mark(90, (OG.height - markHeight(ogMark)) / 2, ogMark)}
  <g font-family="Noto Sans" fill="#f5f5f5">
    <text x="520" y="268" font-size="104" font-weight="800" letter-spacing="-3">HellYeah</text>
    <text x="524" y="344" font-size="38" font-weight="600" fill="#d4d4d4">Create, edit and convert anything.</text>
    <text x="524" y="410" font-size="26" fill="#9a9a9a">PDF, image, video and audio tools</text>
    <text x="524" y="446" font-size="26" fill="#9a9a9a">that run in your browser. Nothing is uploaded.</text>
    <rect x="526" y="146" width="56" height="6" rx="3" fill="${RED}"/>
  </g>
</svg>`

const images = [
  { name: "og-image.png", svg: shareImage },
  // Browsers and launchers round or crop these themselves; the mark keeps a margin all round.
  { name: "icon-192.png", svg: squareIcon(192, 0.72, { rounded: true }) },
  { name: "icon-512.png", svg: squareIcon(512, 0.72, { rounded: true }) },
  // Maskable: full bleed, the mark inside the middle 80% that every mask shape keeps.
  { name: "icon-maskable-512.png", svg: squareIcon(512, 0.56) },
  // iOS rounds the corners itself and shows transparency as black.
  { name: "apple-touch-icon.png", svg: squareIcon(180, 0.7) },
]

await mkdir(out, { recursive: true })
try {
  for (const { name, svg } of images) {
    await sharp(Buffer.from(svg)).png({ compressionLevel: 9, palette: false }).toFile(join(out, name))
    console.log(`public/brand/${name}`)
  }
} finally {
  await rm(fontconfig, { recursive: true, force: true })
}
