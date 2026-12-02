"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { PiMagnifyingGlass as Search, PiPlus as Plus, PiSidebarSimple as PanelLeft } from "react-icons/pi"

import { AppSidebar } from "@/components/workspace/app-sidebar"
import { BackgroundGradient } from "@/components/graphics/background-gradient"
import { CornerDecorator } from "@/components/graphics/corner-decorator"
import { ThemeToggle } from "@/components/theme/theme-toggle"
import { StarTool } from "@/components/workspace/star-tool"
import { DownloadNamePrompt } from "@/components/workspace/download-name-prompt"
import { WorkspaceSettings } from "@/components/workspace/workspace-settings"
import { useIsMobile } from "@/hooks/use-mobile"
import { handOffFile } from "@/lib/workspace/open-file"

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
  const router = useRouter()
  const fileInputRef = React.useRef<HTMLInputElement>(null)
  const [mobileSidebarOpen, setMobileSidebarOpen] = React.useState(false)
  const [desktopSidebarOpen, setDesktopSidebarOpen] = React.useState(true)
  const [sidebarWidth, setSidebarWidth] = React.useState(SIDEBAR_DEFAULT)
  const [isResizing, setIsResizing] = React.useState(false)
  const latestWidthRef = React.useRef(SIDEBAR_DEFAULT)

  // Load saved width on mount
  React.useEffect(() => {
    const timer = window.setTimeout(() => {
      const savedWidth = getSavedWidth()
      latestWidthRef.current = savedWidth
      setSidebarWidth(savedWidth)
    }, 0)
    return () => window.clearTimeout(timer)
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
  const handleResizeStart = React.useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault()
      setIsResizing(true)
      const startX = e.clientX
      const startWidth = latestWidthRef.current

      function onMouseMove(ev: MouseEvent) {
        const delta = ev.clientX - startX
        const newWidth = Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, startWidth + delta))
        latestWidthRef.current = newWidth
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
    latestWidthRef.current = SIDEBAR_DEFAULT
    setSidebarWidth(SIDEBAR_DEFAULT)
    localStorage.setItem(SIDEBAR_STORAGE_KEY, String(SIDEBAR_DEFAULT))
  }, [])

  const isSidebarOpen = isMobile ? mobileSidebarOpen : desktopSidebarOpen

  return (
    <div className="relative flex h-svh w-full overflow-hidden">
      <BackgroundGradient />

      <div
        className={`fixed top-3.5 left-3.5 z-[60] flex items-center gap-0.5 rounded-lg border p-0.5 transition-[background-color,border-color,box-shadow] duration-[250ms] ease-[cubic-bezier(0.2,0.75,0.2,1)] ${
          isSidebarOpen
            ? "border-transparent bg-transparent shadow-none"
            : "border-border/60 bg-background/80 shadow-xs backdrop-blur-md dark:bg-card/75"
        }`}
      >
          <button
            type="button"
            onClick={toggleSidebar}
            aria-label={isSidebarOpen ? "Hide sidebar" : "Show sidebar"}
            aria-pressed={isSidebarOpen}
            className="flex size-7 shrink-0 items-center justify-center rounded-md bg-transparent text-foreground transition-[transform,background-color] duration-150 ease-out hover:bg-muted/50 active:scale-90 motion-reduce:transform-none motion-reduce:transition-none"
          >
            <PanelLeft className="size-4" aria-hidden="true" />
          </button>
        <div
          aria-hidden={isSidebarOpen}
          className={`grid transition-[grid-template-columns,opacity] duration-[250ms] ease-[cubic-bezier(0.2,0.75,0.2,1)] motion-reduce:transition-none ${
            isSidebarOpen ? "grid-cols-[0fr] opacity-0" : "grid-cols-[1fr] opacity-100"
          }`}
        >
          <div className="flex min-w-0 overflow-hidden">
            <button
              type="button"
              onClick={() => {
                toggleSidebar()
                window.setTimeout(() => document.querySelector<HTMLInputElement>('input[type="search"]')?.focus(), 260)
              }}
              tabIndex={isSidebarOpen ? -1 : 0}
              aria-label="Search tools"
              className="flex size-7 shrink-0 items-center justify-center rounded-md bg-transparent text-muted-foreground transition-[transform,background-color,color] duration-150 ease-out hover:bg-muted/50 hover:text-foreground active:scale-90 motion-reduce:transform-none motion-reduce:transition-none"
            >
              <Search className="size-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              tabIndex={isSidebarOpen ? -1 : 0}
              aria-label="Open a PDF"
              title="Open a PDF"
              className="flex size-7 shrink-0 items-center justify-center rounded-md bg-transparent text-muted-foreground transition-[transform,background-color,color] duration-150 ease-out hover:bg-muted/50 hover:text-foreground active:scale-90 motion-reduce:transform-none motion-reduce:transition-none"
            >
              <Plus className="size-3.5" aria-hidden="true" />
            </button>
            {/* The picked PDF opens in the editor, which is the one tool that can do a bit of everything. */}
            <input
              ref={fileInputRef}
              type="file"
              accept="application/pdf,.pdf"
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              onChange={(event) => {
                const file = event.target.files?.[0]
                event.target.value = ""
                if (!file) return
                handOffFile(file)
                router.push("/tools/edit-pdf")
              }}
            />
          </div>
        </div>
      </div>

      {/* Top Right Controls */}
      <div className="fixed top-3.5 right-3.5 z-50 flex items-center">
        <div
          className={`flex items-center gap-0.5 transition-all duration-[250ms] ease-[cubic-bezier(0.2,0.75,0.2,1)] ${isSidebarOpen
              ? "bg-transparent p-0"
              : "rounded-lg border border-border/60 bg-background/80 p-0.5 shadow-xs backdrop-blur-md dark:bg-card/75"
            }`}
        >
          <StarTool />
          <ThemeToggle />
          <WorkspaceSettings />
        </div>
      </div>
      <DownloadNamePrompt />

      <button
        type="button"
        aria-label="Close sidebar"
        className={`fixed inset-0 z-40 bg-black/50 transition-opacity duration-[250ms] ease-[cubic-bezier(0.2,0.75,0.2,1)] md:hidden ${mobileSidebarOpen ? "opacity-100" : "pointer-events-none opacity-0"
          }`}
        onClick={() => setMobileSidebarOpen(false)}
      />

      <div className="md:hidden">
        <AppSidebar isOpen={mobileSidebarOpen} isMobile onClose={() => setMobileSidebarOpen(false)} onRequestOpen={() => setMobileSidebarOpen(true)} />
      </div>
      <div
        className={`hidden shrink-0 overflow-hidden md:block ${isResizing ? "" : "transition-[width] duration-[250ms] ease-[cubic-bezier(0.2,0.75,0.2,1)]"}`}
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
            data-sidebar-open={desktopSidebarOpen}
            className={`workspace-main-surface chat-surface absolute inset-0 overflow-hidden bg-fixed transition-[transform,border-radius,border-color] duration-[250ms] ease-[cubic-bezier(0.2,0.75,0.2,1)] md:border-t md:border-l ${desktopSidebarOpen
                ? "md:translate-y-3.5 md:rounded-tl-xl"
                : "md:translate-y-0 md:rounded-tl-none"
              }`}
          >
            <div
              className={`bg-noise absolute inset-0 bg-fixed [background-position:right_bottom] transition-all duration-[250ms] ${desktopSidebarOpen ? "md:-top-3.5" : "md:top-0"
                }`}
            />
          </div>

          <CornerDecorator isOpen={desktopSidebarOpen} />

          {/* With the sidebar closed the floating toolbar sits over this corner, so push the page down to clear it. */}
          <div
            className={`no-scrollbar absolute inset-0 overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden transition-[margin,padding] duration-[250ms] ease-[cubic-bezier(0.2,0.75,0.2,1)] ${desktopSidebarOpen ? "mt-4" : "mt-0"
              } ${isSidebarOpen ? "pt-0" : "pt-12"}`}
          >
            {children}
          </div>
        </main>
      </div>
    </div>
  )
}
