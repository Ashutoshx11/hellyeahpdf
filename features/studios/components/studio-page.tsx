"use client"

import { RegistryIcon } from "@/components/registry/registry-icon"
import { ToolCard } from "@/components/registry/tool-card"
import { PageContainer, PageHeader, SectionHeading, toolGridClassName } from "@/components/workspace/page-layout"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { categories, getStudio, studioTools, type StudioId } from "@/lib/registry"

/** Studios with this many working tools or fewer show them as big featured cards rather than a sparse grid. */
const FEATURE_AT_MOST = 2

/** The "N working tools · M planned" pill beside a studio's or a category's title. */
export function ToolCountPill({ working, planned }: { working: number; planned: number }) {
  return (
    <span className="w-fit shrink-0 rounded-full border border-border bg-card/60 px-3 py-1.5 text-[11px] text-muted-foreground">
      {working ? `${working} working tool${working === 1 ? "" : "s"}` : "Nothing here works yet"}{planned ? ` · ${planned} planned` : ""}
    </span>
  )
}

/**
 * A studio's landing page: its working tools by category, then the planned ones together under a quiet "Planned"
 * heading, as a plain list that doesn't look clickable.
 */
export function StudioPage({ route }: { route: WorkspaceRoute }) {
  const studio = getStudio(route.studio as StudioId)
  const all = studioTools(studio.id, { includePlanned: true })
  const available = all.filter((tool) => tool.status === "available")
  const planned = all.filter((tool) => tool.status !== "available")
  const featured = available.length > 0 && available.length <= FEATURE_AT_MOST
  const groups = categories
    .map((category) => ({ category, tools: available.filter((tool) => tool.category === category.id) }))
    .filter((group) => group.tools.length)
  const plannedGroups = categories
    .map((category) => ({ category, tools: planned.filter((tool) => tool.category === category.id) }))
    .filter((group) => group.tools.length)

  return (
    <PageContainer>
      <PageHeader eyebrow={<><RegistryIcon name={studio.icon} className="size-3.5" /> Studio</>} title={studio.name} description={studio.description}>
        <ToolCountPill working={available.length} planned={planned.length} />
      </PageHeader>

      <div className="mt-12 space-y-14">
        {featured ? (
          <section aria-labelledby="tools-heading">
            <SectionHeading id="tools-heading" title="Tools" count={available.length} />
            <ul className="grid gap-3.5 lg:grid-cols-2">
              {available.map((tool) => (
                <li key={tool.id} className={available.length === 1 ? "lg:col-span-2" : undefined}>
                  <ToolCard name={tool.name} description={tool.description} icon={tool.icon} href={tool.route} featured />
                </li>
              ))}
            </ul>
          </section>
        ) : groups.map(({ category, tools }) => (
          <section key={category.id} aria-labelledby={`${category.id}-heading`}>
            <SectionHeading id={`${category.id}-heading`} title={category.name} href={category.route} count={tools.length} />
            <ul className={toolGridClassName}>
              {tools.map((tool) => (
                <li key={tool.id}>
                  <ToolCard name={tool.name} description={tool.description} icon={tool.icon} href={tool.route} />
                </li>
              ))}
            </ul>
          </section>
        ))}

        {planned.length > 0 && (
          <section aria-labelledby="planned-heading">
            <SectionHeading id="planned-heading" title="Planned" count={planned.length} note={`${planned.length} not built yet`} />
            <div className="space-y-6">
              {plannedGroups.map(({ category, tools }) => (
                <div key={category.id}>
                  {plannedGroups.length > 1 && <h3 className="mb-2 text-[11px] font-medium text-muted-foreground">{category.name}</h3>}
                  <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,240px),1fr))] gap-2" aria-label={`Planned: ${category.name}`}>
                    {tools.map((tool) => (
                      <li key={tool.id} className="flex items-start gap-3 rounded-xl border border-dashed border-border px-3 py-2.5">
                        <RegistryIcon name={tool.icon} className="mt-0.5 size-4 shrink-0 text-muted-foreground/70" />
                        <span className="min-w-0">
                          <span className="block text-[12px] font-medium text-muted-foreground">{tool.name}<span className="sr-only"> (planned)</span></span>
                          {tool.description && <span className="mt-0.5 block text-[11px] leading-4 text-muted-foreground/80">{tool.description}</span>}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </PageContainer>
  )
}
