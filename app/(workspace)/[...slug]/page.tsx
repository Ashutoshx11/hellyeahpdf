import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { WorkspacePage } from "../_components/workspace-page"
import { ToolGuide } from "@/components/workspace/tool-guide"
import { jsonLd, searchDescription, searchTitle, structuredData } from "@/lib/navigation/seo"
import { shareMetadata } from "@/lib/navigation/site"
import { getWorkspaceRoute, workspaceRoutes } from "@/lib/navigation/workspace-routes"
import { BRAND, getTool } from "@/lib/registry"
import { toolGuides } from "@/lib/registry/guides"

export function generateStaticParams() {
  return workspaceRoutes.map((route) => ({ slug: route.path.split("/").filter(Boolean) }))
}

export const dynamicParams = false

/** Each page's own title and description, so every tool can be found and shared on its own. */
export async function generateMetadata({ params }: { params: Promise<{ slug: string[] }> }): Promise<Metadata> {
  const { slug } = await params
  const route = getWorkspaceRoute(`/${slug.join("/")}`)
  if (!route) return {}
  const tool = route.kind === "tool" && route.id ? getTool(route.id) : undefined
  const description = searchDescription(route)
  const home = route.path === "/dashboard"
  const named = route.title.includes(BRAND.name)
  return {
    // Search results get the keyword title; share cards keep the short name below.
    // "About HellYeah" already says the name, so it skips the " · HellYeah" ending too.
    title: home || named ? { absolute: searchTitle(route) } : searchTitle(route),
    description,
    keywords: tool?.keywords,
    alternates: { canonical: route.path },
    // The layout's title template doesn't reach these, so they spell out "<Page> · HellYeah" themselves.
    ...shareMetadata({ title: home ? `${BRAND.name}: ${BRAND.tagline}` : named ? route.title : `${route.title} · ${BRAND.name}`, description, path: route.path }),
    // A studio with nothing working yet is a roadmap, not something to send searchers to.
    robots: route.planned ? { index: false, follow: true } : undefined,
  }
}

export default async function Page({ params }: { params: Promise<{ slug: string[] }> }) {
  const { slug } = await params
  const route = getWorkspaceRoute(`/${slug.join("/")}`)

  if (!route) notFound()

  const data = structuredData(route)
  const guide = route.kind === "tool" && route.id ? toolGuides[route.id] : undefined
  return (
    <>
      {data && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(data) }} />}
      <WorkspacePage route={route} />
      {guide && <ToolGuide guide={guide} />}
    </>
  )
}
