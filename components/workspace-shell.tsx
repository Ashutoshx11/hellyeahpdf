"use client"

import * as React from "react"
import Link from "next/link"
import { PanelLeft, Plus, Search } from "lucide-react"

import { AppSidebar } from "@/components/app-sidebar"
import { BackgroundGradient } from "@/components/background-gradient"
import { CornerDecorator } from "@/components/corner-decorator"
import { ThemeToggle } from "@/components/theme-toggle"
import { WorkspaceSettings } from "@/components/workspace-settings"
import { useIsMobile } from "@/hooks/use-mobile"

const SIDEBAR_MIN = 220
const SIDEBAR_MAX = 420
const SIDEBAR_DEFAULT = 272 // 17rem
const SIDEBAR_STORAGE_KEY = "sidebar-width"

function getSavedWidth(): number {
  if (typeof window === "undefined") return SIDEBAR_DEFAULT
  const saved = localStorage.getItem(SIDEBAR_STORAGE_KEY)
  if (saved) {
    const n = parseInt(saved, 10)
    if (!isNaN(n) && n >= SIDEBAR_MIN && n <= SIDEBAR_MAX) return n
  }
  return SIDEBAR_DEFAULT
}

export function WorkspaceShell({ children }: { children: React.ReactNode }) {
  const isMobile = useIsMobile()
  const [mobileSidebarOpen, setMobileSidebarOpen] = React.useState(false)
  const [desktopSidebarOpen, setDesktopSidebarOpen] = React.useState(true)
  const [sidebarWidth, setSidebarWidth] = React.useState(SIDEBAR_DEFAULT)
  const [isResizing, setIsResizing] = React.useState(false)

  // Load saved width on mount
  React.useEffect(() => {
    setSidebarWidth(getSavedWidth())
  }, [])

  const toggleSidebar = React.useCallback(() => {
    if (isMobile) setMobileSidebarOpen((open) => !open)
    else setDesktopSidebarOpen((open) => !open)
  }, [isMobile])

  React.useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "b") {
        event.preventDefault()
        toggleSidebar()
      }
      if (event.key === "Escape") setMobileSidebarOpen(false)
    }

    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [toggleSidebar])

  // Drag resize handler
  const latestWidthRef = React.useRef(sidebarWidth)
  latestWidthRef.current = sidebarWidth

  const handleResizeStart = React.useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault()
      setIsResizing(true)
      const startX = e.clientX
      const startWidth = latestWidthRef.current

      function onMouseMove(ev: MouseEvent) {
        const delta = ev.clientX - startX
        const newWidth = Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, startWidth + delta))
        setSidebarWidth(newWidth)
      }

      function onMouseUp() {
        setIsResizing(false)
        document.removeEventListener("mousemove", onMouseMove)
        document.removeEventListener("mouseup", onMouseUp)
        localStorage.setItem(SIDEBAR_STORAGE_KEY, String(latestWidthRef.current))
      }

      document.addEventListener("mousemove", onMouseMove)
      document.addEventListener("mouseup", onMouseUp)
    },
    []
  )

  const handleResizeDoubleClick = React.useCallback(() => {
    setSidebarWidth(SIDEBAR_DEFAULT)
    localStorage.setItem(SIDEBAR_STORAGE_KEY, String(SIDEBAR_DEFAULT))
  }, [])

  const isSidebarOpen = isMobile ? mobileSidebarOpen : desktopSidebarOpen

  return (
    <div className="relative flex h-svh w-full overflow-hidden">
      <BackgroundGradient />

      <div className="fixed top-3.5 left-3.5 z-[60] flex items-center">
        {isSidebarOpen ? (
          <button
            type="button"
            onClick={toggleSidebar}
            aria-label="Hide sidebar"
            className="flex size-7 items-center justify-center rounded-md bg-transparent text-foreground transition-none hover:bg-muted/40"
          >
            <PanelLeft className="size-4" aria-hidden="true" />
          </button>
        ) : (
          <div className="flex items-center gap-0.5 rounded-lg border border-border/60 bg-background/80 p-0.5 shadow-xs backdrop-blur-md dark:bg-card/75">
            <button
              type="button"
              onClick={toggleSidebar}
              aria-label="Show sidebar"
              className="flex size-7 items-center justify-center rounded-md bg-transparent text-foreground transition-none hover:bg-muted/50"
            >
              <PanelLeft className="size-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => {
                const searchEl = document.querySelector<HTMLInputElement>('input[type="search"]')
                if (searchEl) {
                  searchEl.focus()
                } else {
                  toggleSidebar()
                }
              }}
              aria-label="Search tools"
              className="flex size-7 items-center justify-center rounded-md bg-transparent text-muted-foreground transition-none hover:bg-muted/50 hover:text-foreground"
            >
              <Search className="size-3.5" aria-hidden="true" />
            </button>
            <Link
              href="/dashboard"
              aria-label="Dashboard"
              className="flex size-7 items-center justify-center rounded-md bg-transparent text-muted-foreground transition-none hover:bg-muted/50 hover:text-foreground"
            >
              <Plus className="size-3.5" aria-hidden="true" />
            </Link>
          </div>
        )}
      </div>

      {/* Top Right Controls */}
      <div className="fixed top-3.5 right-3.5 z-50 flex items-center">
        <div
          className={`flex items-center gap-0.5 transition-all duration-200 ease-[cubic-bezier(0.2,0.4,0.1,0.95)] ${isSidebarOpen
              ? "bg-transparent p-0"
              : "rounded-lg border border-border/60 bg-background/80 p-0.5 shadow-xs backdrop-blur-md dark:bg-card/75"
            }`}
        >
          <ThemeToggle />
          <WorkspaceSettings />
        </div>
      </div>

      <button
        type="button"
        aria-label="Close sidebar"
        className={`fixed inset-0 z-40 bg-black/50 transition-opacity duration-200 ease-[cubic-bezier(0.2,0.4,0.1,0.95)] md:hidden ${mobileSidebarOpen ? "opacity-100" : "pointer-events-none opacity-0"
          }`}
        onClick={() => setMobileSidebarOpen(false)}
      />

      <div className="md:hidden">
        <AppSidebar isOpen={mobileSidebarOpen} isMobile onClose={() => setMobileSidebarOpen(false)} onRequestOpen={() => setMobileSidebarOpen(true)} />
      </div>
      <div
        className={`hidden shrink-0 overflow-hidden md:block ${isResizing ? "" : "transition-[width] duration-200 ease-[cubic-bezier(0.2,0.4,0.1,0.95)]"}`}
        style={{ width: desktopSidebarOpen ? sidebarWidth : 0 }}
      >
        <AppSidebar isOpen={desktopSidebarOpen} onClose={() => setDesktopSidebarOpen(false)} onRequestOpen={() => setDesktopSidebarOpen(true)} sidebarWidth={sidebarWidth} />
        {/* Resize handle */}
        {desktopSidebarOpen && (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize sidebar"
            tabIndex={0}
            onMouseDown={handleResizeStart}
            onDoubleClick={handleResizeDoubleClick}
            className={`fixed top-0 z-[52] hidden h-full w-1 cursor-col-resize select-none md:block group/resize ${
              isResizing
                ? "bg-primary/30"
                : "bg-transparent hover:bg-primary/20"
            }`}
            style={{ left: sidebarWidth }}
          >
            <div className={`absolute inset-y-0 -left-1 -right-1`} />
          </div>
        )}
      </div>

      <div className="relative z-10 min-w-0 flex-1">
        <main className="relative flex h-full w-full flex-col overflow-hidden transition-[width,height]">
          <div
            className={`chat-surface absolute inset-0 overflow-hidden bg-fixed transition-all duration-200 ease-[cubic-bezier(0.2,0.4,0.1,0.95)] ${desktopSidebarOpen
                ? "md:translate-y-3.5 md:rounded-tl-xl md:border-t md:border-l"
                : "md:translate-y-0 md:rounded-tl-none md:border-t-0 md:border-l-0"
              }`}
          >
            <div
              className={`bg-noise absolute inset-0 bg-fixed [background-position:right_bottom] transition-all duration-200 ${desktopSidebarOpen ? "md:-top-3.5" : "md:top-0"
                }`}
            />
          </div>

          <CornerDecorator isOpen={desktopSidebarOpen} />

          <div
            className={`no-scrollbar absolute inset-0 overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden transition-[margin] duration-200 ease-[cubic-bezier(0.2,0.4,0.1,0.95)] ${desktopSidebarOpen ? "mt-4" : "mt-0"
              }`}
          >
            {children}
          </div>
        </main>
      </div>
    </div>
  )
}
