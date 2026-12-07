"use client"

import * as React from "react"
import { usePathname, useRouter } from "next/navigation"
import { useTheme } from "next-themes"
import { PiArrowElbowDownLeft, PiClockCounterClockwise, PiGithubLogo, PiHouse, PiMagnifyingGlass, PiMoon, PiSidebarSimple, PiStar, PiArrowsOutSimple, PiFilePdf, PiDownloadSimple } from "react-icons/pi"
import type { IconType } from "react-icons"

import { RegistryIcon } from "@/components/registry/registry-icon"
import { canOfferInstall, useInstallState } from "@/components/workspace/install-app"
import { getWorkspaceRoute } from "@/lib/navigation/workspace-routes"
import { BRAND, getStudio, searchTools, studioForPath, studios, studioTools, toolForRoute, tools, type IconName } from "@/lib/registry"
import { installApp } from "@/lib/workspace/install-app"
import { historySnapshot, parseHistory, parseStarred, starredSnapshot, subscribeToLibrary } from "@/lib/workspace/library"
import { cn } from "@/lib/utils"

type Item = {
  id: string
  group: "Starred" | "Recent" | "Suggested" | "Tools" | "Studios" | "Pages" | "Actions"
  label: string
  detail?: string
  icon: { registry: IconName } | { component: IconType }
  shortcut?: string
  run: () => void
}

type CommandPaletteProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  onToggleSidebar: () => void
  onToggleFocus: () => void
  onOpenFile: () => void
}

const GROUP_ORDER: Item["group"][] = ["Starred", "Recent", "Suggested", "Tools", "Studios", "Pages", "Actions"]

/** What a first visit is offered before typing: the tools most people come for, one or two per studio. */
const SUGGESTED = ["/tools/merge-pdfs", "/tools/compress-pdf", "/tools/edit-pdf", "/tools/compress-image", "/tools/remove-background", "/tools/screen-recorder"]

/** Matches every word typed against a label, so "rec fil" finds Recent files. */
function matches(query: string, ...texts: string[]) {
  const haystack = texts.join(" ").toLowerCase()
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((word) => haystack.includes(word))
}

/**
 * One box to reach anything: tools in every studio, studios, your starred and recent tools, pages and a few
 * actions. Opens with Ctrl+K or ⌘K from anywhere, and is driven entirely by the keyboard.
 */
export function CommandPalette({ open, onOpenChange, onToggleSidebar, onToggleFocus, onOpenFile }: CommandPaletteProps) {
  const router = useRouter()
  // The studio you're in: its tools win ties in search, and PDF-only actions stay out of other studios' lists.
  const here = studioForPath(usePathname() ?? "")
  const { resolvedTheme, setTheme } = useTheme()
  const canInstall = canOfferInstall(useInstallState())
  const [query, setQuery] = React.useState("")
  const [activeIndex, setActiveIndex] = React.useState(0)
  const inputRef = React.useRef<HTMLInputElement>(null)
  const listRef = React.useRef<HTMLDivElement>(null)
  const restoreFocus = React.useRef<HTMLElement | null>(null)
  const starred = parseStarred(React.useSyncExternalStore(subscribeToLibrary, starredSnapshot, () => "[]"))
  const history = parseHistory(React.useSyncExternalStore(subscribeToLibrary, historySnapshot, () => "[]"))

  const close = React.useCallback(() => onOpenChange(false), [onOpenChange])

  React.useEffect(() => {
    if (!open) return
    restoreFocus.current = document.activeElement as HTMLElement | null
    // Focus the search at once so a key pressed straight after opening (ArrowDown, typing) lands in the palette,
    // and again on the next frame in case the opening click moves focus back to the button.
    inputRef.current?.focus()
    requestAnimationFrame(() => inputRef.current?.focus())
    return () => restoreFocus.current?.focus?.()
  }, [open])

  const items = React.useMemo<Item[]>(() => {
    const go = (path: string) => () => { close(); router.push(path) }
    const toolItem = (group: Item["group"], path: string, id = path): Item | null => {
      const tool = toolForRoute(path)
      if (!tool || tool.status !== "available") return null
      return { id: `${group}:${id}`, group, label: tool.name, detail: getStudio(tool.studio).name, icon: { registry: tool.icon }, shortcut: tool.shortcut, run: go(path) }
    }
    const recentPaths = [...new Set(history.map((entry) => entry.path))].slice(0, 5)
    const pages: Item[] = [
      { id: "page:home", group: "Pages", label: "Home", icon: { component: PiHouse }, run: go("/dashboard") },
      { id: "page:recent", group: "Pages", label: "Recent files", detail: "Your download history", icon: { component: PiClockCounterClockwise }, run: go("/recent-files") },
      { id: "page:starred", group: "Pages", label: "Starred tools", icon: { component: PiStar }, run: go("/starred") },
      ...["/about", "/technical-blog", "/sponsor", "/donate"].map((path): Item => ({ id: `page:${path}`, group: "Pages", label: getWorkspaceRoute(path)!.title, icon: { registry: "PiFileText" }, run: go(path) })),
    ]
    const actions: Item[] = [
      { id: "action:open", group: "Actions", label: "Open a PDF in the editor", icon: { component: PiFilePdf }, run: () => { close(); onOpenFile() } },
      { id: "action:theme", group: "Actions", label: resolvedTheme === "dark" ? "Switch to light theme" : "Switch to dark theme", icon: { component: PiMoon }, run: () => { setTheme(resolvedTheme === "dark" ? "light" : "dark"); close() } },
      { id: "action:sidebar", group: "Actions", label: "Show or hide the sidebar", icon: { component: PiSidebarSimple }, shortcut: "Ctrl B", run: () => { close(); onToggleSidebar() } },
      { id: "action:focus", group: "Actions", label: "Focus mode: hide all navigation", icon: { component: PiArrowsOutSimple }, shortcut: "Ctrl Shift B", run: () => { close(); onToggleFocus() } },
      { id: "action:github", group: "Actions", label: "Open the source code on GitHub", icon: { component: PiGithubLogo }, run: () => { close(); window.open(BRAND.repository, "_blank", "noopener,noreferrer") } },
      ...(canInstall ? [{ id: "action:install", group: "Actions", label: "Install HellYeah as an app", detail: "Opens in its own window", icon: { component: PiDownloadSimple }, run: () => { close(); void installApp() } } satisfies Item] : []),
    ]
    const studioItems: Item[] = studios.map((studio) => {
      const count = studioTools(studio.id).length
      return { id: `studio:${studio.id}`, group: "Studios", label: studio.name, detail: count ? `${count} tool${count === 1 ? "" : "s"}` : "Planned", icon: { registry: studio.icon }, run: go(studio.route) }
    })

    const q = query.trim()
    if (!q) {
      return [
        ...starred.slice(0, 5).map((path) => toolItem("Starred", path)),
        ...recentPaths.map((path) => toolItem("Recent", path)),
        // Nothing of your own yet: a few good places to start.
        ...(starred.length || recentPaths.length ? [] : SUGGESTED.map((path) => toolItem("Suggested", path))),
        ...studioItems,
        // Only the PDF editor takes a picked file, so inside Image, Video or Audio Studio that action is found by search, not listed.
        ...actions.filter((item) => item.id !== "action:open" || here === null || here === "pdf"),
      ].filter((item): item is Item => Boolean(item))
    }
    const toolResults = searchTools(q, tools.filter((tool) => tool.status === "available"), here).slice(0, 12).map((tool) => toolItem("Tools", tool.route!))
    return [
      ...toolResults,
      ...studioItems.filter((item) => matches(q, item.label, getStudio(item.id.slice(7) as never)?.tagline ?? "")),
      ...pages.filter((item) => matches(q, item.label, item.detail ?? "")),
      ...actions.filter((item) => matches(q, item.label)),
    ].filter((item): item is Item => Boolean(item))
  }, [query, starred, history, resolvedTheme, router, setTheme, close, onToggleSidebar, onToggleFocus, onOpenFile, here, canInstall])

  const active = Math.min(activeIndex, Math.max(0, items.length - 1))

  React.useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" })
  }, [active])

  if (!open) return null

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "ArrowDown") { event.preventDefault(); setActiveIndex((active + 1) % Math.max(1, items.length)) }
    else if (event.key === "ArrowUp") { event.preventDefault(); setActiveIndex((active - 1 + items.length) % Math.max(1, items.length)) }
    else if (event.key === "Home") { event.preventDefault(); setActiveIndex(0) }
    else if (event.key === "End") { event.preventDefault(); setActiveIndex(items.length - 1) }
    else if (event.key === "Enter") { event.preventDefault(); items[active]?.run() }
    else if (event.key === "Escape") { event.preventDefault(); close() }
    else if (event.key === "Tab") event.preventDefault()
  }

  let index = -1
  return (
    <div className="palette-backdrop fixed inset-0 z-[100] flex items-start justify-center bg-black/40 px-4 pt-[12vh] backdrop-blur-[2px]" onMouseDown={(event) => { if (event.target === event.currentTarget) close() }}>
      <div role="dialog" aria-modal="true" aria-label="Search everything" className="palette-panel w-full max-w-xl overflow-hidden rounded-2xl border border-border bg-popover text-popover-foreground shadow-2xl" onKeyDown={onKeyDown}>
        <div className="flex items-center gap-3 border-b border-border px-4">
          <PiMagnifyingGlass className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <input
            ref={inputRef}
            role="combobox"
            aria-expanded="true"
            aria-controls="command-palette-list"
            aria-activedescendant={items[active] ? `command-${items[active].id}` : undefined}
            aria-autocomplete="list"
            aria-label="Search tools, studios and pages"
            placeholder="Search tools, studios and pages…"
            value={query}
            onChange={(event) => { setQuery(event.target.value); setActiveIndex(0) }}
            className="h-12 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground/60"
          />
          <kbd className="hidden shrink-0 rounded-md border border-border bg-background/60 px-1.5 py-0.5 font-sans text-[10px] text-muted-foreground shadow-xs sm:block">Esc</kbd>
        </div>
        <div ref={listRef} id="command-palette-list" role="listbox" aria-label="Results" className="max-h-[min(60vh,440px)] overflow-y-auto p-2">
          {items.length === 0 && (
            <div className="px-3 py-10 text-center">
              <p className="text-sm text-foreground">Nothing matches “{query}”.</p>
              <p className="mt-1 text-xs text-muted-foreground">Try a task, like “compress”, “merge”, “sign” or “record”.</p>
            </div>
          )}
          {GROUP_ORDER.map((group) => {
            const inGroup = items.filter((item) => item.group === group)
            if (!inGroup.length) return null
            return (
              <div key={group} role="group" aria-label={group} className="mb-1">
                <p className="px-3 pt-2.5 pb-1 text-[11px] font-medium text-muted-foreground">{group}</p>
                {inGroup.map((item) => {
                  index += 1
                  const isActive = index === active
                  const itemIndex = index
                  return (
                    <div
                      key={item.id}
                      id={`command-${item.id}`}
                      role="option"
                      aria-selected={isActive}
                      data-index={itemIndex}
                      onMouseMove={() => setActiveIndex(itemIndex)}
                      onClick={() => item.run()}
                      className={cn("group/option flex h-11 cursor-pointer items-center gap-3 rounded-xl px-2.5 text-sm transition-colors duration-75", isActive ? "bg-accent text-accent-foreground" : "text-foreground")}
                    >
                      <span className={cn("flex size-7 shrink-0 items-center justify-center rounded-lg border transition-[background-color,border-color,box-shadow,color] duration-75", isActive ? "border-border bg-background text-foreground shadow-xs" : "border-transparent text-muted-foreground")}>
                        {"registry" in item.icon ? <RegistryIcon name={item.icon.registry} className="size-4" /> : <item.icon.component className="size-4" aria-hidden="true" />}
                      </span>
                      <span className="min-w-0 flex-1 truncate">{item.label}</span>
                      {item.detail && <span className="shrink-0 text-xs text-muted-foreground">{item.detail}</span>}
                      {item.shortcut && <kbd className="shrink-0 rounded border border-border px-1.5 py-0.5 text-[10px] text-muted-foreground">{item.shortcut}</kbd>}
                      {isActive && <PiArrowElbowDownLeft className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />}
                    </div>
                  )
                })}
              </div>
            )
          })}
        </div>
        <div className="hidden items-center gap-4 border-t border-border bg-foreground/[0.015] px-4 py-2 text-[11px] text-muted-foreground sm:flex" aria-hidden="true">
          <span className="flex items-center gap-1.5"><Key>↑</Key><Key>↓</Key> Move</span>
          <span className="flex items-center gap-1.5"><Key>↵</Key> Open</span>
          <span className="flex items-center gap-1.5"><Key>Esc</Key> Close</span>
          <span className="ml-auto tabular-nums">{items.length} {items.length === 1 ? "result" : "results"}</span>
        </div>
      </div>
    </div>
  )
}

function Key({ children }: { children: React.ReactNode }) {
  return <kbd className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-[5px] border border-border bg-background/70 px-1 font-sans text-[10px] leading-none text-foreground/80 shadow-xs">{children}</kbd>
}
