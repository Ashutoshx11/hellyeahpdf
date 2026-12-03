import { BRAND, categories, categoryTools, isAvailable, studios, studioTools, tools, type StudioId } from "../registry/index.ts"

export type WorkspaceRoute = {
  path: string
  title: string
  section: string
  description: string
  kind: "app" | "studio" | "hub" | "tool"
  studio?: StudioId
  /** Registry id of the tool or category this page shows. */
  id?: string
  /** Shown in navigation, but nothing works here yet. */
  planned?: true
}

const top: WorkspaceRoute[] = [
  { path: "/dashboard", title: "Home", section: "Workspace", description: `${BRAND.tagline} Start with any file, or pick a studio.`, kind: "app" },
  { path: "/recent-files", title: "Recent files", section: "Workspace", description: "Files you downloaded recently, and the tools you used for them.", kind: "app" },
  { path: "/starred", title: "Starred", section: "Workspace", description: "The tools you use most, one click away.", kind: "app" },
]

const bottom: WorkspaceRoute[] = [
  { path: "/technical-blog", title: "Technical Blog", section: "Resources", description: "Product notes, engineering stories, and practical guides.", kind: "app" },
  { path: "/about", title: `About ${BRAND.name}`, section: "Resources", description: "What HellYeah is, how it keeps your files on your device, and where its source code lives.", kind: "app" },
  { path: "/sponsor", title: "Sponsor a slot", section: "Support", description: `Reach people who create and convert every day inside ${BRAND.name}.`, kind: "app" },
  { path: "/donate", title: "Donate", section: "Support", description: "Support the continued development of fast, private, open-source tools.", kind: "app" },
]

const studioPages: WorkspaceRoute[] = studios.map((studio) => ({
  path: studio.route, title: studio.name, section: "Studios", description: studio.description, kind: "studio", studio: studio.id,
  ...(studioTools(studio.id).length ? {} : { planned: true as const }),
}))

// Each category hub, then its working tools: the order navigation and hub pages show them in.
const toolPages: WorkspaceRoute[] = categories.flatMap((category) => {
  const working = categoryTools(category.id).filter((tool) => tool.route)
  const hub: WorkspaceRoute[] = category.route
    ? [{ path: category.route, title: category.name, section: "Tools", description: category.description, kind: "hub", studio: category.studio, id: category.id, ...(working.length ? {} : { planned: true as const }) }]
    : []
  return [...hub, ...working.map((tool): WorkspaceRoute => ({ path: tool.route!, title: tool.name, section: category.name, description: tool.description, kind: "tool", studio: tool.studio, id: tool.id }))]
})

// A working tool whose category has no hub would otherwise have no page.
const orphans = tools.filter((tool) => isAvailable(tool) && tool.route && !toolPages.some((page) => page.path === tool.route))
if (orphans.length) throw new Error(`Tools without a category page: ${orphans.map((tool) => tool.id).join(", ")}`)

export const workspaceRoutes: WorkspaceRoute[] = [...top, ...studioPages, ...toolPages, ...bottom]

const routeByPath = new Map(workspaceRoutes.map((route) => [route.path, route]))

export function getWorkspaceRoute(pathname: string) {
  return routeByPath.get(pathname)
}

export function isPlannedPath(pathname: string) {
  return getWorkspaceRoute(pathname)?.planned === true
}

export function hubToolCount(pathname: string) {
  const route = getWorkspaceRoute(pathname)
  return route ? hubTools(route).length : 0
}

/** Working tools listed under a category hub such as Page Management. */
export function hubTools(route: WorkspaceRoute) {
  if (route.kind !== "hub" || !route.id) return []
  return workspaceRoutes.filter((item) => item.kind === "tool" && item.section === route.title && !item.planned)
}
