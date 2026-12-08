import { BRAND, categories, getTool, studios, type StudioId } from "../registry/index.ts"
import { SITE_URL } from "./site.ts"
import type { WorkspaceRoute } from "./workspace-routes.ts"

/** What people search for on the home page: the studio's best-known jobs, and that they're free and private. */
export const HOME_TITLE = `${BRAND.name}: Free PDF, Image & Video Tools in Your Browser`
export const HOME_DESCRIPTION =
  "Merge and compress PDFs, remove image backgrounds, record your screen and edit video, right in your browser. Free, no sign-up, and your files never leave your device."

// Short, so a tool's own description and this still fit in a search snippet (about 160 characters).
const PRIVATE = " Free, private, no sign-up."

/**
 * The page title searchers see, before the layout adds "· HellYeah". Tool pages say what people type ("merge pdfs
 * online free"); studios and hubs say they're a set of free tools. Personal and info pages keep their plain name.
 */
export function searchTitle(route: WorkspaceRoute) {
  if (route.path === "/dashboard") return HOME_TITLE
  if (route.kind === "tool") return `${route.title}: Free Online, No Uploads`
  if (route.kind === "studio" || route.kind === "hub") return `${route.title}: Free Online Tools`
  return route.title
}

export function searchDescription(route: WorkspaceRoute) {
  if (route.path === "/dashboard") return HOME_DESCRIPTION
  // A studio's long description is for its page; its one-line tagline packs the same keywords into a snippet.
  const studio = route.kind === "studio" ? studios.find((entry) => entry.id === route.studio) : undefined
  if (studio) return `${studio.tagline.replace(/\.$/, "")}, right in your browser.${PRIVATE}`
  const tool = route.kind === "tool" && route.id ? getTool(route.id) : undefined
  if (tool?.execution === "local" || route.kind === "hub") return `${route.description}${PRIVATE}`
  return route.description
}

const absolute = (path: string) => `${SITE_URL}${path}`
const ORGANIZATION = `${SITE_URL}/#organization`
const WEBSITE = `${SITE_URL}/#website`

const appCategory: Record<StudioId, string> = {
  pdf: "BusinessApplication", files: "UtilitiesApplication", workflow: "UtilitiesApplication",
  image: "MultimediaApplication", video: "MultimediaApplication", audio: "MultimediaApplication", product: "MultimediaApplication",
  design: "DesignApplication",
}

/** Home › studio › category hub › page, for search results' breadcrumb trail. */
function breadcrumbs(route: WorkspaceRoute) {
  const trail: { name: string; path: string }[] = [{ name: "Home", path: "/dashboard" }]
  const studio = studios.find((entry) => entry.id === route.studio)
  if (studio && route.kind !== "studio") trail.push({ name: studio.name, path: studio.route })
  const hub = route.kind === "tool" && route.id ? categories.find((category) => category.id === getTool(route.id!)?.category)?.route : undefined
  const hubName = hub && categories.find((category) => category.route === hub)?.name
  if (hub && hubName) trail.push({ name: hubName, path: hub })
  trail.push({ name: route.title, path: route.path })
  return {
    "@type": "BreadcrumbList",
    itemListElement: trail.map((step, index) => ({ "@type": "ListItem", position: index + 1, name: step.name, item: absolute(step.path) })),
  }
}

/**
 * schema.org data for one page, so search engines know the site's name, that each tool is a free web app, and where
 * it sits. Ratings and reviews are left out: there are none to report, and made-up ones get a site penalised.
 */
export function structuredData(route: WorkspaceRoute): Record<string, unknown> | null {
  if (route.planned) return null
  const graph: Record<string, unknown>[] = []
  if (route.path === "/dashboard") {
    graph.push(
      { "@type": "WebSite", "@id": WEBSITE, name: BRAND.name, url: `${SITE_URL}/`, description: HOME_DESCRIPTION, inLanguage: "en", publisher: { "@id": ORGANIZATION } },
      { "@type": "Organization", "@id": ORGANIZATION, name: BRAND.name, url: `${SITE_URL}/`, logo: absolute("/brand/icon-512.png") },
    )
  } else if (route.kind === "tool" && route.id) {
    const tool = getTool(route.id)
    if (!tool) return null
    graph.push({
      "@type": "WebApplication",
      name: tool.name,
      url: absolute(route.path),
      description: searchDescription(route),
      applicationCategory: appCategory[tool.studio],
      operatingSystem: "Any",
      browserRequirements: "Requires a modern web browser with JavaScript.",
      isAccessibleForFree: true,
      offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
      publisher: { "@id": ORGANIZATION, name: BRAND.name },
    }, breadcrumbs(route))
  } else if (route.kind === "studio" || route.kind === "hub") {
    graph.push({ "@type": "CollectionPage", name: route.title, url: absolute(route.path), description: searchDescription(route), isPartOf: { "@id": WEBSITE } }, breadcrumbs(route))
  } else {
    return null
  }
  return { "@context": "https://schema.org", "@graph": graph }
}

/** JSON for a <script type="application/ld+json">, with "<" escaped so no text in it can close the tag. */
export function jsonLd(data: Record<string, unknown>) {
  return JSON.stringify(data).replace(/</g, "\\u003c")
}
