import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { WorkspacePage } from "../_components/workspace-page"
import { getWorkspaceRoute, workspaceRoutes } from "@/lib/navigation/workspace-routes"
import { BRAND, getTool } from "@/lib/registry"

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
  const where = tool?.execution === "local" ? " Free, private, and it runs in your browser." : ""
  const description = `${route.description}${where}`
  return {
    title: route.path === "/dashboard" ? { absolute: `${BRAND.name}: ${BRAND.tagline}` } : route.title,
    description,
    keywords: tool?.keywords,
    alternates: { canonical: route.path },
    openGraph: { title: route.title, description, url: route.path },
    // A studio with nothing working yet is a roadmap, not something to send searchers to.
    robots: route.planned ? { index: false, follow: true } : undefined,
  }
}

export default async function Page({ params }: { params: Promise<{ slug: string[] }> }) {
  const { slug } = await params
  const route = getWorkspaceRoute(`/${slug.join("/")}`)

  if (!route) notFound()

  return <WorkspacePage route={route} />
}
