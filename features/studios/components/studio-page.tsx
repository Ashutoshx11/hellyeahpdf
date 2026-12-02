import Link from "next/link"
import { ArrowUpRight } from "lucide-react"

import { RegistryIcon } from "@/components/registry/registry-icon"
import type { WorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { categories, getStudio, studioTools, type StudioId, type Tool } from "@/lib/registry"

function ToolCard({ tool }: { tool: Tool }) {
  const body = (
    <>
      <span className="flex items-start justify-between gap-3">
        <span className="flex items-center gap-2.5">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground group-hover:text-foreground"><RegistryIcon name={tool.icon} className="size-4" /></span>
          <span className="text-sm font-medium text-foreground">{tool.name}</span>
        </span>
        {tool.status === "available"
          ? <ArrowUpRight className="size-4 shrink-0 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" aria-hidden="true" />
          : <span className="shrink-0 rounded-full border border-border px-2 py-0.5 text-[10px] text-muted-foreground">Planned</span>}
      </span>
      <span className="mt-2 text-xs leading-5 text-muted-foreground">{tool.description}</span>
    </>
  )
  return tool.status === "available" && tool.route
    ? <Link href={tool.route} className="placeholder-panel group flex h-full flex-col rounded-2xl p-5 outline-none focus-visible:ring-2 focus-visible:ring-ring">{body}</Link>
    : <div className="flex h-full flex-col rounded-2xl border border-dashed border-border p-5 opacity-75" aria-label={`${tool.name} (planned)`}>{body}</div>
}

/** A studio's landing page: its categories and tools, with planned ones clearly marked and not clickable. */
export function StudioPage({ route }: { route: WorkspaceRoute }) {
  const studio = getStudio(route.studio as StudioId)
  const all = studioTools(studio.id, { includePlanned: true })
  const working = all.filter((tool) => tool.status === "available").length
  const groups = categories
    .map((category) => ({ category, tools: all.filter((tool) => tool.category === category.id) }))
    .filter((group) => group.tools.length)

  return (
    <div className="flex min-h-full flex-col gap-6 p-4 md:p-6">
      <section className="px-1 py-2 md:py-4">
        <p className="mb-2 flex items-center gap-2 text-xs font-medium tracking-[0.1em] text-primary uppercase"><RegistryIcon name={studio.icon} className="size-3.5" /> Studio</p>
        <h1 className="text-2xl font-semibold tracking-[-0.035em] text-foreground md:text-3xl">{studio.name}</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">{studio.description}</p>
        <p className="mt-3 text-xs text-muted-foreground">
          {working ? `${working} working tool${working === 1 ? "" : "s"}` : "Nothing here works yet"}{all.length > working ? ` · ${all.length - working} planned` : ""}
        </p>
      </section>

      {groups.map(({ category, tools }) => (
        <section key={category.id} aria-labelledby={`${category.id}-heading`}>
          <div className="mb-3 flex items-baseline justify-between gap-3 px-1">
            <h2 id={`${category.id}-heading`} className="text-sm font-semibold text-foreground">
              {category.route && tools.some((tool) => tool.status === "available") ? <Link href={category.route} className="hover:underline">{category.name}</Link> : category.name}
            </h2>
            <p className="hidden text-xs text-muted-foreground sm:block">{category.description}</p>
          </div>
          <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {tools.map((tool) => <li key={tool.id}><ToolCard tool={tool} /></li>)}
          </ul>
        </section>
      ))}
    </div>
  )
}
