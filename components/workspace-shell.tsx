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

export function WorkspaceShell({ children }: { children: React.ReactNode }) {
  const isMobile = useIsMobile()
  const [mobileSidebarOpen, setMobileSidebarOpen] = React.useState(false)
  const [desktopSidebarOpen, setDesktopSidebarOpen] = React.useState(true)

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
        className={`hidden shrink-0 overflow-hidden transition-[width] duration-200 ease-[cubic-bezier(0.2,0.4,0.1,0.95)] md:block ${desktopSidebarOpen ? "w-[17rem]" : "w-0"
          }`}
      >
        <AppSidebar isOpen={desktopSidebarOpen} onClose={() => setDesktopSidebarOpen(false)} onRequestOpen={() => setDesktopSidebarOpen(true)} />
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
