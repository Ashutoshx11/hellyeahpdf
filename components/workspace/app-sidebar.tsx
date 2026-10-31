"use client"

import * as React from "react"
import Image from "next/image"
import Link from "next/link"
import { usePathname } from "next/navigation"
import {
  PiArrowClockwise as RotateCw,
  PiArrowsDownUp as ArrowsDownUp,
  PiExport as ExportIcon,
  PiFileMinus as FileMinus,
  PiTextT as TextRecognition,
  PiWrench as Wrench,
  PiArrowsIn as Minimize2,
  PiArrowsLeftRight as ArrowLeftRight,
  PiBookOpen as BookOpen,
  PiBookOpenText as BookOpenText,
  PiFileDashed as FileDashed,
  PiSquareSplitHorizontal as SplitHalves,
  PiBriefcase as BriefcaseBusiness,
  PiCalculator,
  PiCamera as Camera,
  PiCaretDown as ChevronDown,
  PiClipboardText,
  PiClockCounterClockwise as Clock3,
  PiCopySimple as CopyPlus,
  PiCrop as Crop,
  PiFilePlus as FilePlus2,
  PiFiles as Files,
  PiFileZip as Archive,
  PiFlipHorizontal as FlipHorizontal2,
  PiFlowArrow as Workflow,
  PiGridFour as Grid2X2,
  PiHandHeart as HandHeart,
  PiInfo as Info,
  PiMagnifyingGlass as Search,
  PiMegaphone as Megaphone,
  PiPencilLine as PenLine,
  PiReceipt,
  PiScan as ScanLine,
  PiScissors as Scissors,
  PiShieldCheck as ShieldCheck,
  PiSparkle as Sparkles,
  PiSquaresFour as LayoutGrid,
  PiStack as Layers3,
  PiStar as Star,
  PiUsersThree as Users,
} from "react-icons/pi"

import { hubToolCount, isPlannedPath } from "@/lib/navigation/workspace-routes"

const navigation = [
  { title: "Recent files", href: "/recent-files", icon: Clock3 },
  { title: "Starred", href: "/starred", icon: Star },
]

const toolCategories = [
  { title: "Edit & Annotate", href: "/tools/edit-annotate", icon: PenLine },
  { title: "Create & Convert → PDF", href: "/tools/create-convert-pdf", icon: FilePlus2 },
  { title: "Convert → Other", href: "/tools/convert-other", icon: ArrowLeftRight },
  { title: "Security & Privacy", href: "/tools/security-privacy", icon: ShieldCheck },
  { title: "AI Tools", href: "/tools/ai-tools", icon: Sparkles },
  { title: "Business", href: "/tools/business", icon: BriefcaseBusiness },
  { title: "Collaborate & Share", href: "/tools/collaborate-share", icon: Users },
]

const scanWorkflowItems = [
  { title: "Scan Document", href: "/tools/scan-document", icon: Camera },
  { title: "OCR PDF", href: "/tools/ocr-pdf", icon: TextRecognition },
  { title: "Workflow Builder", href: "/tools/workflow-builder", icon: Workflow },
]

const businessItems = [
  { title: "GST Invoice", href: "/tools/gst-invoice", icon: PiReceipt },
  { title: "POS Billing", href: "/tools/pos-billing", icon: PiCalculator },
  { title: "GST Filing Prep", href: "/tools/gst-filing-prep", icon: PiClipboardText },
]

const pageManagementItems = [
  { title: "Merge PDFs", href: "/tools/merge-pdfs", icon: CopyPlus },
  { title: "Compress PDF", href: "/tools/compress-pdf", icon: Minimize2 },
  { title: "Split PDF", href: "/tools/split-pdf", icon: Scissors },
  { title: "Alternate & Mix", href: "/tools/alternate-mix", icon: Layers3 },
  { title: "Pages Per Sheet", href: "/tools/pages-per-sheet", icon: Grid2X2 },
  { title: "Make a Booklet", href: "/tools/booklet", icon: BookOpenText },
  { title: "Add Blank Pages", href: "/tools/add-blank-pages", icon: FilePlus2 },
  { title: "Remove Blank Pages", href: "/tools/remove-blank-pages", icon: FileDashed },
  { title: "Split Pages in Half", href: "/tools/split-pages-in-half", icon: SplitHalves },
  { title: "Flip / Mirror", href: "/tools/flip-mirror", icon: FlipHorizontal2 },
  { title: "Organize Pages", href: "/tools/organize-pages", icon: LayoutGrid },
  { title: "Rotate PDF", href: "/tools/rotate-pdf", icon: RotateCw },
  { title: "Crop & Resize", href: "/tools/crop-resize", icon: Crop },
  { title: "PDF to ZIP", href: "/tools/pdf-to-zip", icon: Archive },
  { title: "Delete Pages", href: "/tools/delete-pages", icon: FileMinus },
  { title: "Extract Pages", href: "/tools/extract-pages", icon: ExportIcon },
  { title: "Reverse Pages", href: "/tools/reverse-pages", icon: ArrowsDownUp },
  { title: "Repair PDF", href: "/tools/repair-pdf", icon: Wrench },
]

const resources = [
  { title: "Technical Blog", href: "/technical-blog", icon: BookOpen },
  { title: "About Hell Yeah PDF", href: "/about", icon: Info },
]

const linkClassName =
  "group/link flex h-9 w-full items-center gap-3 overflow-hidden rounded-lg px-2 py-1 text-sm text-muted-foreground outline-none transition-none hover:bg-sidebar-accent/65 hover:text-sidebar-accent-foreground active:scale-[0.99] focus-visible:ring-2 focus-visible:ring-sidebar-ring data-[active=true]:bg-sidebar-accent data-[active=true]:text-sidebar-accent-foreground"

const sectionHeaderClassName =
  "group/section flex h-9 w-full select-none items-center gap-2.5 overflow-hidden rounded-lg px-2 text-[13px] font-medium text-muted-foreground outline-none transition-none hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground active:scale-[0.99] active:bg-sidebar-accent/80 focus-visible:ring-2 focus-visible:ring-sidebar-ring"

const childLinkClassName =
  "group/child flex h-8 w-full items-center gap-2.5 overflow-hidden rounded-lg px-2.5 text-[12.5px] text-muted-foreground outline-none transition-none hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground active:scale-[0.99] focus-visible:ring-2 focus-visible:ring-sidebar-ring data-[active=true]:bg-sidebar-accent/80 data-[active=true]:font-medium data-[active=true]:text-sidebar-accent-foreground"

type SidebarGroup = "scan-workflow" | "page-management" | "business"

function getRouteGroup(pathname: string): SidebarGroup | null {
  if (scanWorkflowItems.some((item) => item.href === pathname) || pathname === "/tools/scan-workflow") return "scan-workflow"
  if (pageManagementItems.some((item) => item.href === pathname) || pathname === "/tools/page-management") return "page-management"
  if (businessItems.some((item) => item.href === pathname) || pathname === "/tools/business") return "business"
  return null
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
        <ul id={id} className="ml-[18px] flex flex-col gap-0.5 border-l border-border/70 pb-1 pl-2">
          {children}
        </ul>
      </div>
    </div>
  )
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
  const businessMatches = !normalizedQuery ||
    `business ${businessItems.map((item) => item.title).join(" ")}`.toLowerCase().includes(normalizedQuery)
  const filteredCategories = toolCategories.filter((category) =>
    category.title.toLowerCase().includes(normalizedQuery) ||
    (category.href === "/tools/business" && businessMatches)
  )
  const openGroup = groupState.pathname === pathname
    ? groupState.openGroup
    : routeGroup ?? groupState.openGroup
  const scanWorkflowExpanded = openGroup === "scan-workflow" || Boolean(normalizedQuery && scanWorkflowMatches)
  const pageManagementExpanded = openGroup === "page-management" || Boolean(normalizedQuery && pageManagementMatches)
  const businessExpanded = openGroup === "business" || Boolean(normalizedQuery && businessMatches)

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
      className={`workspace-sidebar fixed inset-y-0 left-0 z-50 flex h-svh flex-col bg-sidebar transition-[transform,opacity] duration-[250ms] ease-[cubic-bezier(0.2,0.75,0.2,1)] md:relative md:z-auto md:translate-x-0 md:bg-transparent md:opacity-100 md:transition-none ${
        sidebarWidth && !isMobile ? "" : "w-[17rem]"
      } ${
        isOpen ? "translate-x-0 opacity-100" : "pointer-events-none -translate-x-full opacity-0"
      }`}
    >
      <div className="flex min-h-0 flex-1 border-none p-2">
        <div className="flex h-full w-full flex-col">
          <div className="flex w-full shrink-0 items-center justify-center pb-3">
            <Link
              href="/dashboard"
              onClick={handleNavigate}
              className="group/brand flex items-center gap-2 pt-2 transition-none hover:opacity-85"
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

          <div className="sidebar-scroll min-h-0 flex-1 overflow-y-auto">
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
                      className={`${sectionHeaderClassName} ${scanWorkflowExpanded ? "bg-sidebar-accent/50 text-foreground" : ""}`}
                    >
                      <span className="flex size-6 shrink-0 items-center justify-center text-muted-foreground group-hover/section:text-foreground">
                        <ScanLine className="size-4" aria-hidden="true" />
                      </span>
                      <span className="min-w-0 flex-1 truncate text-left">Scan &amp; Workflow</span>
                      <span className="text-[10px] tabular-nums text-muted-foreground/80">{scanWorkflowItems.length}</span>
                      <span className="flex size-4 shrink-0 items-center justify-center text-muted-foreground/80">
                        <ChevronDown className={`size-3 transition-transform duration-300 ease-out motion-reduce:transition-none ${scanWorkflowExpanded ? "rotate-180" : ""}`} aria-hidden="true" />
                      </span>
                    </button>
                    <CollapsibleSidebarItems id="scan-workflow-tools" expanded={scanWorkflowExpanded}>
                      {scanWorkflowItems
                        .filter((item) => !normalizedQuery || item.title.toLowerCase().includes(normalizedQuery) || "scan workflow".includes(normalizedQuery))
                        .map((item) => (
                          <li key={item.href}>
                            <Link
                              href={item.href}
                              onClick={handleNavigate}
                              tabIndex={scanWorkflowExpanded ? undefined : -1}
                              data-active={pathname === item.href}
                              aria-current={pathname === item.href ? "page" : undefined}
                              className={childLinkClassName}
                            >
                              <item.icon className="size-3.5 shrink-0" aria-hidden="true" />
                              <span className="truncate">{item.title}</span>
                            </Link>
                          </li>
                        ))}
                    </CollapsibleSidebarItems>
                  </li>
                )}
                {pageManagementMatches && (
                  <li>
                    <button
                      type="button"
                      onClick={() => toggleGroup("page-management")}
                      aria-expanded={pageManagementExpanded}
                      aria-controls="page-management-tools"
                      className={`${sectionHeaderClassName} ${pageManagementExpanded ? "bg-sidebar-accent/50 text-foreground" : ""}`}
                    >
                      <span className="flex size-6 shrink-0 items-center justify-center text-muted-foreground group-hover/section:text-foreground">
                        <Files className="size-4" aria-hidden="true" />
                      </span>
                      <span className="min-w-0 flex-1 truncate text-left">Page Management</span>
                      <span className="text-[10px] tabular-nums text-muted-foreground/80">{hubToolCount("/tools/page-management")}</span>
                      <span className="flex size-4 shrink-0 items-center justify-center text-muted-foreground/80">
                        <ChevronDown className={`size-3 transition-transform duration-300 ease-out motion-reduce:transition-none ${pageManagementExpanded ? "rotate-180" : ""}`} aria-hidden="true" />
                      </span>
                    </button>
                    <CollapsibleSidebarItems id="page-management-tools" expanded={pageManagementExpanded}>
                      {pageManagementItems
                        .filter((item) => !normalizedQuery || item.title.toLowerCase().includes(normalizedQuery) || "page management".includes(normalizedQuery))
                        .map((item) => (
                          <li key={item.href}>
                            <Link
                              href={item.href}
                              onClick={handleNavigate}
                              tabIndex={pageManagementExpanded ? undefined : -1}
                              data-active={pathname === item.href}
                              aria-current={pathname === item.href ? "page" : undefined}
                              className={childLinkClassName}
                            >
                              <item.icon className="size-3.5 shrink-0" aria-hidden="true" />
                              <span className="truncate">{item.title}</span>
                            </Link>
                          </li>
                        ))}
                    </CollapsibleSidebarItems>
                  </li>
                )}
                {filteredCategories.map((item) => item.href === "/tools/business" ? (
                  <li key={item.href}>
                    <button
                      type="button"
                      onClick={() => toggleGroup("business")}
                      aria-expanded={businessExpanded}
                      aria-controls="business-tools"
                      className={`${sectionHeaderClassName} ${businessExpanded ? "bg-sidebar-accent/50 text-foreground" : ""}`}
                    >
                      <span className="flex size-6 shrink-0 items-center justify-center text-muted-foreground group-hover/section:text-foreground">
                        <item.icon className="size-4" aria-hidden="true" />
                      </span>
                      <span className="min-w-0 flex-1 truncate text-left">{item.title}</span>
                      <span className="text-[10px] tabular-nums text-muted-foreground/80">{businessItems.length}</span>
                      <ChevronDown className={`size-3.5 shrink-0 transition-transform duration-300 ease-out motion-reduce:transition-none ${businessExpanded ? "rotate-180" : ""}`} aria-hidden="true" />
                    </button>
                    <CollapsibleSidebarItems id="business-tools" expanded={businessExpanded}>
                      {businessItems
                        .filter((businessItem) => !normalizedQuery || businessItem.title.toLowerCase().includes(normalizedQuery) || "business".includes(normalizedQuery))
                        .map((businessItem) => (
                          <li key={businessItem.href}>
                            <Link
                              href={businessItem.href}
                              onClick={handleNavigate}
                              tabIndex={businessExpanded ? undefined : -1}
                              data-active={pathname === businessItem.href}
                              aria-current={pathname === businessItem.href ? "page" : undefined}
                              className={childLinkClassName}
                            >
                              <businessItem.icon className="size-3.5 shrink-0" aria-hidden="true" />
                              <span className="truncate">{businessItem.title}</span>
                            </Link>
                          </li>
                        ))}
                    </CollapsibleSidebarItems>
                  </li>
                ) : (
                  <li key={item.href}>
                    <Link href={item.href} onClick={handleNavigate} data-active={pathname === item.href} aria-current={pathname === item.href ? "page" : undefined} className={sectionHeaderClassName}>
                      <span className="flex size-6 shrink-0 items-center justify-center text-muted-foreground group-hover/section:text-foreground">
                        <item.icon className="size-4" aria-hidden="true" />
                      </span>
                      <span className="min-w-0 flex-1 truncate">{item.title}</span>
                      {isPlannedPath(item.href)
                        ? <span className="text-[10px] text-muted-foreground/80">Soon</span>
                        : <span className="text-[10px] tabular-nums text-muted-foreground/80">{hubToolCount(item.href)}</span>}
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
