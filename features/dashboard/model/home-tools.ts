import { categories, isAvailable, studios, tools, type IconName, type StudioId } from "../../../lib/registry/index.ts"

/**
 * The home page's "Every tool" list, built from the registry so a new tool shows up without editing the page.
 * PDF and file tools are grouped by their category (Page Management, Business…); every other studio is one
 * section (Image, Video…). Only working tools are listed: planned ones have no page to open.
 */

export type HomeTool = { id: string; name: string; description: string; section: string; href: string; icon: IconName; keywords: string[] }

/** Studios split into their categories on the home page; the rest are one section each. */
const BY_CATEGORY = new Set<StudioId>(["pdf", "files"])

/** "Image Studio" reads as "Image" next to the PDF sections. */
const studioLabel = (name: string) => name.replace(/\s+Studio$/, "")
const categoryLabel = (category: (typeof categories)[number]) => category.shortName ?? category.name

/** Section names in the order they're shown: whole studios first, then the PDF and file categories. */
export const homeSections: string[] = [
  ...studios.filter((studio) => !BY_CATEGORY.has(studio.id)).map((studio) => studioLabel(studio.name)),
  ...studios.filter((studio) => BY_CATEGORY.has(studio.id)).flatMap((studio) => categories.filter((category) => category.studio === studio.id).map(categoryLabel)),
]

function sectionOf(studio: StudioId, categoryId: string) {
  if (!BY_CATEGORY.has(studio)) return studioLabel(studios.find((item) => item.id === studio)!.name)
  return categoryLabel(categories.find((item) => item.id === categoryId)!)
}

export const homeTools: HomeTool[] = tools
  .filter((tool) => isAvailable(tool) && tool.route)
  .map((tool) => ({
    id: tool.id,
    name: tool.name,
    description: tool.description,
    section: sectionOf(tool.studio, tool.category),
    href: tool.route!,
    icon: tool.icon,
    keywords: tool.keywords,
  }))
  .sort((a, b) => homeSections.indexOf(a.section) - homeSections.indexOf(b.section))
