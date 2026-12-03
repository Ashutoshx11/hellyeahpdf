"use client"

import * as React from "react"
import { Search } from "lucide-react"

import { RegistryIcon } from "@/components/registry/registry-icon"
import { NODE_CATALOG, NODE_CATEGORIES, nodesInCategory, type NodeCategoryId, type NodeKind } from "@/lib/workflow/catalog"

import { categoryColor } from "./node-card"

export const NODE_DRAG_TYPE = "application/x-hellyeah-node"

function matches(kind: NodeKind, query: string) {
  if (!query) return true
  const entry = NODE_CATALOG[kind]
  const category = NODE_CATEGORIES.find((item) => item.id === entry.category)!.name
  return `${entry.name} ${entry.description} ${entry.keywords ?? ""} ${category}`.toLowerCase().includes(query)
}

/**
 * Every node, searchable and grouped by category. Drag one onto the canvas, or click to add it.
 * The list is one Tab stop: arrow keys, Home and End move through it, and Enter or Space adds the focused node.
 */
export function NodePalette({ onAdd, disabled, focusCategory, autoFocus }: { onAdd: (kind: NodeKind) => void; disabled: boolean; focusCategory?: NodeCategoryId | null; autoFocus?: boolean }) {
  const [query, setQuery] = React.useState("")
  const normalized = query.trim().toLowerCase()
  const groups = NODE_CATEGORIES.map((category) => ({ category, kinds: nodesInCategory(category.id).filter((kind) => matches(kind, normalized)) })).filter((group) => group.kinds.length)
  const listRef = React.useRef<HTMLDivElement>(null)
  const searchRef = React.useRef<HTMLInputElement>(null)
  const visible = groups.flatMap((group) => group.kinds)
  const [current, setCurrent] = React.useState<NodeKind | null>(null)
  const tabStop = current && visible.includes(current) ? current : visible[0]

  function options() {
    return [...(listRef.current?.querySelectorAll<HTMLButtonElement>("button[data-node-option]") ?? [])]
  }

  function onListKey(event: React.KeyboardEvent) {
    const all = options()
    const index = all.indexOf(event.target as HTMLButtonElement)
    if (index < 0) return
    const next = event.key === "ArrowDown" ? index + 1 : event.key === "ArrowUp" ? index - 1 : event.key === "Home" ? 0 : event.key === "End" ? all.length - 1 : null
    if (next === null) return
    event.preventDefault()
    if (next < 0) return searchRef.current?.focus()
    all[Math.min(next, all.length - 1)].focus()
  }

  React.useEffect(() => {
    if (focusCategory) listRef.current?.querySelector(`[data-category="${focusCategory}"]`)?.scrollIntoView({ block: "start" })
  }, [focusCategory])

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <label className="mx-3 mt-3 flex h-11 shrink-0 items-center gap-2 rounded-lg border border-border bg-foreground/[0.03] px-3 transition-colors focus-within:border-foreground/40 focus-within:ring-2 focus-within:ring-ring/30 hover:border-foreground/20 @2xl:h-8">
        <Search className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <input ref={searchRef} type="search" value={query}
          onKeyDown={(event) => { if (event.key === "ArrowDown") { event.preventDefault(); (options().find((item) => item.dataset.nodeOption === tabStop) ?? options()[0])?.focus() } }} onChange={(event) => setQuery(event.target.value)} placeholder="Search nodes" aria-label="Search nodes" autoFocus={autoFocus}
          className="min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-muted-foreground/60" />
      </label>
      <div ref={listRef} onKeyDown={onListKey} className="sidebar-scroll mt-2 min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {groups.map(({ category, kinds }) => (
          <section key={category.id} data-category={category.id} aria-label={category.name} className="pt-2">
            <h3 className="flex items-center gap-2 px-2 py-1.5 text-[11px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
              <span className="size-1.5 rounded-full" style={{ background: categoryColor(category.id) }} aria-hidden="true" />
              {category.name}
            </h3>
            <ul>
              {kinds.map((kind) => {
                const entry = NODE_CATALOG[kind]
                return (
                  <li key={kind}>
                    <button
                      type="button"
                      data-node-option={kind}
                      tabIndex={kind === tabStop ? 0 : -1}
                      onFocus={() => setCurrent(kind)}
                      draggable={!disabled}
                      disabled={disabled}
                      onDragStart={(event) => { event.dataTransfer.setData(NODE_DRAG_TYPE, kind); event.dataTransfer.effectAllowed = "copy" }}
                      onClick={() => onAdd(kind)}
                      aria-label={`Add ${entry.name}`}
                      title={entry.description}
                      className="group flex w-full cursor-grab items-center gap-2.5 rounded-lg px-2 py-1.5 text-left outline-none transition-colors hover:bg-foreground/[0.05] focus-visible:bg-foreground/[0.05] focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset active:cursor-grabbing disabled:cursor-default disabled:opacity-40"
                    >
                      <span className="flex size-7 shrink-0 items-center justify-center rounded-lg border border-border bg-foreground/[0.04] text-foreground/80 transition-colors group-hover:bg-background">
                        <RegistryIcon name={entry.icon} className="size-3.5" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-medium text-foreground">{entry.name}</span>
                        <span className="block truncate text-[11px] text-muted-foreground">{entry.description}</span>
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
        {groups.length === 0 && <p className="px-3 py-6 text-center text-xs text-muted-foreground">No nodes match “{query.trim()}”.</p>}
      </div>
      <p className="shrink-0 border-t border-border/60 px-4 py-2.5 text-[11px] leading-4 text-muted-foreground">Drag onto the canvas, or tap or press Enter to add. With a node selected, the new one is connected after it.</p>
    </div>
  )
}
