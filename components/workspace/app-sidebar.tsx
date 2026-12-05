"use client"

import * as React from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import {
  PiArrowRight,
  PiCaretDown as ChevronDown,
  PiClockCounterClockwise as Clock3,
  PiHouse,
  PiMagnifyingGlass as Search,
  PiStar as Star,
} from "react-icons/pi"

import { RegistryIcon } from "@/components/registry/registry-icon"
import { useActiveStudio } from "@/components/workspace/studio-rail"
import { DesignSidebar } from "@/components/workspace/design-sidebar"
import { WorkflowSidebar } from "@/components/workspace/workflow-sidebar"
import { BRAND, getStudio, searchTools, studioCategories, studios, studioTools, type Category, type StudioId, type Tool } from "@/lib/registry"

const linkClassName =
  "group/link flex min-h-9 w-full items-center gap-3 overflow-hidden rounded-lg px-2 py-1.5 text-sm leading-5 text-muted-foreground outline-none transition-none hover:bg-sidebar-accent/65 hover:text-sidebar-accent-foreground active:scale-[0.99] focus-visible:ring-2 focus-visible:ring-sidebar-ring data-[active=true]:bg-sidebar-accent data-[active=true]:text-sidebar-accent-foreground"

const sectionHeaderClassName =
  "group/section flex min-h-9 w-full select-none items-center gap-2 overflow-hidden rounded-lg px-2 py-1.5 text-[13px] leading-[18px] font-medium text-muted-foreground outline-none transition-none hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground active:scale-[0.99] active:bg-sidebar-accent/80 focus-visible:ring-2 focus-visible:ring-sidebar-ring"

const childLinkClassName =
  "group/child flex min-h-8 w-full items-center gap-2.5 overflow-hidden rounded-lg px-2 py-1.5 text-[12.5px] leading-[18px] text-muted-foreground outline-none transition-none hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground active:scale-[0.99] focus-visible:ring-2 focus-visible:ring-sidebar-ring data-[active=true]:bg-sidebar-accent/80 data-[active=true]:font-medium data-[active=true]:text-sidebar-accent-foreground"

const headingClassName = "mt-3 mb-1 flex h-8 items-center px-2 text-xs font-semibold text-[var(--heading)]"

const workspaceLinks = [
  { title: "Home", href: "/dashboard", icon: PiHouse },
  { title: "Recent files", href: "/recent-files", icon: Clock3 },
  { title: "Starred", href: "/starred", icon: Star },
]

type Group = { category: Category; tools: Tool[]; working: number }

/** A studio's categories with their tools (working first, then planned), in registry order. */
function studioGroups(studio: StudioId): Group[] {
  const own = studioTools(studio, { includePlanned: true })
  return studioCategories(studio)
    .map((category) => {
      const inCategory = own.filter((tool) => tool.category === category.id)
      const sorted = [...inCategory.filter((tool) => tool.status === "available"), ...inCategory.filter((tool) => tool.status === "planned")]
      return { category, tools: sorted, working: inCategory.filter((tool) => tool.status === "available").length }
    })
    .filter((group) => group.tools.length)
}

function CollapsibleSidebarItems({ id, expanded, children }: React.PropsWithChildren<{ id: string; expanded: boolean }>) {
  return (
    <div
      className={`grid transition-[grid-template-rows,opacity,margin] duration-[250ms] ease-[cubic-bezier(0.2,0.8,0.2,1)] motion-reduce:transition-none ${
        expanded ? "mt-1.5 grid-rows-[1fr] opacity-100" : "mt-0 grid-rows-[0fr] opacity-0"
      }`}
      aria-hidden={!expanded}
    >
      <div className="min-h-0 overflow-hidden">
        <ul id={id} className="ml-[15px] flex flex-col gap-0.5 border-l border-border/70 pb-1 pl-1.5">
          {children}
        </ul>
      </div>
    </div>
  )
}

function ToolLink({ tool, pathname, tabbable, onNavigate, flat = false }: { tool: Tool; pathname: string; tabbable: boolean; onNavigate: () => void; flat?: boolean }) {
  if (tool.status !== "available" || !tool.route) {
    return (
      <span className="flex min-h-8 w-full items-center gap-2.5 overflow-hidden rounded-lg px-2 py-1.5 text-[12.5px] leading-[18px] text-muted-foreground" aria-label={`${tool.name} (planned)`} title="Planned — not built yet">
        <RegistryIcon name={tool.icon} className="size-3.5 shrink-0" />
        <span className="line-clamp-2 min-w-0 flex-1 break-words">{tool.name}</span>
        <span className="size-[5px] shrink-0 rounded-full bg-muted-foreground/60" aria-hidden="true" />
      </span>
    )
  }
  return (
    <Link href={tool.route} onClick={onNavigate} tabIndex={tabbable ? undefined : -1} data-active={pathname === tool.route} aria-current={pathname === tool.route ? "page" : undefined} className={flat ? linkClassName : childLinkClassName}>
      <RegistryIcon name={tool.icon} className={flat ? "size-4 shrink-0" : "size-3.5 shrink-0"} />
      <span className="line-clamp-2 min-w-0 flex-1 break-words">{tool.name}</span>
    </Link>
  )
}

type AppSidebarProps = {
  isOpen: boolean
  isMobile?: boolean
  onClose: () => void
  sidebarWidth?: number
}

/**
 * The second level of navigation. It follows the studio you're in: PDF Studio shows its categories and
 * tools, other studios show theirs (planned ones marked), and Home shows your lists and every studio.
 */
export function AppSidebar({ isOpen, isMobile = false, onClose, sidebarWidth }: AppSidebarProps) {
  const pathname = usePathname()
  const context = useActiveStudio()
  const studio = context === "home" ? null : getStudio(context)
  const groups = React.useMemo(() => (studio ? studioGroups(studio.id) : []), [studio])
  const currentGroup = groups.find((group) => group.tools.some((tool) => tool.route === pathname) || group.category.route === pathname)?.category.id ?? null
  const [query, setQuery] = React.useState("")
  const [groupState, setGroupState] = React.useState<{ key: string; openGroup: string | null }>({ key: "", openGroup: null })

  // Opening a page starts its category open; elsewhere in a studio, the first category.
  const key = `${context}:${pathname}`
  const openGroup = groupState.key === key ? groupState.openGroup : currentGroup ?? groups[0]?.category.id ?? null
  const toggleGroup = (id: string) => setGroupState({ key, openGroup: openGroup === id ? null : id })
  const handleNavigate = () => { if (isMobile) onClose() }

  const normalizedQuery = query.trim().toLowerCase()
  // While searching, every category with a match opens and shows only its matching tools; a match on the
  // category's name shows all of them.
  const visibleGroups = groups.flatMap((group) => {
    const titleMatches = group.category.name.toLowerCase().includes(normalizedQuery)
    const matching = !normalizedQuery || titleMatches ? group.tools : group.tools.filter((tool) => [tool.name, ...tool.keywords].some((text) => text.toLowerCase().includes(normalizedQuery)))
    if (normalizedQuery && !titleMatches && matching.length === 0) return []
    return [{ ...group, tools: matching, expanded: openGroup === group.category.id || Boolean(normalizedQuery) }]
  })
  const homeResults = !studio && normalizedQuery ? searchTools(normalizedQuery).slice(0, 12) : []

  return (
    <aside
      aria-hidden={!isOpen}
      aria-label={studio ? `${studio.name} tools` : "Workspace"}
      style={sidebarWidth && !isMobile ? { width: sidebarWidth } : undefined}
      className={`workspace-sidebar flex h-full min-w-0 flex-col ${sidebarWidth && !isMobile ? "" : "w-[16rem]"} transition-[opacity,translate] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none ${isOpen ? "translate-x-0 opacity-100" : "pointer-events-none -translate-x-4 opacity-0"}`}
      inert={!isOpen || undefined}
    >
      <div className="flex min-h-0 flex-1 flex-col p-2">
        <div className="flex shrink-0 items-center gap-2.5 px-2.5 pt-3 pb-2.5">
          <div className="min-w-0 flex-1">
            <p className="truncate text-[15px] leading-5 font-semibold tracking-tight text-foreground">{studio ? studio.name : BRAND.name}</p>
            <p className="mt-0.5 text-[11.5px] leading-4 text-pretty text-muted-foreground">{studio ? studio.tagline : BRAND.tagline}</p>
          </div>
        </div>

        <div className="mx-0.5 shrink-0 border-b border-border px-1">
          {/* The input itself draws no outline, so the row shows where focus is. */}
          <div className="flex items-center rounded-md px-1 focus-within:ring-2 focus-within:ring-ring focus-within:ring-inset">
            <Search className="mr-3 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <input
              type="search"
              aria-label="Search tools"
              placeholder={studio ? `Search ${studio.name}…` : "Search all tools…"}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className="w-full border-none bg-transparent py-2 text-sm text-foreground outline-none placeholder:text-muted-foreground/50"
            />
          </div>
        </div>

        <div className="sidebar-scroll min-h-0 flex-1 overflow-y-auto [mask-image:linear-gradient(to_bottom,transparent,black_12px,black_calc(100%-20px),transparent)]">
          <nav aria-label={studio ? `${studio.name} navigation` : "Workspace navigation"} className="relative flex w-full min-w-0 flex-col px-0.5 py-2">
            {studio ? (
              <>
                <Link href={studio.route} onClick={handleNavigate} data-active={pathname === studio.route} aria-current={pathname === studio.route ? "page" : undefined} className={linkClassName}>
                  <RegistryIcon name={studio.icon} className="size-4 shrink-0" />
                  <span className="min-w-0 flex-1 truncate">All tools</span>
                  <PiArrowRight className="size-3.5 shrink-0 opacity-60" aria-hidden="true" />
                </Link>
                <div className={headingClassName}>Tools</div>
                {/* A studio with a single category (Product Studio's Capture & Mockups) lists its tools directly. */}
                {groups.length === 1 ? (
                  <ul className="flex w-full min-w-0 flex-col gap-0.5">
                    {visibleGroups[0]?.tools.map((tool) => (
                      <li key={tool.id}><ToolLink tool={tool} pathname={pathname} tabbable onNavigate={handleNavigate} flat /></li>
                    ))}
                  </ul>
                ) : (
                <ul className="flex w-full min-w-0 flex-col gap-1">
                  {visibleGroups.map((group) => (
                    <li key={group.category.id}>
                      <button
                        type="button"
                        onClick={() => toggleGroup(group.category.id)}
                        aria-expanded={group.expanded}
                        aria-controls={`${group.category.id}-tools`}
                        className={`${sectionHeaderClassName} ${group.expanded ? "text-foreground" : ""}`}
                      >
                        <span className="flex size-6 shrink-0 items-center justify-center text-muted-foreground group-hover/section:text-foreground">
                          <RegistryIcon name={group.category.icon} className="size-4" />
                        </span>
                        <span className="line-clamp-2 min-w-0 flex-1 break-words text-left">{group.category.shortName ?? group.category.name}</span>
                        {group.working ? (
                          <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">{group.working}</span>
                        ) : (
                          <span className="shrink-0 rounded-full border border-border px-1.5 text-[10px] leading-4 font-normal text-muted-foreground">Planned</span>
                        )}
                        <span className="flex size-4 shrink-0 items-center justify-center text-muted-foreground/80">
                          <ChevronDown className={`size-3 transition-transform duration-300 ease-out motion-reduce:transition-none ${group.expanded ? "rotate-180" : ""}`} aria-hidden="true" />
                        </span>
                      </button>
                      <CollapsibleSidebarItems id={`${group.category.id}-tools`} expanded={group.expanded}>
                        {group.tools.map((tool) => (
                          <li key={tool.id}><ToolLink tool={tool} pathname={pathname} tabbable={group.expanded} onNavigate={handleNavigate} /></li>
                        ))}
                      </CollapsibleSidebarItems>
                    </li>
                  ))}
                </ul>
                )}
                {visibleGroups.length === 0 && <p className="px-2 py-3 text-xs text-muted-foreground">No matching tools.</p>}
                {studio.id === "design" && (
                  <DesignSidebar query={normalizedQuery} pathname={pathname} onNavigate={handleNavigate} linkClassName={childLinkClassName} headingClassName={headingClassName} />
                )}
                {studio.id === "workflow" && (
                  <WorkflowSidebar query={normalizedQuery} pathname={pathname} onNavigate={handleNavigate} linkClassName={childLinkClassName} headingClassName={headingClassName} />
                )}
              </>
            ) : (
              <>
                {normalizedQuery ? (
                  <>
                    <div className={headingClassName}>Results</div>
                    <ul className="flex w-full min-w-0 flex-col gap-0.5">
                      {homeResults.map((tool) => <li key={tool.id}><ToolLink tool={tool} pathname={pathname} tabbable onNavigate={handleNavigate} /></li>)}
                    </ul>
                    {homeResults.length === 0 && <p className="px-2 py-3 text-xs text-muted-foreground">No matching tools.</p>}
                  </>
                ) : (
                  <>
                    <ul className="flex w-full min-w-0 flex-col gap-1">
                      {workspaceLinks.map((item) => (
                        <li key={item.href}>
                          <Link href={item.href} onClick={handleNavigate} data-active={pathname === item.href} aria-current={pathname === item.href ? "page" : undefined} className={linkClassName}>
                            <item.icon className="size-4 shrink-0" aria-hidden="true" />
                            <span>{item.title}</span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                    <div className={headingClassName}>Studios</div>
                    <ul className="flex w-full min-w-0 flex-col gap-1">
                      {studios.map((item) => {
                        const count = studioTools(item.id).length
                        return (
                          <li key={item.id}>
                            <Link href={item.route} onClick={handleNavigate} className={linkClassName}>
                              <RegistryIcon name={item.icon} className="size-4 shrink-0" />
                              <span className="min-w-0 flex-1 truncate">{item.name}</span>
                              {count ? (
                                <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">{count}</span>
                              ) : (
                                <span className="shrink-0 rounded-full border border-border px-1.5 text-[10px] leading-4 text-muted-foreground">Planned</span>
                              )}
                            </Link>
                          </li>
                        )
                      })}
                    </ul>
                  </>
                )}
              </>
            )}

          </nav>
        </div>

      </div>
    </aside>
  )
}
