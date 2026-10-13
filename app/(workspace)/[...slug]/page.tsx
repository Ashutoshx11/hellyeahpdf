import { notFound } from "next/navigation"

import { WorkspacePage } from "@/components/workspace-page"
import { getWorkspaceRoute, workspaceRoutes } from "@/lib/workspace-routes"

export function generateStaticParams() {
  return workspaceRoutes.map((route) => ({ slug: route.path.split("/").filter(Boolean) }))
}

export const dynamicParams = false

export default async function Page({ params }: { params: Promise<{ slug: string[] }> }) {
  const { slug } = await params
  const route = getWorkspaceRoute(`/${slug.join("/")}`)

  if (!route) notFound()

  return <WorkspacePage route={route} />
}
