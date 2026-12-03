"use client"

import * as React from "react"
import Link from "next/link"
import { PiFlowArrow, PiPlus } from "react-icons/pi"

import { RegistryIcon } from "@/components/registry/registry-icon"
import { announceBuilderIntent, BUILDER_PATH, builderLinks, NODE_CATALOG, NODE_CATEGORIES, nodesInCategory, TEMPLATES } from "@/lib/workflow/catalog"
import { subscribeToWorkflows, summarizeSaved, workflowsSnapshot } from "@/lib/workflow/library"

const SHOWN = 8

/**
 * Workflow Studio's part of the sidebar: saved workflows, templates and the node categories, each opening
 * the builder. Lists come from this browser's storage; nothing is fetched.
 */
export function WorkflowSidebar({ query, pathname, onNavigate, linkClassName, headingClassName }: {
  query: string; pathname: string; onNavigate: () => void; linkClassName: string; headingClassName: string
}) {
  const snapshot = React.useSyncExternalStore(subscribeToWorkflows, workflowsSnapshot, () => "")
  const saved = React.useMemo(() => summarizeSaved(snapshot), [snapshot])
  const matches = (...texts: string[]) => !query || texts.some((text) => text.toLowerCase().includes(query))
  const savedShown = saved.filter((item) => matches(item.name))
  const templates = TEMPLATES.filter((template) => matches(template.name, template.description))
  const categories = NODE_CATEGORIES.map((category) => ({ category, count: nodesInCategory(category.id).length }))
    .filter(({ category }) => matches(category.name, ...nodesInCategory(category.id).map((kind) => NODE_CATALOG[kind].name)))

  // Following a link while the builder is open only changes the hash, so the builder is told to look.
  const follow = () => {
    onNavigate()
    if (pathname === BUILDER_PATH) announceBuilderIntent()
  }

  return (
    <>
      <div className={headingClassName}>Workflows</div>
      <ul className="flex w-full min-w-0 flex-col gap-0.5">
        {!query && (
          <li>
            <Link href={builderLinks.new()} onClick={follow} className={linkClassName}>
              <PiPlus className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">New workflow</span>
            </Link>
          </li>
        )}
        {savedShown.slice(0, SHOWN).map((item) => (
          <li key={item.id}>
            <Link href={builderLinks.open(item.id)} onClick={follow} className={linkClassName} title={item.name}>
              <PiFlowArrow className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate">{item.name}</span>
            </Link>
          </li>
        ))}
        {savedShown.length > SHOWN && (
          <li><Link href="/workflow" onClick={onNavigate} className={linkClassName}><span className="pl-6 text-[11.5px]">All {savedShown.length} workflows</span></Link></li>
        )}
        {query && savedShown.length === 0 && <li className="px-2.5 py-1 text-[11.5px] text-muted-foreground/70">No saved workflows match.</li>}
        {!query && saved.length === 0 && <li className="px-2.5 py-1 text-[11.5px] leading-4 text-muted-foreground/70">Saved workflows appear here.</li>}
      </ul>

      {templates.length > 0 && (
        <>
          <div className={headingClassName}>Templates</div>
          <ul className="flex w-full min-w-0 flex-col gap-0.5">
            {templates.map((template) => (
              <li key={template.id}>
                <Link href={builderLinks.template(template.id)} onClick={follow} className={linkClassName} title={template.description}>
                  <RegistryIcon name={NODE_CATALOG[template.nodes[1].kind].icon} className="size-3.5 shrink-0" />
                  <span className="min-w-0 flex-1 truncate">{template.name}</span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}

      {categories.length > 0 && (
        <>
          <div className={headingClassName}>Nodes</div>
          <ul className="flex w-full min-w-0 flex-col gap-0.5">
            {categories.map(({ category, count }) => (
              <li key={category.id}>
                <Link href={builderLinks.nodes(category.id)} onClick={follow} className={linkClassName} title={category.description}>
                  <span className="ml-1 size-2 shrink-0 rounded-full" style={{ background: `var(--wf-${category.id})` }} aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate pl-0.5">{category.name}</span>
                  <span className="text-[10px] tabular-nums text-muted-foreground/80">{count}</span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  )
}
