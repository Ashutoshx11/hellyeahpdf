// Crops the Places wallpapers (public-domain photographs, see PLACES below and NOTICE.md) into public/wallpapers/.
//
// The photographs aren't downloaded by this script: fetch each `source` by hand into a folder, check its licence
// on its `page` (each is the 3840 px rendering Commons serves of the original), then run
//
//   node scripts/prepare-place-wallpapers.mjs <folder with the originals>
//
// Each is cropped to 16:10 around its `focus` (fractions of the photo’s width and height), resized to 2560×1600
// and saved as WebP at the highest quality (down to 60) that keeps it under 480 KB, plus a 320×200 thumbnail.

import { existsSync } from "node:fs"
import { mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import sharp from "sharp"

const OUT = join(import.meta.dirname, "..", "public", "wallpapers")
const W = 2560
const H = 1600
const LIMIT = 480 * 1024

export const PLACES = [
  { id: "yosemite", name: "Yosemite Valley", file: "yosemite.jpg", credit: "Carol M. Highsmith · Public domain", page: "https://commons.wikimedia.org/wiki/File:Yosemite_Valley,_California_LCCN2010630947.tif", soften: 0.8 },
  { id: "el-capitan", name: "El Capitan", file: "elcap-b.jpg", credit: "Carol M. Highsmith · Public domain", page: "https://commons.wikimedia.org/wiki/File:El_Capitan_at_Yosemite_National_Park_which_spans_eastern_portions_of_Tuolumne,_Mariposa_and_Madera_counties_in_California_LCCN2013634847.tif", soften: 0.7 },
  { id: "sierra", name: "Sierra Nevada", file: "sierra.jpg", credit: "Romain Guy · CC0", page: "https://commons.wikimedia.org/wiki/File:Sierra_Sunset.jpg" },
  { id: "alabama-hills", name: "Alabama Hills", file: "sierra-b.jpg", credit: "Jesse Pluim, BLM · Public domain", page: "https://commons.wikimedia.org/wiki/File:Alabama_Hills_at_Sunset.jpg", focus: [0.5, 0.45] },
  { id: "tenaya", name: "Tenaya Lake", file: "lake-b.jpg", credit: "Romain Guy · CC0", page: "https://commons.wikimedia.org/wiki/File:Tenaya_Lake_(5910227147).jpg", soften: 0.6 },
  { id: "kelso", name: "Kelso Dunes", file: "dunes.jpg", credit: "Kelsey Graczyk, NPS · Public domain", page: "https://commons.wikimedia.org/wiki/File:Mojave_Preserve_Kelso_Dunes_(49531757763).jpg" },
  { id: "catalina", name: "Catalina Island", file: "catalina.jpg", credit: "Carol M. Highsmith · Public domain", page: "https://commons.wikimedia.org/wiki/File:View_of_coast_Santa_Catalina_Island,_a_rocky_island_off_the_coast_of_California_LCCN2013634961.tif" },
  { id: "big-sur", name: "Big Sur", file: "bigsur.jpg", credit: "Carol M. Highsmith · Public domain", page: "https://commons.wikimedia.org/wiki/File:Fog_settles_over_coastal_mountains_of_central_California_and_the_Big_Sur_coastline_near_Monterey,_California_LCCN2011634275.tif", focus: [0.5, 0.62] },
  { id: "monterey", name: "Monterey Bay", file: "monterey-b.jpg", credit: "Joe Milmoe, USFWS · Public domain", page: "https://commons.wikimedia.org/wiki/File:Monterey_Bay_Coast_(7161010684).jpg" },
  { id: "sequoia", name: "Giant Sequoias", file: "sequoia.jpg", credit: "Guywelch2000 · CC0", page: "https://commons.wikimedia.org/wiki/File:Sunrise_giant_sequoias_Mariposa_Grove_Yosemite.jpg", soften: 1.3 },
]

const folder = process.argv[2]
if (!folder) {
  console.error("Usage: node scripts/prepare-place-wallpapers.mjs <folder with the originals>")
  process.exit(1)
}

await mkdir(join(OUT, "thumbs"), { recursive: true })
for (const place of PLACES) {
  const file = join(folder, place.file)
  if (!existsSync(file)) { console.error(`${place.id}: ${file} is missing`); process.exitCode = 1; continue }
  const meta = await sharp(file).metadata()
  const width = meta.autoOrient?.width ?? meta.width
  const height = meta.autoOrient?.height ?? meta.height
  // The biggest 16:10 window that fits, centred on the focus and kept inside the photo.
  const cropWidth = Math.min(width, Math.round((height * W) / H))
  const cropHeight = Math.min(height, Math.round((cropWidth * H) / W))
  const [fx, fy] = place.focus ?? [0.5, 0.5]
  const left = Math.round(Math.min(width - cropWidth, Math.max(0, fx * width - cropWidth / 2)))
  const top = Math.round(Math.min(height - cropHeight, Math.max(0, fy * height - cropHeight / 2)))
  // A touch of softening (`soften`, a blur radius in output pixels) keeps leafy, grainy photos within the budget.
  let cropped = sharp(file).rotate().extract({ left, top, width: cropWidth, height: cropHeight }).resize(W, H, { kernel: "lanczos3" })
  if (place.soften) cropped = cropped.blur(place.soften)
  const pixels = await cropped.toColourspace("srgb").removeAlpha().raw().toBuffer()
  const image = () => sharp(pixels, { raw: { width: W, height: H, channels: 3 } })
  let quality = 84
  let data
  for (;;) {
    data = await image().webp({ quality, effort: 6, smartSubsample: true }).toBuffer()
    if (data.length <= LIMIT || quality <= 60) break
    quality -= 4
  }
  await writeFile(join(OUT, `${place.id}.webp`), data)
  await image().resize(320, 200).webp({ quality: 82 }).toFile(join(OUT, "thumbs", `${place.id}.webp`))
  // The average colour, for the wallpaper's `base` in lib/graphics/wallpapers.ts.
  const { channels } = await image().stats()
  const hex = `#${channels.slice(0, 3).map((channel) => Math.round(channel.mean).toString(16).padStart(2, "0")).join("")}`
  console.log(`${place.id}: ${(data.length / 1024).toFixed(0)} KB at q${quality}, from ${width}×${height}, average ${hex}`)
}
