import type { MetadataRoute } from "next"

import { SITE_URL } from "@/lib/navigation/site"
import { workspaceRoutes } from "@/lib/navigation/workspace-routes"

export const dynamic = "force-static"

/** Every page that works: home, studios, category hubs and tools. Personal pages and roadmaps are left out. */
export default function sitemap(): MetadataRoute.Sitemap {
  const personal = new Set(["/recent-files", "/starred"])
  return workspaceRoutes
    .filter((route) => !route.planned && !personal.has(route.path))
    .map((route) => ({
      url: `${SITE_URL}${route.path}`,
      changeFrequency: "monthly" as const,
      priority: route.path === "/dashboard" ? 1 : route.kind === "studio" ? 0.9 : route.kind === "tool" ? 0.8 : route.kind === "hub" ? 0.7 : 0.4,
    }))
}
