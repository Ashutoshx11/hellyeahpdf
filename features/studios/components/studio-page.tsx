"use client"

import { RegistryIcon } from "@/components/registry/registry-icon"
import { ToolCard } from "@/components/registry/tool-card"
import { PageContainer, PageHeader, SectionHeading, toolGridClassName } from "@/components/workspace/page-layout"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { categories, getStudio, studioTools, type StudioId } from "@/lib/registry"

/** A studio's landing page: its categories and tools, with planned ones clearly marked and not clickable. */
export function StudioPage({ route }: { route: WorkspaceRoute }) {
  const studio = getStudio(route.studio as StudioId)
  const all = studioTools(studio.id, { includePlanned: true })
  const working = all.filter((tool) => tool.status === "available").length
  const groups = categories
    .map((category) => ({ category, tools: all.filter((tool) => tool.category === category.id) }))
    .filter((group) => group.tools.length)

  return (
    <PageContainer>
      <PageHeader eyebrow={<><RegistryIcon name={studio.icon} className="size-3.5" /> Studio</>} title={studio.name} description={studio.description}>
        <span className="w-fit shrink-0 rounded-full border border-border bg-card/60 px-3 py-1.5 text-[11px] text-muted-foreground">
          {working ? `${working} working tool${working === 1 ? "" : "s"}` : "Nothing here works yet"}{all.length > working ? ` · ${all.length - working} planned` : ""}
        </span>
      </PageHeader>

      <div className="mt-12 space-y-14">
        {groups.map(({ category, tools }) => {
          const workingHere = tools.filter((tool) => tool.status === "available").length
          return (
            <section key={category.id} aria-labelledby={`${category.id}-heading`}>
              <SectionHeading
                id={`${category.id}-heading`}
                title={category.name}
                href={category.route && workingHere ? category.route : undefined}
                count={workingHere}
                note={workingHere ? undefined : "Planned"}
              />
              <ul className={toolGridClassName}>
                {tools.map((tool) => (
                  <li key={tool.id}>
                    <ToolCard
                      name={tool.name}
                      description={tool.description}
                      icon={tool.icon}
                      href={tool.status === "available" ? tool.route : undefined}
                      planned={tool.status !== "available"}
                    />
                  </li>
                ))}
              </ul>
            </section>
          )
        })}
      </div>
    </PageContainer>
  )
}
