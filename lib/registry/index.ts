import { audioTools } from "./audio-tools.ts"
import { designTools } from "./design-tools.ts"
import { imageTools } from "./image-tools.ts"
import { pdfTools } from "./pdf-tools.ts"
import { productMockupTools } from "./product-mockup-tools.ts"
import { productTools } from "./product-tools.ts"
import { videoTools } from "./video-tools.ts"
import { workflowTools } from "./workflow-tools.ts"
import { categories, studios } from "./studios.ts"
import type { Category, FileFormat, Studio, StudioId, Tool } from "./types.ts"

export type * from "./types.ts"
export { categories, studios }

export const BRAND = {
  name: "HellYeah",
  tagline: "The creative studio in your browser.",
  description: "A free, open-source creative studio in your browser. Edit documents, photos, video and audio, design graphics and automate the busywork. Your files never leave your device.",
  repository: "https://github.com/Karnx7/hellyeahpdf",
} as const

/** Every tool, working and planned. */
export const tools: Tool[] = [...pdfTools, ...imageTools, ...videoTools, ...audioTools, ...workflowTools, ...productTools, ...productMockupTools, ...designTools]

const byId = new Map(tools.map((tool) => [tool.id, tool]))
const byRoute = new Map<string, Tool>(tools.filter((tool) => tool.route).map((tool) => [tool.route!, tool]))
const studioById = new Map(studios.map((studio) => [studio.id, studio]))
const categoryById = new Map(categories.map((category) => [category.id, category]))

export const getTool = (id: string) => byId.get(id)
export const toolForRoute = (route: string) => byRoute.get(route)
export const getStudio = (id: StudioId) => studioById.get(id)!
export const getCategory = (id: string) => categoryById.get(id)

export const isAvailable = (tool: Tool) => tool.status === "available"

/** A studio's tools, in registry order. */
export function studioTools(studio: StudioId, { includePlanned = false } = {}) {
  return tools.filter((tool) => tool.studio === studio && (includePlanned || isAvailable(tool)))
}

export function categoryTools(category: string, { includePlanned = false } = {}) {
  return tools.filter((tool) => tool.category === category && (includePlanned || isAvailable(tool)))
}

export function studioCategories(studio: StudioId) {
  return categories.filter((category) => category.studio === studio)
}

/** A studio counts as available once it has one working tool. */
export function studioIsAvailable(studio: Studio) {
  return studioTools(studio.id).length > 0
}

/** Which studio a page belongs to, for the navigation's active state. */
export function studioForPath(path: string): StudioId | null {
  const studio = studios.find((item) => item.route === path)
  if (studio) return studio.id
  const tool = toolForRoute(path)
  if (tool) return tool.studio
  const category = categories.find((item) => item.route === path)
  return category?.studio ?? null
}

/* ------------------------------------------------------------ file types */

const EXTENSIONS: Record<string, FileFormat[]> = {
  pdf: ["pdf"],
  jpg: ["image", "jpg"], jpeg: ["image", "jpg"], png: ["image", "png"], webp: ["image", "webp"], avif: ["image", "avif"], gif: ["image", "gif"],
  bmp: ["image", "bmp"], heic: ["image", "heic"], heif: ["image", "heic"], tif: ["image", "tiff"], tiff: ["image", "tiff"], svg: ["image", "svg"],
  mp4: ["video", "mp4"], m4v: ["video", "mp4"], webm: ["video", "webm"], mov: ["video", "mov"], mkv: ["video"], avi: ["video"],
  mp3: ["audio", "mp3"], wav: ["audio", "wav"], ogg: ["audio", "ogg"], oga: ["audio", "ogg"], opus: ["audio", "ogg"], m4a: ["audio", "m4a"], aac: ["audio", "m4a"],
  flac: ["audio"], weba: ["audio"], aif: ["audio"], aiff: ["audio"], wma: ["audio"],
  doc: ["office", "docx"], docx: ["office", "docx"], xls: ["office", "xlsx"], xlsx: ["office", "xlsx"], ppt: ["office", "pptx"], pptx: ["office", "pptx"],
  odt: ["office", "odt"], ods: ["office", "odt"], odp: ["office", "odt"], rtf: ["office", "docx"],
  txt: ["text", "txt"], md: ["text", "md"], markdown: ["text", "md"], csv: ["text", "csv"],
  tex: ["text", "tex"], ltx: ["text", "tex"], latex: ["text", "tex"],
  zip: ["zip"], json: ["json"],
}

const MIME_FAMILIES: [RegExp, FileFormat[]][] = [
  [/^application\/pdf$/, ["pdf"]],
  [/^image\/jpe?g$/, ["image", "jpg"]],
  [/^image\/png$/, ["image", "png"]],
  [/^image\/webp$/, ["image", "webp"]],
  [/^image\/svg\+xml$/, ["image", "svg"]],
  [/^image\//, ["image"]],
  [/^video\//, ["video"]],
  [/^audio\//, ["audio"]],
  [/^text\/plain$/, ["text", "txt"]],
  [/^text\/markdown$/, ["text", "md"]],
  [/^(text|application)\/x-(la)?tex$/, ["text", "tex"]],
  [/^application\/(zip|x-zip-compressed)$/, ["zip"]],
]

/** The formats a file counts as, from its extension and MIME type: a photo.JPG is ["image", "jpg"]. */
export function formatsOf(file: { name: string; type: string }): FileFormat[] {
  const extension = file.name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? ""
  const formats = new Set<FileFormat>(EXTENSIONS[extension] ?? [])
  for (const [pattern, found] of MIME_FAMILIES) if (pattern.test(file.type)) { found.forEach((format) => formats.add(format)); break }
  return [...formats]
}

/** What kind of file this is, in a word people use. */
export function describeFormats(formats: FileFormat[]) {
  if (formats.includes("pdf")) return "PDF"
  if (formats.includes("image")) return "image"
  if (formats.includes("video")) return "video"
  if (formats.includes("audio")) return "audio"
  if (formats.includes("office")) return "document"
  if (formats.includes("text")) return "text file"
  if (formats.includes("zip")) return "ZIP archive"
  return "file"
}

/** Whether a tool can open a file with these formats. Tools that take any file come last in suggestions. */
export function accepts(tool: Tool, formats: FileFormat[]) {
  return tool.inputs.includes("any") || tool.inputs.some((input) => formats.includes(input))
}

/** Working tools that can take every one of these files, specific tools first. */
export function toolsForFiles(files: { name: string; type: string }[]) {
  const kinds = files.map(formatsOf)
  return tools
    .filter((tool) => isAvailable(tool) && kinds.every((formats) => accepts(tool, formats)) && (files.length < 2 || tool.batch))
    .sort((a, b) => Number(a.inputs.includes("any")) - Number(b.inputs.includes("any")))
}

/* ---------------------------------------------------------------- search */

const normalize = (text: string) => text.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim()

/**
 * Ranks working tools for a search: name matches beat keyword matches beat description matches, and every
 * word typed has to match somewhere ("pdf jpg" finds PDF to Images through its keywords). On a tie, tools from
 * `prefer` (the studio you're in) come first, so "image" in Image Studio lists image tools before Images to PDF.
 */
export function searchTools(query: string, pool: Tool[] = tools.filter(isAvailable), prefer?: StudioId | null) {
  const words = normalize(query).split(" ").filter(Boolean)
  if (!words.length) return []
  const scored = pool.flatMap((tool) => {
    const name = normalize(tool.name)
    const keywords = normalize(tool.keywords.join(" "))
    const rest = normalize(`${tool.description} ${getCategory(tool.category)?.name ?? ""} ${getStudio(tool.studio).name}`)
    let score = 0
    for (const word of words) {
      if (name.split(" ").some((part) => part.startsWith(word))) score += 10
      else if (name.includes(word)) score += 6
      else if (keywords.includes(word)) score += 4
      else if (rest.includes(word)) score += 1
      else return []
    }
    if (name.startsWith(words.join(" "))) score += 5
    return [{ tool, score }]
  })
  const preferred = (tool: Tool) => Number(Boolean(prefer) && tool.studio === prefer)
  return scored.sort((a, b) => b.score - a.score || preferred(b.tool) - preferred(a.tool)).map((entry) => entry.tool)
}

export type { Category, Studio, Tool }
