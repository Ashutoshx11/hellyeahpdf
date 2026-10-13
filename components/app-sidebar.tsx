"use client"

import * as React from "react"
import Image from "next/image"
import Link from "next/link"
import { usePathname } from "next/navigation"
import {
  Archive,
  ArrowLeftRight,
  BookOpen,
  BriefcaseBusiness,
  Camera,
  Clock3,
  CopyPlus,
  Crop,
  FilePlus2,
  Files,
  FlipHorizontal2,
  Grid2X2,
  HandHeart,
  Info,
  Layers3,
  LayoutGrid,
  Megaphone,
  Minimize2,
  Minus,
  PenLine,
  Plus,
  RotateCw,
  Scissors,
  Search,
  ScanLine,
  ShieldCheck,
  Sparkles,
  Star,
  Users,
  Workflow,
} from "lucide-react"

const navigation = [
  { title: "Recent files", href: "/recent-files", icon: Clock3 },
  { title: "Starred", href: "/starred", icon: Star },
]

const toolCategories = [
  { title: "Edit & Annotate", href: "/tools/edit-annotate", count: 15, icon: PenLine },
  { title: "Create & Convert → PDF", href: "/tools/create-convert-pdf", count: 11, icon: FilePlus2 },
  { title: "Convert → Other", href: "/tools/convert-other", count: 9, icon: ArrowLeftRight },
  { title: "Security & Privacy", href: "/tools/security-privacy", count: 6, icon: ShieldCheck },
  { title: "AI Tools", href: "/tools/ai-tools", count: 5, icon: Sparkles },
  { title: "Business", href: "/tools/business", count: 3, icon: BriefcaseBusiness },
  { title: "Collaborate & Share", href: "/tools/collaborate-share", count: 2, icon: Users },
]

const scanWorkflowItems = [
  { title: "Scan Document", href: "/tools/scan-document", icon: Camera },
  { title: "Workflow Builder", href: "/tools/workflow-builder", icon: Workflow },
]

const pageManagementItems = [
  { title: "Merge PDFs", href: "/tools/merge-pdfs", icon: CopyPlus },
  { title: "Compress PDF", href: "/tools/compress-pdf", icon: Minimize2 },
  { title: "Split PDF", href: "/tools/split-pdf", icon: Scissors },
  { title: "Alternate & Mix", href: "/tools/alternate-mix", icon: Layers3 },
  { title: "Pages Per Sheet", href: "/tools/pages-per-sheet", icon: Grid2X2 },
  { title: "Flip / Mirror", href: "/tools/flip-mirror", icon: FlipHorizontal2 },
  { title: "Organize Pages", href: "/tools/organize-pages", icon: LayoutGrid },
  { title: "Rotate PDF", href: "/tools/rotate-pdf", icon: RotateCw },
  { title: "Crop & Resize", href: "/tools/crop-resize", icon: Crop },
  { title: "PDF to ZIP", href: "/tools/pdf-to-zip", icon: Archive },
]

const resources = [
  { title: "Technical Blog", href: "/technical-blog", icon: BookOpen },
  { title: "About Hell Yeah PDF", href: "/about", icon: Info },
]

const linkClassName =
  "group/link flex h-9 w-full items-center gap-3 overflow-hidden rounded-lg px-2 py-1 text-sm text-muted-foreground outline-none transition-none hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring data-[active=true]:bg-sidebar-accent data-[active=true]:text-sidebar-accent-foreground"

const sectionHeaderClassName =
  "group/section flex h-10 w-full items-center gap-2.5 overflow-hidden rounded-xl px-2.5 text-[13px] font-medium text-muted-foreground outline-none transition-none hover:bg-sidebar-accent/70 hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring"

const childLinkClassName =
  "group/child flex h-8 w-full items-center gap-2.5 overflow-hidden rounded-lg px-2.5 text-[12.5px] text-muted-foreground outline-none transition-none hover:bg-sidebar-accent/70 hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring data-[active=true]:bg-sidebar-accent data-[active=true]:font-medium data-[active=true]:text-sidebar-accent-foreground"

type SidebarGroup = "scan-workflow" | "page-management"

function getRouteGroup(pathname: string): SidebarGroup | null {
  if (pathname.startsWith("/tools/scan-") || pathname === "/tools/workflow-builder") return "scan-workflow"
  if (pageManagementItems.some((item) => item.href === pathname) || pathname === "/tools/page-management") return "page-management"
  return null
}

type AppSidebarProps = {
  isOpen: boolean
  isMobile?: boolean
  onClose: () => void
  onRequestOpen: () => void
  sidebarWidth?: number
}

export function AppSidebar({ isOpen, isMobile = false, onClose, onRequestOpen, sidebarWidth }: AppSidebarProps) {
  const pathname = usePathname()
  const routeGroup = getRouteGroup(pathname)
  const [query, setQuery] = React.useState("")
  const [groupState, setGroupState] = React.useState<{ pathname: string; openGroup: SidebarGroup | null }>(() => ({
    pathname,
    openGroup: routeGroup ?? "scan-workflow",
  }))
  const searchRef = React.useRef<HTMLInputElement>(null)

  React.useEffect(() => {
    function focusSearch(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault()
        onRequestOpen()
        requestAnimationFrame(() => searchRef.current?.focus())
      }
    }

    window.addEventListener("keydown", focusSearch)
    return () => window.removeEventListener("keydown", focusSearch)
  }, [onRequestOpen])

  const normalizedQuery = query.trim().toLowerCase()
  const scanWorkflowMatches = !normalizedQuery ||
    "scan workflow scan document workflow builder".includes(normalizedQuery)
  const pageManagementMatches = !normalizedQuery ||
    `page management ${pageManagementItems.map((item) => item.title).join(" ")}`.toLowerCase().includes(normalizedQuery)
  const filteredCategories = toolCategories.filter((category) =>
    category.title.toLowerCase().includes(normalizedQuery)
  )
  const openGroup = groupState.pathname === pathname
    ? groupState.openGroup
    : routeGroup ?? groupState.openGroup
  const scanWorkflowExpanded = openGroup === "scan-workflow" || Boolean(normalizedQuery && scanWorkflowMatches)
  const pageManagementExpanded = openGroup === "page-management" || Boolean(normalizedQuery && pageManagementMatches)

  function toggleGroup(group: SidebarGroup) {
    setGroupState({ pathname, openGroup: openGroup === group ? null : group })
  }

  function handleNavigate() {
    if (isMobile) onClose()
  }

  return (
    <aside
      aria-hidden={!isOpen}
      style={sidebarWidth && !isMobile ? { width: sidebarWidth } : undefined}
      className={`fixed inset-y-0 left-0 z-50 flex h-svh flex-col bg-sidebar transition-[transform,opacity] duration-150 ease-[cubic-bezier(0.2,0.4,0.1,0.95)] md:relative md:z-auto md:bg-transparent ${
        sidebarWidth && !isMobile ? "" : "w-[17rem]"
      } ${
        isOpen ? "translate-x-0 opacity-100" : "pointer-events-none -translate-x-full opacity-0"
      }`}
    >
      <div className="flex flex-1 border-none p-2">
        <div className="flex h-full w-full flex-col">
          <div className="flex w-full shrink-0 items-center justify-center pb-3">
            <Link
              href="/dashboard"
              onClick={handleNavigate}
              className="group/brand flex items-center gap-2 pt-2 transition-opacity hover:opacity-85"
            >
              <span className="text-[15px] font-semibold tracking-tight text-foreground">
                Hell Yeah <span className="font-medium text-muted-foreground">PDF</span>
              </span>
              <div className="relative flex size-[22px] shrink-0 items-center justify-center">
                <Image
                  src="/images/hellyeahpdf-icon-light.svg"
                  alt="Hell Yeah PDF logo"
                  width={22}
                  height={22}
                  className="size-[22px] object-contain dark:hidden"
                  priority
                />
                <Image
                  src="/images/hellyeahpdf-icon.svg"
                  alt="Hell Yeah PDF logo"
                  width={22}
                  height={22}
                  className="hidden size-[22px] object-contain dark:block"
                  priority
                />
              </div>
            </Link>
          </div>

          <div className="relative m-1 mb-0 flex shrink-0 flex-col gap-2 space-y-1 p-0">
            <div className="px-1">
              <Link
                href="/dashboard"
                onClick={handleNavigate}
                className="sidebar-cta flex h-8 w-full select-none items-center justify-center rounded-lg px-4 py-2 text-center text-sm font-semibold text-white"
              >
                Dashboard
              </Link>
            </div>

            <div className="border-b border-border px-3">
              <div className="flex items-center">
                <Search className="-ml-[3px] mr-3 size-4 text-muted-foreground" aria-hidden="true" />
                <input
                  ref={searchRef}
                  type="search"
                  aria-label="Search tools"
                  aria-keyshortcuts="Control+k Meta+k"
                  placeholder="Search tools..."
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  className="w-full border-none bg-transparent py-2 text-sm text-foreground outline-none placeholder:text-muted-foreground/50"
                />
              </div>
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <nav className="relative flex w-full min-w-0 flex-col p-2">
              <ul className="flex w-full min-w-0 flex-col gap-1">
                {navigation.map((item) => (
                  <li key={item.href}>
                    <Link href={item.href} onClick={handleNavigate} data-active={pathname === item.href} aria-current={pathname === item.href ? "page" : undefined} className={linkClassName}>
                      <item.icon className="size-4 shrink-0" aria-hidden="true" />
                      <span>{item.title}</span>
                    </Link>
                  </li>
                ))}
              </ul>

              <div className="mt-4 mb-1 flex h-8 items-center px-1.5 text-xs font-semibold text-[var(--heading)]">Tools</div>
              <ul className="flex w-full min-w-0 flex-col gap-1">
                {scanWorkflowMatches && (
                  <li>
                    <button
                      type="button"
                      onClick={() => toggleGroup("scan-workflow")}
                      aria-expanded={scanWorkflowExpanded}
                      aria-controls="scan-workflow-tools"
                      className={`${sectionHeaderClassName} ${scanWorkflowExpanded ? "bg-sidebar-accent/60 text-foreground" : ""}`}
                    >
                      <span className="flex size-6 shrink-0 items-center justify-center rounded-lg border border-border/70 bg-background/30">
                        <ScanLine className="size-3.5" aria-hidden="true" />
                      </span>
                      <span className="min-w-0 flex-1 truncate text-left">Scan &amp; Workflow</span>
                      <span className="rounded-md bg-background/40 px-1.5 py-0.5 text-[10px] tabular-nums text-muted-foreground">2</span>
                      <span className="flex size-5 shrink-0 items-center justify-center rounded-md border border-border/70 bg-background/20 text-muted-foreground">
                        {scanWorkflowExpanded ? <Minus className="size-3" aria-hidden="true" /> : <Plus className="size-3" aria-hidden="true" />}
                      </span>
                    </button>
                    {scanWorkflowExpanded && (
                      <ul id="scan-workflow-tools" className="ml-[18px] mt-1.5 flex flex-col gap-0.5 border-l border-border/70 pb-1 pl-2">
                        {scanWorkflowItems
                          .filter((item) => !normalizedQuery || item.title.toLowerCase().includes(normalizedQuery) || "scan workflow".includes(normalizedQuery))
                          .map((item) => (
                            <li key={item.href}>
                              <Link
                                href={item.href}
                                onClick={handleNavigate}
                                data-active={pathname === item.href}
                                aria-current={pathname === item.href ? "page" : undefined}
                                className={childLinkClassName}
                              >
                                <item.icon className="size-3.5 shrink-0" aria-hidden="true" />
                                <span className="truncate">{item.title}</span>
                              </Link>
                            </li>
                          ))}
                      </ul>
                    )}
                  </li>
                )}
                {pageManagementMatches && (
                  <li>
                    <button
                      type="button"
                      onClick={() => toggleGroup("page-management")}
                      aria-expanded={pageManagementExpanded}
                      aria-controls="page-management-tools"
                      className={`${sectionHeaderClassName} ${pageManagementExpanded ? "bg-sidebar-accent/60 text-foreground" : ""}`}
                    >
                      <span className="flex size-6 shrink-0 items-center justify-center rounded-lg border border-border/70 bg-background/30">
                        <Files className="size-3.5" aria-hidden="true" />
                      </span>
                      <span className="min-w-0 flex-1 truncate text-left">Page Management</span>
                      <span className="rounded-md bg-background/40 px-1.5 py-0.5 text-[10px] tabular-nums text-muted-foreground">10</span>
                      <span className="flex size-5 shrink-0 items-center justify-center rounded-md border border-border/70 bg-background/20 text-muted-foreground">
                        {pageManagementExpanded ? <Minus className="size-3" aria-hidden="true" /> : <Plus className="size-3" aria-hidden="true" />}
                      </span>
                    </button>
                    {pageManagementExpanded && (
                      <ul id="page-management-tools" className="ml-[18px] mt-1.5 flex flex-col gap-0.5 border-l border-border/70 pb-1 pl-2">
                        {pageManagementItems
                          .filter((item) => !normalizedQuery || item.title.toLowerCase().includes(normalizedQuery) || "page management".includes(normalizedQuery))
                          .map((item) => (
                            <li key={item.href}>
                              <Link
                                href={item.href}
                                onClick={handleNavigate}
                                data-active={pathname === item.href}
                                aria-current={pathname === item.href ? "page" : undefined}
                                className={childLinkClassName}
                              >
                                <item.icon className="size-3.5 shrink-0" aria-hidden="true" />
                                <span className="truncate">{item.title}</span>
                              </Link>
                            </li>
                          ))}
                      </ul>
                    )}
                  </li>
                )}
                {filteredCategories.map((item) => (
                  <li key={item.href}>
                    <Link href={item.href} onClick={handleNavigate} data-active={pathname === item.href} aria-current={pathname === item.href ? "page" : undefined} className={sectionHeaderClassName}>
                      <span className="flex size-6 shrink-0 items-center justify-center rounded-lg border border-border/70 bg-background/30">
                        <item.icon className="size-3.5" aria-hidden="true" />
                      </span>
                      <span className="min-w-0 flex-1 truncate">{item.title}</span>
                      <span className="rounded-md bg-background/40 px-1.5 py-0.5 text-[10px] tabular-nums text-muted-foreground">{item.count}</span>
                    </Link>
                  </li>
                ))}
              </ul>
              {filteredCategories.length === 0 && !scanWorkflowMatches && !pageManagementMatches && <p className="px-2 py-3 text-xs text-muted-foreground">No matching tools.</p>}

              <div className="mt-4 mb-1 flex h-8 items-center px-1.5 text-xs font-semibold text-[var(--heading)]">Resources</div>
              <ul className="flex w-full min-w-0 flex-col gap-1">
                {resources.map((item) => (
                  <li key={item.href}>
                    <Link href={item.href} onClick={handleNavigate} data-active={pathname === item.href} aria-current={pathname === item.href ? "page" : undefined} className={linkClassName}>
                      <item.icon className="size-4 shrink-0" aria-hidden="true" />
                      <span className="truncate">{item.title}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          </div>

          <div className="flex shrink-0 flex-col gap-1 p-2 pt-1">
            <Link href="/sponsor" onClick={handleNavigate} data-active={pathname === "/sponsor"} className={linkClassName}>
              <Megaphone className="size-4" aria-hidden="true" />
              <span>Sponsor a slot</span>
            </Link>
            <Link href="/donate" onClick={handleNavigate} data-active={pathname === "/donate"} className={`${linkClassName} text-destructive hover:bg-destructive/10 hover:text-destructive`}>
              <HandHeart className="size-4" aria-hidden="true" />
              <span>Donate</span>
            </Link>
          </div>
        </div>
      </div>
    </aside>
  )
}
