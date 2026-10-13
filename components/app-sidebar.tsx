"use client"

import * as React from "react"
import Image from "next/image"
import Link from "next/link"
import { usePathname } from "next/navigation"
import {
  BookOpen,
  ChevronRight,
  Clock3,
  HandHeart,
  Info,
  Megaphone,
  Search,
  Star,
} from "lucide-react"

const navigation = [
  { title: "Recent files", href: "/recent-files", icon: Clock3 },
  { title: "Starred", href: "/starred", icon: Star },
]

const toolCategories = [
  { title: "Scan & Workflow", href: "/tools/scan-workflow", count: 2 },
  { title: "Page Management", href: "/tools/page-management", count: 10 },
  { title: "Edit & Annotate", href: "/tools/edit-annotate", count: 15 },
  { title: "Create & Convert → PDF", href: "/tools/create-convert-pdf", count: 11 },
  { title: "Convert → Other", href: "/tools/convert-other", count: 9 },
  { title: "Security & Privacy", href: "/tools/security-privacy", count: 6 },
  { title: "AI Tools", href: "/tools/ai-tools", count: 5 },
  { title: "Business", href: "/tools/business", count: 3 },
  { title: "Collaborate & Share", href: "/tools/collaborate-share", count: 2 },
]

const resources = [
  { title: "Technical Blog", href: "/technical-blog", icon: BookOpen },
  { title: "About Hell Yeah PDF", href: "/about", icon: Info },
]

const linkClassName =
  "group/link flex h-9 w-full items-center gap-3 overflow-hidden rounded-lg px-2 py-1 text-sm text-muted-foreground outline-none transition-none hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring data-[active=true]:bg-sidebar-accent data-[active=true]:text-sidebar-accent-foreground"

type AppSidebarProps = {
  isOpen: boolean
  isMobile?: boolean
  onClose: () => void
  onRequestOpen: () => void
}

export function AppSidebar({ isOpen, isMobile = false, onClose, onRequestOpen }: AppSidebarProps) {
  const pathname = usePathname()
  const [query, setQuery] = React.useState("")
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

  const filteredCategories = toolCategories.filter((category) =>
    category.title.toLowerCase().includes(query.trim().toLowerCase())
  )

  function handleNavigate() {
    if (isMobile) onClose()
  }

  return (
    <aside
      aria-hidden={!isOpen}
      className={`fixed inset-y-0 left-0 z-50 flex h-svh w-[17rem] flex-col bg-sidebar transition-[transform,opacity] duration-150 ease-[cubic-bezier(0.2,0.4,0.1,0.95)] md:relative md:z-auto md:bg-transparent ${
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
                {filteredCategories.map((item) => (
                  <li key={item.href}>
                    <Link href={item.href} onClick={handleNavigate} data-active={pathname === item.href} aria-current={pathname === item.href ? "page" : undefined} className={linkClassName}>
                      <span className="min-w-0 flex-1 truncate">{item.title}</span>
                      <span className="text-xs tabular-nums text-muted-foreground/60">{item.count}</span>
                      <ChevronRight className="size-3.5 shrink-0 text-muted-foreground/60" aria-hidden="true" />
                    </Link>
                  </li>
                ))}
              </ul>
              {filteredCategories.length === 0 && <p className="px-2 py-3 text-xs text-muted-foreground">No matching tools.</p>}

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
