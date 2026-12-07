// Renders the share image and the app icons from the brand mark (app/icon.svg) into public/brand/, and favicon.ico.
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

// The mark is a red tile with the check on it, drawn on a 1000 × 1000 square. The icons reuse its parts:
// the gradients, the tile and the check.
const icon = await readFile(join(root, "app", "icon.svg"), "utf8")
const defs = icon.match(/<defs>[\s\S]*?<\/defs>/)[0]
const check = icon.match(/<g id="check"[\s\S]*?<\/g>/)[0]
const markBody = icon.replace(/^[\s\S]*?<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "").replace(/<title>[\s\S]*?<\/title>/, "")

/** The whole mark (tile and check), `size` wide, its top-left corner at x, y. */
const mark = (x, y, size) => `<g transform="translate(${x} ${y}) scale(${size / 1000})">${markBody}</g>`

/** A square icon. Rounded: the mark itself. Square: the tile's red right to the edges, with the check at `checkShare` of its size. */
function squareIcon(size, { rounded = true, checkShare = 1 } = {}) {
  if (rounded) return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${mark(0, 0, size)}</svg>`
  const offset = (1000 * (1 - checkShare)) / 2
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 1000 1000">${defs}
    <rect width="1000" height="1000" fill="url(#tile)"/>
    <g transform="translate(${offset} ${offset}) scale(${checkShare})">${check}</g>
  </svg>`
}

const glow = `<radialGradient id="glow" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="${RED}" stop-opacity="0.32"/><stop offset="1" stop-color="${RED}" stop-opacity="0"/></radialGradient>`

const OG = { width: 1200, height: 630 }
const ogMark = 300
const shareImage = `<svg xmlns="http://www.w3.org/2000/svg" width="${OG.width}" height="${OG.height}" viewBox="0 0 ${OG.width} ${OG.height}">
  <defs>${glow}</defs>
  <rect width="100%" height="100%" fill="${BACKGROUND}"/>
  <ellipse cx="260" cy="315" rx="420" ry="420" fill="url(#glow)"/>
  ${mark(110, (OG.height - ogMark) / 2, ogMark)}
  <g font-family="Noto Sans" fill="#f5f5f5">
    <text x="500" y="268" font-size="104" font-weight="800" letter-spacing="-3">HellYeah</text>
    <text x="504" y="344" font-size="38" font-weight="600" fill="#d4d4d4">The creative studio in your browser.</text>
    <text x="504" y="410" font-size="26" fill="#9a9a9a">Documents, photos, video, audio and design,</text>
    <text x="504" y="446" font-size="26" fill="#9a9a9a">all made on your device. Nothing is uploaded.</text>
    <rect x="506" y="146" width="56" height="6" rx="3" fill="${RED}"/>
  </g>
</svg>`

const images = [
  { name: "og-image.png", svg: shareImage },
  // Browsers and launchers show these as they are; the tile's own rounded corners frame the check.
  { name: "icon-192.png", svg: squareIcon(192) },
  { name: "icon-512.png", svg: squareIcon(512) },
  // Maskable: full bleed, the check inside the middle 80% that every mask shape keeps.
  { name: "icon-maskable-512.png", svg: squareIcon(512, { rounded: false, checkShare: 0.72 }) },
  // iOS rounds the corners itself and shows transparency as black, so this one is square.
  { name: "apple-touch-icon.png", svg: squareIcon(180, { rounded: false, checkShare: 0.9 }) },
]

await mkdir(out, { recursive: true })
try {
  for (const { name, svg } of images) {
    await sharp(Buffer.from(svg)).png({ compressionLevel: 9, palette: false }).toFile(join(out, name))
    console.log(`public/brand/${name}`)
  }
  // favicon.ico for browsers that ask for it by name: 16, 32, 48 and 64 px PNGs in one ICO file.
  const sizes = [64, 48, 32, 16]
  const pngs = await Promise.all(sizes.map((size) => sharp(Buffer.from(squareIcon(size))).png().toBuffer()))
  const ico = Buffer.concat([icoHeader(sizes, pngs), ...pngs])
  for (const path of [join(root, "app", "favicon.ico"), join(root, "public", "favicon.ico")]) await writeFile(path, ico)
  console.log("app/favicon.ico, public/favicon.ico")
} finally {
  await rm(fontconfig, { recursive: true, force: true })
}

/** The ICO directory: a 6-byte header, then a 16-byte entry per image pointing at its PNG data. */
function icoHeader(sizes, pngs) {
  const header = Buffer.alloc(6 + 16 * sizes.length)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(sizes.length, 4)
  let offset = header.length
  sizes.forEach((size, index) => {
    const entry = 6 + 16 * index
    header.writeUInt8(size % 256, entry)
    header.writeUInt8(size % 256, entry + 1)
    header.writeUInt16LE(1, entry + 4)
    header.writeUInt16LE(32, entry + 6)
    header.writeUInt32LE(pngs[index].length, entry + 8)
    header.writeUInt32LE(offset, entry + 12)
    offset += pngs[index].length
  })
  return header
}
