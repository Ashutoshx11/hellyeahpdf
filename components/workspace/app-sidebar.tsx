"use client"

import * as React from "react"
import Image from "next/image"
import Link from "next/link"
import { usePathname } from "next/navigation"
import {
  PiArrowClockwise as RotateCw,
  PiCircleHalf,
  PiDrop,
  PiEraser,
  PiFileDoc,
  PiFileText,
  PiFileTxt,
  PiGitDiff,
  PiHash,
  PiImage,
  PiImageSquare,
  PiImages,
  PiLock,
  PiLockOpen,
  PiPencilSimpleLine,
  PiRows,
  PiArrowArcRight,
  PiArrowsInLineVertical,
  PiArrowsOutSimple,
  PiCards,
  PiListNumbers,
  PiPaintBucket,
  PiSquaresFour,
  PiStackPlus,
  PiSignature,
  PiStackSimple,
  PiStamp,
  PiSwap,
  PiTag,
  PiTextAa,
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
  PiShareNetwork,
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

import { getWorkspaceRoute, hubTools, isPlannedPath } from "@/lib/navigation/workspace-routes"

const navigation = [
  { title: "Recent files", href: "/recent-files", icon: Clock3 },
  { title: "Starred", href: "/starred", icon: Star },
]

type Icon = typeof Files
type ToolGroup = { id: string; title: string; hub: string; icon: Icon }

/**
 * The tool categories, each opening into its tools like Business does. A category's tools are the working
 * routes listed under its hub, in the same order as the hub page, so new tools appear here by themselves.
 */
const toolGroups: ToolGroup[] = [
  { id: "scan-workflow", title: "Scan & Workflow", hub: "/tools/scan-workflow", icon: ScanLine },
  { id: "page-management", title: "Page Management", hub: "/tools/page-management", icon: Files },
  { id: "edit-annotate", title: "Edit & Annotate", hub: "/tools/edit-annotate", icon: PenLine },
  { id: "create-convert-pdf", title: "Create & Convert → PDF", hub: "/tools/create-convert-pdf", icon: FilePlus2 },
  { id: "convert-other", title: "Convert → Other", hub: "/tools/convert-other", icon: ArrowLeftRight },
  { id: "security-privacy", title: "Security & Privacy", hub: "/tools/security-privacy", icon: ShieldCheck },
  { id: "ai-tools", title: "AI Tools", hub: "/tools/ai-tools", icon: Sparkles },
  { id: "business", title: "Business", hub: "/tools/business", icon: BriefcaseBusiness },
  { id: "collaborate-share", title: "Collaborate & Share", hub: "/tools/collaborate-share", icon: Users },
]

const toolIcons: Record<string, Icon> = {
  "/tools/scan-document": Camera,
  "/tools/ocr-pdf": TextRecognition,
  "/tools/workflow-builder": Workflow,
  "/tools/merge-pdfs": CopyPlus,
  "/tools/compress-pdf": Minimize2,
  "/tools/split-pdf": Scissors,
  "/tools/alternate-mix": Layers3,
  "/tools/pages-per-sheet": Grid2X2,
  "/tools/booklet": BookOpenText,
  "/tools/add-blank-pages": FilePlus2,
  "/tools/remove-blank-pages": FileDashed,
  "/tools/split-pages-in-half": SplitHalves,
  "/tools/flip-mirror": FlipHorizontal2,
  "/tools/organize-pages": LayoutGrid,
  "/tools/rotate-pdf": RotateCw,
  "/tools/crop-resize": Crop,
  "/tools/pdf-to-zip": Archive,
  "/tools/delete-pages": FileMinus,
  "/tools/extract-pages": ExportIcon,
  "/tools/reverse-pages": ArrowsDownUp,
  "/tools/repair-pdf": Wrench,
  "/tools/duplex-collate": PiCards,
  "/tools/combine-one-page": PiArrowsInLineVertical,
  "/tools/fix-page-size": PiArrowsOutSimple,
  "/tools/rotate-custom": PiArrowArcRight,
  "/tools/overlay-pdf": PiStackPlus,
  "/tools/posterize-pdf": PiSquaresFour,
  "/tools/background-color": PiPaintBucket,
  "/tools/page-labels": PiListNumbers,
  "/tools/edit-pdf": PiPencilSimpleLine,
  "/tools/add-watermark": PiDrop,
  "/tools/page-numbers": PiHash,
  "/tools/header-footer": PiRows,
  "/tools/bates-numbering": PiStamp,
  "/tools/sign-pdf": PiSignature,
  "/tools/compare-pdfs": PiGitDiff,
  "/tools/grayscale-pdf": PiCircleHalf,
  "/tools/invert-colors": PiSwap,
  "/tools/flatten-pdf": PiStackSimple,
  "/tools/remove-annotations": PiEraser,
  "/tools/text-to-pdf": PiTextAa,
  "/tools/office-to-pdf": PiFileDoc,
  "/tools/images-to-pdf": PiImage,
  "/tools/extract-images": PiImageSquare,
  "/tools/pdf-to-text": PiFileTxt,
  "/tools/pdf-to-word": PiFileDoc,
  "/tools/pdf-to-images": PiImages,
  "/tools/protect-pdf": PiLock,
  "/tools/edit-metadata": PiTag,
  "/tools/unlock-pdf": PiLockOpen,
  "/tools/gst-invoice": PiReceipt,
  "/tools/pos-billing": PiCalculator,
  "/tools/gst-filing-prep": PiClipboardText,
  "/tools/p2p-share": PiShareNetwork,
}

function groupTools(group: ToolGroup) {
  const hub = getWorkspaceRoute(group.hub)
  return hub ? hubTools(hub).map((route) => ({ title: route.title, href: route.path, icon: toolIcons[route.path] ?? PiFileText })) : []
}

const groupItems = new Map(toolGroups.map((group) => [group.id, groupTools(group)]))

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

/** The category the page belongs to, so it starts open. */
function getRouteGroup(pathname: string) {
  return toolGroups.find((group) => group.hub === pathname || groupItems.get(group.id)!.some((item) => item.href === pathname))?.id ?? null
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
  const [groupState, setGroupState] = React.useState<{ pathname: string; openGroup: string | null }>(() => ({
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
  const openGroup = groupState.pathname === pathname
    ? groupState.openGroup
    : routeGroup ?? groupState.openGroup
  // While searching, every category with a match opens and shows only its matching tools; a match on the
  // category's name shows all of them.
  const visibleGroups = toolGroups.flatMap((group) => {
    const items = groupItems.get(group.id)!
    const titleMatches = group.title.toLowerCase().includes(normalizedQuery)
    const matching = !normalizedQuery || titleMatches ? items : items.filter((item) => item.title.toLowerCase().includes(normalizedQuery))
    if (normalizedQuery && !titleMatches && matching.length === 0) return []
    return [{ ...group, items: matching, planned: isPlannedPath(group.hub), expanded: openGroup === group.id || Boolean(normalizedQuery) }]
  })

  function toggleGroup(group: string) {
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
                {visibleGroups.map((group) => group.planned ? (
                  <li key={group.id}>
                    <Link href={group.hub} onClick={handleNavigate} data-active={pathname === group.hub} aria-current={pathname === group.hub ? "page" : undefined} className={sectionHeaderClassName}>
                      <span className="flex size-6 shrink-0 items-center justify-center text-muted-foreground group-hover/section:text-foreground">
                        <group.icon className="size-4" aria-hidden="true" />
                      </span>
                      <span className="min-w-0 flex-1 truncate">{group.title}</span>
                      <span className="text-[10px] text-muted-foreground/80">Soon</span>
                    </Link>
                  </li>
                ) : (
                  <li key={group.id}>
                    <button
                      type="button"
                      onClick={() => toggleGroup(group.id)}
                      aria-expanded={group.expanded}
                      aria-controls={`${group.id}-tools`}
                      className={`${sectionHeaderClassName} ${group.expanded ? "bg-sidebar-accent/50 text-foreground" : ""}`}
                    >
                      <span className="flex size-6 shrink-0 items-center justify-center text-muted-foreground group-hover/section:text-foreground">
                        <group.icon className="size-4" aria-hidden="true" />
                      </span>
                      <span className="min-w-0 flex-1 truncate text-left">{group.title}</span>
                      <span className="text-[10px] tabular-nums text-muted-foreground/80">{groupItems.get(group.id)!.length}</span>
                      <span className="flex size-4 shrink-0 items-center justify-center text-muted-foreground/80">
                        <ChevronDown className={`size-3 transition-transform duration-300 ease-out motion-reduce:transition-none ${group.expanded ? "rotate-180" : ""}`} aria-hidden="true" />
                      </span>
                    </button>
                    <CollapsibleSidebarItems id={`${group.id}-tools`} expanded={group.expanded}>
                      {group.items.map((item) => (
                        <li key={item.href}>
                          <Link
                            href={item.href}
                            onClick={handleNavigate}
                            tabIndex={group.expanded ? undefined : -1}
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
                ))}
              </ul>
              {visibleGroups.length === 0 && <p className="px-2 py-3 text-xs text-muted-foreground">No matching tools.</p>}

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
