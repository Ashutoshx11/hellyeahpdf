/**
 * Desktop wallpapers shared by Screenshot Studio, the Screen Recorder, Device Mockups and the Video Editor.
 *
 * The current set is original artwork rendered by scripts/generate-wallpapers.mjs into public/wallpapers/
 * (2560×1600 WebP, plus 320×200 thumbnails), in five collections: Fluid (flowing, glossy marbled colour), Silk (lit satin
 * folds), Glow (light trails), Aura (soft colour glows, iridescent rings, a starfield) and Layers (sheets, ribbons, dunes
 * and colour fields). The service worker precaches everything in
 * public/, so they work offline after the first visit. The older set is drawn here from a few soft colour glows; it
 * stays so saved projects that name one still look the same, but the pickers tuck it away under "Older".
 */

export type WallpaperTone = "light" | "dark"
export type Glow = { x: number; y: number; r: number; color: string }
export type WallpaperCollection = "fluid" | "silk" | "glow" | "aura" | "layers"
export type Wallpaper =
  | { id: string; name: string; tone: WallpaperTone; kind: "image"; base: string; collection: WallpaperCollection }
  | { id: string; name: string; tone: WallpaperTone; kind: "glow"; base: string; glows: Glow[]; older: true }

const image = (id: string, name: string, tone: WallpaperTone, base: string, collection: WallpaperCollection = "layers"): Wallpaper => ({ id, name, tone, kind: "image", base, collection })
const silk = (id: string, name: string, tone: WallpaperTone, base: string): Wallpaper => image(id, name, tone, base, "silk")
const light = (id: string, name: string, tone: WallpaperTone, base: string): Wallpaper => image(id, name, tone, base, "glow")
const aura = (id: string, name: string, tone: WallpaperTone, base: string): Wallpaper => image(id, name, tone, base, "aura")
const fluid = (id: string, name: string, tone: WallpaperTone, base: string): Wallpaper => image(id, name, tone, base, "fluid")
const glow = (id: string, name: string, tone: WallpaperTone, base: string, glows: Glow[]): Wallpaper => ({ id, name, tone, kind: "glow", base, glows, older: true })

/** `base` is the picture's average colour, shown for the moment before it has loaded. */
export const WALLPAPERS: Wallpaper[] = [
  image("horizon", "Horizon", "dark", "#b0638b"),
  image("daybreak", "Daybreak", "light", "#f0d3cf"),
  image("tide", "Tide", "dark", "#306db6"),
  image("mist", "Mist", "light", "#d1d0ee"),
  image("silk", "Silk", "dark", "#3a3976"),
  image("bloom", "Bloom", "light", "#e9c9e8"),
  image("polar", "Polar", "dark", "#23576a"),
  image("seafoam", "Seafoam", "light", "#90cfca"),
  image("velvet", "Velvet", "dark", "#983a50"),
  image("dune", "Dune", "light", "#e4c5ae"),
  image("canyon", "Canyon", "dark", "#51263e"),
  image("graphite", "Graphite", "dark", "#2f3338"),
  image("ridge", "Ridge", "dark", "#344483"),
  image("meadow", "Meadow", "light", "#a8d5b7"),
  image("flare", "Flare", "dark", "#773c2c"),
  image("lilac", "Lilac", "light", "#e9cde9"),
  image("abyss", "Abyss", "dark", "#1a517c"),
  image("citrus", "Citrus", "light", "#f9c399"),
  image("orchid", "Orchid", "dark", "#65307a"),
  image("glacial", "Glacial", "light", "#c6daef"),
  image("emerald", "Emerald", "dark", "#256d4e"),
  image("sunrise", "Sunrise", "light", "#b390a0"),
  image("nebula", "Nebula", "dark", "#34336f"),
  image("sorbet", "Sorbet", "light", "#e3dfc1"),
  silk("amethyst", "Amethyst", "dark", "#812d88"),
  silk("sapphire", "Sapphire", "dark", "#3f8fc3"),
  silk("blush", "Blush", "light", "#d69ac1"),
  silk("jade", "Jade", "dark", "#2f8e73"),
  silk("noir", "Noir", "dark", "#292c34"),
  silk("saffron", "Saffron", "dark", "#b75532"),
  light("neon", "Neon", "dark", "#754577"),
  light("comet", "Comet", "dark", "#355b89"),
  light("afterglow", "Afterglow", "dark", "#863e50"),
  silk("champagne", "Champagne", "light", "#c69886"),
  silk("pearl", "Pearl", "light", "#cfcde5"),
  silk("plum", "Plum", "dark", "#511f47"),
  silk("aqua", "Aqua", "dark", "#1e8688"),
  silk("cherry", "Cherry", "dark", "#871e34"),
  silk("mint", "Mint", "light", "#a5d0ce"),
  light("borealis", "Borealis", "dark", "#2f807d"),
  light("vapor", "Vapor", "dark", "#675d91"),
  light("solstice", "Solstice", "dark", "#774944"),
  aura("iris", "Iris", "dark", "#2f2f38"),
  aura("opal", "Opal", "light", "#e5e8ef"),
  aura("cosmos", "Cosmos", "dark", "#17164d"),
  aura("prism", "Prism", "dark", "#7c3887"),
  aura("midnight", "Midnight", "dark", "#1b1862"),
  aura("halo", "Halo", "light", "#e7d8f1"),
  aura("lavender", "Lavender", "light", "#e2d6fc"),
  aura("peony", "Peony", "light", "#feddd1"),
  fluid("ultraviolet", "Ultraviolet", "dark", "#b53dc8"),
  fluid("indigo", "Indigo", "dark", "#533ca6"),
  fluid("molten", "Molten", "dark", "#923129"),
  fluid("sunset", "Sunset", "dark", "#ab4f70"),
  fluid("reef", "Reef", "dark", "#28928e"),
  fluid("obsidian", "Obsidian", "dark", "#46484e"),
  fluid("cotton", "Cotton", "light", "#e2dcf9"),
  fluid("sherbet", "Sherbet", "light", "#fcc099"),
  fluid("pistachio", "Pistachio", "light", "#b7eace"),
  fluid("frost", "Frost", "light", "#e7ecfe"),
  glow("dusk", "Dusk", "dark", "#1e1b4b", [{ x: 0.15, y: 0.1, r: 0.9, color: "#7c3aed" }, { x: 0.9, y: 0.25, r: 0.8, color: "#db2777" }, { x: 0.6, y: 1, r: 0.9, color: "#f59e0b" }]),
  glow("lagoon", "Lagoon", "dark", "#042f2e", [{ x: 0.1, y: 0.9, r: 0.9, color: "#0d9488" }, { x: 0.85, y: 0.1, r: 0.8, color: "#2563eb" }, { x: 0.55, y: 0.55, r: 0.5, color: "#34d399" }]),
  glow("peach", "Peach", "light", "#fde2e4", [{ x: 0.1, y: 0.1, r: 0.8, color: "#fb923c" }, { x: 0.95, y: 0.85, r: 0.9, color: "#f472b6" }, { x: 0.7, y: 0.15, r: 0.5, color: "#fde68a" }]),
  glow("glacier", "Glacier", "light", "#e0f2fe", [{ x: 0.2, y: 0.85, r: 0.8, color: "#93c5fd" }, { x: 0.85, y: 0.15, r: 0.8, color: "#c4b5fd" }, { x: 0.5, y: 0.5, r: 0.4, color: "#f0f9ff" }]),
  glow("ember", "Ember", "dark", "#1c1917", [{ x: 0.85, y: 0.85, r: 0.9, color: "#dc2626" }, { x: 0.2, y: 0.2, r: 0.7, color: "#ea580c" }, { x: 0.5, y: 0.0, r: 0.5, color: "#facc15" }]),
  glow("forest", "Forest", "dark", "#052e16", [{ x: 0.1, y: 0.2, r: 0.8, color: "#15803d" }, { x: 0.9, y: 0.9, r: 0.8, color: "#65a30d" }, { x: 0.6, y: 0.4, r: 0.4, color: "#a3e635" }]),
  glow("aurora", "Aurora", "dark", "#020617", [{ x: 0.2, y: 0.0, r: 0.8, color: "#22d3ee" }, { x: 0.8, y: 0.3, r: 0.7, color: "#a855f7" }, { x: 0.4, y: 1, r: 0.8, color: "#10b981" }]),
  glow("sand", "Sand", "light", "#f5f0e6", [{ x: 0.0, y: 1, r: 0.9, color: "#e7c9a9" }, { x: 1, y: 0, r: 0.8, color: "#f3d9b1" }, { x: 0.6, y: 0.6, r: 0.4, color: "#ffffff" }]),
  glow("slate", "Slate", "dark", "#0f172a", [{ x: 0.5, y: 0, r: 1, color: "#334155" }, { x: 0.5, y: 1.1, r: 0.7, color: "#1e293b" }]),
  glow("rose", "Rose", "dark", "#4c0519", [{ x: 0.2, y: 0.2, r: 0.9, color: "#be123c" }, { x: 0.9, y: 0.9, r: 0.8, color: "#fb7185" }]),
  glow("ocean", "Ocean", "dark", "#172554", [{ x: 0.0, y: 0.0, r: 0.9, color: "#1d4ed8" }, { x: 1, y: 1, r: 0.9, color: "#0891b2" }, { x: 0.7, y: 0.2, r: 0.4, color: "#60a5fa" }]),
  glow("paper", "Paper", "light", "#fafaf9", [{ x: 0.5, y: 0, r: 1, color: "#ffffff" }, { x: 0.5, y: 1.2, r: 0.9, color: "#e7e5e4" }]),
]

export const DEFAULT_WALLPAPER = "horizon"
export const CURRENT_WALLPAPERS = WALLPAPERS.filter((paper) => paper.kind === "image")
export const OLDER_WALLPAPERS = WALLPAPERS.filter((paper) => paper.kind === "glow")

/** The current wallpapers in the groups the pickers show, in order. */
export const WALLPAPER_COLLECTIONS: { id: WallpaperCollection; name: string; papers: Wallpaper[] }[] = (
  [["fluid", "Fluid"], ["silk", "Silk"], ["glow", "Glow"], ["aura", "Aura"], ["layers", "Layers"]] as const
).map(([id, name]) => ({ id, name, papers: CURRENT_WALLPAPERS.filter((paper) => paper.kind === "image" && paper.collection === id) }))
  .filter((group) => group.papers.length > 0)


/** The wallpaper with this id; an unknown id falls back to Dusk, as it always has. */
export const wallpaper = (id: string) => WALLPAPERS.find((item) => item.id === id) ?? WALLPAPERS.find((item) => item.id === "dusk")!
export const isWallpaperId = (id: string) => WALLPAPERS.some((item) => item.id === id)

/** Where an image wallpaper's picture is, full size or as a 320×200 thumbnail. */
export const wallpaperUrl = (paper: Wallpaper, size: "full" | "thumb" = "full") => (paper.kind === "image" ? `/wallpapers/${size === "thumb" ? "thumbs/" : ""}${paper.id}.webp` : null)

const loads = new Map<string, Promise<ImageBitmap | null>>()

/**
 * The wallpaper's full-size picture, decoded (null for the drawn ones). Works in a page and in a worker; each
 * picture is fetched once per realm. A failed fetch is forgotten so the next call tries again.
 */
export function loadWallpaper(paper: Wallpaper, origin = globalThis.location?.origin ?? ""): Promise<ImageBitmap | null> {
  const url = wallpaperUrl(paper)
  if (!url) return Promise.resolve(null)
  let load = loads.get(paper.id)
  if (!load) {
    load = fetch(`${origin}${url}`).then((response) => {
      if (!response.ok) throw new Error(`The wallpaper “${paper.name}” couldn’t load (${response.status}).`)
      return response.blob()
    }).then((blob) => createImageBitmap(blob))
    load.catch(() => loads.delete(paper.id))
    loads.set(paper.id, load)
  }
  return load
}

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
type Source = CanvasImageSource & { width: number; height: number }

/** A source rectangle that fills a `boxWidth`×`boxHeight` box without stretching (centre crop). */
export function coverCrop(sourceWidth: number, sourceHeight: number, boxWidth: number, boxHeight: number) {
  const scale = Math.max(boxWidth / Math.max(1, sourceWidth), boxHeight / Math.max(1, sourceHeight))
  const width = boxWidth / scale
  const height = boxHeight / scale
  return { x: (sourceWidth - width) / 2, y: (sourceHeight - height) / 2, width, height }
}

/**
 * Fills `width`×`height` from the top-left with the wallpaper: its picture cropped to fill (`picture`, when
 * loaded), its glows, or, while the picture loads, its average colour.
 */
export function drawWallpaper(context: Context, paper: Wallpaper, width: number, height: number, picture?: Source | null) {
  if (paper.kind === "image" && picture) {
    const crop = coverCrop(picture.width, picture.height, width, height)
    context.drawImage(picture, crop.x, crop.y, crop.width, crop.height, 0, 0, width, height)
    return
  }
  context.fillStyle = paper.base
  context.fillRect(0, 0, width, height)
  if (paper.kind !== "glow") return
  const diagonal = Math.hypot(width, height)
  for (const light of paper.glows) {
    const gradient = context.createRadialGradient(light.x * width, light.y * height, 0, light.x * width, light.y * height, light.r * diagonal * 0.7)
    gradient.addColorStop(0, light.color)
    gradient.addColorStop(1, `${light.color}00`)
    context.fillStyle = gradient
    context.fillRect(0, 0, width, height)
  }
}
